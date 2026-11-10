import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { Window } from 'happy-dom';
const source=readFileSync(new URL('../picker.js',import.meta.url),'utf8');
function setup(){
 const window=new Window({url:'https://example.com/essay'});
 window.document.write(`<title>Complete essay | Example</title><h1>Complete essay</h1><main><div id="body"><p>${'Opening argument. '.repeat(30)}</p><p>${'Final argument. '.repeat(30)}</p></div></main>`);
 const messages=[];
 runInNewContext(source,{document:window.document,window,location:window.location,innerWidth:1000,innerHeight:800,chrome:{runtime:{sendMessage:async message=>{messages.push(message);return {ok:true};}}}});
 return {window,messages};
}
test('manual picker expands a paragraph to the complete body and only captures it',async()=>{
 const {window,messages}=setup();const document=window.document;const paragraph=document.querySelector('p');
 paragraph.dispatchEvent(new window.Event('pointerover',{bubbles:true}));
 paragraph.click();
 const buttons=[...document.querySelectorAll('#focus-quote-picker button')];
 buttons.find(b=>b.textContent.includes('扩大范围')).click();
 buttons.find(b=>b.textContent==='用这篇正文阅读').click();
 await new Promise(resolve=>setTimeout(resolve,0));
 assert.equal(messages.length,1);assert.equal(messages[0].type,'MANUAL_CAPTURE');
 assert.match(messages[0].article.html,/Opening argument/);assert.match(messages[0].article.html,/Final argument/);
 assert.equal(messages[0].article.title,'Complete essay');
 assert.equal(document.querySelector('#focus-quote-picker'),null);
 paragraph.click();assert.equal(messages.length,1,'picker listeners must be removed after capture');
});
test('cancel removes the picker without sending any article or publishing',()=>{
 const {window,messages}=setup();const document=window.document;
 [...document.querySelectorAll('#focus-quote-picker button')].find(b=>b.textContent==='取消').click();
 assert.equal(document.querySelector('#focus-quote-picker'),null);assert.equal(messages.length,0);
});
