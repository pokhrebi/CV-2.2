import { Component, ElementRef, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { Subscription } from 'rxjs';
import { ConsentService } from '../../core/services/consent.service';
import { AnalyticsService } from '../../core/services/analytics.service';

@Component({
    selector: 'app-cookie-consent',
    template: `
    @if (showBanner) {
      <section class="cookie-banner" role="region" aria-labelledby="cookie-title" tabindex="-1" #panel
        (keydown.escape)="showPreferences ? closePreferences() : null">
        <h2 id="cookie-title" class="cookie-title">{{ showPreferences ? 'Cookie, ad & analytics preferences' : 'Your privacy choices' }}</h2>

        @if (!showPreferences) {
          <p class="cookie-text">
            This site uses cookies for ads (Google AdSense) and for analytics (Google Analytics and Microsoft
            Clarity), which show me how visitors use the site, including recordings of clicks and scrolling,
            so I can improve it. Ads are personalized only if you accept; "Reject" turns off ads and analytics.
            See the <a routerLink="/privacy" class="cookie-link">Privacy Policy</a>.
          </p>
          <div class="cookie-actions">
            <button type="button" (click)="customize()" class="cookie-btn cookie-btn-ghost">Customize</button>
            <button type="button" (click)="reject()" class="cookie-btn cookie-btn-secondary">Reject non-essential</button>
            <button type="button" (click)="acceptAll()" class="cookie-btn cookie-btn-accept">Accept all</button>
          </div>
        } @else {
          <form class="cookie-prefs" (ngSubmit)="savePreferences()">
            <div class="cookie-pref">
              <input type="checkbox" id="pref-essential" checked disabled aria-describedby="pref-essential-desc" />
              <div>
                <label for="pref-essential">Strictly necessary <span class="cookie-badge">Always on</span></label>
                <p id="pref-essential-desc">Your theme choice, this consent record and, if you sign in, the Firebase sign-in session.</p>
              </div>
            </div>
            <div class="cookie-pref">
              <input type="checkbox" id="pref-analytics" name="analytics" [(ngModel)]="analyticsChoice"
                aria-describedby="pref-analytics-desc" />
              <div>
                <label for="pref-analytics">Analytics</label>
                <p id="pref-analytics-desc">Google Analytics and Microsoft Clarity measure which pages are visited, for how long, from which
                  country and city, device and referring site, and record clicks, scrolling and mouse movement (form fields are masked).
                  Used only to improve the site, never for ads.</p>
              </div>
            </div>
            <div class="cookie-pref">
              <input type="checkbox" id="pref-ads" name="ads" [(ngModel)]="adsChoice"
                (ngModelChange)="onAdsToggle($event)" aria-describedby="pref-ads-desc" />
              <div>
                <label for="pref-ads">Advertising (Google AdSense)</label>
                <p id="pref-ads-desc">Shows ads that fund the site. Google may use cookies for frequency capping, fraud prevention and measurement.</p>
              </div>
            </div>
            <div class="cookie-pref">
              <input type="checkbox" id="pref-personal" name="personalized" [(ngModel)]="personalizedChoice"
                [disabled]="!adsChoice || gpc" aria-describedby="pref-personal-desc" />
              <div>
                <label for="pref-personal">Personalized ads</label>
                <p id="pref-personal-desc">
                  Lets Google tailor ads using your activity on other sites (counts as "sharing" under California law).
                  @if (gpc) {
                    <strong>Off: your browser sends a Global Privacy Control signal, which we honor.</strong>
                  }
                </p>
              </div>
            </div>
            <div class="cookie-actions">
              <button type="button" (click)="closePreferences()" class="cookie-btn cookie-btn-ghost">Cancel</button>
              <button type="submit" class="cookie-btn cookie-btn-accept">Save choices</button>
            </div>
          </form>
        }
      </section>
    }
    `,
    styles: [`
    .cookie-banner {
      position: fixed;
      bottom: 1.25rem;
      right: 1.25rem;
      max-width: 460px;
      max-height: calc(100vh - 2.5rem);
      overflow-y: auto;
      background: var(--bg);
      border: 1px solid var(--line);
      border-radius: var(--radius);
      box-shadow: 0 8px 30px rgba(0, 0, 0, 0.12);
      padding: 1.1rem 1.25rem;
      z-index: 1000;
      animation: slideUp 0.35s ease-out;
    }
    .cookie-banner:focus { outline: none; }

    @keyframes slideUp {
      from { transform: translateY(20px); opacity: 0; }
      to { transform: translateY(0); opacity: 1; }
    }

    .cookie-title {
      font-family: inherit;
      font-size: 0.95rem;
      font-weight: 600;
      margin: 0 0 0.5rem;
      color: var(--text);
    }

    .cookie-text, .cookie-pref p {
      font-size: 0.82rem;
      line-height: 1.5;
      color: var(--text-muted);
      margin: 0;
    }

    .cookie-link {
      color: var(--text);
      text-decoration: underline;
      border-bottom: none;
    }

    .cookie-prefs { display: flex; flex-direction: column; gap: 0.85rem; }
    .cookie-pref { display: flex; gap: 0.7rem; align-items: flex-start; }
    .cookie-pref input { width: 20px; height: 20px; margin-top: 0.1rem; flex-shrink: 0; accent-color: var(--accent); }
    .cookie-pref label { font-size: 0.88rem; font-weight: 600; color: var(--text); display: block; margin-bottom: 0.15rem; }
    .cookie-badge {
      font-size: 0.68rem; font-weight: 500; margin-left: 0.35rem; padding: 0.1rem 0.4rem;
      border: 1px solid var(--line); border-radius: 999px; color: var(--text-muted);
    }

    .cookie-actions {
      display: flex;
      flex-wrap: wrap;
      justify-content: flex-end;
      gap: 0.5rem;
      margin-top: 0.9rem;
    }

    .cookie-btn {
      font-size: 0.82rem;
      font-weight: 600;
      letter-spacing: 0.02em;
      padding: 0.55rem 1rem;
      min-height: 44px;
      min-width: 44px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      border-radius: var(--radius);
      transition: opacity 0.2s ease;
      cursor: pointer;
      touch-action: manipulation;
      -webkit-tap-highlight-color: transparent;
    }

    /* "Reject" is as prominent and easy to press as "Accept" (no dark patterns). */
    .cookie-btn-accept, .cookie-btn-secondary {
      background: var(--accent);
      color: var(--bg);
      border: 1px solid var(--accent);
    }
    .cookie-btn-ghost {
      background: transparent;
      color: var(--text);
      border: 1px solid var(--line);
    }
    .cookie-btn:hover { opacity: 0.88; }

    @media (max-width: 860px) {
      .cookie-banner {
        left: 1rem;
        right: 1rem;
        bottom: calc(var(--sab, 0px) + 5rem);
        max-width: none;
        max-height: calc(100vh - 7rem);
      }
      .cookie-actions .cookie-btn { flex: 1 1 auto; }
    }
  `],
    standalone: false
})
export class CookieConsentComponent implements OnInit, OnDestroy {
  @ViewChild('panel') panel?: ElementRef<HTMLElement>;

  showBanner = false;
  showPreferences = false;
  adsChoice = true;
  personalizedChoice = false;
  analyticsChoice = true;

  private subs = new Subscription();
  private bannerTimer?: ReturnType<typeof setTimeout>;

  constructor(private consent: ConsentService, private analytics: AnalyticsService) {}

  get gpc(): boolean {
    return this.consent.gpc;
  }

  ngOnInit(): void {
    this.subs.add(this.consent.showBanner$.subscribe(v => (this.showBanner = v)));
    this.subs.add(this.consent.showPreferences$.subscribe(v => {
      const opening = v && !this.showPreferences;
      this.showPreferences = v;
      if (v) this.syncChoices();
      if (opening) this.focusPanel();
    }));

    // Also ask visitors who chose before analytics were added to the site
    const needsAnalyticsChoice = this.analytics.configured && typeof this.consent.state?.analytics !== 'boolean';
    if (typeof window !== 'undefined' && (!this.consent.hasChosen || needsAnalyticsChoice)) {
      // Short delay so the banner doesn't compete with the first paint
      this.bannerTimer = setTimeout(() => this.consent.showBanner$.next(true), 1200);
    }
  }

  ngOnDestroy(): void {
    this.subs.unsubscribe();
    if (this.bannerTimer) clearTimeout(this.bannerTimer);
  }

  acceptAll(): void {
    this.consent.acceptAll();
  }

  reject(): void {
    this.consent.rejectNonEssential();
  }

  customize(): void {
    this.consent.showPreferences$.next(true);
  }

  onAdsToggle(enabled: boolean): void {
    if (!enabled) this.personalizedChoice = false;
  }

  closePreferences(): void {
    this.consent.showPreferences$.next(false);
    // Opened from the footer after a choice was already made: close the whole panel
    if (this.consent.hasChosen) this.consent.showBanner$.next(false);
  }

  savePreferences(): void {
    this.consent.save(this.adsChoice, this.personalizedChoice && !this.gpc, this.analyticsChoice);
  }

  private syncChoices(): void {
    const s = this.consent.state;
    this.adsChoice = s ? s.ads : true;
    this.personalizedChoice = s ? s.personalizedAds && !this.gpc : false;
    this.analyticsChoice = typeof s?.analytics === 'boolean' ? s.analytics : this.analytics.defaultAllowed;
  }

  private focusPanel(): void {
    setTimeout(() => this.panel?.nativeElement.focus());
  }
}
