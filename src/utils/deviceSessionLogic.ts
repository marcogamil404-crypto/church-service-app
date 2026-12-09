/**
 * Pure decision logic for Step 2.1: Device mode selection, fail-closed local cache wipe state,
 * operational offline TTL checks, account switch isolation, and legacy localStorage safety checks.
 * Zero browser-global or Firebase SDK imports so it can be deterministically unit-tested.
 */

export type DeviceMode = 'shared' | 'personal';
export type LocalCacheStatus = 'clean' | 'active' | 'wipe_pending';

export interface LocalCacheState {
  status: LocalCacheStatus;
  ownerUid: string | null;
  updatedAt: number;
  lastError?: string;
}

export interface OfflineTtlState {
  uid: string;
  lastVerifiedAt: number;
  maxSeenTimestamp: number;
}

export const OFFLINE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days (operational only)
export const CLOCK_SKEW_TOLERANCE_MS = 5 * 60 * 1000; // 5 minutes tolerance
export const SHARED_IDLE_TIMEOUT_MS = 20 * 60 * 1000; // 20 minutes inactivity on shared devices

export type BootGateDecision =
  | 'blocked_wipe_pending'
  | 'ready';

export function evaluateBootGate(
  _storedDeviceMode: DeviceMode | null,
  _sharedConfirmedInTab: boolean,
  cacheState: LocalCacheState
): BootGateDecision {
  // Fail-closed: NEVER proceed into app/Firebase auth flow while a wipe is pending
  if (cacheState.status === 'wipe_pending') {
    return 'blocked_wipe_pending';
  }

  return 'ready';
}

export interface FirestoreSingletonDeps<TApp, TDb, TCache> {
  app: TApp;
  databaseId: string;
  supportsPersistentCache: () => boolean;
  createPersistentCache: () => TCache;
  createMemoryCache: () => TCache;
  initializeFirestore: (app: TApp, settings: { localCache: TCache; experimentalForceLongPolling: boolean }, databaseId: string) => TDb;
  getExistingFirestore: (app: TApp, databaseId: string) => TDb;
  onPersistentFallback?: (error: unknown) => void;
}

/**
 * Initializes a single Firestore instance defaulting to persistentLocalCache,
 * gracefully falling back once to memoryLocalCache if persistent storage is
 * unsupported or throws (e.g. disabled IndexedDB / private browsing), and
 * never creates duplicate DB instances.
 */
export function createFirestoreSingleton<TApp, TDb, TCache>(
  deps: FirestoreSingletonDeps<TApp, TDb, TCache>
): TDb {
  const {
    app,
    databaseId,
    supportsPersistentCache,
    createPersistentCache,
    createMemoryCache,
    initializeFirestore,
    getExistingFirestore,
    onPersistentFallback,
  } = deps;

  let canPersist = false;
  try {
    canPersist = supportsPersistentCache();
  } catch {
    canPersist = false;
  }

  if (canPersist) {
    try {
      const localCache = createPersistentCache();
      return initializeFirestore(
        app,
        {
          localCache,
          experimentalForceLongPolling: true,
        },
        databaseId
      );
    } catch (err) {
      onPersistentFallback?.(err);
      try {
        return initializeFirestore(
          app,
          {
            localCache: createMemoryCache(),
            experimentalForceLongPolling: true,
          },
          databaseId
        );
      } catch {
        return getExistingFirestore(app, databaseId);
      }
    }
  }

  try {
    return initializeFirestore(
      app,
      {
        localCache: createMemoryCache(),
        experimentalForceLongPolling: true,
      },
      databaseId
    );
  } catch {
    return getExistingFirestore(app, databaseId);
  }
}

export interface AccountSwitchEvaluation {
  allowed: boolean;
  action: 'allow' | 'require_wipe';
  reason?: 'wipe_pending' | 'different_account';
}

export function evaluateAccountSwitch(
  cacheState: LocalCacheState,
  deviceMode: DeviceMode,
  incomingUid: string | null
): AccountSwitchEvaluation {
  if (cacheState.status === 'wipe_pending') {
    return {
      allowed: false,
      action: 'require_wipe',
      reason: 'wipe_pending',
    };
  }

  if (
    deviceMode === 'personal' &&
    cacheState.ownerUid &&
    incomingUid &&
    cacheState.ownerUid !== incomingUid
  ) {
    return {
      allowed: false,
      action: 'require_wipe',
      reason: 'different_account',
    };
  }

  return {
    allowed: true,
    action: 'allow',
  };
}

export function computeNextCacheStateAfterWipe(
  previousState: LocalCacheState,
  wipeSucceeded: boolean,
  nowMs: number,
  errorMessage?: string
): LocalCacheState {
  if (wipeSucceeded) {
    return {
      status: 'clean',
      ownerUid: null,
      updatedAt: nowMs,
    };
  }

  return {
    status: 'wipe_pending',
    ownerUid: previousState.ownerUid,
    updatedAt: nowMs,
    lastError: errorMessage || 'تعذر إتمام مسح الكاش المحلي (clearIndexedDbPersistence).',
  };
}

export interface OfflineTtlEvaluation {
  valid: boolean;
  reason?: 'missing' | 'uid_mismatch' | 'clock_rollback' | 'expired';
  ageMs?: number;
}

/**
 * Operational TTL check only (NOT a security boundary against local storage/clock tampering).
 */
export function evaluateOfflineTtl(
  ttlState: OfflineTtlState | null,
  uid: string,
  nowMs: number
): OfflineTtlEvaluation {
  if (!ttlState) {
    return { valid: false, reason: 'missing' };
  }

  if (ttlState.uid !== uid) {
    return { valid: false, reason: 'uid_mismatch' };
  }

  if (nowMs + CLOCK_SKEW_TOLERANCE_MS < ttlState.maxSeenTimestamp) {
    return { valid: false, reason: 'clock_rollback' };
  }

  const ageMs = Math.max(0, nowMs - ttlState.lastVerifiedAt);
  if (ageMs > OFFLINE_TTL_MS) {
    return { valid: false, reason: 'expired', ageMs };
  }

  return { valid: true, ageMs };
}

export type LegacyCollectionKey =
  | 'stages'
  | 'classes'
  | 'students'
  | 'attendanceRecords'
  | 'visitationNotes';

export interface LegacyKeyAuditResult {
  key: LegacyCollectionKey;
  storageKey: string;
  localCount: number;
  unsyncedIds: string[];
  parseError: boolean;
  safeToRemove: boolean;
}

export interface LegacyStorageAuditSummary {
  results: LegacyKeyAuditResult[];
  allSafeToRemove: boolean;
  totalUnsyncedCount: number;
}

/**
 * Verifies whether legacy kafrasad_* localStorage mirrors contain any record IDs
 * missing from live Firestore data before allowing cleanup.
 */
export function inspectLegacyStorageRecords(
  rawEntries: Array<{ key: LegacyCollectionKey; storageKey: string; rawValue: string | null }>,
  cloudIdsByKey: Record<LegacyCollectionKey, Set<string>>
): LegacyStorageAuditSummary {
  const results: LegacyKeyAuditResult[] = [];
  let totalUnsyncedCount = 0;

  for (const entry of rawEntries) {
    if (!entry.rawValue) {
      results.push({
        key: entry.key,
        storageKey: entry.storageKey,
        localCount: 0,
        unsyncedIds: [],
        parseError: false,
        safeToRemove: true,
      });
      continue;
    }

    try {
      const parsed = JSON.parse(entry.rawValue);
      if (!Array.isArray(parsed)) {
        results.push({
          key: entry.key,
          storageKey: entry.storageKey,
          localCount: 0,
          unsyncedIds: [],
          parseError: true,
          safeToRemove: false,
        });
        totalUnsyncedCount += 1;
        continue;
      }

      if (parsed.length === 0) {
        results.push({
          key: entry.key,
          storageKey: entry.storageKey,
          localCount: 0,
          unsyncedIds: [],
          parseError: false,
          safeToRemove: true,
        });
        continue;
      }

      const cloudSet = cloudIdsByKey[entry.key] || new Set<string>();
      const unsyncedIds: string[] = [];

      for (const item of parsed) {
        const id = item && typeof item === 'object' ? (item as { id?: unknown }).id : undefined;
        if (typeof id !== 'string' || !id || !cloudSet.has(id)) {
          unsyncedIds.push(typeof id === 'string' && id ? id : 'unknown_id');
        }
      }

      totalUnsyncedCount += unsyncedIds.length;
      results.push({
        key: entry.key,
        storageKey: entry.storageKey,
        localCount: parsed.length,
        unsyncedIds,
        parseError: false,
        safeToRemove: unsyncedIds.length === 0,
      });
    } catch {
      totalUnsyncedCount += 1;
      results.push({
        key: entry.key,
        storageKey: entry.storageKey,
        localCount: 0,
        unsyncedIds: [],
        parseError: true,
        safeToRemove: false,
      });
    }
  }

  return {
    results,
    allSafeToRemove: results.every((r) => r.safeToRemove),
    totalUnsyncedCount,
  };
}
