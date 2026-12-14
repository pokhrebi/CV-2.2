import { test } from 'node:test';
import assert from 'node:assert/strict';
import { importTs } from '../scripts/lib/ts-import.mjs';

const { isPublished, relatedPosts } = await importTs('src/app/pages/blog/blog-utils.ts');

const NOW = Date.parse('2026-06-01T00:00:00Z');
const post = (id, title, extra = {}) => ({
  id, title, description: '', content: '', status: 'public', createdAt: '2026-01-01T00:00:00Z', ...extra
});

test('isPublished: public posts are published', () => {
  assert.equal(isPublished(post('a', 'A'), NOW), true);
});

test('isPublished: private posts are not', () => {
  assert.equal(isPublished(post('a', 'A', { status: 'private' }), NOW), false);
});

test('isPublished: scheduled posts appear only once their time has passed', () => {
  assert.equal(isPublished(post('a', 'A', { scheduledAt: '2026-07-01T00:00:00Z' }), NOW), false);
  assert.equal(isPublished(post('a', 'A', { scheduledAt: '2026-05-01T00:00:00Z' }), NOW), true);
});

test('relatedPosts ranks by shared title/description keywords', () => {
  const current = post('cur', 'Angular Signals and Zoneless Change Detection');
  const all = [
    current,
    post('sql', 'SQL Server Indexing for SaaS'),
    post('ng', 'Migrating Angular to Zoneless'),
    post('sig', 'Understanding Signals', { description: 'Angular state with signals' })
  ];
  const ids = relatedPosts(current, all, 3).map((p) => p.id);
  assert.deepEqual(ids.slice(0, 2).sort(), ['ng', 'sig']);
  assert.equal(ids[2], 'sql');
});

test('relatedPosts never returns the current post and respects the limit', () => {
  const current = post('cur', 'Azure Functions');
  const all = [current, post('a', 'Azure A'), post('b', 'Azure B'), post('c', 'Azure C'), post('d', 'Azure D')];
  const related = relatedPosts(current, all, 2);
  assert.equal(related.length, 2);
  assert.ok(!related.some((p) => p.id === 'cur'));
});

test('relatedPosts breaks ties by newest first', () => {
  const current = post('cur', 'Kubernetes');
  const all = [
    post('old', 'Unrelated One', { createdAt: '2025-01-01T00:00:00Z' }),
    post('new', 'Unrelated Two', { createdAt: '2026-03-01T00:00:00Z' })
  ];
  assert.deepEqual(relatedPosts(current, all).map((p) => p.id), ['new', 'old']);
});

test('relatedPosts ignores stop words and handles missing dates', () => {
  const current = post('cur', 'How to use the cloud');
  const all = [
    post('stop', 'How to use the database', { createdAt: undefined }),
    post('cloud', 'Cloud costs', { createdAt: 'not a date' })
  ];
  assert.deepEqual(relatedPosts(current, all).map((p) => p.id), ['cloud', 'stop']);
});
