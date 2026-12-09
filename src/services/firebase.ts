import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithRedirect,
  getRedirectResult,
  signOut,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  sendEmailVerification,
  reload,
  setPersistence,
  browserSessionPersistence,
  browserLocalPersistence,
  inMemoryPersistence,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  initializeFirestore,
  getFirestore,
  memoryLocalCache,
  persistentLocalCache,
  persistentMultipleTabManager,
  terminate,
  clearIndexedDbPersistence,
  doc,
  getDocFromServer,
  type FirestoreLocalCache,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { resolveRuntimeAuthDomain } from '../utils/authDomainLogic.ts';
import { createFirestoreSingleton } from '../utils/deviceSessionLogic.ts';
import { isFirestoreBackendUnavailableError } from '../utils/firestoreConnectivityLogic.ts';
import { getEffectiveDeviceMode } from './deviceSession.ts';

export const ACTIVE_DEVICE_MODE = getEffectiveDeviceMode();
export const RUNTIME_AUTH_DOMAIN = resolveRuntimeAuthDomain(
  firebaseConfig.authDomain,
  typeof window !== 'undefined' ? window.location : null
);

export const app =
  getApps().length > 0
    ? getApp()
    : initializeApp({
        ...firebaseConfig,
        authDomain: RUNTIME_AUTH_DOMAIN,
      });

function hasIndexedDbSupport(): boolean {
  try {
    return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined' && window.indexedDB !== null;
  } catch {
    return false;
  }
}

export const db = createFirestoreSingleton({
  app,
  databaseId: firebaseConfig.firestoreDatabaseId,
  supportsPersistentCache: hasIndexedDbSupport,
  createPersistentCache: (): FirestoreLocalCache =>
    persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
  createMemoryCache: (): FirestoreLocalCache => memoryLocalCache(),
  initializeFirestore: (firebaseApp, settings, databaseId) =>
    initializeFirestore(firebaseApp, settings, databaseId),
  getExistingFirestore: (firebaseApp, databaseId) =>
    getFirestore(firebaseApp, databaseId),
  onPersistentFallback: (err) => {
    console.warn('Persistent Firestore cache unavailable, using memory cache:', err);
  },
});

export const auth = getAuth(app);
export const authPersistenceReady: Promise<void> = setPersistence(
  auth,
  browserLocalPersistence
).catch(async (err) => {
  console.warn('Auth local persistence unavailable, falling back:', err);
  try {
    await setPersistence(auth, browserSessionPersistence);
  } catch {
    await setPersistence(auth, inMemoryPersistence).catch(() => {});
  }
});

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export interface GoogleRedirectResolution {
  user: FirebaseUser | null;
  error: unknown;
}

let googleRedirectResolutionPromise: Promise<GoogleRedirectResolution> | null = null;

/**
 * Resolves Firebase `getRedirectResult(auth)` strictly ONCE per page load after
 * auth persistence initialization completes, preventing duplicate runs in StrictMode
 * or across auth state re-evaluations.
 */
export const resolveGoogleRedirectResultOnce = (): Promise<GoogleRedirectResolution> => {
  if (!googleRedirectResolutionPromise) {
    googleRedirectResolutionPromise = (async () => {
      await authPersistenceReady;
      try {
        const result = await getRedirectResult(auth);
        return { user: result?.user ?? null, error: null };
      } catch (error) {
        console.error('Google Redirect Result Error:', error);
        return { user: null, error };
      }
    })();
  }
  return googleRedirectResolutionPromise;
};

// Google login via full-page OAuth Redirect (primary path — never uses Popup)
export const loginWithGoogle = async (): Promise<void> => {
  await authPersistenceReady;
  await signInWithRedirect(auth, googleProvider);
};

// Email & Password login
export const loginWithEmail = async (email: string, pass: string) => {
  await authPersistenceReady;
  return signInWithEmailAndPassword(auth, email, pass);
};

// Email & Password register (always triggers verification email)
export const registerWithEmail = async (email: string, pass: string, name: string) => {
  await authPersistenceReady;
  const cred = await createUserWithEmailAndPassword(auth, email, pass);
  if (name && cred.user) {
    await updateProfile(cred.user, { displayName: name });
  }
  if (cred.user && !cred.user.emailVerified) {
    try {
      await sendEmailVerification(cred.user);
    } catch (verErr) {
      console.warn('Could not send initial verification email:', verErr);
    }
  }
  return cred.user;
};

export const resendVerificationEmail = async () => {
  if (!auth.currentUser) {
    throw new Error('لا يوجد حساب مسجل الدخول حاليًا لإرسال رابط التحقق.');
  }
  await sendEmailVerification(auth.currentUser);
};

export const reloadCurrentAuthUser = async () => {
  if (!auth.currentUser) return null;
  await reload(auth.currentUser);
  return auth.currentUser;
};

// Sign out helper
export const logoutUser = async () => {
  return signOut(auth);
};

/**
 * Terminates Firestore and attempts to clear IndexedDB persistence.
 * Only succeeds if clearIndexedDbPersistence(db) completes without throwing.
 */
export async function wipeFirestoreLocalPersistence(): Promise<{
  success: boolean;
  errorMessage?: string;
}> {
  try {
    await terminate(db);
    await Promise.race([
      clearIndexedDbPersistence(db),
      new Promise<never>((_, reject) =>
        window.setTimeout(
          () =>
            reject(
              new Error(
                'IndexedDB persistence clear timed out (another tab may still hold an open database lock).'
              )
            ),
          4500
        )
      ),
    ]);
    return { success: true };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    console.warn('Firestore local persistence wipe did not complete:', msg);
    return { success: false, errorMessage: msg };
  }
}

// Validate connection to Firestore as per skill requirements
export async function testFirestoreConnection(): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return false;
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (isFirestoreBackendUnavailableError(error)) {
      console.warn('Firestore connection notice: Client operating in offline mode while connecting.');
      return false;
    }
    return true;
  }
}
