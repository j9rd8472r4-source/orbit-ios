"""Source worker: a warm process that answers JSON-line requests on stdin.

Request:  {"id": 1, "op": "search", "args": {...}}
Response: {"id": 1, "ok": true, "data": ...} or {"id": 1, "ok": false, "error": "...", "code": "..."}

Kept in Python because yt-dlp (stream resolution) and ytmusicapi (catalogue) are the
best-maintained libraries for this job; keeping the process warm avoids ~1s of import cost per call.
"""
import json, sys, threading, time, re, traceback
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import urlparse, parse_qs

import yt_dlp
from ytmusicapi import YTMusic

out_lock = threading.Lock()
local = threading.local()
VIDEO_ID = re.compile(r'^[A-Za-z0-9_-]{11}$')
BROWSE_ID = re.compile(r'^[A-Za-z0-9_-]{6,64}$')


def ytm():
    if not hasattr(local, 'ytm'):
        local.ytm = YTMusic()
    return local.ytm


def ydl(aac=False):
    key = 'ydl_aac' if aac else 'ydl'
    if not hasattr(local, key):
        setattr(local, key, yt_dlp.YoutubeDL({
            'quiet': True, 'no_warnings': True, 'skip_download': True, 'noplaylist': True,
            # Desktop: Opus/webm first, AAC/m4a second (both decode in Chromium). iPhone (aac): AAC only, AVPlayer can't play Opus. No HLS.
            'format': '140/bestaudio[ext=m4a][protocol=https]' if aac else '251/140/bestaudio[protocol=https]',
            'js_runtimes': {'node': {}},
            'socket_timeout': 10,
        }))
    return getattr(local, key)


def thumb(thumbs, size=800):
    if not thumbs:
        return None
    url = thumbs[-1]['url']
    # googleusercontent thumbnails accept a size suffix; ask for a crisp square
    return re.sub(r'=(w\d+-h\d+|s\d+).*$', f'=w{size}-h{size}-l90-rj', url) if 'googleusercontent' in url else url


def song(s, album=None, art=None):
    if not s.get('videoId'):
        return None
    return {
        'id': s['videoId'],
        'title': s.get('title') or '',
        'artists': [{'name': a.get('name'), 'id': a.get('id')} for a in (s.get('artists') or []) if a.get('name')],
        'album': (s.get('album') or {}).get('name') if isinstance(s.get('album'), dict) else (album or {}).get('name'),
        'albumId': (s.get('album') or {}).get('id') if isinstance(s.get('album'), dict) else (album or {}).get('id'),
        'duration': s.get('duration_seconds'),
        'explicit': bool(s.get('isExplicit')),
        'art': thumb(s.get('thumbnails')) or art,
        'kind': 'official' if s.get('videoType', 'MUSIC_VIDEO_TYPE_ATV') == 'MUSIC_VIDEO_TYPE_ATV' else 'video',
        'source': 'ytmusic',
    }


def op_search(q, limit=20):
    return [x for x in (song(s) for s in ytm().search(q, filter='songs', limit=limit)) if x]


def op_suggest(q):
    """What people usually mean by a partial query ("kan" -> "kanye west"): the service's own autocomplete, most popular first."""
    return [s for s in ytm().get_search_suggestions(q) if isinstance(s, str)][:5]


def artist_id(r):
    return r.get('browseId') or ((r.get('artists') or [{}])[0].get('id'))


def op_search_all(q, kind=None):
    """Unfiltered search: the service's own "Top result" (artist / song / video), plus artists and albums."""
    if kind in ('artists', 'albums'):   # a category chosen before searching: only that kind, and more of it
        rows = ytm().search(q, filter=kind, limit=20)
        if kind == 'artists':
            return {'top': None, 'albums': [], 'artists': [{'id': artist_id(r), 'name': r.get('artist') or (r.get('artists') or [{}])[0].get('name'),
                                                             'art': thumb(r.get('thumbnails'), 640)} for r in rows if artist_id(r)]}
        return {'top': None, 'artists': [], 'albums': [{'id': r['browseId'], 'title': r.get('title'), 'artists': [a.get('name') for a in r.get('artists') or []],
                                                         'year': r.get('year'), 'art': thumb(r.get('thumbnails'), 640)} for r in rows if r.get('browseId')]}
    res = ytm().search(q, limit=10)
    artists, albums, top = [], [], None
    for r in res:
        kind = r.get('resultType')
        if r.get('category') == 'Top result' and top is None:
            if kind == 'artist' and artist_id(r):
                top = {'type': 'artist', 'id': artist_id(r), 'name': r.get('artist') or (r.get('artists') or [{}])[0].get('name'),
                       'art': thumb(r.get('thumbnails'), 640)}
            elif kind in ('song', 'video') and r.get('videoId'):
                # A music-video top result is mapped to the official audio track on the JS side when one
                # exists; otherwise the video itself is offered (song() marks it kind='video').
                top = {'type': kind, 'id': r['videoId'], 'title': r.get('title'),
                       'artists': [a.get('name') for a in r.get('artists') or [] if a.get('name')],
                       'song': song(r)}
        if kind == 'artist' and artist_id(r):
            artists.append({'id': artist_id(r), 'name': r.get('artist') or (r.get('artists') or [{}])[0].get('name'), 'art': thumb(r.get('thumbnails'), 640)})
        elif kind == 'album' and r.get('browseId'):
            albums.append({'id': r['browseId'], 'title': r.get('title'), 'artists': [a.get('name') for a in r.get('artists') or []], 'year': r.get('year'), 'art': thumb(r.get('thumbnails'), 640)})
    return {'top': top, 'artists': artists[:6], 'albums': albums[:8]}


def op_artist(id):
    if not BROWSE_ID.match(id):
        raise ValueError('bad id')
    a = ytm().get_artist(id)
    songs = [x for x in (song(s) for s in (a.get('songs') or {}).get('results', [])) if x]
    albums = [{'id': r.get('browseId'), 'title': r.get('title'), 'year': r.get('year'), 'art': thumb(r.get('thumbnails'), 640)}
              for key in ('albums', 'singles') for r in (a.get(key) or {}).get('results', []) if r.get('browseId')]
    return {'id': id, 'name': a.get('name'), 'art': thumb(a.get('thumbnails'), 1200), 'songs': songs, 'albums': albums}


def op_album(id):
    if not BROWSE_ID.match(id):
        raise ValueError('bad id')
    a = ytm().get_album(id)
    meta = {'id': id, 'name': a.get('title')}
    art = thumb(a.get('thumbnails'))
    tracks = [x for x in (song(t, meta, art) for t in a.get('tracks', [])) if x]
    return {'id': id, 'title': a.get('title'), 'artists': [x.get('name') for x in a.get('artists') or []],
            'year': a.get('year'), 'art': art, 'tracks': tracks}


def op_radio(id):
    if not VIDEO_ID.match(id):
        raise ValueError('bad id')
    w = ytm().get_watch_playlist(videoId=id, limit=25)
    out = []
    for t in w.get('tracks', []):
        t = dict(t)
        t['duration_seconds'] = t.get('duration_seconds') or parse_len(t.get('length'))
        t['thumbnails'] = t.get('thumbnail') or t.get('thumbnails')
        s = song(t)
        if s:
            out.append(s)
    return out


def parse_len(s):
    if not s:
        return None
    n = 0
    for p in s.split(':'):
        n = n * 60 + int(p)
    return n


def op_resolve(id, aac=False):
    if not VIDEO_ID.match(id):
        raise ValueError('bad id')
    t = time.time()
    info = ydl(bool(aac)).extract_info('https://www.youtube.com/watch?v=' + id, download=False)
    url = info.get('url')
    if not url or not url.startswith('https://'):
        raise RuntimeError('no direct audio url')
    qs = parse_qs(urlparse(url).query)
    return {
        'id': id, 'url': url, 'headers': info.get('http_headers') or {},
        'mime': 'audio/webm' if info.get('ext') == 'webm' else 'audio/mp4',
        'format': info.get('format_id'), 'codec': info.get('acodec'), 'abr': info.get('abr'),
        'size': int(qs['clen'][0]) if 'clen' in qs else info.get('filesize'),
        'expire': int(qs['expire'][0]) if 'expire' in qs else int(time.time()) + 3600,
        # YouTube may issue URLs that only become valid a few seconds later; yt-dlp's own
        # downloader waits for this, and so must we (fetching earlier returns 403).
        'availableAt': info.get('available_at') or 0,
        'duration': info.get('duration'), 'title': info.get('title'), 'channel': info.get('channel'),
        'ms': round((time.time() - t) * 1000),
    }


PLAYLIST_ID = re.compile(r'^[A-Za-z0-9_-]{10,64}$')


def ytm_at(country):
    """A YouTube Music client localised to `country` (charts, home and explore differ per country)."""
    if not country or country == 'ZZ':
        return ytm()
    clients = getattr(local, 'clients', None)
    if clients is None:
        clients = local.clients = {}
    if country not in clients:
        clients[country] = YTMusic(location=country)
    return clients[country]


def op_world(country='ZZ', trending_chart='Daily Top'):
    """What's trending in `country` (not personal):
       trending  the songs of the country's chart whose title starts with `trending_chart`
       charts    the country's chart playlists"""
    yt = ytm_at(country)
    try:
        chart_list = [v for v in (yt.get_charts(country).get('videos') or []) if v.get('playlistId')]
    except Exception:
        chart_list = []  # a country without charts: the rest of the feed still works
    charts = [{'id': v['playlistId'], 'title': v.get('title'), 'art': thumb(v.get('thumbnails'), 640)} for v in chart_list]
    trending = []
    pick = next((v for v in chart_list if (v.get('title') or '').lower().startswith(trending_chart.lower())), chart_list[0] if chart_list else None)
    if pick:
        try:
            trending = op_playlist(pick['playlistId'], limit=25)
        except Exception:
            trending = []
    return {'trending': trending, 'charts': charts}


def op_playlist(id, limit=50):
    """Songs of a playlist (chart playlists etc.)."""
    id = id[2:] if id.startswith('VL') else id
    if not PLAYLIST_ID.match(id):
        raise ValueError('bad id')
    p = ytm().get_playlist(id, limit=limit)
    out = []
    for t in p.get('tracks', [])[:limit]:
        t = dict(t, thumbnails=t.get('thumbnails') or t.get('thumbnail'))
        s = song(t)
        if s:
            out.append(s)
    return out


def op_candidates(title, artist, limit=8):
    """Alternative uploads for failover; scoring happens in JS (core/matcher.js)."""
    res = ytm().search(f'{artist} {title}', filter='videos', limit=limit)
    out = []
    for r in res:
        if r.get('videoId'):
            out.append({'id': r['videoId'], 'title': r.get('title'), 'channel': ', '.join(a.get('name', '') for a in r.get('artists') or []),
                        'duration': r.get('duration_seconds') or parse_len(r.get('duration')), 'art': thumb(r.get('thumbnails'))})
    return out


def op_version():
    return {'yt_dlp': yt_dlp.version.__version__, 'python': sys.version.split()[0]}


OPS = {'search': op_search, 'search_all': op_search_all, 'artist': op_artist, 'album': op_album,
       'radio': op_radio, 'resolve': op_resolve, 'candidates': op_candidates, 'version': op_version,
       'world': op_world, 'playlist': op_playlist, 'suggest': op_suggest}


def handle(req):
    rid = req.get('id')
    try:
        fn = OPS[req['op']]
        resp = {'id': rid, 'ok': True, 'data': fn(**(req.get('args') or {}))}
    except yt_dlp.utils.DownloadError as e:
        msg = str(e)
        code = 'unavailable' if re.search(r'unavailable|private|removed|not available', msg, re.I) else 'resolve_failed'
        resp = {'id': rid, 'ok': False, 'error': msg[:300], 'code': code}
    except Exception as e:
        resp = {'id': rid, 'ok': False, 'error': f'{type(e).__name__}: {e}'[:300], 'code': 'error'}
    with out_lock:
        sys.stdout.write(json.dumps(resp) + '\n')
        sys.stdout.flush()


WARM_THREADS = 4          # pool threads primed at start; the rest warm up on first use
WARM_VIDEO = 'jNQXAC9IVRw'  # any short public video: only used to prime the extractor, TLS connections and JS solver


def warm():
    """A pool thread's first search/resolve is ~1.3 s slower (new client objects, TLS handshakes, extractor load).
    Pay that at startup, in the background, instead of on the first burst of pre-loads."""
    try:
        ytm()
        ydl().extract_info('https://www.youtube.com/watch?v=' + WARM_VIDEO, download=False)
    except Exception:
        pass  # offline at launch: the first real request just pays the cost


def main():
    sys.stdout.reconfigure(encoding='utf-8')
    sys.stdin.reconfigure(encoding='utf-8')
    pool = ThreadPoolExecutor(max_workers=8)  # room for searches while several songs pre-load
    sys.stdout.write(json.dumps({'id': 0, 'ok': True, 'data': 'ready'}) + '\n')
    sys.stdout.flush()
    for _ in range(WARM_THREADS):
        pool.submit(warm)
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            req = json.loads(line)
        except ValueError:
            continue
        pool.submit(handle, req)


if __name__ == '__main__':
    main()
