import { Component, OnInit } from '@angular/core';
import { Meta } from '@angular/platform-browser';
import { SeoService } from '../../core/seo.service';
import { AnalyticsService } from '../../core/services/analytics.service';

@Component({
    selector: 'app-not-found',
    template: `
    <section class="not-found-section">
      <div class="container container-narrow">
        <span class="eyebrow">Error 404</span>
        <h1>Page not found</h1>
        <p class="not-found-lead">
          The page <code>{{ path }}</code> doesn't exist. It may have moved, or the link may have a typo.
        </p>
        <nav class="not-found-links" aria-label="Where to go next">
          <a routerLink="/" class="btn btn-primary">Home</a>
          <a routerLink="/resume" class="btn btn-secondary">Resume</a>
          <a routerLink="/projects" class="btn btn-ghost">Projects</a>
          <a routerLink="/blog" class="btn btn-ghost">Blog</a>
          <a routerLink="/contact" class="btn btn-ghost">Contact</a>
        </nav>
      </div>
    </section>
    `,
    standalone: false
})
export class NotFoundComponent implements OnInit {
  path = typeof location !== 'undefined' ? location.pathname : '';

  constructor(private seo: SeoService, private meta: Meta, private analytics: AnalyticsService) {}

  ngOnInit(): void {
    this.seo.update('Page not found | Bhakti Pokhrel', 'This page does not exist on bhaktipokhrel.com.', this.path || '/');
    // Keep missing pages out of search results; the next page's SeoService.update restores "index"
    this.meta.updateTag({ name: 'robots', content: 'noindex, follow' });
    this.analytics.track('page_not_found', { page_path: this.path, referrer: document.referrer || undefined });
  }
}
