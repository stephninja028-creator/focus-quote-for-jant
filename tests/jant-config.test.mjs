import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeJantOrigin } from '../jant-config.mjs';
test('only explicit public HTTPS root origins are accepted',()=>{
 assert.equal(normalizeJantOrigin('https://my-blog.jant.blog/'),'https://my-blog.jant.blog');
 for(const value of ['', 'http://blog.example.com', 'https://user:secret@example.com', 'https://example.com/path', 'https://example.com/?token=secret', 'https://localhost', 'https://127.0.0.1', 'https://[::1]', 'https://a.internal', 'https://a.local']) assert.throws(()=>normalizeJantOrigin(value));
});
