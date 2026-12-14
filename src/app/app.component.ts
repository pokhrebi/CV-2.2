import { Component, OnInit, OnDestroy, NgZone } from '@angular/core';
import { AuthService } from './core/services/auth.service';

@Component({
    selector: 'app-root',
    templateUrl: './app.component.html',
    standalone: false
})
export class AppComponent implements OnInit, OnDestroy {
  private scrollRafId: number | null = null;
  private revealObserver?: IntersectionObserver;
  private domObserver?: MutationObserver;
  private revealScanQueued = false;
  private readonly onScroll = () => this.queueProgressUpdate();

  constructor(public authService: AuthService, private zone: NgZone) {}

  ngOnInit(): void {
    document.body.classList.add('page-loaded');

    // Scroll work runs outside Angular: a @HostListener('window:scroll') would run change
    // detection for the whole app on every scroll event, which causes visible jank.
    this.zone.runOutsideAngular(() => {
      window.addEventListener('scroll', this.onScroll, { passive: true });
      this.setupRevealObserver();
    });
    this.queueProgressUpdate();
  }

  ngOnDestroy(): void {
    window.removeEventListener('scroll', this.onScroll);
    this.revealObserver?.disconnect();
    this.domObserver?.disconnect();
    if (this.scrollRafId !== null) cancelAnimationFrame(this.scrollRafId);
  }

  private queueProgressUpdate(): void {
    if (this.scrollRafId !== null) return;
    this.scrollRafId = requestAnimationFrame(() => {
      this.scrollRafId = null;
      const progress = document.getElementById('scrollProgress');
      if (!progress) return;
      const root = document.documentElement;
      const docHeight = root.scrollHeight - root.clientHeight;
      const ratio = docHeight > 0 ? Math.min(1, Math.max(0, window.scrollY / docHeight)) : 0;
      // transform (not width) so the bar never triggers layout while scrolling
      progress.style.transform = `scaleX(${ratio})`;
    });
  }

  private setupRevealObserver(): void {
    // One observer for the app's lifetime (it used to create a new one on every DOM change)
    this.revealObserver = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('visible');
          this.revealObserver?.unobserve(entry.target);
        }
      });
    }, { threshold: 0.1, rootMargin: '0px 0px -40px 0px' });

    const scan = () => {
      this.revealScanQueued = false;
      document.querySelectorAll('.reveal:not(.visible):not([data-reveal-observed])').forEach((el) => {
        el.setAttribute('data-reveal-observed', '');
        this.revealObserver!.observe(el);
      });
    };

    scan();
    // New .reveal elements appear on route changes; batch DOM mutations into one scan per frame
    this.domObserver = new MutationObserver(() => {
      if (this.revealScanQueued) return;
      this.revealScanQueued = true;
      requestAnimationFrame(scan);
    });
    this.domObserver.observe(document.body, { childList: true, subtree: true });
  }
}
