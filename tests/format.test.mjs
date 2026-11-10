import assert from 'node:assert/strict';
import { test } from 'node:test';
import { thoughtParagraphs, toJantMarkdown } from '../format.mjs';

test('single Enter becomes a hard line break; blank line becomes a paragraph', () => {
  const input = '第一句\n第二句\n\n第三句';
  assert.deepEqual(thoughtParagraphs(input), [['第一句', '第二句'], ['第三句']]);
  assert.equal(toJantMarkdown(input), '第一句  \n第二句\n\n第三句');
});

test('plain text punctuation is not interpreted as Markdown formatting', () => {
  assert.equal(toJantMarkdown('# 标题\n- 列表\n**重点**'), '\\# 标题  \n\\- 列表  \n\\*\\*重点\\*\\*');
});

test('Windows line endings and outer blank lines normalize without losing inner breaks', () => {
  assert.equal(toJantMarkdown('\r\n甲\r\n乙\r\n\r\n丙\r\n'), '甲  \n乙\n\n丙');
  assert.equal(toJantMarkdown(' \n  '), '');
});
