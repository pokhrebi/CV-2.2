import { test } from 'node:test';
import assert from 'node:assert/strict';
import { importTs } from '../scripts/lib/ts-import.mjs';

const { parseArticle, inlineHtml, plainText, slugify, escapeHtml } = await importTs('src/app/pages/blog/article-format.ts');

test('headings become h2/h3 blocks with ids', () => {
  const blocks = parseArticle('## Getting Started\n\n### Why **SignalR**?');
  assert.deepEqual(blocks, [
    { type: 'h2', text: 'Getting Started', id: 'getting-started' },
    { type: 'h3', text: 'Why SignalR?', id: 'why-signalr' }
  ]);
});

test('repeated headings get unique ids', () => {
  const ids = parseArticle('## Setup\n\n## Setup\n\n## Setup').map((b) => b.id);
  assert.deepEqual(ids, ['setup', 'setup-2', 'setup-3']);
});

test('a heading followed directly by text splits into heading + paragraph', () => {
  const blocks = parseArticle('## Intro\nFirst line\nsecond line');
  assert.equal(blocks.length, 2);
  assert.equal(blocks[0].type, 'h2');
  assert.deepEqual(blocks[1], { type: 'paragraph', text: 'First line\nsecond line', html: 'First line\nsecond line' });
});

test('bulleted and numbered lists', () => {
  const [ul, ol] = parseArticle('- one\n* two\n+ three\n\n1. first\n2) second');
  assert.deepEqual(ul, { type: 'list', ordered: false, items: ['one', 'two', 'three'] });
  assert.deepEqual(ol, { type: 'list', ordered: true, items: ['first', 'second'] });
});

test('a list directly after a paragraph starts a new block', () => {
  const blocks = parseArticle('Steps:\n- install\n- run');
  assert.deepEqual(blocks.map((b) => b.type), ['paragraph', 'list']);
});

test('multi-line quotes are joined', () => {
  const [quote] = parseArticle('> Make it work,\n> then make it **fast**.');
  assert.equal(quote.type, 'quote');
  assert.equal(quote.text, 'Make it work,\nthen make it fast.');
  assert.equal(quote.html, 'Make it work,\nthen make it <strong>fast</strong>.');
});

test('code fences keep their content verbatim, including blank lines and markdown', () => {
  const content = 'Before\n\n```ts\nconst a = 1;\n\n## not a heading\n- not a list\n```\n\nAfter';
  const blocks = parseArticle(content);
  assert.deepEqual(blocks.map((b) => b.type), ['paragraph', 'code', 'paragraph']);
  assert.deepEqual(blocks[1], { type: 'code', lang: 'ts', text: 'const a = 1;\n\n## not a heading\n- not a list' });
});

test('an unclosed code fence still produces a code block', () => {
  const blocks = parseArticle('```\nleft open');
  assert.deepEqual(blocks, [{ type: 'code', lang: '', text: 'left open' }]);
});

test('empty and missing content', () => {
  assert.deepEqual(parseArticle(''), []);
  assert.deepEqual(parseArticle(undefined), []);
  assert.deepEqual(parseArticle('\n\n  \n'), []);
});

test('inline formatting: bold, code and links', () => {
  assert.equal(
    inlineHtml('Use **signals** with `computed()` — see [the docs](https://angular.dev/guide/signals).'),
    'Use <strong>signals</strong> with <code>computed()</code> — see ' +
      '<a href="https://angular.dev/guide/signals" target="_blank" rel="noopener noreferrer">the docs</a>.'
  );
});

test('markdown inside inline code is not formatted', () => {
  assert.equal(inlineHtml('`**not bold**`'), '<code>**not bold**</code>');
});

test('HTML in article text is escaped (no injection)', () => {
  const html = inlineHtml('<script>alert(1)</script> & <img src=x onerror="x">');
  assert.ok(!html.includes('<script'), html);
  assert.ok(!html.includes('<img'), html);
  assert.equal(html, '&lt;script&gt;alert(1)&lt;/script&gt; &amp; &lt;img src=x onerror=&quot;x&quot;&gt;');
});

test('only http(s) links are turned into anchors', () => {
  assert.equal(inlineHtml('[click](javascript:alert(1))'), '[click](javascript:alert(1))');
  assert.equal(inlineHtml('[x](data:text/html,hi)'), '[x](data:text/html,hi)');
});

test('a quote character cannot break out of a link href', () => {
  const html = inlineHtml('[x](https://example.com/"onmouseover="alert(1))');
  assert.ok(!/href="[^"]*"onmouseover/.test(html), html);
});

test('list items and quotes are escaped too', () => {
  const [list, quote] = parseArticle('- <b>hi</b>\n\n> <i>q</i>');
  assert.equal(list.items[0], '&lt;b&gt;hi&lt;/b&gt;');
  assert.equal(quote.html, '&lt;i&gt;q&lt;/i&gt;');
});

test('plainText strips inline markers', () => {
  assert.equal(plainText('**Bold** and `code` and [link](https://a.b)'), 'Bold and code and link');
});

test('slugify', () => {
  assert.equal(slugify('C# & .NET 8: What’s New?'), 'c-and-net-8-whats-new');
  assert.equal(slugify('`useState` Hooks'), 'usestate-hooks');
  assert.equal(slugify('!!!'), 'section');
  assert.ok(slugify('a'.repeat(200)).length <= 80);
});

test('escapeHtml', () => {
  assert.equal(escapeHtml(`<a href="x">&</a>`), '&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;');
});
