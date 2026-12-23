// node --test tests/  — the Video tab's YouTube parsing (phone/yt.js): both list shapes, Shorts left out, the channel feed.
const test = require('node:test');
const assert = require('node:assert');
const { fromRenderer, fromLockup, parseFeed } = require('../signal/yt.js')._test;

const CH = 'UCHnyfMqiRRG1u-2MsSQLbXA';

test('videoRenderer -> video; Shorts and bad ids are dropped', () => {
  const v = fromRenderer({
    videoId: 'uXuQF_PPg5U', title: { runs: [{ text: 'Randomness is a lie' }] },
    longBylineText: { runs: [{ text: 'Veritasium', navigationEndpoint: { browseEndpoint: { browseId: CH } } }] },
    lengthText: { simpleText: '38:48' }, shortViewCountText: { simpleText: '2.5M views' }, publishedTimeText: { simpleText: '2 days ago' },
  });
  assert.deepStrictEqual([v.id, v.title, v.channel, v.channelId, v.duration, v.views, v.ago, v.live], ['uXuQF_PPg5U', 'Randomness is a lie', 'Veritasium', CH, 2328, '2.5M views', '2 days ago', false]);
  assert.match(v.art, /^https:\/\/i\.ytimg\.com\/vi\/uXuQF_PPg5U\/maxresdefault\.jpg#orig=/);
  assert.strictEqual(fromRenderer({ videoId: 'uXuQF_PPg5U', navigationEndpoint: { reelWatchEndpoint: {} } }), null);
  assert.strictEqual(fromRenderer({ videoId: 'bad id' }), null);
});

test('lockupViewModel -> video (related: channel row first; channel page: no channel row)', () => {
  const lockup = rows => ({ contentId: 'sID5kbVHmZY', contentType: 'LOCKUP_CONTENT_TYPE_VIDEO',
    contentImage: { thumbnailViewModel: { overlays: [{ thumbnailBottomOverlayViewModel: { badges: [{ thumbnailBadgeViewModel: { text: '5:17' } }] } }] } },
    metadata: { lockupMetadataViewModel: { title: { content: 'Vivir sin aire' }, metadata: { contentMetadataViewModel: { metadataRows: rows.map(r => ({ metadataParts: r.map(t => ({ text: { content: t } })) })) } } } } });
  const related = fromLockup(lockup([['OficialMana'], ['2.8K', '6h ago']]));
  assert.deepStrictEqual([related.channel, related.views, related.ago, related.duration], ['OficialMana', '2.8K', '6h ago', 317]);
  const own = fromLockup(lockup([['2.5M views', '2 days ago']]));
  assert.deepStrictEqual([own.channel, own.views, own.ago], ['', '2.5M views', '2 days ago']);
  assert.strictEqual(fromLockup({ ...lockup([]), contentType: 'LOCKUP_CONTENT_TYPE_PLAYLIST' }), null);
});

test('channel feed: newest uploads, Shorts out, text unescaped, ids checked', () => {
  const entry = (id, link, title) => `<entry><yt:videoId>${id}</yt:videoId><title>${title}</title><link rel="alternate" href="${link}"/><author><name>Veritasium</name></author>
    <published>2026-11-19T10:00:00+00:00</published><media:group><media:community><media:statistics views="2587981"/></media:community></media:group></entry>`;
  const xml = `<feed><title>Veritasium</title>${entry('uXuQF_PPg5U', 'https://www.youtube.com/watch?v=uXuQF_PPg5U', 'Tom &amp; Jerry')}${entry('HZjRoKgDnow', 'https://www.youtube.com/shorts/HZjRoKgDnow', 'A short')}${entry('<script>', 'x', 'bad')}</feed>`;
  const list = parseFeed(xml, CH);
  assert.strictEqual(list.length, 1);
  assert.deepStrictEqual([list[0].id, list[0].title, list[0].channel, list[0].channelId, list[0].views], ['uXuQF_PPg5U', 'Tom & Jerry', 'Veritasium', CH, '2.6M views']);
  assert.strictEqual(list[0].at, Date.parse('2026-11-19T10:00:00+00:00'));
});

const { commentsIn, playlistOf, postOf } = require('../signal/yt.js')._test;

test('comments in YouTube\'s current format; empty ones and bad avatars dropped', () => {
  const j = { frameworkUpdates: { mutations: [
    { payload: { commentEntityPayload: { properties: { commentId: 'c1', content: { content: 'Great video 4:20' }, publishedTime: '2 days ago' }, author: { displayName: '@a', avatarThumbnailUrl: 'https://yt3.ggpht.com/x', isCreator: true }, toolbar: { likeCountNotliked: '2.7K', replyCount: '15' } } } },
    { payload: { commentEntityPayload: { properties: { content: { content: '' } }, author: {}, toolbar: {} } } },
    { payload: { commentEntityPayload: { properties: { content: { content: 'hi' } }, author: { displayName: '@b', avatarThumbnailUrl: 'javascript:alert(1)' }, toolbar: {} } } },
  ] } };
  const c = commentsIn(j);
  assert.strictEqual(c.length, 2);
  assert.deepStrictEqual([c[0].author, c[0].body, c[0].likes, c[0].replies, c[0].creator, c[0].ago], ['@a', 'Great video 4:20', '2.7K', 15, true, '2 days ago']);
  assert.strictEqual(c[1].art, null);
});

test('channel playlist tiles and posts', () => {
  const pl = playlistOf({ contentType: 'LOCKUP_CONTENT_TYPE_PLAYLIST', contentId: 'PLkahZjV5wKe8w9GC_n2yyhx6Wj-NKzzeE',
    contentImage: { collectionThumbnailViewModel: { primaryThumbnail: { thumbnailViewModel: { image: { sources: [{ url: 'https://i.ytimg.com/vi/x/hq.jpg' }] }, overlays: [{ thumbnailBadgeViewModel: { text: '5 videos' } }] } } } },
    metadata: { lockupMetadataViewModel: { title: { content: 'Computing' } } } });
  assert.deepStrictEqual(pl, { id: 'PLkahZjV5wKe8w9GC_n2yyhx6Wj-NKzzeE', title: 'Computing', count: '5 videos', art: 'https://i.ytimg.com/vi/x/hq.jpg' });
  assert.strictEqual(playlistOf({ contentType: 'LOCKUP_CONTENT_TYPE_VIDEO', contentId: 'uXuQF_PPg5U' }), null);
  const post = postOf({ postId: 'p1', authorText: { runs: [{ text: 'Veritasium' }] }, publishedTimeText: { runs: [{ text: '2 weeks ago' }] }, contentText: { runs: [{ text: 'Hello' }] }, voteCount: { simpleText: '1K' },
    backstageAttachment: { backstageImageRenderer: { image: { thumbnails: [{ url: 'https://yt3.ggpht.com/small' }, { url: 'https://yt3.ggpht.com/big' }] } } } });
  assert.deepStrictEqual([post.author, post.ago, post.body, post.likes, post.image, post.video], ['Veritasium', '2 weeks ago', 'Hello', '1K', 'https://yt3.ggpht.com/big', null]);
});

test('Shorts in both shapes, with upright pictures; bad ids dropped', () => {
  const { shortsIn } = require('../signal/yt.js')._test;
  const list = shortsIn({ a: [
    { shortsLockupViewModel: { onTap: { innertubeCommand: { reelWatchEndpoint: { videoId: 'd99vrWc2m7E', thumbnail: { thumbnails: [{ url: 'https://i.ytimg.com/vi/d99vrWc2m7E/frame0.jpg' }] } } } }, overlayMetadata: { primaryText: { content: 'Try not to smile' }, secondaryText: { content: '5.9M views' } } } },
    { reelItemRenderer: { videoId: '4JoZffWSq2Y', headline: { simpleText: 'Mine' }, viewCountText: { simpleText: '47K views' } } },
    { shortsLockupViewModel: { onTap: { innertubeCommand: { reelWatchEndpoint: { videoId: 'bad' } } } } },
  ] });
  assert.deepStrictEqual(list.map(s => [s.id, s.title, s.views, s.short]), [['4JoZffWSq2Y', 'Mine', '47K views', true], ['d99vrWc2m7E', 'Try not to smile', '5.9M views', true]]);
  assert.strictEqual(list[1].art, 'https://i.ytimg.com/vi/d99vrWc2m7E/frame0.jpg');
  assert.strictEqual(list[0].art, 'https://i.ytimg.com/vi/4JoZffWSq2Y/oar2.jpg');
});
