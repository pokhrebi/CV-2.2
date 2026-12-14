import { BlogPost } from '../../core/models/blog.model';

/** Publicly visible right now: public and not scheduled for later. */
export function isPublished(post: BlogPost, now = Date.now()): boolean {
  if (post.status !== 'public') return false;
  return !(post.scheduledAt && new Date(post.scheduledAt).getTime() > now);
}

const STOP_WORDS = new Set(
  ('a an and are as at be but by can for from has have how i in into is it its of on or our that the their this to ' +
    'was we what when which who why will with you your not more most than then they them these those use using').split(' ')
);

/** Milliseconds for a date string; 0 when missing or invalid, so sorting stays stable. */
const time = (s?: string): number => Date.parse(s ?? '') || 0;

function keywords(post: BlogPost): Set<string> {
  const text = `${post.title} ${post.title} ${post.description || ''}`.toLowerCase();
  return new Set(text.split(/[^a-z0-9#+.]+/).filter((w) => w.length > 2 && !STOP_WORDS.has(w)));
}

/** Up to `limit` other posts that share the most title/description keywords (newest first on ties). */
export function relatedPosts(current: BlogPost, all: BlogPost[], limit = 3): BlogPost[] {
  const mine = keywords(current);
  return all
    .filter((p) => p.id !== current.id)
    .map((p) => {
      let score = 0;
      keywords(p).forEach((w) => { if (mine.has(w)) score++; });
      return { p, score };
    })
    .sort((a, b) => b.score - a.score || time(b.p.createdAt) - time(a.p.createdAt))
    .slice(0, limit)
    .map((x) => x.p);
}
