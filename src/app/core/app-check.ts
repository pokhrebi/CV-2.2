import { FirebaseApp } from 'firebase/app';
import { initializeAppCheck, ReCaptchaV3Provider } from 'firebase/app-check';
import { environment } from '../../environments/environment';

/**
 * Firebase App Check: proves requests to Firestore come from this website (via invisible reCAPTCHA v3),
 * so scripts that copy the public Firebase config can't spam the database. Off until
 * environment.appCheckSiteKey is set; turn on enforcement in the Firebase console only after its
 * metrics show nearly all requests as verified.
 */
export function enableAppCheck(app: FirebaseApp): void {
  const siteKey = environment.appCheckSiteKey;
  if (!siteKey || typeof window === 'undefined') return;
  try {
    initializeAppCheck(app, { provider: new ReCaptchaV3Provider(siteKey), isTokenAutoRefreshEnabled: true });
  } catch (err) {
    // Already initialized for this app (e.g. hot reload)
    console.warn('App Check not started:', err);
  }
}
