import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { Window } from 'happy-dom';
const background = readFileSync(new URL('../background.js', import.meta.url), 'utf8').replace(/^import .*;\n/gm, '');
const library = readFileSync(new URL('../vendor/Readability.js', import.meta.url), 'utf8');
function extract(html, url) {
 const window = new Window({ url }); window.document.write(html);
 const context = { document:window.document,location:window.location,URL,console,chrome:{action:{onClicked:{addListener(){}}},runtime:{onMessage:{addListener(){}}}}};
 runInNewContext(library,context);runInNewContext(background,context);return context.extractArticle();
}
const paragraphs=Array.from({length:12},(_,i)=>`<p>第${i+1}段：${'这是一篇文章的完整段落，包含连续的论述和作者自己的观点。'.repeat(5)}</p>`).join('');
test('DOM: Circle body outranks comments and back navigation',()=>{
 const result=extract(`<!doctype html><title>文件系统与智能 | Academy</title><h1>Back to Knowledge Bank</h1><main><h1>文件系统与智能</h1><div class="ProseMirror"><p>TL;DR</p>${paragraphs}<p>文章结束。</p></div><section class="comments"><article><p>Pumbaa</p>${paragraphs}<button>Reply</button></article></section></main>`,'https://example.com/article');
 assert.equal(result.title,'文件系统与智能');assert.match(result.html,/TL;DR/);assert.match(result.html,/文章结束/);assert.doesNotMatch(result.html,/Pumbaa|Reply/);
});
test('DOM: Zhihu retains paragraphs, links and images',()=>{
 const result=extract(`<title>知乎测试文章</title><h1>知乎测试文章</h1><div class="Post-RichText">${paragraphs}<p><a href="https://example.com/reference">来源</a></p><img data-original="https://example.com/image.jpg"></div>`,'https://zhuanlan.zhihu.com/p/123');
 assert.match(result.html,/image.jpg/);assert.match(result.html,/reference/);assert.equal(result.siteName,'知乎专栏');
});
test('DOM: X parser retains headings, lists and ending',()=>{
 const result=extract(`<title>X</title><div data-testid="twitterArticleReadView"><h1 data-testid="twitter-article-title">A long X Article</h1><div data-testid="longformRichTextComponent"><div data-contents="true"><div><div data-block="true">${'Opening paragraph. '.repeat(30)}</div></div><h2 data-block="true">Second section</h2><ul><li>One</li><li>Two</li></ul><div data-block="true">The final paragraph.</div></div></div></div>`,'https://x.com/author/article/123');
 assert.equal(result.title,'A long X Article');assert.match(result.html,/<h2>Second section/);assert.match(result.html,/<li>Two/);assert.match(result.html,/final paragraph/);
});
test('DOM: actual bundled Readability handles unknown container',()=>{
 const result=extract(`<!doctype html><title>A complete essay</title><h1>A complete essay</h1><div id="unusual-body">${paragraphs}</div>`,'https://example.com/essay');
 assert.ok(result?.textLength>1000);assert.match(result.html,/第12段/);
});
