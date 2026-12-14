import { Injectable, NgZone } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs/operators';
import { environment } from '../../../environments/environment';
import { ConsentService } from './consent.service';

type Params = Record<string, string | number | boolean | undefined>;

/** EEA, UK and Swiss consent rules need an opt-in before analytics cookies. */
const OPT_IN_REGIONS = [
  'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU',
  'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE', 'IS', 'LI', 'NO', 'GB', 'CH'
];

/**
 * Site analytics: Google Analytics 4 (traffic, sources, locations, devices, pages, engagement time,
 * events) and Microsoft Clarity (heatmaps, session recordings, rage/dead clicks).
 *
 * Each tool loads only if its ID is set in environment.prod.ts and the visitor allows analytics:
 * - an explicit choice in the cookie banner always wins;
 * - with no choice yet, analytics run for visitors outside the EEA/UK/Switzerland (they are told in the
 *   banner and can switch it off), and wait for an opt-in inside them or when the browser sends
 *   Global Privacy Control.
 * GA4 runs with Google signals and ad personalization off, so no data is used for advertising.
 */
@Injectable({ providedIn: 'root' })
export class AnalyticsService {
  private readonly gaId = environment.analytics.ga4MeasurementId;
  private readonly clarityId = environment.analytics.clarityProjectId;
  private gaLoaded = false;
  private clarityLoaded = false;
  private started = false;
  private scrollMarks = new Set<number>();
  private scrollRaf: number | null = null;
  private searchTimer?: ReturnType<typeof setTimeout>;
  private vitalsSent = false;

  constructor(private consent: ConsentService, private router: Router, private zone: NgZone) {}

  /** Visitor appears to be in a region where analytics cookies need an opt-in (time zone heuristic). */
  get optInRegion(): boolean {
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
      return tz.startsWith('Europe/') ||
        ['Atlantic/Reykjavik', 'Atlantic/Canary', 'Atlantic/Madeira', 'Atlantic/Azores', 'Atlantic/Faroe'].includes(tz);
    } catch {
      return false;
    }
  }

  /** The analytics toggle's value when the visitor has not chosen yet. */
  get defaultAllowed(): boolean {
    return !this.optInRegion && !this.consent.gpc;
  }

  get allowed(): boolean {
    const choice = this.consent.state?.analytics;
    return typeof choice === 'boolean' ? choice : this.defaultAllowed;
  }

  get configured(): boolean {
    return !!(this.gaId || this.clarityId);
  }

  init(): void {
    if (this.started || typeof window === 'undefined') return;
    this.started = true;

    this.consent.state$.subscribe(() => this.applyConsent());

    this.router.events
      .pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd))
      .subscribe(() => {
        // Page titles are set by the page component after navigation ends
        setTimeout(() => this.pageView(), 0);
        this.scrollMarks.clear();
      });

    this.zone.runOutsideAngular(() => {
      window.addEventListener('scroll', () => this.queueScrollCheck(), { passive: true });
      document.addEventListener('click', (e) => this.onClick(e), { capture: true, passive: true });
      window.addEventListener('beforeprint', () => this.track('print_page', { page_path: location.pathname }));
      this.observeWebVitals();
    });
  }

  /** Send a custom event (ignored when analytics are off or not configured). */
  track(name: string, params: Params = {}): void {
    if (!environment.production) {
      console.debug('[analytics]', name, params);
    }
    if (!this.allowed) return;
    const w = window as any;
    if (this.gaLoaded && w.gtag) w.gtag('event', name, params);
    if (this.clarityLoaded && w.clarity) w.clarity('event', name);
  }

  /** Blog search: one event after the visitor stops typing. */
  trackSearch(term: string): void {
    if (this.searchTimer) clearTimeout(this.searchTimer);
    const q = term.trim();
    if (q.length < 2) return;
    this.searchTimer = setTimeout(() => this.track('search', { search_term: q.slice(0, 100) }), 1200);
  }

  private applyConsent(): void {
    const w = window as any;
    if (this.allowed) {
      this.loadGa();
      this.loadClarity();
      if (this.gaLoaded) w.gtag('consent', 'update', { analytics_storage: 'granted' });
      if (this.clarityLoaded) w.clarity('consent');
    } else {
      if (this.gaLoaded) {
        w.gtag('consent', 'update', { analytics_storage: 'denied' });
        this.deleteCookies(/^_ga/);
      }
      if (this.clarityLoaded) {
        // Clarity's documented opt-out: stops recording and erases its cookies
        w.clarity('consent', false);
      }
    }
  }

  private loadGa(): void {
    if (this.gaLoaded || !this.gaId) return;
    this.gaLoaded = true;
    const w = window as any;
    w.dataLayer = w.dataLayer || [];
    w.gtag = function () { w.dataLayer.push(arguments); };
    // Safety net: even if a regional rule was missed above, Google keeps analytics cookies off there by default
    w.gtag('consent', 'default', {
      analytics_storage: 'denied', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied',
      region: OPT_IN_REGIONS
    });
    w.gtag('consent', 'default', {
      analytics_storage: 'granted', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied'
    });
    if (typeof this.consent.state?.analytics === 'boolean') {
      w.gtag('consent', 'update', { analytics_storage: this.consent.state.analytics ? 'granted' : 'denied' });
    }
    w.gtag('js', new Date());
    w.gtag('config', this.gaId, {
      send_page_view: false, // sent on each route change below, after the title is set
      allow_google_signals: false,
      allow_ad_personalization_signals: false,
      cookie_expires: 60 * 60 * 24 * 395 // 13 months, the limit the privacy policy states
    });
    this.injectScript(`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(this.gaId)}`);
    // Analytics switched on after the first page was shown: count the current page now
    if (this.router.navigated) this.pageView();
  }

  private loadClarity(): void {
    if (this.clarityLoaded || !this.clarityId) return;
    this.clarityLoaded = true;
    const w = window as any;
    w.clarity = w.clarity || function () { (w.clarity.q = w.clarity.q || []).push(arguments); };
    this.injectScript(`https://www.clarity.ms/tag/${encodeURIComponent(this.clarityId)}`);
    w.clarity('consent');
  }

  private pageView(): void {
    if (!this.allowed || !this.gaLoaded) return;
    (window as any).gtag('event', 'page_view', {
      page_title: document.title,
      page_location: location.href,
      page_path: location.pathname
    });
  }

  private injectScript(src: string): void {
    const s = document.createElement('script');
    s.async = true;
    s.src = src;
    document.head.appendChild(s);
  }

  private deleteCookies(pattern: RegExp): void {
    const host = location.hostname;
    const domains = ['', host, '.' + host, '.' + host.replace(/^www\./, '')];
    document.cookie.split(';').map((c) => c.split('=')[0].trim()).filter((n) => pattern.test(n)).forEach((name) => {
      domains.forEach((d) => {
        document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/${d ? '; domain=' + d : ''}`;
      });
    });
  }

  /** How far down each page people read: 25 / 50 / 75 / 90 %. */
  private queueScrollCheck(): void {
    if (this.scrollRaf !== null) return;
    this.scrollRaf = requestAnimationFrame(() => {
      this.scrollRaf = null;
      const root = document.documentElement;
      const max = root.scrollHeight - root.clientHeight;
      if (max < 200) return;
      const pct = (window.scrollY / max) * 100;
      for (const mark of [25, 50, 75, 90]) {
        if (pct >= mark && !this.scrollMarks.has(mark)) {
          this.scrollMarks.add(mark);
          this.track('scroll_depth', { percent: mark, page_path: location.pathname });
        }
      }
    });
  }

  /** Clicks on buttons, calls-to-action, email links and the resume PDF. */
  private onClick(e: Event): void {
    const el = (e.target as Element | null)?.closest?.('a, button') as HTMLElement | null;
    if (!el) return;
    const label = (el.getAttribute('data-track') || el.getAttribute('aria-label') || el.textContent || '')
      .replace(/\s+/g, ' ').trim().slice(0, 80);
    const href = el instanceof HTMLAnchorElement ? el.getAttribute('href') || '' : '';

    if (href.startsWith('mailto:')) {
      this.track('contact_click', { method: 'email', link_text: label, page_path: location.pathname });
    } else if (/linkedin\.com|github\.com/i.test(href)) {
      this.track('social_click', { network: /linkedin/i.test(href) ? 'linkedin' : 'github', page_path: location.pathname });
    } else if (/resume\.pdf/i.test(href)) {
      this.track('resume_download', { page_path: location.pathname });
    } else if (el.hasAttribute('data-track') || el.classList.contains('btn')) {
      this.track('cta_click', { link_text: label, link_url: href || undefined, page_path: location.pathname });
    }
  }

  /** Real-user page speed (Core Web Vitals), sent once per visit when the tab is hidden. */
  private observeWebVitals(): void {
    if (typeof PerformanceObserver === 'undefined') return;
    let lcp = 0;
    let cls = 0;
    let inp = 0;
    const observe = (type: string, cb: (entries: any[]) => void, opts: any = {}) => {
      try {
        new PerformanceObserver((list) => cb(list.getEntries())).observe({ type, buffered: true, ...opts });
      } catch {
        // metric not supported in this browser
      }
    };
    observe('largest-contentful-paint', (entries) => {
      const last = entries[entries.length - 1];
      if (last) lcp = last.startTime;
    });
    observe('layout-shift', (entries) => {
      entries.forEach((en) => { if (!en.hadRecentInput) cls += en.value; });
    });
    observe('event', (entries) => {
      entries.forEach((en) => { if (en.interactionId && en.duration > inp) inp = en.duration; });
    }, { durationThreshold: 40 });

    const send = () => {
      if (this.vitalsSent || document.visibilityState !== 'hidden') return;
      this.vitalsSent = true;
      const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
      this.track('web_vitals', {
        lcp_ms: Math.round(lcp),
        cls: Math.round(cls * 1000) / 1000,
        inp_ms: Math.round(inp),
        ttfb_ms: nav ? Math.round(nav.responseStart) : undefined,
        landing_path: this.landingPath
      });
    };
    document.addEventListener('visibilitychange', send);
  }

  private readonly landingPath = typeof location !== 'undefined' ? location.pathname : '';
}
