import { Component, OnInit, OnDestroy, inject } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { SeoService } from '../../../core/seo.service';
import { FirebaseService } from '../../../core/services/firebase.service';
import { AuthService } from '../../../core/services/auth.service';
import { BlogPost, ArticleComment } from '../../../core/models/blog.model';
import { AnalyticsService } from '../../../core/services/analytics.service';
import { isPublished, relatedPosts } from '../blog-utils';
import { parseArticle } from '../article-format';

export interface ContentSegment {
  type: 'h2' | 'h3' | 'quote' | 'code' | 'paragraph' | 'list' | 'ad';
  /** List items (inline HTML) for type 'list'. */
  items?: string[];
  ordered?: boolean;
  text?: string;
  /** Anchor id for h2/h3 (table of contents links). */
  id?: string;
  /** Inline-formatted HTML for paragraphs and quotes, or syntax-highlighted code. */
  html?: string;
  codeLang?: string;
  adLayout?: 'in-article' | '';
  adFormat?: 'auto' | 'fluid';
  adSlot?: string;
  label?: string;
}

@Component({
    selector: 'app-blog-post-detail',
    templateUrl: './blog-post-detail.component.html',
    standalone: false
})
export class BlogPostDetailComponent implements OnInit, OnDestroy {
  private readonly analytics = inject(AnalyticsService);
  post: BlogPost | null = null;
  contentSegments: ContentSegment[] = [];
  /** Newer and older published posts, and up to 3 related ones. */
  newerPost: BlogPost | null = null;
  olderPost: BlogPost | null = null;
  related: BlogPost[] = [];
  isLoading = true;
  errorMsg = '';

  showEditorModal = false;
  showDeleteModal = false;
  isDeleting = false;

  // Ranking & Community Voting State
  userVote: 1 | -1 | 0 = 0;
  isVoting = false;
  voteScore = 0;
  upvotesCount = 0;
  downvotesCount = 0;
  voteAuthWarning = '';

  // Comments State
  comments: ArticleComment[] = [];
  isLoadingComments = false;
  isSubmittingComment = false;
  commentError = '';
  newCommentText = '';

  private authSub?: Subscription;
  private paramSub?: Subscription;

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    public firebaseService: FirebaseService,
    public authService: AuthService,
    private seoService: SeoService
  ) {}

  ngOnInit(): void {
    // Re-load when the id changes in place (previous/next/related links reuse this component)
    this.paramSub = this.route.paramMap.subscribe((params) => {
      const id = params.get('id');
      if (!id) {
        this.router.navigate(['/blog']);
        return;
      }
      this.loadPost(id);
    });

    // Watch auth changes to update user's vote status and comment permissions
    this.authSub = this.firebaseService.currentUser$.subscribe(() => {
      if (this.post?.id) {
        this.loadUserVote(this.post.id);
      }
    });
  }

  ngOnDestroy(): void {
    this.authSub?.unsubscribe();
    this.paramSub?.unsubscribe();
  }

  async loadPost(id: string): Promise<void> {
    this.isLoading = true;
    this.errorMsg = '';
    this.newerPost = this.olderPost = null;
    this.related = [];
    try {
      this.post = await this.firebaseService.getPost(id);
      if (!this.post) {
        this.errorMsg = 'Post not found or you do not have permission to view it.';
        return;
      }

      this.voteScore = this.post.score ?? ((this.post.upvotesCount || 0) - (this.post.downvotesCount || 0));
      this.upvotesCount = this.post.upvotesCount ?? (this.voteScore > 0 ? this.voteScore : 0);
      this.downvotesCount = this.post.downvotesCount ?? 0;

      this.setContent();

      this.seoService.update(
        `${this.post.title} | Bhakti Pokhrel Blog`,
        this.post.description || this.post.content.slice(0, 160),
        `/blog/${id}`,
        this.post.imageUrl
      );
      this.setArticleStructuredData(id);

      // Load comments, the current user's vote and neighbouring posts in parallel
      await Promise.all([
        this.loadComments(id),
        this.loadUserVote(id),
        this.loadNeighbors()
      ]);
    } catch (err: any) {
      console.error('Error fetching post:', err);
      this.errorMsg = 'Failed to load post. It may be private or deleted.';
    } finally {
      this.isLoading = false;
    }
  }

  async loadUserVote(postId: string): Promise<void> {
    if (!this.firebaseService.currentUser) {
      this.userVote = 0;
      return;
    }
    try {
      this.userVote = await this.firebaseService.getUserVote(postId);
    } catch (err) {
      console.warn('Could not load user vote:', err);
      this.userVote = 0;
    }
  }

  async loadComments(postId: string): Promise<void> {
    this.isLoadingComments = true;
    try {
      this.comments = await this.firebaseService.getComments(postId);
    } catch (err) {
      console.warn('Could not fetch comments:', err);
    } finally {
      this.isLoadingComments = false;
    }
  }

  /**
   * Only signed-in users can Up arrow or Down arrow the article to rank it.
   */
  async onVote(direction: 'up' | 'down'): Promise<void> {
    if (!this.firebaseService.currentUser) {
      this.voteAuthWarning = 'Please sign in to vote and rank this article.';
      this.authService.openAuthModal();
      return;
    }

    if (!this.post?.id || this.isVoting) return;

    this.voteAuthWarning = '';
    this.isVoting = true;
    this.analytics.track('vote', { direction, item_id: this.post.id });

    // Optimistic UI updates
    const prevVote = this.userVote;
    const targetVote: 1 | -1 = direction === 'up' ? 1 : -1;
    const nextVote: 1 | -1 | 0 = prevVote === targetVote ? 0 : targetVote;

    // Calculate score delta
    let delta = 0;
    if (prevVote === 1) delta -= 1;
    else if (prevVote === -1) delta += 1;

    if (nextVote === 1) delta += 1;
    else if (nextVote === -1) delta -= 1;

    this.userVote = nextVote;
    this.voteScore += delta;
    if (direction === 'up') {
      this.upvotesCount = Math.max(0, this.upvotesCount + (nextVote === 1 ? 1 : -1));
    } else {
      this.downvotesCount = Math.max(0, this.downvotesCount + (nextVote === -1 ? 1 : -1));
    }

    try {
      const res = await this.firebaseService.voteArticle(this.post.id, direction);
      this.userVote = res.userVote;
      this.voteScore = res.score;
      this.upvotesCount = res.upvotes;
      this.downvotesCount = res.downvotes;
      if (this.post) {
        this.post.score = res.score;
        this.post.upvotesCount = res.upvotes;
        this.post.downvotesCount = res.downvotes;
      }
    } catch (err: any) {
      console.error('Voting failed:', err);
      // Revert optimistic updates
      this.userVote = prevVote;
      this.voteScore -= delta;
      alert(err?.message || 'Failed to submit vote. Please try again.');
    } finally {
      this.isVoting = false;
    }
  }

  /**
   * Only signed-in users can comment on the article.
   */
  async submitComment(): Promise<void> {
    if (!this.firebaseService.currentUser) {
      this.commentError = 'Please sign in to share your thoughts.';
      this.authService.openAuthModal();
      return;
    }

    const clean = this.newCommentText.trim();
    if (!clean) {
      this.commentError = 'Please enter your thoughts before posting.';
      return;
    }

    if (!this.post?.id) return;

    this.isSubmittingComment = true;
    this.commentError = '';

    try {
      const newComment = await this.firebaseService.addComment(this.post.id, clean);
      this.comments.push(newComment);
      this.analytics.track('post_comment', { item_id: this.post.id });
      this.newCommentText = '';
      if (this.post) {
        this.post.commentsCount = (this.post.commentsCount || 0) + 1;
      }
    } catch (err: any) {
      console.error('Comment submission error:', err);
      this.commentError = err?.message || 'Could not post comment. Please try again.';
    } finally {
      this.isSubmittingComment = false;
    }
  }

  async deleteComment(commentId: string): Promise<void> {
    if (!this.post?.id) return;
    if (!confirm('Are you sure you want to delete this comment?')) return;

    try {
      await this.firebaseService.deleteComment(this.post.id, commentId);
      this.comments = this.comments.filter(c => c.id !== commentId);
      if (this.post && this.post.commentsCount) {
        this.post.commentsCount = Math.max(0, this.post.commentsCount - 1);
      }
    } catch (err: any) {
      console.error('Comment deletion failed:', err);
      alert('Could not delete comment: ' + (err?.message || 'Permission denied'));
    }
  }

  canDeleteComment(comment: ArticleComment): boolean {
    const user = this.firebaseService.currentUser;
    if (!user) return false;
    return user.uid === comment.authorId || this.firebaseService.isAdmin();
  }

  /**
   * Intelligently parses article content into headings, quotes, code blocks,
   * paragraphs, and dynamically injects Google AdSense In-Article ads at
   * optimal reading intervals compliant with AdSense Valuable Inventory policies.
   */
  parseContentWithDynamicAds(content: string, post: BlogPost): ContentSegment[] {
    if (!content) return [];

    const segments: ContentSegment[] = parseArticle(content).map((b): ContentSegment => {
      switch (b.type) {
        case 'h2':
        case 'h3':
          return { type: b.type, text: b.text, id: b.id };
        case 'list':
          return { type: 'list', items: b.items, ordered: b.ordered };
        case 'code':
          return { type: 'code', text: b.text, codeLang: b.lang || 'code' };
        default:
          return { type: b.type, text: b.text, html: b.html };
      }
    });

    // If ads are disabled on this post, return clean content
    if (post.showAds === false) {
      return segments;
    }

    // Find valid paragraph insertion points
    const paragraphIndices: number[] = [];
    for (let i = 0; i < segments.length; i++) {
      if (segments[i].type === 'paragraph') {
        paragraphIndices.push(i);
      }
    }

    const totalParagraphs = paragraphIndices.length;
    // Policy rule: Only insert in-article ads if there are at least 3 substantive paragraphs
    if (totalParagraphs < 3) {
      return segments;
    }

    // Determine injection positions:
    // - For 3 to 6 paragraphs: 1 in-article ad after 2nd/3rd paragraph (~35-45% into post)
    // - For 7+ paragraphs: 2 in-article ads (~35% and ~72% depth)
    const injectionPoints: number[] = [];
    if (totalParagraphs >= 3 && totalParagraphs < 7) {
      const targetP = Math.min(2, totalParagraphs - 1);
      injectionPoints.push(paragraphIndices[targetP]);
    } else if (totalParagraphs >= 7) {
      const firstTarget = Math.max(1, Math.floor(totalParagraphs * 0.35));
      const secondTarget = Math.max(firstTarget + 2, Math.floor(totalParagraphs * 0.72));
      injectionPoints.push(paragraphIndices[firstTarget]);
      if (secondTarget < totalParagraphs) {
        injectionPoints.push(paragraphIndices[secondTarget]);
      }
    }

    // Insert from end to beginning to preserve earlier index values
    const result = [...segments];
    injectionPoints.sort((a, b) => b - a).forEach((idx) => {
      result.splice(idx + 1, 0, {
        type: 'ad',
        adLayout: 'in-article',
        adFormat: 'fluid',
        adSlot: post.adSlotId || '',
        label: 'Advertisement · In-Article'
      });
    });

    return result;
  }

  /** schema.org BlogPosting + breadcrumbs, so posts published after the last build still get rich results. */
  private setArticleStructuredData(id: string): void {
    if (!this.post) return;
    const site = 'https://www.bhaktipokhrel.com';
    const url = `${site}/blog/${id}`;
    const toIso = (s?: string) => (s && !isNaN(Date.parse(s)) ? new Date(s).toISOString() : undefined);
    const published = toIso(this.post.createdAt);
    const modified = toIso(this.post.updatedAt) || published;
    const isOwner = !this.post.authorName || this.post.authorName === 'Bhakti Pokhrel';
    const author = isOwner ? { '@id': `${site}/#person` } : { '@type': 'Person', name: this.post.authorName };
    const words = this.post.content ? this.post.content.trim().split(/\s+/).length : 0;
    this.seoService.setArticleMeta(published, modified, this.post.authorName || 'Bhakti Pokhrel');
    this.seoService.setStructuredData({
      '@graph': [
        {
          '@type': 'BlogPosting',
          '@id': `${url}#article`,
          mainEntityOfPage: url,
          url,
          headline: this.post.title.slice(0, 110),
          description: this.post.description || this.post.content.slice(0, 160),
          image: [this.post.imageUrl || `${site}/assets/og-card.png`],
          datePublished: published,
          dateModified: modified,
          author,
          publisher: { '@id': `${site}/#person` },
          wordCount: words,
          inLanguage: 'en-US'
        },
        {
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Home', item: `${site}/` },
            { '@type': 'ListItem', position: 2, name: 'Blog', item: `${site}/blog` },
            { '@type': 'ListItem', position: 3, name: this.post.title, item: url }
          ]
        }
      ]
    }, `${url}#article`);
  }

  /** True for the post's author or an administrator: they get Edit / Delete controls. */
  isAuthor(): boolean {
    return this.firebaseService.canManagePost(this.post);
  }

  isScheduledFuture(): boolean {
    if (!this.post?.scheduledAt) return false;
    return new Date(this.post.scheduledAt).getTime() > new Date().getTime();
  }

  /** Table of contents: shown when an article has 3 or more headings. */
  get toc(): ContentSegment[] {
    const headings = this.contentSegments.filter((s) => s.type === 'h2' || s.type === 'h3');
    return headings.length >= 3 ? headings : [];
  }

  private setContent(): void {
    if (!this.post) return;
    this.contentSegments = this.parseContentWithDynamicAds(this.post.content, this.post);
    this.highlightCode();
  }

  /** Colors code blocks. The highlighter is downloaded only for posts that have code. */
  private async highlightCode(): Promise<void> {
    const blocks = this.contentSegments.filter((s) => s.type === 'code' && s.text);
    if (!blocks.length) return;
    try {
      const { highlightCode } = await import('../highlight');
      blocks.forEach((b) => (b.html = highlightCode(b.text!, b.codeLang === 'code' ? '' : b.codeLang)));
    } catch (err) {
      console.warn('Code highlighting unavailable:', err);
    }
  }

  /** Previous/next (by date) and related articles among published posts. */
  private async loadNeighbors(): Promise<void> {
    const current = this.post;
    if (!current) return;
    try {
      const posts = (await this.firebaseService.getPosts(current.tenantId || 'default'))
        .filter((p) => isPublished(p))
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      const i = posts.findIndex((p) => p.id === current.id);
      this.newerPost = i > 0 ? posts[i - 1] : null;
      this.olderPost = i >= 0 && i < posts.length - 1 ? posts[i + 1] : null;
      const shown = new Set([this.newerPost?.id, this.olderPost?.id]);
      this.related = relatedPosts(current, posts.filter((p) => !shown.has(p.id)), 3);
    } catch (err) {
      console.warn('Could not load related posts:', err);
    }
  }

  calculateReadTime(content: string): number {
    const words = content ? content.trim().split(/\s+/).length : 0;
    return Math.max(1, Math.ceil(words / 200));
  }

  onPostUpdated(updated: BlogPost): void {
    this.post = updated;
    this.setContent();
    this.showEditorModal = false;
  }

  async confirmDelete(): Promise<void> {
    if (!this.post?.id) return;
    this.isDeleting = true;
    try {
      await this.firebaseService.deletePost(this.post.id);
      this.router.navigate(['/blog']);
    } catch (err: any) {
      console.error('Delete failed:', err);
      alert('Could not delete post: ' + (err?.message || 'Permission denied'));
    } finally {
      this.isDeleting = false;
    }
  }

  getDomain(url: string): string {
    try {
      const u = new URL(url.startsWith('http') ? url : `https://${url}`);
      return u.hostname.replace('www.', '');
    } catch {
      return url;
    }
  }

  shareArticle(): void {
    this.analytics.track('share', {
      method: typeof navigator.share === 'function' ? 'native_share' : 'copy_link',
      content_type: 'article',
      item_id: this.post?.id
    });
    if (navigator.share && this.post) {
      navigator.share({
        title: this.post.title,
        text: this.post.description,
        url: window.location.href
      }).catch(() => {});
    } else {
      navigator.clipboard.writeText(window.location.href);
      alert('Article link copied to clipboard!');
    }
  }
}
