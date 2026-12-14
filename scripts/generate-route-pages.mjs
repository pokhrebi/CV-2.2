#!/usr/bin/env node
/**
 * Post-build step for GitHub Pages hosting.
 *
 * GitHub Pages only knows about files on disk. Without this step every Angular route other than "/"
 * (e.g. /blog, /privacy, /blog/<post>) is served through 404.html with an HTTP 404 status, so Google
 * (Search and the AdSense review crawler) treats those pages as missing.
 *
 * This writes <outDir>/<route>/index.html for every route so each URL returns HTTP 200, with its own
 * <title>, description, canonical URL and social tags, and rewrites sitemap.xml to list all of them.
 * Public blog posts stored in Firestore are included when the Firestore REST API is reachable.
 *
 * Usage: node scripts/generate-route-pages.mjs <outDir>      (defaults to docs)
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = resolve(ROOT, process.argv[2] || 'docs');
const SITE = 'https://www.bhaktipokhrel.com';
const MIN_WORDS = 150;

const FIRESTORE = {
  projectId: 'project-6c6397b8-aa35-4167-ba7',
  databaseId: 'ai-studio-cv22-90648d4e-c5d9-451b-814f-b86c5beaa0e9',
  apiKey: 'AIzaSyCaGmUhMpbIGvVHhihe8BlS1NXzDzHcjPc'
};

// Keep in sync with the seo.update(...) calls in each page component
const STATIC_ROUTES = [
  { path: '/about', changefreq: 'monthly', priority: '0.8',
    title: 'About — Bhakti Pokhrel | Software Engineer & Full-Stack Developer',
    description: 'Learn about Bhakti Pokhrel, Software Engineer II at MedPace. Explore engineering background, Azure certifications (AZ-900, DP-900), and interactive D3 technical skills visualization.' },
  { path: '/projects', changefreq: 'weekly', priority: '0.9',
    title: 'Selected Work & Software Projects — Bhakti Pokhrel | Software Engineer',
    description: 'Explore interactive software engineering projects by Bhakti Pokhrel: TrackCM (multi-tenant SaaS campaign & conversion platform) and GoldTracker (native SwiftUI iOS app).' },
  { path: '/blog', changefreq: 'daily', priority: '0.9',
    title: 'Engineering & Systems Blog | Bhakti Pokhrel',
    description: 'Technical insights, architectural deep dives, full-stack SaaS distributed systems, and native iOS development patterns.' },
  { path: '/resume', changefreq: 'monthly', priority: '0.8',
    title: 'Resume — Bhakti Pokhrel | Software Engineer II & Full-Stack Developer',
    description: 'Professional resume of Bhakti Pokhrel: Software Engineer II specializing in Angular, TypeScript, C#, .NET 8, Microsoft Azure, and SQL Server. View complete experience, skills, and certifications.' },
  { path: '/contact', changefreq: 'yearly', priority: '0.7',
    title: 'Contact — Bhakti Pokhrel | Software Engineer',
    description: 'Get in touch with Software Engineer Bhakti Pokhrel for full-stack engineering collaborations, software development opportunities, or consulting inquiries.' },
  { path: '/privacy', changefreq: 'yearly', priority: '0.4',
    title: 'Privacy & Advertising Disclosure — Bhakti Pokhrel | Software Engineer',
    description: "Privacy policy, cookie consent disclosures, and Google AdSense advertising transparency statements for Bhakti Pokhrel's software engineer portfolio." }
];

/** Built-in posts from src/app/core/models/baseline-posts.ts (top-level id/title/description/imageUrl). */
function readBaselinePosts() {
  const src = readFileSync(join(ROOT, 'src/app/core/models/baseline-posts.ts'), 'utf8');
  const postsSection = src.split('export const BASELINE_COMMENTS')[0];
  const posts = [];
  for (const block of postsSection.split(/\n  \{\n/).slice(1)) {
    const field = (name) => {
      const m = block.match(new RegExp(`^    ${name}: '((?:[^'\\\\]|\\\\.)*)'`, 'm'));
      return m ? m[1].replace(/\\'/g, "'") : '';
    };
    const id = field('id');
    if (id) posts.push({ id, title: field('title'), description: field('description'), imageUrl: field('imageUrl'), status: field('status') || 'public' });
  }
  return posts;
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
    const res = await fetch(url, { method: 'POST', body: JSON.stringify(body), signal: AbortSignal.timeout(10000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const rows = await res.json();
    const now = Date.now();
    return rows
      .filter((r) => r.document)
      .map((r) => {
        const f = r.document.fields || {};
        const s = (k) => f[k]?.stringValue || '';
        return {
          id: r.document.name.split('/').pop(),
          title: s('title'),
          description: s('description') || s('content').slice(0, 160),
          imageUrl: s('imageUrl').startsWith('http') ? s('imageUrl') : '',
          scheduledAt: s('scheduledAt') || s('scheduledDate'),
          words: (s('content') || s('body')).trim().split(/\s+/).filter(Boolean).length
        };
      })
      // Scheduled posts are hidden until their publish time
      // Thin posts (tests, stubs) hurt AdSense review; keep them out of the sitemap and static pages
      .filter((p) => p.words >= MIN_WORDS)
      .filter((p) => !p.scheduledAt || isNaN(Date.parse(p.scheduledAt)) || Date.parse(p.scheduledAt) <= now);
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
    const res = await fetch(url, { method: 'POST', body: JSON.stringify(body), signal: AbortSignal.timeout(10000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const rows = await res.json();
    return new Set(rows.filter((r) => r.document).map((r) => r.document.name.split('/').pop()));
  } catch (err) {
    console.warn(`[route-pages] Could not read hiddenBaseline (${err.message}); deleted built-in posts may stay in the sitemap.`);
    return new Set();
  }
}

const escapeHtml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function setMeta(html, attr, key, value) {
  const re = new RegExp(`(<meta\\s+${attr}="${escapeRegex(key)}"\\s+content=")[^"]*(")`);
  return html.replace(re, `$1${escapeHtml(value)}$2`);
}

function renderPage(template, { path, title, description, imageUrl }) {
  const url = SITE + path;
  let html = template.replace(/<title>[^<]*<\/title>/, `<title>${escapeHtml(title)}</title>`);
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
  if (imageUrl) {
    html = setMeta(html, 'property', 'og:image', imageUrl);
    html = setMeta(html, 'property', 'og:image:secure_url', imageUrl);
    html = setMeta(html, 'name', 'twitter:image', imageUrl);
  }
  return html;
}

async function main() {
  const indexPath = join(OUT_DIR, 'index.html');
  if (!existsSync(indexPath)) {
    console.error(`[route-pages] ${indexPath} not found. Build the app first.`);
    process.exit(1);
  }
  const template = readFileSync(indexPath, 'utf8');

  const hidden = await readHiddenBaselineIds();
  const firestorePosts = (await readFirestorePosts()) || [];
  const postsById = new Map();
  for (const p of readBaselinePosts()) {
    if (p.status === 'public' && !hidden.has(p.id)) postsById.set(p.id, p);
  }
  for (const p of firestorePosts) postsById.set(p.id, p); // saved copies win over built-in ones

  const postRoutes = [...postsById.values()].map((p) => ({
    path: `/blog/${p.id}`,
    changefreq: 'monthly',
    priority: '0.85',
    title: `${p.title} | Bhakti Pokhrel Blog`,
    description: p.description,
    imageUrl: p.imageUrl
  }));

  const routes = [...STATIC_ROUTES, ...postRoutes];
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

  const today = new Date().toISOString().slice(0, 10);
  const urls = [{ path: '/', changefreq: 'weekly', priority: '1.0' }, ...routes]
    .map((r) => `  <url>\n    <loc>${SITE}${r.path === '/' ? '/' : r.path}</loc>\n    <lastmod>${today}</lastmod>\n    <changefreq>${r.changefreq}</changefreq>\n    <priority>${r.priority}</priority>\n  </url>`)
    .join('\n');
  writeFileSync(
    join(OUT_DIR, 'sitemap.xml'),
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`
  );

  console.log(`[route-pages] Wrote ${routes.length} route pages (${postRoutes.length} posts) and sitemap.xml to ${OUT_DIR}`);
}

main();
