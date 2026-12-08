const test = require('node:test');
const assert = require('node:assert');
const { openDb } = require('../main/db');

test('stats: sessions, streaks, repeats, devices, habits and the calendar', () => {
  const db = openDb(':memory:');
  const day = 864e5, now = new Date(2026, 10, 21, 20, 0).getTime();   // a Saturday evening
  const a = { id: 'a', title: 'A', artists: [{ name: 'X', id: 'x' }], duration: 200 };
  const b = { id: 'b', title: 'B', artists: [{ name: 'Y', id: 'y' }], duration: 100 };
  // today: a, a, b in one session (one on the phone), then a skip of b
  db.setListened(db.addHistory(a, 500, now - 3 * 3600e3), 200000);
  db.setListened(db.addHistory(a, 500, now - 3 * 3600e3 + 210000, 'iphone'), 100000);
  db.setListened(db.addHistory(b, 500, now - 3 * 3600e3 + 320000), 100000);
  db.setListened(db.addHistory(b, 500, now - 3600e3), 5000);
  // yesterday and the day before: a streak of 3; long ago: song a again
  db.addHistory(a, 500, now - day); db.addHistory(a, 500, now - 2 * day);
  db.addHistory(b, 500, now - 120 * day); db.addHistory(b, 500, now - 121 * day); db.addHistory(b, 500, now - 122 * day);

  const st = db.stats(7, now);
  assert.strictEqual(st.plays, 6);
  assert.strictEqual(st.streak, 3);
  assert.strictEqual(st.longestStreak, 3);
  assert.deepStrictEqual(st.devices, { pc: 5, iphone: 1 });
  assert.strictEqual(st.skips, 1);
  assert.strictEqual(st.sessions.count, 4);
  assert.strictEqual(st.sessions.longest.plays, 3);
  assert.strictEqual(st.repeats[0].song.id, 'a');
  assert.strictEqual(st.repeats[0].plays, 2);
  assert.strictEqual(st.byWeekday[5], 4, 'four plays on Saturday');
  assert.strictEqual(st.habits.weekend, 67);
  assert.strictEqual(st.newArtistCount, 1, 'X is new this week; Y was first played months ago');
  assert.strictEqual(st.forgotten.length, 0, 'nothing old enough and unplayed for 60 days');
  const [y, m, d] = st.calendar[0].day.split('-').map(Number);
  assert.strictEqual(new Date(y, m - 1, d).getDay(), 1, 'the calendar starts on a Monday');
  assert.strictEqual(st.calendar[st.calendar.length - 1].plays, 4);
  assert.ok(st.completion > 0 && st.completion <= 1);

  const all = db.stats(null, now);
  assert.strictEqual(all.plays, 9);
  assert.strictEqual(all.firstEver.title, 'B');
});
