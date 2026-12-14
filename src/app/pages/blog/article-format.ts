/**
 * Turns article text (a small Markdown subset) into blocks. Used by the post page and, through
 * scripts/generate-route-pages.mjs, by the pre-rendered HTML, so both always agree (e.g. heading ids
 * for the table of contents). Keep this file free of imports.
 *
 * Supported: "## " and "### " headings, "- " / "1. " lists, "> " quotes, ``` code fences,
 * and inline **bold**, `code` and [links](https://...). All text is HTML-escaped first.
 */

export type ArticleBlock =
  | { type: 'h2' | 'h3'; text: string; id: string }
  | { type: 'paragraph' | 'quote'; text: string; html: string }
  | { type: 'list'; ordered: boolean; items: string[] }
  | { type: 'code'; text: string; lang: string };

const LIST_ITEM = /^\s*(?:[-*+]|\d+[.)])\s+/;
const ORDERED_ITEM = /^\s*\d+[.)]\s+/;
const HEADING = /^(#{2,3})\s+(.*)$/;

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** URL-safe id for a heading. */
export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[`*_~]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/[\s-]+/g, '-')
    .slice(0, 80) || 'section';
}

/** Text without inline Markdown markers (for headings, TOC and descriptions). */
export function plainText(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .trim();
}

/** Escaped HTML with <strong>, <code> and safe external links. */
export function inlineHtml(text: string): string {
  const codes: string[] = [];
  let html = escapeHtml(text.trim()).replace(/`([^`]+)`/g, (_m, code: string) => {
    codes.push(code);
    return `\u0000${codes.length - 1}\u0000`;
  });
  html = html
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  return html.replace(/\u0000(\d+)\u0000/g, (_m, i: string) => `<code>${codes[+i]}</code>`);
}

const isSpecial = (line: string) => HEADING.test(line.trim()) || LIST_ITEM.test(line) || line.trim().startsWith('>');

function blockSegments(lines: string[]): ArticleBlock[] {
  const out: ArticleBlock[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const heading = HEADING.exec(line.trim());
    if (heading) {
      out.push({ type: heading[1].length === 2 ? 'h2' : 'h3', text: plainText(heading[2]), id: '' });
      i++;
    } else if (LIST_ITEM.test(line)) {
      const ordered = ORDERED_ITEM.test(line);
      const items: string[] = [];
      while (i < lines.length && LIST_ITEM.test(lines[i])) {
        items.push(inlineHtml(lines[i].replace(LIST_ITEM, '')));
        i++;
      }
      out.push({ type: 'list', ordered, items });
    } else if (line.trim().startsWith('>')) {
      const quote: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quote.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      const text = quote.join('\n');
      out.push({ type: 'quote', text: plainText(text), html: inlineHtml(text) });
    } else {
      const para: string[] = [];
      while (i < lines.length && (para.length === 0 || !isSpecial(lines[i]))) {
        para.push(lines[i]);
        i++;
      }
      const text = para.join('\n').trim();
      if (text) out.push({ type: 'paragraph', text: plainText(text), html: inlineHtml(text) });
    }
  }
  return out;
}

export function parseArticle(content: string): ArticleBlock[] {
  const blocks: ArticleBlock[] = [];
  let block: string[] = [];
  let code: string[] | null = null;
  let lang = '';
  const flush = () => {
    if (block.length) blocks.push(...blockSegments(block));
    block = [];
  };

  for (const line of (content || '').split('\n')) {
    if (line.trim().startsWith('```')) {
      if (code === null) {
        flush();
        code = [];
        lang = line.trim().replace(/^```/, '').trim();
      } else {
        blocks.push({ type: 'code', text: code.join('\n'), lang });
        code = null;
      }
      continue;
    }
    if (code !== null) code.push(line);
    else if (line.trim() === '') flush();
    else block.push(line);
  }
  if (code !== null) blocks.push({ type: 'code', text: code.join('\n'), lang });
  flush();

  // Unique heading ids
  const used = new Set<string>();
  for (const b of blocks) {
    if (b.type === 'h2' || b.type === 'h3') {
      const base = slugify(b.text);
      let id = base;
      for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
      used.add(id);
      b.id = id;
    }
  }
  return blocks;
}
