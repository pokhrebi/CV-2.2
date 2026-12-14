import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';

export interface ConsentState {
  version: 2;
  /** Show Google AdSense ads at all. false = no ad requests are made. */
  ads: boolean;
  /** Allow ads personalized from the visitor's browsing history (interest-based ads). */
  personalizedAds: boolean;
  /** Site analytics (Google Analytics 4, Microsoft Clarity). Missing = no choice made yet. */
  analytics?: boolean;
  updatedAt: string;
}

/**
 * Stores the visitor's advertising, analytics and cookie choices and applies the ad choice to Google AdSense
 * (AnalyticsService applies the analytics choice).
 *
 * Until a choice is made, only non-personalized (contextual) ads are requested.
 * "Reject" pauses all ad requests. A Global Privacy Control signal is treated as
 * an opt-out of personalized ads (sale/sharing under CCPA/CPRA) and cannot be overridden here.
 * The same rules run before AdSense loads, in the inline script in src/index.html.
 */
@Injectable({ providedIn: 'root' })
export class ConsentService {
  static readonly STORAGE_KEY = 'bp_consent_v2';
  private static readonly LEGACY_KEY = 'bp_cookie_ad_consent';

  readonly state$ = new BehaviorSubject<ConsentState | null>(this.read());
  readonly showBanner$ = new BehaviorSubject<boolean>(false);
  readonly showPreferences$ = new BehaviorSubject<boolean>(false);

  get state(): ConsentState | null {
    return this.state$.value;
  }

  /** Browser is sending a Global Privacy Control (opt-out of sale/sharing) signal. */
  get gpc(): boolean {
    return typeof navigator !== 'undefined' && (navigator as any).globalPrivacyControl === true;
  }

  get hasChosen(): boolean {
    return this.state !== null;
  }

  /** Ads may be requested (default yes, contextual only, until the visitor rejects them). */
  get adsAllowed(): boolean {
    return this.state ? this.state.ads : true;
  }

  get personalizedAllowed(): boolean {
    return !!this.state?.ads && !!this.state?.personalizedAds && !this.gpc;
  }

  acceptAll(): void {
    this.save(true, true, true);
  }

  rejectNonEssential(): void {
    this.save(false, false, false);
  }

  save(ads: boolean, personalizedAds: boolean, analytics?: boolean): void {
    const state: ConsentState = {
      version: 2,
      ads,
      personalizedAds: ads && personalizedAds,
      analytics: typeof analytics === 'boolean' ? analytics : this.state?.analytics,
      updatedAt: new Date().toISOString()
    };
    try {
      localStorage.setItem(ConsentService.STORAGE_KEY, JSON.stringify(state));
      localStorage.removeItem(ConsentService.LEGACY_KEY);
    } catch {
      // Storage blocked: the choice still applies for this page view.
    }
    this.state$.next(state);
    this.apply();
    this.showBanner$.next(false);
    this.showPreferences$.next(false);
  }

  openPreferences(): void {
    this.showBanner$.next(true);
    this.showPreferences$.next(true);
  }

  /** Push the current choice to the AdSense tag. */
  apply(): void {
    if (typeof window === 'undefined') return;
    const w = window as any;
    w.adsbygoogle = w.adsbygoogle || [];
    w.adsbygoogle.pauseAdRequests = this.adsAllowed ? 0 : 1;
    w.adsbygoogle.requestNonPersonalizedAds = this.personalizedAllowed ? 0 : 1;
  }

  private read(): ConsentState | null {
    try {
      const raw = localStorage.getItem(ConsentService.STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed && parsed.version === 2 && typeof parsed.ads === 'boolean') {
        return parsed as ConsentState;
      }
    } catch {
      // ignore unreadable storage
    }
    return null;
  }
}
