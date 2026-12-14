/**
 * Checks the built site before it is deployed. Fails (exit code 1) on problems that would hurt
 * visitors or search engines:
 *  - every page has a <title>, a meta description, one canonical URL, an <h1> and valid JSON-LD
 *  - heading ids on a page are unique
 *  - internal links and asset references point to files that exist
 *  - every sitemap URL has a page, and feed.xml has complete items
 *
 * Usage: node scripts/check-build.mjs <outDir>      (defaults to dist/cv-2-2)
 */
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, resolve, relative } from 'node:path';
import { ROOT } from './lib/ts-import.mjs';

const OUT_DIR = resolve(ROOT, process.argv[2] || 'dist/cv-2-2');
const SITE = 'https://www.bhaktipokhrel.com';

const errors = [];
const fail = (file, msg) => errors.push(`${file}: ${msg}`);

/** The file GitHub Pages serves for a site path such as /about or /blog/x. */
function fileForPath(path) {
  const clean = decodeURIComponent(path.split(/[?#]/)[0]).replace(/\/+$/, '');
  const candidates = clean === ''
    ? ['index.html']
    : [clean.slice(1), `${clean.slice(1)}.html`, `${clean.slice(1)}/index.html`];
  return candidates.map((c) => join(OUT_DIR, c)).find((f) => existsSync(f) && statSync(f).isFile());
}

function htmlFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return htmlFiles(p);
    return e.name.endsWith('.html') ? [p] : [];
  });
}

function checkPage(file) {
  const name = relative(OUT_DIR, file);
  const html = readFileSync(file, 'utf8');
  const isNotFound = name === '404.html';

  const title = /<title>([^<]*)<\/title>/.exec(html)?.[1]?.trim();
  if (!title) fail(name, 'missing <title>');

  const description = /<meta name="description" content="([^"]*)"/.exec(html)?.[1]?.trim();
  if (!description) fail(name, 'missing meta description');

  if (!isNotFound) {
    const canonicals = html.match(/<link rel="canonical"[^>]*>/g) || [];
    if (canonicals.length !== 1) fail(name, `expected 1 canonical link, found ${canonicals.length}`);
    else if (!canonicals[0].includes(`href="${SITE}`)) fail(name, `canonical is not on ${SITE}: ${canonicals[0]}`);

    // Pre-rendered pages must carry their content for search engines
    if (!/<app-root><div data-prerendered/.test(html)) fail(name, 'no pre-rendered content in <app-root>');
    else if (!/<h1[\s>]/.test(html)) fail(name, 'missing <h1>');
  }

  for (const [, json] of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    try {
      JSON.parse(json);
    } catch (e) {
      fail(name, `invalid JSON-LD: ${e.message}`);
    }
  }

  const ids = [...html.matchAll(/<h[1-6][^>]*\sid="([^"]+)"/g)].map((m) => m[1]);
  const dupes = ids.filter((id, i) => ids.indexOf(id) !== i);
  if (dupes.length) fail(name, `duplicate heading ids: ${[...new Set(dupes)].join(', ')}`);

  // Internal links (href) and local assets (src/href), absolute or site-relative
  const refs = new Set([...html.matchAll(/\s(?:href|src)="([^"]+)"/g)].map((m) => m[1]));
  for (let ref of refs) {
    if (ref.startsWith(SITE)) ref = ref.slice(SITE.length) || '/';
    if (/^(?:[a-z]+:|\/\/|#|data:|\{\{)/i.test(ref) || ref === '/' && fileForPath('/')) continue;
    const path = ref.startsWith('/') ? ref : `/${ref}`;
    if (!fileForPath(path)) fail(name, `broken link or asset: ${ref}`);
  }
}

function checkSitemap() {
  const file = join(OUT_DIR, 'sitemap.xml');
  if (!existsSync(file)) return fail('sitemap.xml', 'missing');
  const locs = [...readFileSync(file, 'utf8').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  if (!locs.length) fail('sitemap.xml', 'no URLs');
  for (const loc of locs) {
    if (!loc.startsWith(SITE)) fail('sitemap.xml', `URL not on ${SITE}: ${loc}`);
    else if (!fileForPath(loc.slice(SITE.length) || '/')) fail('sitemap.xml', `no page for ${loc}`);
  }
}

function checkFeed() {
  const file = join(OUT_DIR, 'feed.xml');
  if (!existsSync(file)) return fail('feed.xml', 'missing');
  const xml = readFileSync(file, 'utf8');
  if (!xml.startsWith('<?xml') || !/<rss version="2.0"/.test(xml) || !xml.trimEnd().endsWith('</rss>')) {
    fail('feed.xml', 'not an RSS 2.0 document');
  }
  // Text must not contain raw "&" or "<" (would break XML parsers)
  for (const [, text] of xml.matchAll(/>([^<]*)</g)) {
    if (/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-f]+);)/i.test(text)) fail('feed.xml', `unescaped "&" in: ${text.slice(0, 80)}`);
  }
  const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map((m) => m[1]);
  items.forEach((item, i) => {
    for (const tag of ['title', 'link', 'guid', 'description']) {
      if (!new RegExp(`<${tag}[^>]*>[^<]+</${tag}>`).test(item)) fail('feed.xml', `item ${i + 1} has no <${tag}>`);
    }
    const link = /<link>([^<]+)<\/link>/.exec(item)?.[1];
    if (link && !fileForPath(link.replace(SITE, ''))) fail('feed.xml', `item ${i + 1} links to a missing page: ${link}`);
  });
}

if (!existsSync(join(OUT_DIR, 'index.html'))) {
  console.error(`[check-build] ${OUT_DIR}/index.html not found. Run the build first.`);
  process.exit(1);
}

const pages = htmlFiles(OUT_DIR);
pages.forEach(checkPage);
checkSitemap();
checkFeed();

if (errors.length) {
  console.error(`[check-build] ${errors.length} problem(s):\n  - ${errors.join('\n  - ')}`);
  process.exit(1);
}
console.log(`[check-build] OK: ${pages.length} pages, sitemap and feed checked in ${OUT_DIR}`);
