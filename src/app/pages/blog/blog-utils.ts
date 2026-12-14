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
    .sort((a, b) => b.score - a.score || new Date(b.p.createdAt).getTime() - new Date(a.p.createdAt).getTime())
    .slice(0, limit)
    .map((x) => x.p);
}
