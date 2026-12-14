import { Component, OnInit, OnDestroy, HostListener, NgZone, inject } from '@angular/core';
import { Router, NavigationEnd } from '@angular/router';
import { Subscription } from 'rxjs';
import { filter } from 'rxjs/operators';
import { AnalyticsService } from '../services/analytics.service';

@Component({
    selector: 'app-navbar',
    templateUrl: './navbar.component.html',
    standalone: false
})
export class NavbarComponent implements OnInit, OnDestroy {
  private readonly analytics = inject(AnalyticsService);
  menuOpen = false;
  isDark = false;
  scrolled = false;
  private routerSub?: Subscription;
  private lockedScrollY = 0;
  private scrollLocked = false;
  private menuOpener: HTMLElement | null = null;
  private readonly onScroll = () => this.checkScroll();
  private readonly onResize = () => {
    if (window.innerWidth > 860 && this.menuOpen) {
      this.zone.run(() => this.closeMenu());
    }
  };

  constructor(private router: Router, private zone: NgZone) {}

  ngOnInit(): void {
    const saved = localStorage.getItem('theme');
    if (saved === 'dark') {
      this.isDark = true;
      document.documentElement.setAttribute('data-theme', 'dark');
    } else {
      this.isDark = false;
      document.documentElement.removeAttribute('data-theme');
    }

    // Auto-close menu on navigation
    this.routerSub = this.router.events
      .pipe(filter(event => event instanceof NavigationEnd))
      .subscribe(() => {
        this.closeMenu();
      });

    this.scrolled = window.scrollY > 16;

    // Listen outside Angular so scrolling doesn't run change detection for the whole app;
    // only re-enter when the navbar's 'scrolled' state actually flips.
    this.zone.runOutsideAngular(() => {
      window.addEventListener('scroll', this.onScroll, { passive: true });
      window.addEventListener('resize', this.onResize, { passive: true });
    });
  }

  ngOnDestroy(): void {
    this.routerSub?.unsubscribe();
    window.removeEventListener('scroll', this.onScroll);
    window.removeEventListener('resize', this.onResize);
    this.unlockScroll(false);
  }

  @HostListener('window:keydown.escape')
  onEscape(): void {
    if (this.menuOpen) {
      this.closeMenu();
    }
  }

  private checkScroll(): void {
    const scrolled = window.scrollY > 16;
    if (scrolled !== this.scrolled) {
      this.zone.run(() => (this.scrolled = scrolled));
    }
  }

  toggleMenu(): void {
    if (this.menuOpen) {
      this.closeMenu();
      return;
    }
    this.menuOpener = document.activeElement as HTMLElement | null;
    this.menuOpen = true;
    this.lockScroll();
    // Move keyboard/screen-reader focus into the drawer once it is no longer inert.
    // The drawer fades in from visibility:hidden, which can't take focus until the transition starts; retry once.
    const focusClose = () => {
      const btn = document.querySelector<HTMLElement>('#mobile-nav-drawer .mobile-close-btn');
      btn?.focus({ preventScroll: true });
      return document.activeElement === btn;
    };
    setTimeout(() => { if (!focusClose()) setTimeout(focusClose, 280); }, 30);
  }

  closeMenu(): void {
    const wasOpen = this.menuOpen;
    this.menuOpen = false;
    this.unlockScroll(true);
    if (wasOpen && this.menuOpener && document.contains(this.menuOpener)) {
      const opener = this.menuOpener;
      setTimeout(() => opener.focus({ preventScroll: true }));
    }
    this.menuOpener = null;
  }

  /** Keep Tab inside the open drawer (it is aria-modal). */
  onDrawerKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Tab' || !this.menuOpen) return;
    const drawer = event.currentTarget as HTMLElement;
    const items = Array.from(drawer.querySelectorAll<HTMLElement>('a[href], button:not([disabled])'));
    if (!items.length) return;
    const first = items[0], last = items[items.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  }

  /**
   * Freeze the page behind the open menu. overflow:hidden alone is ignored by iOS Safari,
   * so the body is pinned with position:fixed at the current offset and restored on close.
   */
  private lockScroll(): void {
    if (typeof document === 'undefined' || this.scrollLocked) return;
    this.scrollLocked = true;
    this.lockedScrollY = window.scrollY;
    const body = document.body;
    document.documentElement.classList.add('scroll-locked');
    body.classList.add('mobile-menu-active');
    body.style.position = 'fixed';
    body.style.top = `-${this.lockedScrollY}px`;
    body.style.left = '0';
    body.style.right = '0';
    body.style.width = '100%';
  }

  private unlockScroll(restorePosition: boolean): void {
    if (typeof document === 'undefined' || !this.scrollLocked) return;
    this.scrollLocked = false;
    const body = document.body;
    document.documentElement.classList.remove('scroll-locked');
    body.classList.remove('mobile-menu-active');
    body.style.position = '';
    body.style.top = '';
    body.style.left = '';
    body.style.right = '';
    body.style.width = '';
    if (restorePosition) {
      // Jump back instantly (html has smooth scrolling) to where the reader was
      window.scrollTo({ top: this.lockedScrollY, left: 0, behavior: 'instant' as ScrollBehavior });
    }
  }

  toggleTheme(): void {
    this.isDark = !this.isDark;
    this.analytics.track('theme_change', { theme: this.isDark ? 'dark' : 'light' });
    if (this.isDark) {
      document.documentElement.setAttribute('data-theme', 'dark');
      localStorage.setItem('theme', 'dark');
    } else {
      document.documentElement.removeAttribute('data-theme');
      localStorage.setItem('theme', 'light');
    }
  }
}
