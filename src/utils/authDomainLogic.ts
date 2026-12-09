export interface RuntimeLocationLike {
  protocol?: string;
  host?: string;
  hostname?: string;
}

const FIREBASE_HOSTING_SUFFIXES = ['.firebaseapp.com', '.web.app'];

export function isFirebaseHostingDomain(hostOrHostname?: string | null): boolean {
  if (!hostOrHostname) return false;
  const cleanHost = hostOrHostname.trim().toLowerCase().split(':')[0];
  return FIREBASE_HOSTING_SUFFIXES.some((suffix) => cleanHost.endsWith(suffix));
}

/**
 * Determines whether the current browser location can safely use a same-origin
 * reverse proxy (`https://<current-host>/__/auth/*`) as Firebase `authDomain`.
 *
 * Firebase Auth JS SDK (`@firebase/auth`) hardcodes `https://` when building
 * `/__/auth/handler` and `/__/auth/iframe` URLs (unless the Auth Emulator is
 * explicitly configured). Therefore, same-origin `authDomain` requires `https:`.
 */
export function isSameOriginAuthProxyEligible(
  location?: RuntimeLocationLike | null
): boolean {
  if (!location) return false;
  const protocol = (location.protocol || '').toLowerCase();
  const host = (location.host || '').trim();
  return protocol === 'https:' && host.length > 0;
}

/**
 * Resolves the Firebase `authDomain` at runtime:
 * - On HTTPS origins (`ais-dev-*.run.app`, `ais-pre-*.run.app`, custom domains),
 *   returns `location.host` so `/__/auth/handler` and `/__/auth/iframe` execute
 *   same-origin with the app and avoid Third-Party Storage Partitioning.
 * - On plain HTTP origins (`http://localhost:3000`) or SSR/Node tests, retains
 *   `configuredAuthDomain` so `@firebase/auth` doesn't attempt `https://localhost`.
 */
export function resolveRuntimeAuthDomain(
  configuredAuthDomain: string,
  location?: RuntimeLocationLike | null
): string {
  const fallback = (configuredAuthDomain || '').trim();
  if (!isSameOriginAuthProxyEligible(location)) {
    return fallback;
  }
  return location!.host!.trim();
}
