import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';

const source = readFileSync(new URL('../background.js', import.meta.url), 'utf8')
  .replace(/^import .*;\n/gm, '');
const url = 'https://www.superlinear.academy/c/ai-resources/agent-file-system';

function setup() {
  const calls = { injected: [], activated: [], created: [], stored: [] };
  const chrome = {
    action: { onClicked: { addListener() {} } },
    runtime: { onMessage: { addListener() {} }, getURL: (path) => `chrome-extension://test/${path}` },
    storage: { session: {
      get: async () => ({ 'article:previous': { sourceTabId: 12, url } }),
      set: async (value) => calls.stored.push(value)
    } },
    tabs: {
      get: async () => ({ id: 12, url }),
      update: async (id, options) => calls.activated.push({ id, options }),
      create: async (options) => calls.created.push(options)
    },
    scripting: { executeScript: async (options) => calls.injected.push(options) }
  };
  const context = { chrome, URL, crypto, console };
  runInNewContext(source, context);
  return { context, calls };
}

test('reader can reopen a picker only in its original article tab', async () => {
  const { context, calls } = setup();
  await context.startPicker({ articleId: 'previous', tabId: 12 }, {});
  assert.equal(calls.injected[0].files[0], 'picker.js');
  assert.equal(calls.activated[0].id, 12);
  await assert.rejects(context.startPicker({ articleId: 'previous', tabId: 13 }, {}), /原网页关联已过期/);
});

test('manual capture opens a reader with the selected body and source URL', async () => {
  const { context, calls } = setup();
  await context.saveManualCapture({ article: {
    title: 'Agent的下一个突破，在文件系统',
    siteName: 'Superlinear Academy',
    html: `<div><p>${'正文。'.repeat(110)}</p></div>`,
    textLength: 330
  } }, { tab: { id: 12, url } });
  const stored = Object.values(calls.stored[0])[0];
  assert.equal(stored.title, 'Agent的下一个突破，在文件系统');
  assert.equal(stored.url, url);
  assert.equal(stored.sourceTabId, 12);
  assert.match(calls.created[0].url, /reader\.html\?id=/);
  await assert.rejects(context.saveManualCapture({ article: { html: '<p>short</p>', textLength: 5 } }, { tab: { id: 12, url } }), /太短/);
});
