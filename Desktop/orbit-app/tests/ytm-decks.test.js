'use strict';
const test = require('node:test'), assert = require('node:assert'), Module = require('node:module');
const handlers = {}, load = Module._load;
const any = () => new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => 'x' : k === 'then' ? undefined : k === 'replace' ? () => 'x' : any()), apply: () => any(), construct: () => any(), set: () => true });
Module._load;
class View { constructor() { this.webContents = Object.assign(Object.create(new Proxy({}, { get: (_, k) => (typeof k === 'string' ? () => undefined : undefined) })), { session: new Proxy({}, { get: () => new Proxy(() => {}, { get: () => () => {} }) }) }); } }
Module._load = function (id, ...r) { return id === 'electron' ? { ipcMain: { on: (k, f) => { handlers[k] = f; }, handle() {}, removeListener() {} }, BrowserWindow: any(), WebContentsView: any(), session: any(), app: any(), shell: any() } : load.call(this, id, ...r); };
const { createYTM } = require('../desktop/ytm');

test('the two song pages can be set up, with and without the lyric listener', () => {
  assert.ok(createYTM({ partition: 'x', send() {} }));
  assert.ok(createYTM({ partition: 'x', send() {}, lyrics: { able: true, sound() {}, now() {} } }));
  const e = {}; handlers['ytm:wantsSound'](e); assert.equal(e.returnValue, true);
});
