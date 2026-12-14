import { Injectable, Injector, NgZone } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import type { AuthService } from './auth.service';
import type { FirebaseService } from './firebase.service';

export interface SessionUser {
  name: string;
  email: string;
  isAdmin: boolean;
}

/**
 * The app shell's view of sign-in, without Firebase in the initial bundle.
 *
 * Firebase (≈550 KB) is only downloaded when it is needed: on blog pages (which import it
 * themselves), when someone clicks "Sign in", or shortly after start-up for visitors who were
 * signed in last time (a small flag in localStorage), so the footer can show their session.
 */
@Injectable({ providedIn: 'root' })
export class SessionService {
  private static readonly HINT_KEY = 'bp_signed_in';

  readonly user$ = new BehaviorSubject<SessionUser | null>(null);
  readonly showAuthModal$ = new BehaviorSubject<boolean>(false);

  private loading?: Promise<{ auth: AuthService; firebase: FirebaseService }>;

  constructor(private injector: Injector, private zone: NgZone) {
    if (typeof window === 'undefined') return;
    let hint = false;
    try { hint = localStorage.getItem(SessionService.HINT_KEY) === '1'; } catch { /* storage blocked */ }
    if (hint) {
      const idle = (window as any).requestIdleCallback || ((cb: () => void) => setTimeout(cb, 1500));
      idle(() => this.load());
    }
  }

  openAuthModal(): void {
    this.load(); // start downloading Firebase while the dialog opens
    this.showAuthModal$.next(true);
  }

  closeAuthModal(): void {
    this.showAuthModal$.next(false);
  }

  async signOut(): Promise<void> {
    const { auth, firebase } = await this.load();
    await auth.signOut();
    await firebase.logOut();
  }

  /** Loads the Firebase-backed services once and mirrors the signed-in user into user$. */
  load(): Promise<{ auth: AuthService; firebase: FirebaseService }> {
    if (!this.loading) {
      this.loading = Promise.all([import('./firebase.service'), import('./auth.service')]).then(async ([fb, au]) => {
        const firebase = this.injector.get(fb.FirebaseService);
        const auth = this.injector.get(au.AuthService);
        // currentUser$ starts as null; wait until Firebase has restored any saved session
        try { await firebase.auth.authStateReady(); } catch { /* older SDK: first emission is enough */ }
        firebase.currentUser$.subscribe((user) => {
          this.zone.run(() => {
            this.user$.next(user ? {
              name: user.displayName || user.email || 'Signed in',
              email: user.email || '',
              isAdmin: firebase.isAdmin(user)
            } : null);
          });
          try {
            if (user) localStorage.setItem(SessionService.HINT_KEY, '1');
            else localStorage.removeItem(SessionService.HINT_KEY);
          } catch { /* storage blocked */ }
        });
        return { auth, firebase };
      });
    }
    return this.loading;
  }
}
