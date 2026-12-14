#!/usr/bin/env node
/**
 * Post-build step for GitHub Pages hosting (static pre-rendering for search engines).
 *
 * GitHub Pages only knows about files on disk. Without this step every Angular route other than "/"
 * (e.g. /blog, /privacy, /blog/<post>) is served through 404.html with an HTTP 404 status, so Google
 * (Search and the AdSense review crawler) treats those pages as missing.
 *
 * For every route this writes <outDir>/<route>.html that returns HTTP 200 and contains:
 *  - its own <title>, description, canonical URL and Open Graph / Twitter tags;
 *  - schema.org JSON-LD (BlogPosting, Blog, AboutPage, BreadcrumbList …);
 *  - a static HTML copy of the page's main content inside <app-root>, so crawlers that don't run
 *    JavaScript (Bing, AI search engines, link previews) can read it. Angular replaces it on startup
 *    with the same content, so visitors and Google see the same thing.
 * It also rewrites sitemap.xml with real last-modified dates.
 *
 * Public blog posts stored in Firestore are included when the Firestore REST API is reachable.
 *
 * Usage: node scripts/generate-route-pages.mjs <outDir>      (defaults to docs)
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync, readdirSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';
import ts from 'typescript';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = resolve(ROOT, process.argv[2] || 'docs');
const SITE = 'https://www.bhaktipokhrel.com';
const PERSON_ID = `${SITE}/#person`;
const MIN_WORDS = 150;

const FIRESTORE = {
  projectId: 'project-6c6397b8-aa35-4167-ba7',
  databaseId: 'ai-studio-cv22-90648d4e-c5d9-451b-814f-b86c5beaa0e9',
  apiKey: 'AIzaSyCaGmUhMpbIGvVHhihe8BlS1NXzDzHcjPc'
};
// The API key only accepts requests that come from the site (Google Cloud key restriction)
const FIRESTORE_HEADERS = { 'Content-Type': 'application/json', Referer: `${SITE}/` };

// Keep titles/descriptions in sync with the seo.update(...) calls in each page component.
// `template`: an Angular template with static text that is copied into the page as plain HTML.
const STATIC_ROUTES = [
  { path: '/about', name: 'About', changefreq: 'monthly', priority: '0.8', type: 'AboutPage',
    template: 'src/app/pages/about/about.component.html',
    title: 'About Bhakti Pokhrel — Software Engineer in Cincinnati, Ohio',
    description: 'Bhakti Pokhrel is a Software Engineer II at MedPace in Cincinnati, Ohio, building full-stack web applications with Angular, C#/.NET, Azure and SQL Server. Background, certifications (AZ-900, DP-900) and skills.' },
  { path: '/projects', name: 'Projects', changefreq: 'monthly', priority: '0.9', type: 'CollectionPage',
    title: 'Software Projects — Bhakti Pokhrel | Full-Stack SaaS & iOS',
    description: 'Software projects by Bhakti Pokhrel: TrackCM, a multi-tenant SaaS campaign and conversion platform (Angular, .NET 8, Azure), and GoldTracker, a native SwiftUI iOS app.',
    summary: [
      ['TrackCM', 'Multi-tenant SaaS landing page platform with a page builder, lead capture and real-time analytics, built with Angular, .NET 8 and Azure.'],
      ['GoldTracker', 'A SwiftUI iOS app that tracks live gold and silver spot prices with a minimal, card-based interface.']
    ] },
  { path: '/blog', name: 'Blog', changefreq: 'weekly', priority: '0.9', type: 'Blog',
    title: 'Software Engineering Blog — .NET, Angular, Azure & SQL Server | Bhakti Pokhrel',
    description: 'Practical software engineering articles by Bhakti Pokhrel: .NET and C# architecture, Angular, Azure cloud, SQL Server performance, SaaS systems and AI in software development.' },
  { path: '/resume', name: 'Resume', changefreq: 'monthly', priority: '0.8', type: 'ProfilePage',
    template: 'src/app/pages/resume/resume.component.html',
    title: 'Bhakti Pokhrel — Software Engineer Resume | Angular, .NET, Azure | Cincinnati, OH',
    description: 'Resume of Bhakti Pokhrel, Software Engineer II in Cincinnati, Ohio: 4+ years building enterprise web applications with Angular, TypeScript, C#, .NET, Azure and SQL Server. Open to software engineering roles.' },
  { path: '/contact', name: 'Contact', changefreq: 'yearly', priority: '0.6', type: 'ContactPage',
    title: 'Contact Bhakti Pokhrel — Software Engineer',
    description: 'Contact software engineer Bhakti Pokhrel about full-stack engineering roles, collaborations or questions about an article.' },
  { path: '/privacy', name: 'Privacy Policy', changefreq: 'yearly', priority: '0.3', type: 'WebPage',
    title: 'Privacy Policy & Accessibility Statement — Bhakti Pokhrel',
    description: "How bhaktipokhrel.com collects, uses and protects personal information, how Google AdSense cookies work, your ad choices and privacy rights (GDPR, CCPA/CPRA), and the site's WCAG 2.2 AA accessibility statement." }
];

const HOME = { path: '/', name: 'Home', template: 'src/app/pages/home/home.component.html' };

// ---------------------------------------------------------------- helpers
const escapeHtml = (s = '') => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const wordCount = (s = '') => s.trim().split(/\s+/).filter(Boolean).length;
const isoDate = (s) => (s && !isNaN(Date.parse(s)) ? new Date(s).toISOString() : '');
const humanDate = (s) => new Date(s).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });

/** Compile one dependency-free TypeScript file from src/ and import it. */
async function importTs(relPath) {
  const src = readFileSync(join(ROOT, relPath), 'utf8');
  const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
  const file = join(tmpdir(), `${relPath.replace(/[^a-z0-9]+/gi, '-')}-${process.pid}.mjs`);
  writeFileSync(file, js);
  try {
    return await import(pathToFileURL(file).href);
  } finally {
    rmSync(file, { force: true });
  }
}

/** Built-in posts from src/app/core/models/baseline-posts.ts. */
async function readBaselinePosts() {
  return (await importTs('src/app/core/models/baseline-posts.ts')).BASELINE_POSTS || [];
}

/** The app's article converter (src/app/pages/blog/article-format.ts), so pre-rendered posts match the app. */
const { parseArticle } = await importTs('src/app/pages/blog/article-format.ts');

/** Convert a Firestore REST value into plain JS. */
function fromFirestore(v) {
  if (!v) return undefined;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('timestampValue' in v) return v.timestampValue;
  if ('nullValue' in v) return null;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(fromFirestore);
  if ('mapValue' in v) return Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, fromFirestore(x)]));
  return undefined;
}

/** Public posts saved in Firestore (best effort: the build still succeeds offline). */
async function readFirestorePosts() {
  const { projectId, databaseId, apiKey } = FIRESTORE;
  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${databaseId}/documents:runQuery?key=${apiKey}`;
  const body = {
    structuredQuery: {
      from: [{ collectionId: 'posts' }],
      where: { fieldFilter: { field: { fieldPath: 'status' }, op: 'EQUAL', value: { stringValue: 'public' } } }
    }
  };
  try {
    const res = await fetch(url, { method: 'POST', headers: FIRESTORE_HEADERS, body: JSON.stringify(body), signal: AbortSignal.timeout(10000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const rows = await res.json();
    return rows
      .filter((r) => r.document)
      .map((r) => ({ ...fromFirestore({ mapValue: { fields: r.document.fields || {} } }), id: r.document.name.split('/').pop() }));
  } catch (err) {
    console.warn(`[route-pages] Firestore posts skipped (${err.message}); only built-in posts get pages.`);
    return null;
  }
}

/** Ids of built-in posts an admin deleted or replaced (see FirebaseService.hideBaselineItem). */
async function readHiddenBaselineIds() {
  const { projectId, databaseId, apiKey } = FIRESTORE;
  // A query (runQuery), not the REST list endpoint: Firestore rules refuse REST ListDocuments here.
  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${databaseId}/documents:runQuery?key=${apiKey}`;
  const body = { structuredQuery: { from: [{ collectionId: 'hiddenBaseline' }], limit: 1000 } };
  try {
    const res = await fetch(url, { method: 'POST', headers: FIRESTORE_HEADERS, body: JSON.stringify(body), signal: AbortSignal.timeout(10000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const rows = await res.json();
    return new Set(rows.filter((r) => r.document).map((r) => r.document.name.split('/').pop()));
  } catch (err) {
    console.warn(`[route-pages] Could not read hiddenBaseline (${err.message}); deleted built-in posts may stay in the sitemap.`);
    return new Set();
  }
}

/** Related posts by shared title/description keywords. Mirrors src/app/pages/blog/blog-utils.ts. */
const STOP_WORDS = new Set(('a an and are as at be but by can for from has have how i in into is it its of on or our that the their this to ' +
  'was we what when which who why will with you your not more most than then they them these those use using').split(' '));
const keywords = (p) => new Set(`${p.title} ${p.title} ${p.description || ''}`.toLowerCase().split(/[^a-z0-9#+.]+/)
  .filter((w) => w.length > 2 && !STOP_WORDS.has(w)));
function relatedPosts(current, all, limit = 3) {
  const mine = keywords(current);
  return all.filter((p) => p.id !== current.id)
    .map((p) => { let score = 0; keywords(p).forEach((w) => { if (mine.has(w)) score++; }); return { p, score }; })
    .sort((a, b) => b.score - a.score || Date.parse(b.p.createdAt || 0) - Date.parse(a.p.createdAt || 0))
    .slice(0, limit).map((x) => x.p);
}

/** Article text -> HTML with the app's own parser, so it matches the post page (minus ads). */
function articleHtml(content = '') {
  return parseArticle(content).map((b) => {
    switch (b.type) {
      case 'h2':
      case 'h3':
        return `<${b.type} id="${b.id}">${escapeHtml(b.text)}</${b.type}>`;
      case 'list': {
        const tag = b.ordered ? 'ol' : 'ul';
        return `<${tag}>${b.items.map((i) => `<li>${i}</li>`).join('')}</${tag}>`;
      }
      case 'code':
        return `<pre><code>${escapeHtml(b.text)}</code></pre>`;
      case 'quote':
        return `<blockquote><p>${b.html}</p></blockquote>`;
      default:
        return `<p>${b.html}</p>`;
    }
  }).join('\n');
}

/** Static text of an Angular template, reduced to plain semantic HTML. */
function templateHtml(relPath) {
  let h = readFileSync(join(ROOT, relPath), 'utf8');
  h = h.replace(/<!--[\s\S]*?-->/g, '');
  h = h.replace(/<(app-[\w-]+)[\s\S]*?<\/\1>/g, '');            // child components
  h = h.replace(/<button\b[\s\S]*?<\/button>/g, '');             // interactive-only controls
  h = h.replace(/<svg\b[\s\S]*?<\/svg>/g, '');
  h = h.replace(/^\s*(@if|@for|@else|\} @else)\b.*\{\s*$/gm, ''); // control-flow openers…
  h = h.replace(/^\s*\}\s*$/gm, '');                              // …and closers
  h = h.replace(/\{\{[\s\S]*?\}\}/g, '');
  h = h.replace(/\srouterLink="([^"]*)"/g, ' href="$1"');
  // keep only meaningful attributes
  h = h.replace(/<([a-zA-Z][\w-]*)(\s[^<>]*?)?(\/?)>/g, (_, tag, attrs = '', selfClose) => {
    const keep = [];
    for (const m of attrs.matchAll(/\s(href|src|alt|datetime)="([^"]*)"/g)) keep.push(`${m[1]}="${m[2]}"`);
    return `<${tag}${keep.length ? ' ' + keep.join(' ') : ''}${selfClose}>`;
  });
  h = h.replace(/<(div|span|section|ul|li|p|a)>\s*<\/\1>/g, '');
  h = h.replace(/<\/?(div|span|section)>/g, '');                  // layout wrappers add nothing for crawlers
  return h.replace(/\n\s*\n+/g, '\n').trim();
}

const siteNav = () => `<nav aria-label="Main"><a href="/">Bhakti Pokhrel</a> · <a href="/about">About</a> · <a href="/projects">Projects</a> · <a href="/blog">Blog</a> · <a href="/resume">Resume</a> · <a href="/contact">Contact</a></nav>`;

function staticShell(inner) {
  return `<app-root><div data-prerendered>\n${siteNav()}\n<main>\n${inner}\n</main>\n<footer><p>© ${new Date().getFullYear()} Bhakti Pokhrel · <a href="/privacy">Privacy Policy</a></p></footer>\n</div></app-root>`;
}

function setMeta(html, attr, key, value) {
  const re = new RegExp(`(<meta\\s+${attr}="${escapeRegex(key)}"\\s+content=")[^"]*(")`);
  return html.replace(re, `$1${escapeHtml(value)}$2`);
}

function breadcrumb(items) {
  return {
    '@type': 'BreadcrumbList',
    itemListElement: items.map((it, i) => ({ '@type': 'ListItem', position: i + 1, name: it.name, item: SITE + it.path }))
  };
}

function renderPage(template, { path, title, description, imageUrl, ogType, extraMeta = [], jsonLd, body }) {
  const url = SITE + (path === '/' ? '/' : path);
  let html = template;
  if (title) {
    html = html.replace(/<title>[^<]*<\/title>/, `<title>${escapeHtml(title)}</title>`);
    html = html.replace(/(<link rel="canonical" href=")[^"]*(")/, `$1${url}$2`);
    for (const [attr, key, value] of [
      ['name', 'title', title],
      ['name', 'description', description],
      ['property', 'og:title', title],
      ['property', 'og:description', description],
      ['property', 'og:url', url],
      ['name', 'twitter:title', title],
      ['name', 'twitter:description', description]
    ]) {
      html = setMeta(html, attr, key, value);
    }
  }
  if (ogType) html = setMeta(html, 'property', 'og:type', ogType);
  if (imageUrl) {
    html = setMeta(html, 'property', 'og:image', imageUrl);
    html = setMeta(html, 'property', 'og:image:secure_url', imageUrl);
    html = setMeta(html, 'name', 'twitter:image', imageUrl);
    // Post images come from elsewhere: don't claim the default image's size or type
    html = html.replace(/\s*<meta property="og:image:(width|height|type)"[^>]*>/g, '');
  }
  const head = [
    ...extraMeta.map(([p, c]) => `<meta property="${p}" content="${escapeHtml(c)}" />`),
    jsonLd ? `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@graph': jsonLd }).replace(/</g, '\\u003c')}</script>` : ''
  ].filter(Boolean).join('\n  ');
  if (head) html = html.replace('</head>', `  ${head}\n</head>`);
  if (body) html = html.replace(/<app-root><\/app-root>/, staticShell(body));
  return html;
}

// ---------------------------------------------------------------- main
async function main() {
  const indexPath = join(OUT_DIR, 'index.html');
  if (!existsSync(indexPath)) {
    console.error(`[route-pages] ${indexPath} not found. Build the app first.`);
    process.exit(1);
  }
  // Re-running on an already processed folder must start from the clean app shell
  let template = readFileSync(indexPath, 'utf8')
    .replace(/<app-root>[\s\S]*?<\/app-root>/, '<app-root></app-root>')
    .replace(/\s*<script type="application\/ld\+json">\{"@context":"https:\/\/schema\.org","@graph":[\s\S]*?<\/script>(?=\s*<\/head>)/, '')
    .replace(/\s*<link rel="preload" as="font"[^>]*>/g, '');

  // Preload the two self-hosted fonts every page uses (Latin subsets), so text renders in them sooner
  const mediaDir = join(OUT_DIR, 'media');
  const fonts = existsSync(mediaDir)
    ? readdirSync(mediaDir).filter((n) => /^(inter-latin-wght-normal|fraunces-latin-opsz-normal)-.*\.woff2$/.test(n))
    : [];
  if (fonts.length) {
    const links = fonts.map((n) => `<link rel="preload" as="font" type="font/woff2" href="/media/${n}" crossorigin />`).join('\n  ');
    template = template.replace('</title>', `</title>\n  ${links}`);
  }

  const hidden = await readHiddenBaselineIds();
  const firestorePosts = await readFirestorePosts();
  const postsById = new Map();
  for (const p of await readBaselinePosts()) {
    if (p.status === 'public' && !hidden.has(p.id)) postsById.set(p.id, p);
  }
  for (const p of firestorePosts || []) postsById.set(p.id, p); // saved copies win over built-in ones

  const now = Date.now();
  const posts = [...postsById.values()]
    .filter((p) => p.status === 'public')
    // Scheduled posts stay hidden until their publish time
    .filter((p) => { const at = p.scheduledAt || p.scheduledDate; return !at || isNaN(Date.parse(at)) || Date.parse(at) <= now; })
    // Thin posts (tests, stubs) hurt search quality and AdSense review
    .filter((p) => wordCount(p.content) >= MIN_WORDS)
    .sort((a, b) => Date.parse(b.createdAt || 0) - Date.parse(a.createdAt || 0));

  const postRoutes = posts.map((p, i) => {
    const newer = posts[i - 1];
    const older = posts[i + 1];
    const related = relatedPosts(p, posts.filter((x) => x !== newer && x !== older));
    const path = `/blog/${p.id}`;
    const published = isoDate(p.createdAt);
    const modified = isoDate(p.updatedAt) || published;
    const description = p.description || p.content.replace(/\s+/g, ' ').slice(0, 160);
    const image = p.imageUrl && p.imageUrl.startsWith('http') ? p.imageUrl : `${SITE}/assets/og-card.png`;
    const isOwner = !p.authorName || p.authorName === 'Bhakti Pokhrel';
    const author = isOwner ? { '@id': PERSON_ID } : { '@type': 'Person', name: p.authorName };
    const sources = (p.sourceLinks || []).filter((s) => s && s.url);
    const body = [
      `<article>`,
      `<p><a href="/blog">Blog</a></p>`,
      `<h1>${escapeHtml(p.title)}</h1>`,
      description ? `<p>${escapeHtml(description)}</p>` : '',
      `<p>By ${isOwner ? '<a href="/about">Bhakti Pokhrel</a>' : escapeHtml(p.authorName)}${published ? ` · <time datetime="${published}">${humanDate(published)}</time>` : ''} · ${Math.max(1, Math.ceil(wordCount(p.content) / 200))} min read</p>`,
      p.imageUrl ? `<img src="${escapeHtml(image)}" alt="${escapeHtml(p.title)}">` : '',
      articleHtml(p.content),
      sources.length ? `<h2>Sources</h2>\n<ul>${sources.map((s) => `<li><a href="${escapeHtml(s.url)}">${escapeHtml(s.title || s.url)}</a></li>`).join('')}</ul>` : '',
      `</article>`,
      (newer || older) ? `<nav aria-label="More articles"><ul>${older ? `<li>Previous article: <a href="/blog/${older.id}">${escapeHtml(older.title)}</a></li>` : ''}${newer ? `<li>Next article: <a href="/blog/${newer.id}">${escapeHtml(newer.title)}</a></li>` : ''}</ul></nav>` : '',
      related.length ? `<section><h2>Related articles</h2>\n<ul>${related.map((r) => `<li><a href="/blog/${r.id}">${escapeHtml(r.title)}</a></li>`).join('')}</ul></section>` : ''
    ].filter(Boolean).join('\n');
    return {
      path, name: p.title, changefreq: 'monthly', priority: '0.8', lastmod: modified.slice(0, 10),
      title: `${p.title} | Bhakti Pokhrel Blog`,
      description, imageUrl: p.imageUrl && p.imageUrl.startsWith('http') ? p.imageUrl : '',
      ogType: 'article',
      extraMeta: [
        published && ['article:published_time', published],
        modified && ['article:modified_time', modified],
        ['article:author', p.authorName || 'Bhakti Pokhrel']
      ].filter(Boolean),
      jsonLd: [
        {
          '@type': 'BlogPosting',
          '@id': `${SITE}${path}#article`,
          mainEntityOfPage: `${SITE}${path}`,
          url: `${SITE}${path}`,
          headline: p.title.slice(0, 110),
          description,
          image: [image],
          datePublished: published || undefined,
          dateModified: modified || undefined,
          author,
          publisher: { '@id': PERSON_ID },
          isPartOf: { '@id': `${SITE}/blog#blog` },
          wordCount: wordCount(p.content),
          inLanguage: 'en-US',
          citation: sources.length ? sources.map((s) => s.url) : undefined
        },
        breadcrumb([{ name: 'Home', path: '/' }, { name: 'Blog', path: '/blog' }, { name: p.title, path }])
      ],
      body
    };
  });

  const newestPost = postRoutes.map((r) => r.lastmod).sort().pop();
  const staticRoutes = STATIC_ROUTES.map((r) => {
    let body = `<h1>${escapeHtml(r.title.split(' — ')[0].split(' | ')[0])}</h1>\n<p>${escapeHtml(r.description)}</p>`;
    const graph = [
      { '@type': r.type, '@id': `${SITE}${r.path}#webpage`, url: SITE + r.path, name: r.title, description: r.description,
        isPartOf: { '@id': `${SITE}/#website` }, about: { '@id': PERSON_ID }, inLanguage: 'en-US' },
      breadcrumb([{ name: 'Home', path: '/' }, { name: r.name, path: r.path }])
    ];
    if (r.template) body = templateHtml(r.template);
    if (r.summary) body += '\n' + r.summary.map(([h, t]) => `<h2>${escapeHtml(h)}</h2>\n<p>${escapeHtml(t)}</p>`).join('\n');
    if (r.type === 'AboutPage' || r.type === 'ProfilePage') graph[0].mainEntity = { '@id': PERSON_ID };
    if (r.path === '/blog') {
      graph[0] = {
        '@type': 'Blog', '@id': `${SITE}/blog#blog`, url: `${SITE}/blog`, name: r.title, description: r.description,
        author: { '@id': PERSON_ID }, publisher: { '@id': PERSON_ID }, inLanguage: 'en-US',
        blogPost: postRoutes.map((pr) => ({ '@id': `${SITE}${pr.path}#article` }))
      };
      body = `<h1>Blog</h1>\n<p>${escapeHtml(r.description)}</p>\n` + postRoutes.map((pr) =>
        `<article><h2><a href="${pr.path}">${escapeHtml(pr.name)}</a></h2><p>${escapeHtml(pr.description)}</p></article>`).join('\n');
    }
    return { ...r, lastmod: r.path === '/blog' ? newestPost : undefined, jsonLd: graph, body };
  });

  const routes = [...staticRoutes, ...postRoutes];
  for (const route of routes) {
    const html = renderPage(template, route);
    // GitHub Pages serves /about from about.html with no redirect. A folder (about/index.html) would
    // first 301-redirect to /about/, which disagrees with the canonical URL.
    const file = join(OUT_DIR, `${route.path}.html`);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, html);
    // /blog also has child pages (blog/<post>.html), so its folder exists; cover /blog/ as well
    if (routes.some((r) => r.path.startsWith(route.path + '/'))) {
      mkdirSync(join(OUT_DIR, route.path), { recursive: true });
      writeFileSync(join(OUT_DIR, route.path, 'index.html'), html);
    }
  }

  // Home: static content + latest articles (keeps its own title and JSON-LD from src/index.html)
  const homeBody = templateHtml(HOME.template) + (postRoutes.length
    ? `\n<h2>Latest articles</h2>\n<ul>${postRoutes.slice(0, 6).map((pr) => `<li><a href="${pr.path}">${escapeHtml(pr.name)}</a></li>`).join('')}</ul>`
    : '');
  writeFileSync(indexPath, renderPage(template, { path: '/', body: homeBody }));
  // GitHub Pages serves 404.html for unknown URLs: plain app shell, the app shows the right page
  writeFileSync(join(OUT_DIR, '404.html'), template);

  const today = new Date().toISOString().slice(0, 10);
  // The PDF resume is indexed too (recruiters search for resumes as PDFs)
  const extra = existsSync(join(OUT_DIR, 'assets/resume.pdf')) ? [{ path: '/assets/resume.pdf', changefreq: 'monthly', priority: '0.7' }] : [];
  const urls = [{ path: '/', changefreq: 'weekly', priority: '1.0' }, ...routes, ...extra]
    .map((r) => `  <url>\n    <loc>${SITE}${r.path}</loc>\n    <lastmod>${r.lastmod || today}</lastmod>\n    <changefreq>${r.changefreq}</changefreq>\n    <priority>${r.priority}</priority>\n  </url>`)
    .join('\n');
  writeFileSync(
    join(OUT_DIR, 'sitemap.xml'),
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`
  );

  // RSS 2.0 feed of published articles (feed readers, and faster discovery of new posts)
  const rfc822 = (s) => new Date(s).toUTCString();
  const items = posts.slice(0, 50).map((p) => {
    const url = `${SITE}/blog/${p.id}`;
    const description = p.description || p.content.replace(/\s+/g, ' ').slice(0, 300);
    return [
      '    <item>',
      `      <title>${escapeHtml(p.title)}</title>`,
      `      <link>${url}</link>`,
      `      <guid isPermaLink="true">${url}</guid>`,
      isoDate(p.createdAt) ? `      <pubDate>${rfc822(p.createdAt)}</pubDate>` : '',
      `      <dc:creator>${escapeHtml(p.authorName || 'Bhakti Pokhrel')}</dc:creator>`,
      `      <description>${escapeHtml(description)}</description>`,
      '    </item>'
    ].filter(Boolean).join('\n');
  });
  const lastBuild = posts.length && isoDate(posts[0].updatedAt || posts[0].createdAt)
    ? rfc822(posts[0].updatedAt || posts[0].createdAt) : new Date().toUTCString();
  writeFileSync(
    join(OUT_DIR, 'feed.xml'),
    `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <channel>
    <title>Bhakti Pokhrel — Software Engineering Blog</title>
    <link>${SITE}/blog</link>
    <atom:link href="${SITE}/feed.xml" rel="self" type="application/rss+xml" />
    <description>Articles on Angular, .NET, Azure, software architecture and engineering practice by Bhakti Pokhrel.</description>
    <language>en-us</language>
    <lastBuildDate>${lastBuild}</lastBuildDate>
${items.join('\n')}
  </channel>
</rss>
`
  );

  console.log(`[route-pages] Wrote ${routes.length} route pages (${postRoutes.length} posts), sitemap.xml and feed.xml to ${OUT_DIR}`);
}

main();
