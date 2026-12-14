import { Injectable, Inject, DOCUMENT } from '@angular/core';
import { Title, Meta } from '@angular/platform-browser';


@Injectable({
  providedIn: 'root'
})
export class SeoService {
  private readonly defaultBaseUrl = 'https://www.bhaktipokhrel.com';
  private readonly defaultImage = 'https://www.bhaktipokhrel.com/assets/bhaktipo.png';

  constructor(
    private title: Title,
    private meta: Meta,
    @Inject(DOCUMENT) private doc: Document
  ) {}

  update(
    title: string,
    description: string,
    routePath: string = '/',
    imageUrl?: string
  ): void {
    const fullUrl = `${this.defaultBaseUrl}${routePath.startsWith('/') ? routePath : '/' + routePath}`;
    const img = imageUrl || this.defaultImage;

    // 1. Browser Window & Search Engine Snippet Title
    this.title.setTitle(title);

    // 2. Standard Search Engine Meta
    this.meta.updateTag({ name: 'description', content: description });
    this.meta.updateTag({
      name: 'keywords',
      content:
        'Software, Software Engineer, Software Developer, Developer, Engineer, Full Stack Engineer, Full Stack Developer, .NET Developer, Angular Developer, C# Developer, Azure Cloud Engineer, Bhakti Pokhrel, MedPace, Frontend Engineer, Backend Engineer, Web Developer, Web Application Architecture, Microservices, TypeScript, SQL Server'
    });
    this.meta.updateTag({ name: 'author', content: 'Bhakti Pokhrel' });
    this.meta.updateTag({
      name: 'robots',
      content: 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1'
    });

    // 3. Open Graph (LinkedIn, Facebook, Discord, Slack, iMessage)
    this.meta.updateTag({ property: 'og:site_name', content: 'Bhakti Pokhrel — Software Engineer' });
    this.meta.updateTag({ property: 'og:title', content: title });
    this.meta.updateTag({ property: 'og:description', content: description });
    this.meta.updateTag({ property: 'og:type', content: 'website' });
    this.meta.removeTag("property='article:published_time'");
    this.meta.removeTag("property='article:modified_time'");
    this.meta.removeTag("property='article:author'");
    this.meta.updateTag({ property: 'og:url', content: fullUrl });
    this.meta.updateTag({ property: 'og:image', content: img });
    this.meta.updateTag({ property: 'og:image:secure_url', content: img });
    if (img === this.defaultImage) {
      this.meta.updateTag({ property: 'og:image:width', content: '408' });
      this.meta.updateTag({ property: 'og:image:height', content: '408' });
    } else {
      this.meta.removeTag("property='og:image:width'");
      this.meta.removeTag("property='og:image:height'");
    }
    this.meta.updateTag({ property: 'og:image:alt', content: title });
    this.meta.updateTag({ property: 'og:locale', content: 'en_US' });

    // 4. Twitter / X Card Meta
    this.meta.updateTag({ name: 'twitter:card', content: img === this.defaultImage ? 'summary' : 'summary_large_image' });
    this.meta.updateTag({ name: 'twitter:title', content: title });
    this.meta.updateTag({ name: 'twitter:description', content: description });
    this.meta.updateTag({ name: 'twitter:image', content: img });
    this.meta.updateTag({ name: 'twitter:image:alt', content: title });

    // 5. Canonical Link
    this.updateCanonicalUrl(fullUrl);

    // 6. Route-specific structured data is set again by the page that needs it
    this.setStructuredData(null);
  }

  /**
   * Adds (or with null, removes) page-specific schema.org JSON-LD. Pages that were pre-rendered at
   * build time already carry the same data in their HTML, so it is not added twice.
   */
  setStructuredData(data: Record<string, unknown> | null, id = ''): void {
    try {
      this.doc.getElementById('ld-route')?.remove();
      if (!data) return;
      // Same entity already defined (not just referenced) by the build-time JSON-LD in the HTML?
      const prerendered = !!id && Array.from(this.doc.querySelectorAll('script[type="application/ld+json"]')).some((s) => {
        try {
          const json = JSON.parse(s.textContent || '{}');
          const nodes: any[] = Array.isArray(json['@graph']) ? json['@graph'] : [json];
          return nodes.some((n) => n && n['@id'] === id && n['@type']);
        } catch {
          return false;
        }
      });
      if (prerendered) return;
      const script = this.doc.createElement('script');
      script.type = 'application/ld+json';
      script.id = 'ld-route';
      script.textContent = JSON.stringify({ '@context': 'https://schema.org', ...data }).replace(/</g, '\\u003c');
      this.doc.head.appendChild(script);
    } catch {
      // DOM unavailable
    }
  }

  /** Marks the page as an article for link previews (og:type and article:* tags). */
  setArticleMeta(publishedIso?: string, modifiedIso?: string, author?: string): void {
    this.meta.updateTag({ property: 'og:type', content: 'article' });
    if (publishedIso) this.meta.updateTag({ property: 'article:published_time', content: publishedIso });
    if (modifiedIso) this.meta.updateTag({ property: 'article:modified_time', content: modifiedIso });
    if (author) this.meta.updateTag({ property: 'article:author', content: author });
  }

  private updateCanonicalUrl(url: string): void {
    try {
      let link: HTMLLinkElement | null = this.doc.querySelector("link[rel='canonical']");
      if (!link) {
        link = this.doc.createElement('link');
        link.setAttribute('rel', 'canonical');
        this.doc.head.appendChild(link);
      }
      link.setAttribute('href', url);
    } catch {
      // safe fallback if DOM is unavailable
    }
  }
}
