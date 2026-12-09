import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyManualConflictResolution,
  canWriteInDeviceMode,
  detectAttendanceConflict,
  detectGenericEntityConflict,
  enqueueOrCoalesceOutboxItem,
  evaluateLogoutWithOutbox,
  guardSensitiveOfflineOperation,
  OutboxItem,
  prepareStudentResolutionPayload,
  processOutboxQueue,
  resolveEffectiveOperationMode,
  validateStudentPayloadReferences,
} from './offlineOutboxLogic.ts';
import { AttendanceRecord, Family, Student, User } from '../types/church.ts';

const adminUser: User = {
  id: 'adm_1',
  name: 'أمين الخدمة',
  username: 'admin@church.org',
  phone: '01200000000',
  role: 'admin',
  assignedStageIds: [],
  isActive: true,
  createdAt: '2026-01-01T00:00:00Z',
};

const servantUser: User = {
  id: 'srv_1',
  name: 'خادم ابتدائي',
  username: 'servant@church.org',
  phone: '01200000002',
  role: 'servant',
  assignedStageIds: ['stage_prim_a'],
  assignedClassIds: ['cls_1'],
  assignedServiceGroups: ['primary_a'],
  isActive: true,
  createdAt: '2026-01-01T00:00:00Z',
};

test('canWriteInDeviceMode blocks offline writes on shared devices but allows personal devices', () => {
  assert.equal(canWriteInDeviceMode('shared', false, servantUser).allowed, false);
  assert.equal(canWriteInDeviceMode('shared', true, servantUser).allowed, true);
  assert.equal(canWriteInDeviceMode('personal', false, servantUser).allowed, true);
  assert.equal(canWriteInDeviceMode('personal', false, { ...servantUser, isActive: false }).allowed, false);
});

test('guardSensitiveOfflineOperation blocks all sensitive ops offline and blocks non-admins even online', () => {
  const ops = [
    'excel_import',
    'clear_all_families_people',
    'edu_stage_single',
    'edu_stage_bulk',
    'auto_stage_assign',
    'backup_restore',
    'user_manage',
    'stage_manage',
    'class_manage',
    'delete_record',
    'sync_legacy_entities',
  ] as const;

  for (const op of ops) {
    assert.equal(guardSensitiveOfflineOperation(op, adminUser, false).allowed, false, `${op} should be blocked offline for admin`);
    assert.equal(guardSensitiveOfflineOperation(op, servantUser, true).allowed, false, `${op} should be blocked online for servant`);
    assert.equal(guardSensitiveOfflineOperation(op, adminUser, true).allowed, true, `${op} should be allowed online for admin`);
  }
});

test('enqueueOrCoalesceOutboxItem coalesces edits to the same doc while preserving earliest base snapshot', () => {
  const initialRecord: AttendanceRecord = {
    id: 'rec_cls_1_2026-10-10_sunday_school',
    date: '2026-10-10',
    meetingType: 'sunday_school',
    stageId: 'stage_prim_a',
    classId: 'cls_1',
    recordedByServantId: 'srv_1',
    recordedByName: 'خادم ابتدائي',
    recordedAt: '2026-10-10T08:00:00Z',
    lastModifiedAt: '2026-10-10T08:00:00Z',
    entries: [{ studentId: 'st_1', status: 'absent' }],
  };

  let queue: OutboxItem<AttendanceRecord>[] = [];
  queue = enqueueOrCoalesceOutboxItem(queue, {
    ownerUid: 'srv_1',
    collection: 'attendance_records',
    docId: initialRecord.id,
    operationType: 'attendance_save',
    operationMode: 'update',
    label: 'تحضير فصل 1',
    payload: { ...initialRecord, entries: [{ studentId: 'st_1', status: 'present' }], lastModifiedAt: '2026-10-10T09:00:00Z' },
    baseRecord: initialRecord,
    baseTimestamp: '2026-10-10T08:00:00Z',
  });

  assert.equal(queue.length, 1);
  assert.equal(queue[0].operationMode, 'update');

  // Second edit offline on the same sheet should preserve original baseRecord!
  queue = enqueueOrCoalesceOutboxItem(queue, {
    ownerUid: 'srv_1',
    collection: 'attendance_records',
    docId: initialRecord.id,
    operationType: 'attendance_save',
    operationMode: 'update',
    label: 'تحضير فصل 1 (تعديل)',
    payload: {
      ...initialRecord,
      entries: [
        { studentId: 'st_1', status: 'present' },
        { studentId: 'st_2', status: 'excused' },
      ],
      lastModifiedAt: '2026-10-10T09:15:00Z',
    },
    baseRecord: { ...initialRecord, lastModifiedAt: '2026-10-10T09:00:00Z' },
    baseTimestamp: '2026-10-10T09:00:00Z',
  });

  assert.equal(queue.length, 1);
  assert.equal(queue[0].baseTimestamp, '2026-10-10T08:00:00Z');
  assert.equal(queue[0].baseRecord?.entries.length, 1);
  assert.equal(queue[0].payload.entries.length, 2);
});

test('enqueueOrCoalesceOutboxItem keeps operationMode=create across multiple offline edits before first sync', () => {
  const draft1: AttendanceRecord = {
    id: 'rec_cls_1_2026-11-20_sunday_school',
    date: '2026-11-20',
    meetingType: 'sunday_school',
    stageId: 'stage_prim_a',
    classId: 'cls_1',
    recordedByServantId: 'srv_1',
    recordedByName: 'خادم ابتدائي',
    recordedAt: '2026-11-20T09:00:00Z',
    lastModifiedAt: '2026-11-20T09:00:00Z',
    entries: [{ studentId: 'st_1', status: 'present' }],
  };

  let queue: OutboxItem<AttendanceRecord>[] = [];
  queue = enqueueOrCoalesceOutboxItem(queue, {
    ownerUid: 'srv_1',
    collection: 'attendance_records',
    docId: draft1.id,
    operationType: 'attendance_save',
    operationMode: 'create',
    label: 'تسجيل كشف حضور جديد',
    payload: draft1,
  });

  assert.equal(queue[0].operationMode, 'create');
  assert.equal(queue[0].baseRecord, undefined);

  // User edits the unsynced offline draft a second time while still offline
  const draft2: AttendanceRecord = {
    ...draft1,
    entries: [
      { studentId: 'st_1', status: 'present' },
      { studentId: 'st_2', status: 'late' },
    ],
    lastModifiedAt: '2026-11-20T09:05:00Z',
  };

  queue = enqueueOrCoalesceOutboxItem(queue, {
    ownerUid: 'srv_1',
    collection: 'attendance_records',
    docId: draft1.id,
    operationType: 'attendance_save',
    operationMode: 'update', // Even if UI passed 'update' from local state!
    label: 'تحديث كشف الحضور',
    payload: draft2,
    baseRecord: draft1,
    baseTimestamp: draft1.lastModifiedAt,
  });

  assert.equal(queue.length, 1);
  assert.equal(queue[0].operationMode, 'create');
  assert.equal(queue[0].baseRecord, undefined);
  assert.equal(queue[0].payload.entries.length, 2);
});

test('detectAttendanceConflict auto-merges disjoint student edits and flags same-student conflicts', () => {
  const base: AttendanceRecord = {
    id: 'rec_cls_1_2026-10-10_sunday_school',
    date: '2026-10-10',
    meetingType: 'sunday_school',
    stageId: 'stage_prim_a',
    classId: 'cls_1',
    recordedByServantId: 'srv_1',
    recordedByName: 'خادم 1',
    recordedAt: '2026-10-10T08:00:00Z',
    lastModifiedAt: '2026-10-10T08:00:00Z',
    entries: [
      { studentId: 'st_1', status: 'absent' },
      { studentId: 'st_2', status: 'absent' },
    ],
  };

  // Disjoint edits: Servant A marks st_1 present locally; Servant B marked st_2 present on server
  const localOnlyA: AttendanceRecord = {
    ...base,
    lastModifiedAt: '2026-10-10T09:05:00Z',
    entries: [
      { studentId: 'st_1', status: 'present' },
      { studentId: 'st_2', status: 'absent' },
    ],
  };
  const serverOnlyB: AttendanceRecord = {
    ...base,
    lastModifiedAt: '2026-10-10T09:02:00Z',
    entries: [
      { studentId: 'st_1', status: 'absent' },
      { studentId: 'st_2', status: 'present' },
    ],
  };

  const item: OutboxItem<AttendanceRecord> = {
    id: 'obx_1',
    ownerUid: 'srv_1',
    collection: 'attendance_records',
    docId: base.id,
    operationType: 'attendance_save',
    operationMode: 'update',
    label: 'تحضير',
    payload: localOnlyA,
    baseRecord: base,
    baseTimestamp: base.lastModifiedAt,
    queuedAt: '2026-10-10T09:05:00Z',
    updatedAt: '2026-10-10T09:05:00Z',
    retryCount: 0,
    status: 'pending',
  };

  const autoMerged = detectAttendanceConflict(item, serverOnlyB);
  assert.equal(autoMerged.outcome, 'auto_merged');
  assert.equal(autoMerged.conflicts.length, 0);
  assert.equal(autoMerged.mergedPayload.entries.find((e) => e.studentId === 'st_1')?.status, 'present');
  assert.equal(autoMerged.mergedPayload.entries.find((e) => e.studentId === 'st_2')?.status, 'present');

  // Same-student conflict: both changed st_1 differently
  const serverConflictingA: AttendanceRecord = {
    ...base,
    lastModifiedAt: '2026-10-10T09:03:00Z',
    entries: [
      { studentId: 'st_1', status: 'excused', notes: 'مسافر' },
      { studentId: 'st_2', status: 'absent' },
    ],
  };
  const conflictRes = detectAttendanceConflict(item, serverConflictingA);
  assert.equal(conflictRes.outcome, 'conflict');
  assert.equal(conflictRes.conflicts.length, 1);
  assert.equal(conflictRes.conflicts[0].field, 'entries.st_1');
});

test('detectGenericEntityConflict auto-merges Family fields and members and allows manual resolution', () => {
  const baseFam: Family = {
    id: 'fam_1',
    familyName: 'أسرة مينا',
    headOfHousehold: 'مينا جرجس',
    phone: '01200000001',
    address: 'كفر أسعد',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-09-01T00:00:00Z',
    members: [
      { id: 'mem_1', name: 'مينا جرجس', gender: 'male', relationship: 'father', phone: '01200000001' },
    ],
  };

  // Local changed address & added mem_2; Server changed confessionFather & added mem_3
  const localFam: Family = {
    ...baseFam,
    address: 'شارع الكنيسة - كفر أسعد',
    updatedAt: '2026-10-01T10:00:00Z',
    members: [
      ...baseFam.members,
      { id: 'mem_2', name: 'كيرلس مينا', gender: 'male', relationship: 'son' },
    ],
  };
  const serverFam: Family = {
    ...baseFam,
    confessionFather: 'أبونا مرقس',
    updatedAt: '2026-10-01T09:30:00Z',
    members: [
      ...baseFam.members,
      { id: 'mem_3', name: 'مارينا مينا', gender: 'female', relationship: 'daughter' },
    ],
  };

  const famItem: OutboxItem<Family> = {
    id: 'obx_fam',
    ownerUid: 'srv_1',
    collection: 'families',
    docId: 'fam_1',
    operationType: 'family_save',
    operationMode: 'update',
    label: 'تحديث أسرة مينا',
    payload: localFam,
    baseRecord: baseFam,
    baseTimestamp: baseFam.updatedAt,
    queuedAt: '2026-10-01T10:00:00Z',
    updatedAt: '2026-10-01T10:00:00Z',
    retryCount: 0,
    status: 'pending',
  };

  const mergedRes = detectGenericEntityConflict(famItem, serverFam);
  assert.equal(mergedRes.outcome, 'auto_merged');
  assert.equal(mergedRes.mergedPayload.address, 'شارع الكنيسة - كفر أسعد');
  assert.equal(mergedRes.mergedPayload.confessionFather, 'أبونا مرقس');
  assert.equal(mergedRes.mergedPayload.members.length, 3);

  // Explicit phone conflict test & manual resolution
  const conflictingServerFam: Family = {
    ...baseFam,
    phone: '01299999999',
    updatedAt: '2026-10-01T09:40:00Z',
  };
  const conflictingLocalFam: Family = {
    ...baseFam,
    phone: '01288888888',
    updatedAt: '2026-10-01T10:05:00Z',
  };
  const conflictItem: OutboxItem<Family> = { ...famItem, payload: conflictingLocalFam };
  const conflictRes = detectGenericEntityConflict(conflictItem, conflictingServerFam);
  assert.equal(conflictRes.outcome, 'conflict');
  assert.equal(conflictRes.conflicts[0].field, 'phone');

  const keepLocal = applyManualConflictResolution(conflictItem, conflictingServerFam, 'keep_local');
  assert.equal(keepLocal.phone, '01288888888');

  const acceptServer = applyManualConflictResolution(conflictItem, conflictingServerFam, 'accept_server');
  assert.equal(acceptServer.phone, '01299999999');
});

test('evaluateLogoutWithOutbox accurately detects unsynced pending/conflicted/failed counts', () => {
  const summary = evaluateLogoutWithOutbox([
    {
      id: '1', ownerUid: 'u1', collection: 'students', docId: 's1', operationType: 'student_save',
      label: 'a', payload: {}, queuedAt: '', updatedAt: '', retryCount: 0, status: 'pending',
    },
    {
      id: '2', ownerUid: 'u1', collection: 'families', docId: 'f1', operationType: 'family_save',
      label: 'b', payload: {}, queuedAt: '', updatedAt: '', retryCount: 1, status: 'conflict',
    },
    {
      id: '3', ownerUid: 'u1', collection: 'visitation_notes', docId: 'v1', operationType: 'visitation_add',
      label: 'c', payload: {}, queuedAt: '', updatedAt: '', retryCount: 2, status: 'failed',
    },
  ]);

  assert.equal(summary.hasUnsynced, true);
  assert.equal(summary.pendingCount, 1);
  assert.equal(summary.conflictedCount, 1);
  assert.equal(summary.failedCount, 1);
  assert.equal(summary.totalUnsyncedCount, 3);
  assert.equal(evaluateLogoutWithOutbox([]).hasUnsynced, false);
});

test('processOutboxQueue syncs NEW offline attendance sheet via create WITHOUT calling getDocFromServer', async () => {
  let getDocCalls = 0;
  let scopedCheckCalls = 0;
  const createdDocs: Array<{ col: string; docId: string; payload: any }> = [];
  const progressSnapshots: number[] = [];

  const newSheet: AttendanceRecord = {
    id: 'rec_cls_1_2026-11-22_sunday_school',
    date: '2026-11-22',
    meetingType: 'sunday_school',
    stageId: 'stage_prim_a',
    classId: 'cls_1',
    recordedByServantId: 'srv_1',
    recordedByName: 'خادم ابتدائي',
    recordedAt: '2026-11-22T09:00:00Z',
    lastModifiedAt: '2026-11-22T09:00:00Z',
    entries: [{ studentId: 'st_1', status: 'present' }],
  };

  // Also verify legacy items lacking `operationMode` and `baseRecord` default safely to 'create'
  const legacyCreateItem: OutboxItem<AttendanceRecord> = {
    id: 'obx_new_att',
    ownerUid: 'srv_1',
    collection: 'attendance_records',
    docId: newSheet.id,
    operationType: 'attendance_save',
    label: 'تسجيل كشف حضور جديد',
    payload: newSheet,
    queuedAt: '2026-11-22T09:00:00Z',
    updatedAt: '2026-11-22T09:00:00Z',
    retryCount: 0,
    status: 'pending',
  };
  assert.equal(resolveEffectiveOperationMode(legacyCreateItem), 'create');

  const result = await processOutboxQueue({
    items: [legacyCreateItem],
    checkServerDocOnCreate: async () => {
      scopedCheckCalls++;
      return null; // Not created by anyone else yet
    },
    getServerDocOnUpdate: async () => {
      getDocCalls++;
      throw new Error('Should NEVER call getDocFromServer on operationMode=create!');
    },
    createDoc: async (col, docId, payload) => {
      createdDocs.push({ col, docId, payload });
    },
    mergeDoc: async () => {
      throw new Error('Should use createDoc for brand-new sheet');
    },
    onQueueProgress: (remaining) => {
      progressSnapshots.push(remaining.length);
    },
  });

  assert.equal(getDocCalls, 0);
  assert.equal(scopedCheckCalls, 1);
  assert.equal(createdDocs.length, 1);
  assert.equal(createdDocs[0].docId, newSheet.id);
  assert.equal(result.syncedCount, 1);
  assert.equal(result.failedCount, 0);
  assert.equal(result.remainingItems.length, 0);
  assert.deepEqual(progressSnapshots, [0]);
});

test('processOutboxQueue detects concurrent deterministic attendance sheet conflict instead of blindly overwriting', async () => {
  const localNewSheet: AttendanceRecord = {
    id: 'rec_cls_1_2026-11-22_sunday_school',
    date: '2026-11-22',
    meetingType: 'sunday_school',
    stageId: 'stage_prim_a',
    classId: 'cls_1',
    recordedByServantId: 'srv_1',
    recordedByName: 'خادم 1',
    recordedAt: '2026-11-22T09:00:00Z',
    lastModifiedAt: '2026-11-22T09:00:00Z',
    entries: [{ studentId: 'st_1', status: 'absent' }],
  };

  const colleagueServerSheet: AttendanceRecord = {
    ...localNewSheet,
    recordedByServantId: 'srv_2',
    recordedByName: 'خادم 2',
    lastModifiedAt: '2026-11-22T09:05:00Z',
    entries: [{ studentId: 'st_1', status: 'present', notes: 'حضر متأخر' }],
  };

  let writeAttempted = false;
  const result = await processOutboxQueue({
    items: [
      {
        id: 'obx_concurrent',
        ownerUid: 'srv_1',
        collection: 'attendance_records',
        docId: localNewSheet.id,
        operationType: 'attendance_save',
        operationMode: 'create',
        label: 'تسجيل كشف حضور جديد',
        payload: localNewSheet,
        queuedAt: '2026-11-22T09:00:00Z',
        updatedAt: '2026-11-22T09:00:00Z',
        retryCount: 0,
        status: 'pending',
      },
    ],
    checkServerDocOnCreate: async () => colleagueServerSheet,
    getServerDocOnUpdate: async () => null,
    createDoc: async () => {
      writeAttempted = true;
    },
    mergeDoc: async () => {
      writeAttempted = true;
    },
  });

  assert.equal(writeAttempted, false, 'Must NEVER overwrite colleague sheet automatically');
  assert.equal(result.conflictCount, 1);
  assert.equal(result.syncedCount, 0);
  assert.equal(result.remainingItems.length, 1);
  assert.equal(result.remainingItems[0].status, 'conflict');
  assert.equal(result.remainingItems[0].serverSnapshot?.recordedByServantId, 'srv_2');
});

test('processOutboxQueue retains Outbox item on permission-denied AND handles mid-sync network drop safely', async () => {
  const item1: OutboxItem<any> = {
    id: 'obx_1',
    ownerUid: 'srv_1',
    collection: 'visitation_notes',
    docId: 'vis_1',
    operationType: 'visitation_add',
    operationMode: 'create',
    label: 'افتقاد 1',
    payload: { id: 'vis_1', notes: 'تم التواصل' },
    queuedAt: '2026-11-22T08:00:00Z',
    updatedAt: '2026-11-22T08:00:00Z',
    retryCount: 0,
    status: 'pending',
  };
  const item2Perm: OutboxItem<any> = {
    ...item1,
    id: 'obx_2',
    docId: 'rec_unassigned',
    collection: 'attendance_records',
    label: 'فصل غير مصرح',
    payload: { id: 'rec_unassigned', stageId: 'stage_sec', classId: 'cls_sec' },
  };
  const item3Pending: OutboxItem<any> = {
    ...item1,
    id: 'obx_3',
    docId: 'vis_3',
    label: 'افتقاد 3',
  };

  // Case A: Permission denied keeps item2 in Outbox with failed status, never drops it
  const permResult = await processOutboxQueue({
    items: [item1, item2Perm],
    checkServerDocOnCreate: async (it) => {
      if (it.docId === 'rec_unassigned') {
        const err = new Error('Missing or insufficient permissions');
        (err as any).code = 'permission-denied';
        throw err;
      }
      return null;
    },
    getServerDocOnUpdate: async () => null,
    createDoc: async () => {},
    mergeDoc: async () => {},
  });

  assert.equal(permResult.syncedCount, 1);
  assert.equal(permResult.failedCount, 1);
  assert.equal(permResult.remainingItems.length, 1);
  assert.equal(permResult.remainingItems[0].id, 'obx_2');
  assert.equal(permResult.remainingItems[0].status, 'failed');
  assert.ok(permResult.remainingItems[0].lastError?.includes('الصلاحية'));

  // Case B: Network disconnects during item 2 -> item 1 stays synced/removed, item 2 failed, item 3 preserved pending
  const networkResult = await processOutboxQueue({
    items: [item1, { ...item1, id: 'obx_2_net', docId: 'vis_2', label: 'افتقاد 2' }, item3Pending],
    checkServerDocOnCreate: async () => null,
    getServerDocOnUpdate: async () => null,
    createDoc: async (_col, docId) => {
      if (docId === 'vis_2') {
        const err = new Error('Could not reach Cloud Firestore backend');
        (err as any).code = 'unavailable';
        throw err;
      }
    },
    mergeDoc: async () => {},
  });

  assert.equal(networkResult.syncedCount, 1);
  assert.equal(networkResult.stoppedDueToOffline, true);
  assert.equal(networkResult.remainingItems.length, 2);
  assert.equal(networkResult.remainingItems[0].id, 'obx_2_net');
  assert.equal(networkResult.remainingItems[0].status, 'failed');
  assert.equal(networkResult.remainingItems[1].id, 'obx_3');
  assert.equal(networkResult.remainingItems[1].status, 'pending');
});

test('processOutboxQueue blocks student sync to deleted stage/class and preserves edits in conflict status until re-mapped', async () => {
  const offlineStudent: Student = {
    id: 'std_offline_1',
    fullName: 'كاراس هاني',
    gender: 'male',
    birthDate: '2016-04-12',
    phone: '01299998888',
    parentName: 'هاني',
    parentPhone: '01299998888',
    address: 'كفر أسعد',
    stageId: 'stage_deleted',
    classId: 'cls_deleted',
    notes: 'تعديل مهم تم بدون إنترنت',
    isActive: true,
    registrationDate: '2026-10-01',
    statusHistory: [],
  };

  let writeCalled = false;
  const studentItem: OutboxItem<Student> = {
    id: 'obx_std_deleted_ref',
    ownerUid: 'adm_1',
    collection: 'students',
    docId: offlineStudent.id,
    operationType: 'student_save',
    operationMode: 'create',
    label: 'إضافة مخدوم جديد',
    payload: offlineStudent,
    queuedAt: '2026-11-24T09:00:00Z',
    updatedAt: '2026-11-24T09:00:00Z',
    retryCount: 0,
    status: 'pending',
  };

  const flushRes = await processOutboxQueue({
    items: [studentItem],
    checkServerDocOnCreate: async () => null,
    getServerDocOnUpdate: async () => null,
    verifyStudentReferences: async (stageId, classId) => ({
      valid: stageId === 'stage_active' && classId === 'cls_active',
      missingStage: stageId !== 'stage_active',
      missingClass: classId !== 'cls_active',
      classStageMismatch: false,
    }),
    createDoc: async () => {
      writeCalled = true;
    },
    mergeDoc: async () => {
      writeCalled = true;
    },
  });

  assert.equal(writeCalled, false, 'Must NEVER write student into deleted stage/class');
  assert.equal(flushRes.conflictCount, 1);
  assert.equal(flushRes.remainingItems.length, 1);
  assert.equal(flushRes.remainingItems[0].status, 'conflict');
  assert.equal(flushRes.remainingItems[0].referenceConflict?.missingStage, true);
  assert.equal(flushRes.remainingItems[0].referenceConflict?.missingClass, true);

  // Manual resolution without valid overrideRefs keeps item blocked safely
  const blockedResolution = await prepareStudentResolutionPayload({
    item: flushRes.remainingItems[0] as OutboxItem<Student>,
    serverDoc: null,
    strategy: 'keep_local',
    verifyStudentReferences: async () => ({
      valid: false,
      missingStage: true,
      missingClass: true,
      classStageMismatch: false,
    }),
  });
  assert.equal(blockedResolution.allowed, false);

  // Manual resolution WITH valid active stage/class override preserves all local student edits
  const recoveredResolution = await prepareStudentResolutionPayload({
    item: flushRes.remainingItems[0] as OutboxItem<Student>,
    serverDoc: null,
    strategy: 'keep_local',
    overrideRefs: { stageId: 'stage_active', classId: 'cls_active' },
    verifyStudentReferences: async (stageId, classId) => ({
      valid: stageId === 'stage_active' && classId === 'cls_active',
      missingStage: false,
      missingClass: false,
      classStageMismatch: false,
    }),
  });
  assert.equal(recoveredResolution.allowed, true);
  if (recoveredResolution.allowed) {
    assert.equal(recoveredResolution.payload.stageId, 'stage_active');
    assert.equal(recoveredResolution.payload.classId, 'cls_active');
    assert.equal(recoveredResolution.payload.fullName, 'كاراس هاني');
    assert.equal(recoveredResolution.payload.notes, 'تعديل مهم تم بدون إنترنت');
  }

  // Missing stageId/classId validation helper check
  const missingRefRes = await validateStudentPayloadReferences({ fullName: 'بلا فصل' });
  assert.equal(missingRefRes.valid, false);
});

test('applyManualConflictResolution locks canonical attendance date, stageId, and classId', () => {
  const serverAttendance: AttendanceRecord = {
    id: 'rec_cls_1_2026-10-10_sunday_school',
    date: '2026-10-10',
    meetingType: 'sunday_school',
    stageId: 'stage_prim_a',
    classId: 'cls_1',
    recordedByServantId: 'srv_1',
    recordedByName: 'خادم 1',
    recordedAt: '2026-10-10T08:00:00Z',
    entries: [{ studentId: 'st_1', status: 'absent' }],
  };
  const tamperedLocal: OutboxItem<AttendanceRecord> = {
    id: 'obx_att_tamper',
    ownerUid: 'srv_1',
    collection: 'attendance_records',
    docId: serverAttendance.id,
    operationType: 'attendance_save',
    operationMode: 'update',
    label: 'تحضير',
    payload: {
      ...serverAttendance,
      date: '2099-01-01',
      stageId: 'stage_other',
      classId: 'cls_other',
      entries: [{ studentId: 'st_1', status: 'present' }],
    },
    baseRecord: serverAttendance,
    queuedAt: '2026-10-10T09:00:00Z',
    updatedAt: '2026-10-10T09:00:00Z',
    retryCount: 0,
    status: 'conflict',
  };

  const resolved = applyManualConflictResolution(tamperedLocal, serverAttendance, 'keep_local');
  assert.equal(resolved.date, '2026-10-10');
  assert.equal(resolved.stageId, 'stage_prim_a');
  assert.equal(resolved.classId, 'cls_1');
  assert.equal(resolved.entries[0].status, 'present');
});

test('processOutboxQueue blocks unsynced attendance_records and visitation_notes targeting deleted stage/class while preserving local edits', async () => {
  const {
    prepareEntityResolutionPayload,
    filterPermittedOutboxOverrideOptions,
  } = await import('./offlineOutboxLogic.ts');

  const unsyncedAttendance: OutboxItem<AttendanceRecord> = {
    id: 'obx_att_del',
    ownerUid: 'adm_1',
    collection: 'attendance_records',
    docId: 'rec_cls_del_2026-11-26_sunday_school',
    operationType: 'attendance_save',
    operationMode: 'create',
    label: 'تحضير فصل محذوف',
    payload: {
      id: 'rec_cls_del_2026-11-26_sunday_school',
      date: '2026-11-26',
      meetingType: 'sunday_school',
      stageId: 'stage_deleted',
      classId: 'cls_deleted',
      recordedByServantId: 'adm_1',
      recordedByName: 'مشرف',
      recordedAt: '2026-11-26T09:00:00Z',
      entries: [{ studentId: 'st_1', status: 'present', notes: 'حضور مهم' }],
    },
    queuedAt: '2026-11-26T09:00:00Z',
    updatedAt: '2026-11-26T09:00:00Z',
    retryCount: 0,
    status: 'pending',
  };

  const unsyncedVisitation: OutboxItem<any> = {
    id: 'obx_vis_del',
    ownerUid: 'adm_1',
    collection: 'visitation_notes',
    docId: 'vis_del_1',
    operationType: 'visitation_add',
    operationMode: 'create',
    label: 'افتقاد بمرحلة محذوفة',
    payload: {
      id: 'vis_del_1',
      studentId: 'st_1',
      stageId: 'stage_deleted',
      classId: 'cls_deleted',
      servantId: 'adm_1',
      servantName: 'مشرف',
      date: '2026-11-26',
      type: 'visit',
      status: 'completed',
      notes: 'تمت الزيارة بالمنزل',
    },
    queuedAt: '2026-11-26T09:01:00Z',
    updatedAt: '2026-11-26T09:01:00Z',
    retryCount: 0,
    status: 'pending',
  };

  let writeAttempts = 0;
  const verifier = async (stageId: string, classId: string, opts?: { requireClassId?: boolean }) => {
    const stageOk = stageId === 'stage_prim_a';
    const classOk = !opts?.requireClassId && !classId ? true : classId === 'cls_prim_1';
    return {
      valid: stageOk && classOk,
      missingStage: !stageOk,
      missingClass: Boolean(classId || opts?.requireClassId) && classId !== 'cls_prim_1',
      classStageMismatch: false,
    };
  };

  const flushRes = await processOutboxQueue({
    items: [unsyncedAttendance, unsyncedVisitation],
    checkServerDocOnCreate: async () => null,
    getServerDocOnUpdate: async () => null,
    verifyEntityReferences: verifier,
    createDoc: async () => {
      writeAttempts++;
    },
    mergeDoc: async () => {
      writeAttempts++;
    },
  });

  assert.equal(writeAttempts, 0, 'Must NEVER sync attendance or visitation into deleted stage/class');
  assert.equal(flushRes.conflictCount, 2);
  assert.equal(flushRes.remainingItems[0].status, 'conflict');
  assert.equal(flushRes.remainingItems[0].payload.entries[0].notes, 'حضور مهم');
  assert.equal(flushRes.remainingItems[1].status, 'conflict');
  assert.equal(flushRes.remainingItems[1].payload.notes, 'تمت الزيارة بالمنزل');

  // Resolving brand-new offline attendance create into permitted active class remaps ID cleanly
  const resolvedAtt = await prepareEntityResolutionPayload({
    item: flushRes.remainingItems[0],
    serverDoc: null,
    strategy: 'keep_local',
    overrideRefs: { stageId: 'stage_prim_a', classId: 'cls_prim_1' },
    verifyReferences: verifier,
  });
  assert.equal(resolvedAtt.allowed, true);
  if (resolvedAtt.allowed) {
    assert.equal(resolvedAtt.payload.stageId, 'stage_prim_a');
    assert.equal(resolvedAtt.payload.classId, 'cls_prim_1');
    assert.equal(resolvedAtt.targetDocId, 'rec_cls_prim_1_2026-11-26_sunday_school');
    assert.equal(resolvedAtt.payload.entries[0].notes, 'حضور مهم');
  }

  // Permission-filtered override options in OfflineSyncModal
  const allStages = [
    { id: 'stage_prim_a', name: 'ابتدائي أ', description: '', code: 'pa', iconName: '', meetingDay: '', meetingTime: '', order: 1, isActive: true },
    { id: 'stage_prep', name: 'إعدادي', description: '', code: 'pr', iconName: '', meetingDay: '', meetingTime: '', order: 2, isActive: true },
  ];
  const allClasses = [
    { id: 'cls_prim_1', stageId: 'stage_prim_a', name: 'أولى', gradeLevel: '1', servantIds: [] },
    { id: 'cls_prim_2', stageId: 'stage_prim_a', name: 'تانية', gradeLevel: '2', servantIds: [] },
    { id: 'cls_prep_1', stageId: 'stage_prep', name: 'أولى إعدادي', gradeLevel: '1', servantIds: [] },
  ];
  const restrictedServant = {
    id: 'srv_r',
    name: 'خادم',
    username: 'srv_r',
    role: 'servant' as const,
    permissionScope: 'classes_only' as const,
    phone: '012',
    assignedStageIds: ['stage_prim_a', 'stage_prep'],
    assignedClassIds: ['cls_prim_1'],
    isActive: true,
    createdAt: '2026-01-01',
  };
  const filtered = filterPermittedOutboxOverrideOptions({
    user: restrictedServant,
    stages: allStages,
    classes: allClasses,
  });
  assert.deepEqual(filtered.permittedStages.map((s) => s.id), ['stage_prim_a']);
  assert.deepEqual(filtered.getClassesForStage('stage_prim_a').map((c) => c.id), ['cls_prim_1']);
  assert.deepEqual(filtered.getClassesForStage('stage_prep'), []);
});

test('prepareStudentPayloadForSave + outbox queue preserves normalized digits, 10->11 phone, and dataIssues across offline sync', async () => {
  const { prepareStudentPayloadForSave } = await import('./dataValidationLogic.ts');
  const draft: Student = {
    id: 'std_offline_norm_1',
    fullName: 'يوسف سامح',
    gender: 'male',
    birthDate: '2017-05-10',
    nationalId: '٣١٧٠٥١٠١٣٠٠١٥٥',
    phone: '',
    parentName: 'سامح',
    parentPhone: '١٠١٢٣٤٥٦٧٨', // 10 Arabic digits missing leading zero
    address: 'كفر أسعد',
    stageId: 'stage_prim_a',
    classId: 'cls_prim_1',
    isActive: true,
    registrationDate: '2026-12-05',
    statusHistory: [],
  };

  const normalizedPayload = prepareStudentPayloadForSave(draft, [
    {
      id: 'stage_prim_a',
      name: 'ابتدائي أ',
      description: '',
      code: 'prim_a',
      iconName: '',
      meetingDay: '',
      meetingTime: '',
      order: 1,
      isActive: true,
    },
  ]);

  assert.equal(normalizedPayload.nationalId, '31705101300155');
  assert.equal(normalizedPayload.parentPhone, '01012345678');
  assert.deepEqual(normalizedPayload.dataIssues, []);

  let queue = enqueueOrCoalesceOutboxItem<Student>([], {
    ownerUid: 'adm_1',
    collection: 'students',
    docId: normalizedPayload.id,
    operationType: 'student_save',
    operationMode: 'create',
    label: `حفظ بيانات المخدوم: ${normalizedPayload.fullName}`,
    payload: normalizedPayload,
  });

  const syncedPayloads: Student[] = [];
  const flushRes = await processOutboxQueue({
    items: queue,
    checkServerDocOnCreate: async () => null,
    getServerDocOnUpdate: async () => null,
    verifyStudentReferences: async () => ({
      valid: true,
      missingStage: false,
      missingClass: false,
      classStageMismatch: false,
    }),
    createDoc: async (_col, _docId, payload) => {
      syncedPayloads.push(payload as Student);
    },
    mergeDoc: async () => {},
  });

  assert.equal(flushRes.syncedCount, 1);
  assert.equal(flushRes.remainingItems.length, 0);
  assert.equal(syncedPayloads[0].nationalId, '31705101300155');
  assert.equal(syncedPayloads[0].parentPhone, '01012345678');
  assert.deepEqual(syncedPayloads[0].dataIssues, []);
});

test('Outbox 3-way merge and queue sync recompute Student dataIssues from final merged fields (birthDate on server + stageId locally)', async () => {
  const testStages = [
    {
      id: 'stage_prim_a',
      name: 'ابتدائي أ',
      description: '',
      code: 'prim_a',
      iconName: '',
      meetingDay: '',
      meetingTime: '',
      order: 1,
      isActive: true,
    },
    {
      id: 'stage_prep',
      name: 'إعدادي',
      description: '',
      code: 'prep',
      iconName: '',
      meetingDay: '',
      meetingTime: '',
      order: 2,
      isActive: true,
    },
  ];

  // Base record originally matched stage_prim_a (age ~8 yrs in 2026) and had valid phone/NID
  const baseStudent: Student = {
    id: 'std_merge_issues_1',
    fullName: 'كيرلس عماد',
    gender: 'male',
    birthDate: '2018-05-01', // 8 yrs old -> matches stage_prim_a
    nationalId: '31805011300155',
    phone: '',
    parentName: 'عماد',
    parentPhone: '01012345678',
    address: 'كفر أسعد',
    stageId: 'stage_prim_a',
    classId: 'cls_prim_1',
    isActive: true,
    registrationDate: '2026-10-01T00:00:00Z',
    statusHistory: [],
    dataIssues: [],
  };

  // Server changed birthDate to 2013-05-01 (~13 yrs old -> matches stage_prep, mismatches stage_prim_a)
  const serverStudent: Student = {
    ...baseStudent,
    birthDate: '2013-05-01',
    nationalId: '31305011300155',
    dataIssues: [
      {
        field: 'stageAge',
        code: 'stage_age_mismatch',
        category: 'warning',
        message: 'العمر مش مناسب للمرحلة',
      },
    ],
  };

  // Local changed stageId & classId to stage_prep (while local still had older birthDate -> stale mismatch!)
  const localStudent: Student = {
    ...baseStudent,
    stageId: 'stage_prep',
    classId: 'cls_prep_1',
    dataIssues: [
      {
        field: 'stageAge',
        code: 'stage_age_mismatch',
        category: 'warning',
        message: 'العمر مش مناسب للمرحلة',
      },
    ],
  };

  const item: OutboxItem<Student> = {
    id: 'obx_stu_merge_1',
    ownerUid: 'adm_1',
    collection: 'students',
    docId: baseStudent.id,
    operationType: 'student_save',
    operationMode: 'update',
    label: 'تحديث مرحلة كيرلس عماد',
    payload: localStudent,
    baseRecord: baseStudent,
    queuedAt: '2026-10-02T10:00:00Z',
    updatedAt: '2026-10-02T10:00:00Z',
    retryCount: 0,
    status: 'pending',
  };

  // 1. Direct merge detection: birthDate & nationalId from server + stageId & classId from local
  // must auto-merge WITHOUT flagging a false conflict on derived dataIssues, clearing mismatch warning!
  const merged = detectGenericEntityConflict(item, serverStudent, { stages: testStages });
  assert.equal(merged.outcome, 'auto_merged');
  assert.equal(merged.conflicts.length, 0);
  assert.equal(merged.mergedPayload.birthDate, '2013-05-01');
  assert.equal(merged.mergedPayload.stageId, 'stage_prep');
  assert.deepEqual(
    merged.mergedPayload.dataIssues,
    [],
    'Merged student (13 yrs in prep) must have zero dataIssues after recomputation'
  );

  // 2. Opposite case: server changed birthDate to 2019-05-01 (7 yrs -> mismatches prep) + local moved to prep -> must add stage_age_mismatch
  const serverYoungerStudent: Student = {
    ...baseStudent,
    birthDate: '2019-05-01',
    nationalId: '31905011300155',
    dataIssues: [], // Clean on server before local moved stage
  };
  const mergedPayloads: Student[] = [];
  const queueRes = await processOutboxQueue({
    items: [item],
    stages: testStages,
    checkServerDocOnCreate: async () => null,
    getServerDocOnUpdate: async () => serverYoungerStudent,
    verifyStudentReferences: async () => ({
      valid: true,
      missingStage: false,
      missingClass: false,
      classStageMismatch: false,
    }),
    createDoc: async () => {},
    mergeDoc: async (_col, _id, payload) => {
      mergedPayloads.push(payload as Student);
    },
  });

  assert.equal(queueRes.syncedCount, 1);
  assert.equal(queueRes.autoMergedCount, 1);
  assert.equal(queueRes.conflictCount, 0);
  assert.equal(mergedPayloads.length, 1);
  assert.equal(mergedPayloads[0].stageId, 'stage_prep');
  assert.equal(mergedPayloads[0].birthDate, '2019-05-01');
  assert.ok(
    mergedPayloads[0].dataIssues?.some((i) => i.code === 'stage_age_mismatch'),
    'Merged student (7 yrs moved into prep) must recompute stage_age_mismatch warning'
  );
});
