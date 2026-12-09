import firebaseConfig from '../../firebase-applet-config.json';
import {
  type DeviceMode,
  type LocalCacheState,
  type OfflineTtlState,
  type LegacyCollectionKey,
  type LegacyStorageAuditSummary,
  computeNextCacheStateAfterWipe,
  inspectLegacyStorageRecords,
} from '../utils/deviceSessionLogic.ts';

const DEVICE_MODE_KEY = 'church_device_mode_v1';
const SHARED_TAB_CONFIRMED_KEY = 'church_shared_tab_confirmed_v1';
const CACHE_STATE_KEY = 'church_local_cache_state_v1';
const OFFLINE_TTL_KEY = 'church_offline_ttl_v1';
const BROADCAST_CHANNEL_NAME = 'church_session_control_v1';
const STORAGE_BROADCAST_KEY = 'church_session_broadcast_v1';

export const LEGACY_STORAGE_KEYS: Record<LegacyCollectionKey, string> = {
  stages: 'kafrasad_stages_v2',
  classes: 'kafrasad_classes_v2',
  students: 'kafrasad_students_v2',
  attendanceRecords: 'kafrasad_attendance_v2',
  visitationNotes: 'kafrasad_visitation_v2',
};

const TAB_ID = `tab_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

export type SessionBroadcastPayload =
  | { type: 'PREPARE_WIPE_AND_TERMINATE'; requestId: string }
  | { type: 'WIPE_ACK'; requestId: string }
  | { type: 'FORCE_LOCK_RELOAD' };

export type SessionBroadcastMessage = SessionBroadcastPayload & { senderId: string };

export function getStoredDeviceMode(): DeviceMode | null {
  try {
    const val = localStorage.getItem(DEVICE_MODE_KEY);
    if (val === 'personal' || val === 'shared') return val;
    return null;
  } catch {
    return null;
  }
}

export function getEffectiveDeviceMode(): DeviceMode {
  return 'personal';
}

export function isSharedTabConfirmed(): boolean {
  try {
    return sessionStorage.getItem(SHARED_TAB_CONFIRMED_KEY) === '1';
  } catch {
    return false;
  }
}

export function confirmDeviceModeSelection(mode: DeviceMode): void {
  try {
    localStorage.setItem(DEVICE_MODE_KEY, mode);
    if (mode === 'shared') {
      sessionStorage.setItem(SHARED_TAB_CONFIRMED_KEY, '1');
    } else {
      sessionStorage.removeItem(SHARED_TAB_CONFIRMED_KEY);
    }
  } catch (err) {
    console.warn('Unable to persist device mode preference:', err);
  }
}

export function resetSharedTabConfirmation(): void {
  try {
    sessionStorage.removeItem(SHARED_TAB_CONFIRMED_KEY);
  } catch {
    // ignore storage restriction
  }
}

export function getLocalCacheState(): LocalCacheState {
  try {
    const raw = localStorage.getItem(CACHE_STATE_KEY);
    if (!raw) {
      return { status: 'clean', ownerUid: null, updatedAt: 0 };
    }
    const parsed = JSON.parse(raw) as Partial<LocalCacheState>;
    const status =
      parsed.status === 'active' || parsed.status === 'wipe_pending' ? parsed.status : 'clean';
    return {
      status,
      ownerUid: typeof parsed.ownerUid === 'string' ? parsed.ownerUid : null,
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : 0,
      lastError: typeof parsed.lastError === 'string' ? parsed.lastError : undefined,
    };
  } catch {
    return { status: 'clean', ownerUid: null, updatedAt: 0 };
  }
}

export function setLocalCacheState(next: LocalCacheState): void {
  try {
    localStorage.setItem(CACHE_STATE_KEY, JSON.stringify(next));
  } catch (err) {
    console.warn('Unable to write cache state:', err);
  }
}

export function markCacheActive(uid: string): void {
  setLocalCacheState({
    status: 'active',
    ownerUid: uid,
    updatedAt: Date.now(),
  });
}

export function markCacheWipePending(ownerUid: string | null, reason?: string): LocalCacheState {
  const next: LocalCacheState = {
    status: 'wipe_pending',
    ownerUid,
    updatedAt: Date.now(),
    lastError: reason,
  };
  setLocalCacheState(next);
  return next;
}

export function finalizeCacheWipeResult(wipeSucceeded: boolean, errorMessage?: string): LocalCacheState {
  const current = getLocalCacheState();
  const next = computeNextCacheStateAfterWipe(current, wipeSucceeded, Date.now(), errorMessage);
  setLocalCacheState(next);
  return next;
}

export function getOfflineTtlState(): OfflineTtlState | null {
  try {
    const raw = localStorage.getItem(OFFLINE_TTL_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<OfflineTtlState>;
    if (
      typeof parsed.uid !== 'string' ||
      typeof parsed.lastVerifiedAt !== 'number' ||
      typeof parsed.maxSeenTimestamp !== 'number'
    ) {
      return null;
    }
    return {
      uid: parsed.uid,
      lastVerifiedAt: parsed.lastVerifiedAt,
      maxSeenTimestamp: parsed.maxSeenTimestamp,
    };
  } catch {
    return null;
  }
}

export function recordServerVerifiedTtl(uid: string, nowMs = Date.now()): void {
  try {
    const prev = getOfflineTtlState();
    const maxSeen = prev && prev.uid === uid ? Math.max(prev.maxSeenTimestamp, nowMs) : nowMs;
    const next: OfflineTtlState = {
      uid,
      lastVerifiedAt: nowMs,
      maxSeenTimestamp: maxSeen,
    };
    localStorage.setItem(OFFLINE_TTL_KEY, JSON.stringify(next));
  } catch {
    // ignore storage error
  }
}

export function updateMaxSeenTimestamp(uid: string, nowMs = Date.now()): void {
  try {
    const prev = getOfflineTtlState();
    if (!prev || prev.uid !== uid) return;
    if (nowMs > prev.maxSeenTimestamp) {
      localStorage.setItem(
        OFFLINE_TTL_KEY,
        JSON.stringify({ ...prev, maxSeenTimestamp: nowMs })
      );
    }
  } catch {
    // ignore storage error
  }
}

export function clearOfflineTtlState(): void {
  try {
    localStorage.removeItem(OFFLINE_TTL_KEY);
  } catch {
    // ignore
  }
}

// --- Multi-tab coordination (used ONLY to ask other tabs to close listeners/terminate) ---
export function postSessionBroadcast(message: SessionBroadcastPayload): void {
  const fullMsg: SessionBroadcastMessage = { ...message, senderId: TAB_ID };
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
      ch.postMessage(fullMsg);
      ch.close();
    }
  } catch {
    // ignore BroadcastChannel error
  }
  try {
    localStorage.setItem(
      STORAGE_BROADCAST_KEY,
      JSON.stringify({ ...fullMsg, nonce: `${Date.now()}_${Math.random()}` })
    );
  } catch {
    // ignore storage error
  }
}

export function subscribeSessionBroadcast(
  handler: (msg: SessionBroadcastMessage) => void
): () => void {
  let ch: BroadcastChannel | null = null;
  if (typeof BroadcastChannel !== 'undefined') {
    try {
      ch = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
      ch.onmessage = (event) => {
        const data = event.data as SessionBroadcastMessage | undefined;
        if (data && data.senderId !== TAB_ID) {
          handler(data);
        }
      };
    } catch {
      ch = null;
    }
  }

  const onStorage = (event: StorageEvent) => {
    if (event.key !== STORAGE_BROADCAST_KEY || !event.newValue) return;
    try {
      const data = JSON.parse(event.newValue) as SessionBroadcastMessage;
      if (data && data.senderId !== TAB_ID) {
        handler(data);
      }
    } catch {
      // ignore malformed
    }
  };

  window.addEventListener('storage', onStorage);

  return () => {
    window.removeEventListener('storage', onStorage);
    if (ch) {
      try {
        ch.close();
      } catch {
        // ignore
      }
    }
  };
}

/**
 * Coordinates closing other open tabs' Firestore listeners and waits briefly for ACKs
 * BEFORE attempting clearIndexedDbPersistence. ACKs are NEVER treated as proof of wipe.
 */
export function coordinateTabsBeforeWipe(timeoutMs = 450): Promise<void> {
  return new Promise((resolve) => {
    const requestId = `wipe_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    let settled = false;
    const timer = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        unsub();
        resolve();
      }
    }, timeoutMs);

    const unsub = subscribeSessionBroadcast((msg) => {
      if (msg.type === 'WIPE_ACK' && msg.requestId === requestId && !settled) {
        // Give any additional tabs a brief moment to finish terminating
        window.setTimeout(() => {
          if (!settled) {
            settled = true;
            window.clearTimeout(timer);
            unsub();
            resolve();
          }
        }, 100);
      }
    });

    postSessionBroadcast({ type: 'PREPARE_WIPE_AND_TERMINATE', requestId });
  });
}

let activeBootWipePromise: Promise<{ success: boolean; errorMessage?: string }> | null = null;

/**
 * Boot-time fail-closed wipe helper: runs BEFORE AuthenticatedApp / firebase.ts loads.
 * Targets the [DEFAULT] FirebaseApp IndexedDB store so clearIndexedDbPersistence wipes
 * the actual firestore/[DEFAULT]/... database used by the app.
 */
export async function attemptBootPersistenceWipe(): Promise<{
  success: boolean;
  errorMessage?: string;
}> {
  if (activeBootWipePromise) {
    return activeBootWipePromise;
  }

  activeBootWipePromise = (async () => {
    await coordinateTabsBeforeWipe(450);

    const [
      { initializeApp, getApps, deleteApp },
      { initializeFirestore, getFirestore, memoryLocalCache, terminate, clearIndexedDbPersistence },
    ] = await Promise.all([import('firebase/app'), import('firebase/firestore')]);

    const existingDefault = getApps().find((a) => a.name === '[DEFAULT]');
    const tempApp = existingDefault || initializeApp(firebaseConfig);

    try {
      const targetDb = existingDefault
        ? getFirestore(existingDefault, firebaseConfig.firestoreDatabaseId)
        : initializeFirestore(
            tempApp,
            { localCache: memoryLocalCache(), experimentalForceLongPolling: true },
            firebaseConfig.firestoreDatabaseId
          );
      await terminate(targetDb);
      await Promise.race([
        clearIndexedDbPersistence(targetDb),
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
      if (!existingDefault) {
        await deleteApp(tempApp).catch(() => {});
      }
      clearOfflineTtlState();
      finalizeCacheWipeResult(true);
      return { success: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!existingDefault) {
        await deleteApp(tempApp).catch(() => {});
      }
      finalizeCacheWipeResult(false, msg);
      return { success: false, errorMessage: msg };
    } finally {
      activeBootWipePromise = null;
    }
  })();

  return activeBootWipePromise;
}

// --- Legacy kafrasad_* localStorage safety inspection (NEVER silently deletes unsynced data) ---
export function hasAnyLegacyStorageKeys(): boolean {
  try {
    return Object.values(LEGACY_STORAGE_KEYS).some((k) => {
      const val = localStorage.getItem(k);
      return Boolean(val && val !== '[]');
    });
  } catch {
    return false;
  }
}

export function readRawLegacyStoragePayload(): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, storageKey] of Object.entries(LEGACY_STORAGE_KEYS)) {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        out[key] = JSON.parse(raw);
      }
    } catch {
      const raw = localStorage.getItem(storageKey);
      if (raw) out[`${key}_raw`] = raw;
    }
  }
  return out;
}

export function inspectAndCleanLegacyStorageKeys(
  cloudIdsByKey: Record<LegacyCollectionKey, Set<string>>
): LegacyStorageAuditSummary {
  const entries = (Object.entries(LEGACY_STORAGE_KEYS) as Array<[LegacyCollectionKey, string]>).map(
    ([key, storageKey]) => {
      let rawValue: string | null = null;
      try {
        rawValue = localStorage.getItem(storageKey);
      } catch {
        rawValue = null;
      }
      return { key, storageKey, rawValue };
    }
  );

  const summary = inspectLegacyStorageRecords(entries, cloudIdsByKey);

  // ONLY remove keys explicitly verified safe (empty or 100% synced in Firestore)
  for (const res of summary.results) {
    if (res.safeToRemove) {
      try {
        localStorage.removeItem(res.storageKey);
      } catch {
        // ignore storage error
      }
    }
  }

  return summary;
}
