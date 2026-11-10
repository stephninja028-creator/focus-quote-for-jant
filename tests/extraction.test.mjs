import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';

const source = readFileSync(new URL('../background.js', import.meta.url), 'utf8')
  .replace(/^import .*;\n/gm, '');
const chrome = { action: { onClicked: { addListener() {} } }, runtime: { onMessage: { addListener() {} } } };

function element({ text, paragraphs = 0, headings = 0, articles = 0, comments = 0, buttons = 0, links = 0, inComment = false }) {
  const paragraphItems = Array.from({ length: paragraphs }, () => ({ innerText: text.slice(0, Math.ceil(text.length / paragraphs)) }));
  return {
    innerText: text,
    textContent: text,
    innerHTML: `<p>${text}</p>`,
    className: '',
    querySelectorAll(selector) {
      if (selector === 'p,li,blockquote') return paragraphItems;
      if (selector === 'h2,h3') return Array(headings).fill({});
      if (selector === 'article') return Array(articles).fill({});
      if (selector === 'button') return Array(buttons).fill({});
      if (selector === 'a') return Array.from({ length: links }, () => ({ innerText: 'related link' }));
      if (selector.includes('comment') || selector.includes('reply')) return Array(comments).fill({});
      return [];
    },
    querySelector() { return null; },
    closest(selector) { return inComment && selector.includes('comment') ? { className: 'comment' } : null; },
    cloneNode() { return element({ text }); }
  };
}

function extract({ title, url, candidates, headings = [], readable = null }) {
  const document = {
    title,
    cloneNode() { return this; },
    createElement() { return element({ text: readable?.textContent || '' }); },
    querySelectorAll(selector) {
      if (selector === 'h1') return headings.map((innerText) => ({ innerText }));
      return candidates[selector] || [];
    },
    querySelector() { return null; }
  };
  const location = new URL(url);
  const Readability = readable ? class { parse() { return readable; } } : undefined;
  const context = { chrome, document, location, URL, console, Readability };
  runInNewContext(source, context);
  return context.extractArticle();
}

test('Circle long article wins over a multi-paragraph comment and navigation heading', () => {
  const realTitle = 'Agent的下一个突破，在文件系统';
  const body = element({ text: `TL;DR ${'整篇正文。'.repeat(900)} 写在最后。`, paragraphs: 42, headings: 9 });
  const longComment = element({ text: `彭八Pumbaa ${'这句我的我感觉最关键。'.repeat(44)}`, paragraphs: 4, inComment: true });
  const main = element({ text: `${body.innerText} ${longComment.innerText}`, paragraphs: 89, headings: 10, articles: 16, comments: 18, buttons: 26 });
  const result = extract({
    title: `${realTitle} | Superlinear Academy`,
    url: 'https://www.superlinear.academy/c/ai-resources/agent-file-system',
    headings: ['Back to Knowledge Bank', realTitle],
    candidates: { '.ProseMirror': [body], 'main article': [longComment], article: [longComment], main: [main] }
  });
  assert.equal(result.title, realTitle);
  assert.ok(result.html.startsWith('<p>TL;DR'));
  assert.ok(result.html.includes('写在最后。'));
  assert.ok(!result.html.includes('彭八Pumbaa'));
});

test('ordinary article body remains readable', () => {
  const body = element({ text: 'First paragraph. '.repeat(100), paragraphs: 9, headings: 2 });
  const result = extract({
    title: 'A long essay | Example', url: 'https://example.com/essay',
    headings: ['A long essay'], candidates: { article: [body] }
  });
  assert.equal(result.title, 'A long essay');
  assert.equal(result.textLength, body.textContent.trim().length);
});

test('short comment alone is rejected for manual selection', () => {
  const comment = element({ text: 'comment '.repeat(80), paragraphs: 3, inComment: true });
  const result = extract({
    title: 'An essay | Example', url: 'https://example.com/essay',
    headings: ['An essay'], candidates: { article: [comment] }
  });
  assert.equal(result, null);
});

test('established reader engine handles a page without known body selectors', () => {
  const body = 'A complete article. '.repeat(100);
  const result = extract({
    title: 'Unusual article | Example', url: 'https://example.com/unusual',
    headings: ['Unusual article'], candidates: {},
    readable: { title: 'Unusual article', content: `<p>${body}</p>`, textContent: body }
  });
  assert.equal(result.title, 'Unusual article');
  assert.ok(result.textLength > 1000);
});
