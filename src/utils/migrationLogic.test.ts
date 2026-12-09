import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMigrationPlan, buildMigrationRollbackSnapshot } from './migrationLogic.ts';
import { ClassRoom, Family, Person, Student, User, VisitationFollowUp } from '../types/church.ts';

test('buildMigrationPlan derives serviceGroups non-destructively, preserves Excel order tags, and is strictly idempotent', () => {
  const users: User[] = [
    {
      id: 'srv_prep',
      name: 'بيتر عادل',
      username: 'peter@church.org',
      phone: '01200000010',
      role: 'servant',
      assignedStageIds: ['stage_prep'],
      assignedClassIds: ['cls_prep_1'],
      isActive: true,
      createdAt: '2026-01-01T00:00:00Z',
    },
  ];

  const classes: ClassRoom[] = [
    {
      id: 'cls_prep_1',
      stageId: 'stage_prep',
      name: 'أولى إعدادي',
      gradeLevel: 'الأول الإعدادي',
      servantIds: ['srv_prep'],
    },
  ];

  const students: Student[] = [
    {
      id: 'st_1',
      personId: 'per_child_1',
      fullName: 'كيرلس هاني',
      gender: 'male',
      birthDate: '2013-05-01',
      parentName: 'هاني فوزي',
      parentPhone: '01234567890',
      address: 'كفر أسعد',
      stageId: 'stage_prep',
      classId: 'cls_prep_1',
      assignedServantId: 'srv_prep',
      isActive: true,
      registrationDate: '2026-01-01',
      statusHistory: [],
    },
  ];

  const families: Family[] = [
    {
      id: 'fam_kafr_ord0005_hani',
      familyName: 'أسرة رقم 5 - هاني فوزي',
      headOfHousehold: 'هاني فوزي',
      phone: '01234567890',
      address: 'كفر أسعد - بحري',
      notes: '[ترتيب_الاستيراد: 0005] بيانات مهمة محفوظة',
      createdAt: '2026-01-01T00:00:00Z',
      members: [
        { id: 'mem_1', personId: 'per_father_1', name: 'هاني فوزي', gender: 'male', relationship: 'father', phone: '01234567890' },
        { id: 'mem_2', personId: 'per_child_1', studentId: 'st_1', name: 'كيرلس هاني', gender: 'male', relationship: 'son' },
      ],
    },
    {
      id: 'fam_kafr_ord0006_elderly',
      familyName: 'أسرة رقم 6 - مسنين بدون أطفال مدارس أحد',
      headOfHousehold: 'جرجس مسيحة',
      phone: '01211112222',
      address: 'كفر أسعد',
      notes: '[ترتيب_الاستيراد: 0006]',
      createdAt: '2026-01-01T00:00:00Z',
      members: [
        { id: 'mem_3', personId: 'per_elder', name: 'جرجس مسيحة', gender: 'male', relationship: 'father', phone: '01211112222' },
      ],
    },
  ];

  const people: Person[] = [
    {
      id: 'per_child_1',
      fullName: 'كيرلس هاني',
      phone: '01234567890',
      createdAt: '2026-01-01T00:00:00Z',
    },
    {
      id: 'per_father_1',
      fullName: 'هاني فوزي',
      phone: '01234567890',
      createdAt: '2026-01-01T00:00:00Z',
    },
    {
      id: 'per_elder',
      fullName: 'جرجس مسيحة',
      phone: '01211112222',
      createdAt: '2026-01-01T00:00:00Z',
    },
  ];

  const visitationNotes: VisitationFollowUp[] = [
    {
      id: 'vis_1',
      studentId: 'st_1',
      servantId: 'srv_prep',
      servantName: 'بيتر عادل',
      date: '2026-10-01',
      type: 'call',
      status: 'completed',
      notes: 'تم الاطمئنان',
    },
  ];

  const plan = buildMigrationPlan({
    families,
    people,
    visitationNotes,
    students,
    classes,
    users,
  });

  // 1. Linked family got serviceGroups=['prep'], original fields & import tag untouched
  assert.equal(plan.familyUpdates.length, 1);
  assert.equal(plan.familyUpdates[0].id, 'fam_kafr_ord0005_hani');
  assert.deepEqual(plan.familyUpdates[0].after.serviceGroups, ['prep']);
  assert.equal(plan.familyUpdates[0].after.notes, families[0].notes);
  assert.equal(plan.familyUpdates[0].after.phone, families[0].phone);

  // 2. Unlinked elderly family left Admin-only (not exposed to servants)
  assert.equal(plan.stats.familiesLeftAdminOnly, 1);

  // 3. Linked father & child got ['prep'], unlinked elder omitted
  assert.equal(plan.personUpdates.length, 2);
  assert.deepEqual(plan.personUpdates.find((u) => u.id === 'per_father_1')?.after.serviceGroups, ['prep']);

  // 4. Visitation note got missing stageId + serviceGroup
  assert.equal(plan.visitationUpdates.length, 1);
  assert.equal(plan.visitationUpdates[0].after.stageId, 'stage_prep');
  assert.equal(plan.visitationUpdates[0].after.serviceGroup, 'prep');

  // 5. Class got non-PII servantNames cache & student got assignedServantName
  assert.equal(plan.classUpdates.length, 1);
  assert.deepEqual(plan.classUpdates[0].after.servantNames, { srv_prep: 'بيتر عادل' });
  assert.equal(plan.studentUpdates.length, 1);
  assert.equal(plan.studentUpdates[0].after.assignedServantName, 'بيتر عادل');

  // 6. Rollback snapshot retains original pre-migration documents
  const rollback = buildMigrationRollbackSnapshot(plan);
  assert.equal(rollback.families.length, 1);
  assert.equal(rollback.families[0].serviceGroups, undefined);

  // Verify new Dry Run safety diagnostics
  assert.equal(plan.stats.totalFamiliesScanned, 2);
  assert.equal(plan.stats.familiesAlreadyUpToDate, 0);
  assert.equal(plan.stats.familiesLeftAdminOnly, 1);
  assert.equal(plan.stats.totalPeopleScanned, 3);
  assert.equal(plan.stats.peopleLeftAdminOnly, 1);
  assert.equal(plan.stats.importOrderTagsCount, 2);
  assert.equal(plan.stats.importOrderTagsPreservedCount, 2);
  assert.equal(plan.stats.piiAndNotesUntouched, true);

  // 7. Strict Idempotency: re-running migration on migrated data returns 0 updates
  const secondRun = buildMigrationPlan({
    families: [plan.familyUpdates[0].after, families[1]],
    people: [
      plan.personUpdates.find((u) => u.id === 'per_child_1')!.after,
      plan.personUpdates.find((u) => u.id === 'per_father_1')!.after,
      people[2],
    ],
    visitationNotes: [plan.visitationUpdates[0].after],
    students: [plan.studentUpdates[0].after],
    classes: [plan.classUpdates[0].after],
    users,
  });

  assert.equal(secondRun.totalOperationsCount, 0);
  assert.equal(secondRun.isAlreadyUpToDate, true);
  assert.equal(secondRun.stats.familiesAlreadyUpToDate, 1);
  assert.equal(secondRun.stats.familiesLeftAdminOnly, 1);
  assert.equal(secondRun.stats.peopleAlreadyUpToDate, 2);
  assert.equal(secondRun.stats.piiAndNotesUntouched, true);
});

import {
  buildMigrationOperationsList,
  executeMigrationOperationsWithIsolation,
  extractFirebaseErrorDetails,
  inspectMigrationRuleCompatibility,
} from './migrationLogic.ts';

test('extractFirebaseErrorDetails preserves raw Firebase error codes and messages verbatim', () => {
  const permErr = Object.assign(new Error('Missing or insufficient permissions.'), {
    code: 'permission-denied',
  });
  const parsedPerm = extractFirebaseErrorDetails(permErr);
  assert.equal(parsedPerm.code, 'permission-denied');
  assert.equal(parsedPerm.message, 'Missing or insufficient permissions.');
  assert.match(parsedPerm.rawError, /^\[permission-denied\]/);

  const invalidArgErr = new Error('Function writeBatch() called with invalid data (invalid-argument)');
  const parsedInvalid = extractFirebaseErrorDetails(invalidArgErr);
  assert.equal(parsedInvalid.code, 'invalid-argument');
});

test('inspectMigrationRuleCompatibility flags raw server anomalies masked by client id injection', () => {
  const fam: Family = {
    id: 'fam_legacy_1',
    familyName: 'أسرة قديمة',
    headOfHousehold: 'أب قديم',
    phone: '01200000000',
    address: 'كفر أسعد',
    createdAt: '2025-01-01',
    members: [{ id: 'm1', name: 'طالب', gender: 'male', relationship: 'son', studentId: 'st_p' }],
  };
  const st: Student = {
    id: 'st_p',
    fullName: 'طالب',
    gender: 'male',
    birthDate: '2015-01-01',
    parentName: 'أب',
    parentPhone: '01200000000',
    address: 'كفر أسعد',
    stageId: 'stage_prim_a',
    classId: 'cls_prim_1',
    isActive: true,
    registrationDate: '2025-01-01',
    statusHistory: [],
  };
  const vis: VisitationFollowUp = {
    id: 'vis_legacy',
    studentId: 'st_p',
    stageId: 'stage_prim_a',
    serviceGroup: 'primary',
    servantId: 'srv_1',
    servantName: 'خادم',
    date: '2025-05-01',
    type: 'call',
    status: 'completed',
    notes: 'تم',
  };

  const plan = buildMigrationPlan({
    families: [fam],
    people: [],
    visitationNotes: [vis],
    students: [st],
    classes: [],
    users: [],
  });

  const issues = inspectMigrationRuleCompatibility({
    plan,
    rawFamilies: [
      {
        id: 'fam_legacy_1',
        // Notice: raw Firestore doc omitted 'id', 'createdAt', and had an unknown legacy key 'sheetIndex'
        rawData: {
          familyName: 'أسرة قديمة',
          headOfHousehold: 'أب قديم',
          phone: '',
          address: 'كفر أسعد',
          members: [],
          sheetIndex: 4,
        },
      },
    ],
    rawVisitationNotes: [
      {
        id: 'vis_legacy',
        rawData: {
          studentId: 'st_p',
          servantId: 'srv_1',
          serviceGroup: 'primary',
          notes: 'تم',
        },
      },
    ],
  });

  assert.ok(issues.some((i) => i.collection === 'families' && i.rule.includes('id')));
  assert.ok(issues.some((i) => i.collection === 'families' && i.rule === 'validFamily.createdAt'));
  assert.ok(issues.some((i) => i.collection === 'families' && i.rule === 'validFamily.hasOnly'));
  assert.ok(issues.some((i) => i.collection === 'families' && i.rule === 'validFamily.phone'));
  assert.ok(
    issues.some(
      (i) => i.collection === 'visitation_notes' && i.rule === 'visitation_notes.update.serviceGroup_immutable'
    )
  );
});

test('executeMigrationOperationsWithIsolation isolates 1 bad doc out of 10 via bisection and keeps collections independent', async () => {
  const ops = [
    ...Array.from({ length: 10 }, (_, i) => ({
      col: 'families',
      id: `fam_${i + 1}`,
      data: { serviceGroups: ['prep'] },
    })),
    {
      col: 'visitation_notes',
      id: 'vis_bad_rule',
      data: { serviceGroup: 'primary_a' },
    },
  ];

  const badIds = new Set(['fam_7', 'vis_bad_rule']);
  const committedIds: string[] = [];

  const report = await executeMigrationOperationsWithIsolation({
    operations: ops,
    chunkSize: 10,
    commitBatch: async (chunk) => {
      if (chunk.some((o) => badIds.has(o.id))) {
        throw Object.assign(new Error('Missing or insufficient permissions.'), {
          code: 'permission-denied',
        });
      }
      committedIds.push(...chunk.map((o) => o.id));
    },
    commitSingle: async (op) => {
      if (badIds.has(op.id)) {
        throw Object.assign(new Error('Missing or insufficient permissions.'), {
          code: 'permission-denied',
        });
      }
      committedIds.push(op.id);
    },
  });

  assert.equal(report.committedOperations, 9);
  assert.equal(report.failedOperations, 2);
  assert.deepEqual(
    report.failedDocs.map((d) => `${d.col}/${d.id}:${d.code}`).sort(),
    ['families/fam_7:permission-denied', 'visitation_notes/vis_bad_rule:permission-denied']
  );
  assert.equal(report.collectionSummary.families.succeeded, 9);
  assert.equal(report.collectionSummary.families.failed, 1);
  assert.equal(report.collectionSummary.visitation_notes.failed, 1);
  assert.equal(committedIds.includes('fam_7'), false);
  assert.equal(committedIds.length, 9);
});

test('executeMigrationOperationsWithIsolation short-circuits collection-wide permission-denied via 3-point probe', async () => {
  const ops = Array.from({ length: 50 }, (_, i) => ({
    col: 'people',
    id: `per_${i + 1}`,
    data: { serviceGroups: ['primary_a'] },
  }));

  let rpcCalls = 0;
  const report = await executeMigrationOperationsWithIsolation({
    operations: ops,
    chunkSize: 50,
    commitBatch: async () => {
      rpcCalls++;
      throw Object.assign(new Error('Missing or insufficient permissions.'), {
        code: 'permission-denied',
      });
    },
    commitSingle: async () => {
      rpcCalls++;
      throw Object.assign(new Error('Missing or insufficient permissions.'), {
        code: 'permission-denied',
      });
    },
  });

  // 1 failed batch + 3 sample probes = 4 RPC calls total instead of 50 redundant single calls
  assert.equal(rpcCalls, 4);
  assert.equal(report.committedOperations, 0);
  assert.equal(report.failedOperations, 50);
  assert.equal(report.failedDocs.length, 50);
  assert.equal(report.failedDocs[0].code, 'permission-denied');
  assert.ok(report.errorDetails.some((e) => e.scope === 'batch' && e.code === 'permission-denied'));
});

test('buildMigrationOperationsList groups strictly per collection for safe partial/idempotent retries', () => {
  const plan = buildMigrationPlan({
    families: [
      {
        id: 'fam_1',
        familyName: 'أسرة',
        headOfHousehold: 'أب',
        phone: '01200000000',
        address: 'كفر أسعد',
        createdAt: '2026-01-01',
        members: [{ id: 'm1', name: 'ابن', gender: 'male', relationship: 'son', personId: 'per_1' }],
      },
    ],
    people: [{ id: 'per_1', fullName: 'ابن', createdAt: '2026-01-01' }],
    visitationNotes: [],
    students: [
      {
        id: 'st_1',
        personId: 'per_1',
        fullName: 'ابن',
        gender: 'male',
        birthDate: '2016-01-01',
        parentName: 'أب',
        parentPhone: '01200000000',
        address: 'كفر أسعد',
        stageId: 'stage_prim_a',
        classId: 'cls_1',
        isActive: true,
        registrationDate: '2026-01-01',
        statusHistory: [],
      },
    ],
    classes: [],
    users: [],
  });

  const ops = buildMigrationOperationsList(plan);
  assert.deepEqual(
    ops.map((o) => `${o.col}/${o.id}`),
    ['families/fam_1', 'people/per_1']
  );
});

