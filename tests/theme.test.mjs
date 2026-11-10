import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';

const source = readFileSync(new URL('../theme.js', import.meta.url), 'utf8');

function setup({ stored = null, systemDark = false } = {}) {
  const values = new Map(stored ? [['focusQuoteTheme', stored]] : []);
  const listeners = {};
  const button = {
    addEventListener(name, callback) { listeners[`button:${name}`] = callback; },
    setAttribute(name, value) { this[name] = value; }
  };
  const document = {
    documentElement: { dataset: {} },
    querySelector() { return button; },
    addEventListener(name, callback) { listeners[`document:${name}`] = callback; }
  };
  const media = {
    matches: systemDark,
    addEventListener(name, callback) { listeners[`media:${name}`] = callback; }
  };
  const window = {
    matchMedia() { return media; },
    addEventListener(name, callback) { listeners[`window:${name}`] = callback; }
  };
  const localStorage = {
    getItem(key) { return values.get(key) ?? null; },
    setItem(key, value) { values.set(key, value); }
  };
  runInNewContext(source, { document, window, localStorage });
  listeners['document:DOMContentLoaded']();
  return { button, document, media, values, listeners };
}

test('follows system until the user switches, then remembers the choice', () => {
  const page = setup();
  assert.equal(page.document.documentElement.dataset.theme, 'light');
  assert.equal(page.button.textContent, '深色');
  page.media.matches = true;
  page.listeners['media:change']();
  assert.equal(page.document.documentElement.dataset.theme, 'dark');
  page.listeners['button:click']();
  assert.equal(page.document.documentElement.dataset.theme, 'light');
  assert.equal(page.values.get('focusQuoteTheme'), 'light');
  page.media.matches = false;
  page.listeners['media:change']();
  assert.equal(page.document.documentElement.dataset.theme, 'light');
  assert.equal(setup({ stored: 'light', systemDark: true }).document.documentElement.dataset.theme, 'light');
});

test('a saved dark choice is applied before page content loads', () => {
  const page = setup({ stored: 'dark' });
  assert.equal(page.document.documentElement.dataset.theme, 'dark');
  assert.equal(page.button.title, '切换到浅色模式');
  page.values.set('focusQuoteTheme', 'light');
  page.listeners['window:storage']({ key: 'focusQuoteTheme' });
  assert.equal(page.document.documentElement.dataset.theme, 'light');
});
