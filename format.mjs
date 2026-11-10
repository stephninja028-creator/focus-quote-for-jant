// Plain text: one Enter is a line break, and a blank line starts a new paragraph.
export function thoughtParagraphs(input) {
  const text = String(input ?? '').replace(/\r\n?/g, '\n').replace(/^\n+|\n+$/g, '');
  if (!text.trim()) return [];
  return text.split(/\n{2,}/).map((paragraph) => paragraph.split('\n'));
}

function escapeMarkdown(text) {
  return text.replace(/([\\`*_{}\[\]()#+\-.!>|~&<>])/g, '\\$1');
}

export function toJantMarkdown(input) {
  return thoughtParagraphs(input)
    .map((lines) => lines.map((line) => escapeMarkdown(line.replace(/[ \t]+$/g, ''))).join('  \n'))
    .join('\n\n');
}
