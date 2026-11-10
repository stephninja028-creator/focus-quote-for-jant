import { normalizeJantOrigin } from '../jant-config.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { toJantMarkdown } from '../format.mjs';

const source = readFileSync(new URL('../background.js', import.meta.url), 'utf8')
  .replace(/^import .*;\n/gm, '');
const article = {
  destinationOrigin: 'https://sample.jant.blog',
  quoteText: '算力，并不是产生智能的本质原因所在。',
  thoughts: '这句让我重新区分条件与原因。\n算力是条件。\n\n原因还要继续追问。',
  author: 'scott.cgi',
  sourceUrl: 'https://zhuanlan.zhihu.com/p/269284598'
};

function setup(fetch, { connection = { origin: 'https://sample.jant.blog', token: 'jnt_test' }, permitted = true } = {}) {
  const chrome = { permissions: { contains: async () => permitted },
    action: { onClicked: { addListener() {} } },
    runtime: { onMessage: { addListener() {} } },
    storage: { local: { get: async () => ({ jantConnection: connection }) } }
  };
  const context = { chrome, fetch, URL, crypto, console, toJantMarkdown, normalizeJantOrigin };
  runInNewContext(source, context);
  return context.publishQuote;
}

let requests = [];
const publish = setup(async (url, options) => {
  requests.push({ url, options });
  if (options.method === 'POST') return { ok: true, json: async () => ({ id: 'pst_123', slug: 'my-quote' }) };
  return { ok: true, json: async () => ({ id: 'pst_123', status: 'published', slug: 'my-quote' }) };
});
const result = await publish(article);
assert.equal(result.url, 'https://sample.jant.blog/my-quote');
assert.equal(requests.length, 2);
assert.equal(requests[0].url, 'https://sample.jant.blog/api/posts');
assert.deepEqual(JSON.parse(requests[0].options.body), {
  format: 'quote', quoteText: article.quoteText,
  bodyMarkdown: '这句让我重新区分条件与原因。  \n算力是条件。\n\n原因还要继续追问。',
  sourceName: 'scott.cgi', sourceUrl: article.sourceUrl,
  status: 'published', visibility: 'public'
});
assert.equal(requests[1].url, 'https://sample.jant.blog/api/posts/pst_123');

requests = [];
await assert.rejects(publish({ ...article, thoughts: '' }), /请先写下感悟/);
await assert.rejects(publish({ ...article, sourceUrl: 'file:///tmp/private.html' }), /公开网页/);
await assert.rejects(publish({ ...article, sourceUrl: 'http://localhost:3000/article' }), /公开网页/);
await assert.rejects(publish({ ...article, sourceUrl: 'http://192.168.1.2/article' }), /公开网页/);
await assert.rejects(publish({ ...article, sourceUrl: 'https://user:secret@example.com/article' }), /公开网页/);
assert.equal(requests.length, 0, 'invalid content must never be sent');

const xArticle = { ...article, author: 'Addy Osmani', sourceUrl: 'https://x.com/addyosmani/status/2117512471930167377' };
const xResult = await publish(xArticle);
assert.equal(xResult.url, 'https://sample.jant.blog/my-quote');
assert.equal(JSON.parse(requests[0].options.body).sourceUrl, xArticle.sourceUrl);

requests = [];
const blogUrl = 'https://addyosmani.com/blog/cognitive-surrender/';
await publish({ ...article, sourceUrl: blogUrl });
assert.equal(JSON.parse(requests[0].options.body).sourceUrl, blogUrl);

const ambiguous = setup(async () => { throw new Error('network'); });
await assert.rejects(ambiguous(article), /状态不明/);
const unverified = setup(async (_url, options) => options.method === 'POST'
  ? { ok: true, json: async () => ({ id: 'pst_123', slug: 'my-quote' }) }
  : { ok: false, json: async () => ({ error: 'unavailable' }) });
await assert.rejects(unverified(article), /可能已发布/);

console.log('background publish checks passed');

let unsafeRequests = 0;
const neverFetch = async () => { unsafeRequests++; throw new Error('must not reach network'); };
await assert.rejects(setup(neverFetch, { connection: null })(article), /请先设置/);
await assert.rejects(setup(neverFetch, { permitted: false })(article), /重新允许/);
await assert.rejects(setup(neverFetch)({ ...article, destinationOrigin: 'https://other.jant.blog' }), /发布目标已改变/);
assert.equal(unsafeRequests, 0);
