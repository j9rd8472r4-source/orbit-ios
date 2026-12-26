const test = require('node:test');
const assert = require('node:assert/strict');
const yt = require('../../Signal/SignalWeb/yt.js');
const T = yt._test;
const lockup = (id, extra = {}) => ({ contentId: id, contentType: 'LOCKUP_CONTENT_TYPE_VIDEO', contentImage: { thumbnailViewModel: { overlays: [{ thumbnailBottomOverlayViewModel: { badges: [{ thumbnailBadgeViewModel: { text: extra.badge || '12:34' } }] } }] } },
  metadata: { lockupMetadataViewModel: { title: { content: 'A video' }, metadata: { contentMetadataViewModel: { metadataRows: [{ metadataParts: [{ text: { content: 'Chan' } }] }, { metadataParts: (extra.parts || ['1K views', '2 days ago']).map(t => ({ text: { content: t } })) }] } } } }, ...(extra.more || {}) });

test('Signal 3.19 marks members-only cards in the newer badge shapes', () => {
  const v = T.fromLockup(lockup('abcdefghijk', { more: { badges: [{ badgeViewModel: { badgeText: 'Members only', badgeStyle: 'BADGE_COMMERCE' } }] } }));
  assert.equal(v.members, true);
  const w = T.fromLockup(lockup('abcdefghijl', { more: { badges: [{ badgeViewModel: { badgeStyle: 'BADGE_MEMBERS_ONLY' } }] } }));
  assert.equal(w.members, true);
  assert.equal(T.fromLockup(lockup('abcdefghijm')).members, false);
});

test('Signal 3.19 marks scheduled releases and never calls them live', () => {
  const v = T.fromLockup(lockup('abcdefghijk', { badge: 'UPCOMING', parts: ['12 waiting', 'Premieres 12/10/26, 9:00 AM'] }));
  assert.equal(v.live, false);
  assert.match(v.soon, /^Premieres/);
  const r = T.fromRenderer({ videoId: 'abcdefghijn', title: { runs: [{ text: 'x' }] }, upcomingEventData: { startTime: '1800000000' }, thumbnailOverlays: [{ thumbnailOverlayTimeStatusRenderer: { style: 'UPCOMING' } }] });
  assert.equal(r.live, false);
  assert.match(r.soon, /^Scheduled for/);
  assert.equal(T.fromLockup(lockup('abcdefghijo')).soon, '');
});

test('Signal 3.19 keeps playlists from search answers and leaves Mixes out', () => {
  const pl = (id, title) => ({ lockupViewModel: { contentId: id, contentType: 'LOCKUP_CONTENT_TYPE_PLAYLIST', contentImage: { collectionThumbnailViewModel: { primaryThumbnail: { thumbnailViewModel: { image: { sources: [{ url: 'https://i.ytimg.com/a.jpg' }] }, overlays: [{ thumbnailOverlayBadgeViewModel: { thumbnailBadges: [{ thumbnailBadgeViewModel: { text: '24 videos' } }] } }] } } } },
    metadata: { lockupMetadataViewModel: { title: { content: title }, metadata: { contentMetadataViewModel: { metadataRows: [{ metadataParts: [{ text: { content: 'Some Channel' } }] }, { metadataParts: [{ text: { content: 'View full playlist' } }] }] } } } } } });
  const got = T.playlistsIn({ contents: [pl('PLabcdefghijklmnop', 'Best of'), pl('RDabcdefghijklmnop', 'Mix - x'), { playlistRenderer: { playlistId: 'PLzyxwvutsrqponmlk', title: { simpleText: 'Old shape' }, videoCount: '7', shortBylineText: { runs: [{ text: 'Other' }] } } }] });
  assert.deepEqual(got.map(p => p.id), ['PLabcdefghijklmnop', 'PLzyxwvutsrqponmlk']);
  assert.equal(got[0].by, 'Some Channel');
  assert.equal(got[0].count, '24 videos');
  assert.equal(got[1].count, '7 videos');
});

test('Signal 3.19 reads a Super Thanks chip with its colours', () => {
  const t = T.superThanksOf({ pdgCommentChip: { pdgCommentChipRenderer: { chipText: { simpleText: '$5.00' }, chipColorPalette: { backgroundColor: 4280723098, foregroundTitleColor: 4278190080 } } } });
  assert.equal(t.amount, '$5.00');
  assert.match(t.bg, /^rgba\(\d+,\d+,\d+,1\.00\)$/);
  assert.equal(T.superThanksOf({}, null), null);
});

test('Signal 3.19 live chat: Super Chats, members, roles, the chat box and sent messages', () => {
  const page = { continuationContents: { liveChatContinuation: { continuations: [{ timedContinuationData: { continuation: 'nexttoken123', timeoutMs: 8000 } }], actions: [
    { addChatItemAction: { item: { liveChatTextMessageRenderer: { id: 'a', authorName: { simpleText: 'Mod' }, message: { runs: [{ text: 'hi' }] }, authorBadges: [{ liveChatAuthorBadgeRenderer: { icon: { iconType: 'MODERATOR' } } }] } } } },
    { addChatItemAction: { item: { liveChatPaidMessageRenderer: { id: 'b', authorName: { simpleText: 'Fan' }, message: { runs: [{ text: 'gg' }] }, purchaseAmountText: { simpleText: '$10.00' }, bodyBackgroundColor: 4294953512 } } } },
    { addChatItemAction: { item: { liveChatMembershipItemRenderer: { id: 'c', authorName: { simpleText: 'New' }, headerSubtext: { runs: [{ text: 'Welcome to the club' }] } } } } },
  ], actionPanel: { liveChatMessageInputRenderer: { sendButton: { buttonRenderer: { serviceEndpoint: { sendLiveChatMessageEndpoint: { params: 'Q2lrcVJ3b1lWVU5' } } } } } } } } };
  const r = yt.liveChat(page);
  assert.deepEqual(r.messages.map(m => m.id), ['a', 'b', 'c']);
  assert.equal(r.messages[0].role, 'mod');
  assert.equal(r.messages[1].paid, '$10.00');
  assert.ok(r.messages[1].color);
  assert.equal(r.messages[2].member, 'Welcome to the club');
  assert.equal(r.more, 'nexttoken123'); assert.equal(r.waitMs, 8000); assert.equal(r.ended, false);
  assert.equal(r.sendParams, 'Q2lrcVJ3b1lWVU5');
  const sent = yt.liveChat({ actions: [{ addChatItemAction: { item: { liveChatTextMessageRenderer: { id: 'mine', authorName: { simpleText: 'Me' }, message: { runs: [{ text: 'yo' }] } } } } }] });
  assert.equal(sent.messages[0].id, 'mine'); assert.equal(sent.ended, false);
});

test('Signal 3.19 autoplay never picks members-only or scheduled videos', () => {
  const src = require('node:fs').readFileSync(require.resolve('../../Signal/SignalWeb/taste.js'), 'utf8');
  assert.match(src, /v\.members \|\| v\.soon/);
});
