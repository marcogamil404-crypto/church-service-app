import test from 'node:test';
import assert from 'node:assert/strict';
import {
  OFFLINE_TTL_MS,
  CLOCK_SKEW_TOLERANCE_MS,
  evaluateBootGate,
  createFirestoreSingleton,
  evaluateAccountSwitch,
  computeNextCacheStateAfterWipe,
  evaluateOfflineTtl,
  inspectLegacyStorageRecords,
  type LocalCacheState,
} from './deviceSessionLogic';

const cleanCache: LocalCacheState = {
  status: 'clean',
  ownerUid: null,
  updatedAt: 1000,
};

test('Boot gate skips device selection and boots directly unless wipe is pending', () => {
  assert.equal(evaluateBootGate(null, false, cleanCache), 'ready');
  assert.equal(evaluateBootGate('shared', false, cleanCache), 'ready');
  assert.equal(evaluateBootGate('shared', true, cleanCache), 'ready');
  assert.equal(evaluateBootGate('personal', false, cleanCache), 'ready');
});

test('Boot gate is fail-closed: wipe_pending blocks entry regardless of deviceMode', () => {
  const wipePending: LocalCacheState = {
    status: 'wipe_pending',
    ownerUid: 'servant_a',
    updatedAt: 2000,
  };
  assert.equal(evaluateBootGate('personal', true, wipePending), 'blocked_wipe_pending');
  assert.equal(evaluateBootGate('shared', true, wipePending), 'blocked_wipe_pending');
  assert.equal(evaluateBootGate(null, false, wipePending), 'blocked_wipe_pending');
});

test('createFirestoreSingleton uses persistent cache by default and initializes Firestore strictly once', () => {
  let initCalls = 0;
  let fallbackCalled = false;
  const dbInstance = { kind: 'persistent-db' };

  const result = createFirestoreSingleton({
    app: { name: '[DEFAULT]' },
    databaseId: 'test-db',
    supportsPersistentCache: () => true,
    createPersistentCache: () => ({ type: 'persistent' }),
    createMemoryCache: () => ({ type: 'memory' }),
    initializeFirestore: (_app, settings) => {
      initCalls += 1;
      assert.equal(settings.localCache.type, 'persistent');
      return dbInstance;
    },
    getExistingFirestore: () => {
      throw new Error('Should not be called when initial init succeeds');
    },
    onPersistentFallback: () => {
      fallbackCalled = true;
    },
  });

  assert.equal(result, dbInstance);
  assert.equal(initCalls, 1);
  assert.equal(fallbackCalled, false);
});

test('createFirestoreSingleton falls back gracefully to memory cache when IndexedDB is unsupported or throws', () => {
  const memoryDb = { kind: 'memory-db' };
  let initCalls = 0;

  const unsupportedResult = createFirestoreSingleton({
    app: { name: '[DEFAULT]' },
    databaseId: 'test-db',
    supportsPersistentCache: () => false,
    createPersistentCache: () => {
      throw new Error('Should not create persistent cache when unsupported');
    },
    createMemoryCache: () => ({ type: 'memory' }),
    initializeFirestore: (_app, settings) => {
      initCalls += 1;
      assert.equal(settings.localCache.type, 'memory');
      return memoryDb;
    },
    getExistingFirestore: () => memoryDb,
  });

  assert.equal(unsupportedResult, memoryDb);
  assert.equal(initCalls, 1);

  let fallbackNotices = 0;
  let throwInitCalls = 0;
  const thrownResult = createFirestoreSingleton({
    app: { name: '[DEFAULT]' },
    databaseId: 'test-db',
    supportsPersistentCache: () => true,
    createPersistentCache: () => {
      throw new DOMException('Blocked IndexedDB', 'SecurityError');
    },
    createMemoryCache: () => ({ type: 'memory' }),
    initializeFirestore: (_app, settings) => {
      throwInitCalls += 1;
      assert.equal(settings.localCache.type, 'memory');
      return memoryDb;
    },
    getExistingFirestore: () => memoryDb,
    onPersistentFallback: () => {
      fallbackNotices += 1;
    },
  });

  assert.equal(thrownResult, memoryDb);
  assert.equal(fallbackNotices, 1);
  assert.equal(throwInitCalls, 1);
});

test('createFirestoreSingleton returns existing Firestore instance if already initialized without creating duplicates', () => {
  const existingDb = { kind: 'existing-db' };
  let getExistingCalls = 0;

  const res = createFirestoreSingleton({
    app: { name: '[DEFAULT]' },
    databaseId: 'test-db',
    supportsPersistentCache: () => true,
    createPersistentCache: () => ({ type: 'persistent' }),
    createMemoryCache: () => ({ type: 'memory' }),
    initializeFirestore: () => {
      throw new Error('Firestore has already been started');
    },
    getExistingFirestore: () => {
      getExistingCalls += 1;
      return existingDb;
    },
  });

  assert.equal(res, existingDb);
  assert.equal(getExistingCalls, 1);
});

test('Account switch blocks opening a different servant on personal cache until wiped', () => {
  const activeA: LocalCacheState = {
    status: 'active',
    ownerUid: 'servant_a',
    updatedAt: 3000,
  };

  assert.deepEqual(evaluateAccountSwitch(activeA, 'personal', 'servant_a'), {
    allowed: true,
    action: 'allow',
  });

  assert.deepEqual(evaluateAccountSwitch(activeA, 'personal', 'servant_b'), {
    allowed: false,
    action: 'require_wipe',
    reason: 'different_account',
  });
});

test('Failed clearIndexedDbPersistence keeps status in wipe_pending (never clears on failure)', () => {
  const pendingState: LocalCacheState = {
    status: 'wipe_pending',
    ownerUid: 'servant_a',
    updatedAt: 1000,
  };

  const afterFailure = computeNextCacheStateAfterWipe(
    pendingState,
    false,
    2000,
    'failed-precondition: another tab open'
  );
  assert.equal(afterFailure.status, 'wipe_pending');
  assert.equal(afterFailure.ownerUid, 'servant_a');

  const afterSuccess = computeNextCacheStateAfterWipe(afterFailure, true, 3000);
  assert.equal(afterSuccess.status, 'clean');
  assert.equal(afterSuccess.ownerUid, null);
});

test('Operational offline TTL rejects missing, mismatched UID, expired (>7d), and clock rollback', () => {
  const now = 1_700_000_000_000;
  assert.equal(evaluateOfflineTtl(null, 'u1', now).valid, false);
  assert.equal(evaluateOfflineTtl({ uid: 'u1', lastVerifiedAt: now, maxSeenTimestamp: now }, 'u2', now).reason, 'uid_mismatch');

  assert.equal(
    evaluateOfflineTtl({ uid: 'u1', lastVerifiedAt: now - OFFLINE_TTL_MS + 10_000, maxSeenTimestamp: now }, 'u1', now).valid,
    true
  );

  assert.equal(
    evaluateOfflineTtl({ uid: 'u1', lastVerifiedAt: now - OFFLINE_TTL_MS - 1, maxSeenTimestamp: now }, 'u1', now).reason,
    'expired'
  );

  assert.equal(
    evaluateOfflineTtl(
      { uid: 'u1', lastVerifiedAt: now - 1000, maxSeenTimestamp: now + CLOCK_SKEW_TOLERANCE_MS + 60_000 },
      'u1',
      now
    ).reason,
    'clock_rollback'
  );
});

test('Legacy localStorage audit marks synced mirrors safe to remove and protects any unsynced records', () => {
  const summarySafe = inspectLegacyStorageRecords(
    [
      { key: 'stages', storageKey: 'kafrasad_stages_v2', rawValue: JSON.stringify([{ id: 's1' }]) },
      { key: 'students', storageKey: 'kafrasad_students_v2', rawValue: null },
    ],
    {
      stages: new Set(['s1', 's2']),
      classes: new Set(),
      students: new Set(),
      attendanceRecords: new Set(),
      visitationNotes: new Set(),
    }
  );
  assert.equal(summarySafe.allSafeToRemove, true);
  assert.equal(summarySafe.totalUnsyncedCount, 0);

  const summaryUnsynced = inspectLegacyStorageRecords(
    [
      { key: 'stages', storageKey: 'kafrasad_stages_v2', rawValue: JSON.stringify([{ id: 's1' }]) },
      { key: 'attendanceRecords', storageKey: 'kafrasad_attendance_v2', rawValue: JSON.stringify([{ id: 'att_local_only' }]) },
    ],
    {
      stages: new Set(['s1']),
      classes: new Set(),
      students: new Set(),
      attendanceRecords: new Set(['att_cloud_1']),
      visitationNotes: new Set(),
    }
  );
  assert.equal(summaryUnsynced.allSafeToRemove, false);
  assert.equal(summaryUnsynced.totalUnsyncedCount, 1);
  assert.equal(summaryUnsynced.results[0].safeToRemove, true);
  assert.equal(summaryUnsynced.results[1].safeToRemove, false);
  assert.deepEqual(summaryUnsynced.results[1].unsyncedIds, ['att_local_only']);
});
