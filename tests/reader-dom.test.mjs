import { normalizeJantOrigin } from '../jant-config.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { Window } from 'happy-dom';
import { thoughtParagraphs } from '../format.mjs';

test('two selections retain independent reflections, previews and publish payloads', async () => {
 const window=new Window({url:'https://extension.test/reader.html?id=test'});
 window.document.write(readFileSync(new URL('../reader.html',import.meta.url),'utf8'));
 window.confirm=()=>{ throw new Error('Publishing must not open a second confirmation dialog'); };
 const sent=[];
 const article={title:'A full article',url:'https://example.com/essay',author:'An author',siteName:'Example',html:`<ul><li><p>${'First paragraph. '.repeat(30)}</p></li><li><p>${'Second paragraph. '.repeat(30)}</p></li></ul>`};
 const chrome={storage:{local:{get:async()=>({jantConnection:{origin:'https://sample.jant.blog',token:'jnt_test'}})},session:{get:async()=>({'article:test':article})}},runtime:{sendMessage:async message=>{sent.push(message);return {ok:true,result:{url:'https://sample.jant.blog/test'}};}}};
 const context={document:window.document,window,location:window.location,URLSearchParams,URL,DOMParser:window.DOMParser,Node:window.Node,innerWidth:1000,innerHeight:800,chrome,thoughtParagraphs,normalizeJantOrigin,console};
 runInNewContext(readFileSync(new URL('../reader.js',import.meta.url),'utf8').replace(/^import .*;\n/gm,''),context);
 await new Promise(resolve=>setTimeout(resolve,0));
 const paragraphs=[...window.document.querySelectorAll('#article>ul>li>p')];
 for(const [i,p] of paragraphs.entries()){
  const range=window.document.createRange();range.setStart(p.firstChild,0);range.setEnd(p.firstChild,16);
  window.getSelection().removeAllRanges();window.getSelection().addRange(range);
  p.dispatchEvent(new window.MouseEvent('mouseup',{bubbles:true}));
  assert.equal(window.document.querySelector('#quote-action').hidden,false);
  window.document.querySelector('#quote-action').click();
  const card=window.document.querySelectorAll('.quote-card')[i];
  assert.equal(p.nextElementSibling,card,'card must follow the selected paragraph inside its list item');
  window.document.querySelector('#quote-action').click();
  assert.equal(window.document.querySelectorAll('.quote-card').length,i+1,'repeated click must not duplicate a card');
  window.getSelection().addRange(range);
  p.dispatchEvent(new window.MouseEvent('mouseup',{bubbles:true}));
  window.document.querySelector('#quote-action').click();
  assert.equal(window.document.querySelectorAll('.quote-card').length,i+1,'same source range must reuse its card');
  const input=card.querySelector('textarea');input.value=`Thought ${i+1}\nSecond line`;
  input.dispatchEvent(new window.Event('input'));
  assert.match(card.querySelector('.preview-body').textContent,new RegExp(`Thought ${i+1}`));
 }
 const cards=[...window.document.querySelectorAll('.quote-card')];assert.equal(cards.length,2);
 cards[0].querySelector('button.primary').click();await new Promise(resolve=>setTimeout(resolve,0));
 assert.equal(sent.length,1);assert.match(sent[0].payload.thoughts,/Thought 1/);
 assert.equal(cards[0].querySelector('textarea').readOnly,true);
 assert.equal(cards[1].querySelector('textarea').readOnly,false);
 assert.match(cards[1].querySelector('textarea').value,/Thought 2/);
});
