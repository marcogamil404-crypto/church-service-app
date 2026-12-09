import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDuplicateServantAuditReport,
  classifyDocIdFormat,
  normalizePhoneComparable,
  type DuplicateAuditDataset,
  type RawServerUser,
} from './duplicateServantAudit.ts';

function makeBaseDataset(): DuplicateAuditDataset {
  const protectedUser: RawServerUser = {
    id: 'UID_PROTECTED_003857_ABC123',
    rawDocId: 'UID_PROTECTED_003857_ABC123',
    name: 'ماركو جميل صبحى ونيس',
    username: 'user_003857',
    role: 'servant',
    phone: '01554003857',
    email: 'marco.correct@example.com',
    personId: 'person_correct_003857',
    assignedStageIds: ['stage_prim_a'],
    assignedClassIds: ['cls_prim_1', 'cls_prim_2', 'cls_prim_3'],
    isActive: true,
    createdAt: '2026-01-01',
    lastLogin: '2026-11-18',
  };

  const dup1AuthDoc: RawServerUser = {
    id: 'DupAuthUid28CharsLongAbc1234',
    rawDocId: 'DupAuthUid28CharsLongAbc1234',
    name: 'Marko Gamil',
    username: 'marcogamil217',
    role: 'servant',
    phone: '01207144317',
    email: 'marcogamil217@gmail.com',
    personId: 'person_dup_1',
    assignedStageIds: [],
    assignedClassIds: [],
    isActive: true,
    createdAt: '2026-02-01',
    lastLogin: '2026-02-02',
  };

  const dup2ManualDoc: RawServerUser = {
    id: 'u_1700000000123',
    rawDocId: 'u_1700000000123',
    name: 'أ/ ماركو جميل',
    username: 'marcogamil',
    role: 'servant',
    phone: '01207144317',
    email: 'marcogamil217@gmail.com',
    personId: 'person_dup_2',
    assignedStageIds: [],
    assignedClassIds: [],
    isActive: true,
    createdAt: '2026-02-05',
  };

  return {
    users: [protectedUser, dup1AuthDoc, dup2ManualDoc],
    admins: [
      {
        id: 'hD1bLpWVMtSGpue8GQVUSsg6kWM2',
        rawDocId: 'hD1bLpWVMtSGpue8GQVUSsg6kWM2',
        email: 'marcogamil404@gmail.com',
        name: 'أمين الخدمة',
      },
    ],
    stages: [
      {
        id: 'stage_prim_a',
        name: 'ابتدائي أ',
        description: '',
        code: 'PRIM_A',
        iconName: 'BookOpen',
        meetingDay: 'الجمعة',
        meetingTime: '09:00',
        order: 1,
        isActive: true,
      },
    ],
    classes: [
      {
        id: 'cls_prim_1',
        stageId: 'stage_prim_a',
        name: 'أولى ابتدائي',
        gradeLevel: '1',
        servantIds: ['UID_PROTECTED_003857_ABC123'],
      },
      {
        id: 'cls_prim_2',
        stageId: 'stage_prim_a',
        name: 'تانية ابتدائي',
        gradeLevel: '2',
        servantIds: ['UID_PROTECTED_003857_ABC123'],
      },
      {
        id: 'cls_prim_3',
        stageId: 'stage_prim_a',
        name: 'تالتة ابتدائي',
        gradeLevel: '3',
        servantIds: ['UID_PROTECTED_003857_ABC123'],
      },
    ],
    students: [],
    attendanceRecords: [],
    visitationNotes: [],
    families: [],
    people: [
      { id: 'person_correct_003857', fullName: 'ماركو جميل صبحى ونيس', createdAt: '2026-01-01' },
      { id: 'person_dup_1', fullName: 'Marko Gamil', phone: '01207144317', createdAt: '2026-02-01' },
      { id: 'person_dup_2', fullName: 'أ/ ماركو جميل', phone: '01207144317', createdAt: '2026-02-05' },
    ],
    ministries: [],
    events: [],
    financialRecords: [],
    assets: [],
    documents: [],
    tasks: [],
  };
}

test('classifyDocIdFormat distinguishes Firebase Auth UID vs manual app u_ IDs', () => {
  assert.equal(classifyDocIdFormat('DupAuthUid28CharsLongAbc1234').classification, 'firebase_auth_uid_doc');
  assert.equal(classifyDocIdFormat('u_1700000000123').classification, 'manual_app_doc_id');
  assert.equal(normalizePhoneComparable('+20 120-714-4317'), '1207144317');
});

test('audit identifies both duplicates, preserves @user_003857 completely, and classifies isolated people', () => {
  const dataset = makeBaseDataset();
  const report = buildDuplicateServantAuditReport(dataset, {
    currentAdminAuthUid: 'hD1bLpWVMtSGpue8GQVUSsg6kWM2',
    currentAdminAuthEmail: 'marcogamil404@gmail.com',
  });

  assert.equal(report.isProtectedAccountIntact, true);
  assert.equal(report.protectedAccounts.length, 1);
  assert.equal(report.protectedAccounts[0].docId, 'UID_PROTECTED_003857_ABC123');
  assert.equal(report.duplicateTargets.length, 2);

  assert.deepEqual(
    report.cleanupPlan.safeToDeleteUserDocIds.sort(),
    ['DupAuthUid28CharsLongAbc1234', 'u_1700000000123'].sort()
  );
  assert.deepEqual(
    report.cleanupPlan.safeToDeletePersonDocIds.sort(),
    ['person_dup_1', 'person_dup_2'].sort()
  );
  assert.equal(report.cleanupPlan.keptUserDocIds.includes('UID_PROTECTED_003857_ABC123'), true);
  assert.equal(report.cleanupPlan.keptPersonDocIds.includes('person_correct_003857'), true);
  assert.equal(report.authCorrelation.firebaseAuthUidDocCount, 1);
  assert.equal(report.authCorrelation.manualAppDocCount, 1);
  assert.equal(report.authCorrelation.anyTargetSharesWithProtected, false);
});

test('audit HARD BLOCKS deletion if duplicate shares UID/docId or email with @user_003857 or current Admin', () => {
  const dataset = makeBaseDataset();
  // Simulate dangerous collision where duplicate has same explicit uid field or email as @user_003857
  dataset.users[1].rawUidField = 'UID_PROTECTED_003857_ABC123';
  dataset.users[2].email = 'marcogamil404@gmail.com';

  const report = buildDuplicateServantAuditReport(dataset, {
    currentAdminAuthUid: 'hD1bLpWVMtSGpue8GQVUSsg6kWM2',
    currentAdminAuthEmail: 'marcogamil404@gmail.com',
  });

  assert.equal(report.authCorrelation.anyTargetSharesWithProtected, true);
  assert.equal(report.authCorrelation.anyTargetSharesWithCurrentAdmin, true);
  assert.equal(report.cleanupPlan.safeToDeleteUserDocIds.length, 0);
  assert.equal(report.cleanupPlan.blockedItems.length, 2);
});

test('audit keeps shared people doc and historical records while allowing safe class servantIds removal', () => {
  const dataset = makeBaseDataset();
  // Suppose person_dup_1 is ALSO linked to a family card, and dup1 recorded an attendance sheet and was in cls_prim_1
  dataset.families.push({
    id: 'fam_1',
    familyName: 'جميل',
    headOfHousehold: 'ماركو',
    phone: '01207144317',
    address: 'كفر أسعد',
    createdAt: '2026-01-01',
    members: [
      {
        id: 'm_1',
        personId: 'person_dup_1',
        name: 'Marko Gamil',
        relationship: 'father',
        gender: 'male',
      },
    ],
  });
  dataset.attendanceRecords.push({
    id: 'att_1',
    date: '2026-03-01',
    meetingType: 'sunday_school',
    stageId: 'stage_prim_a',
    classId: 'cls_prim_1',
    recordedByServantId: 'DupAuthUid28CharsLongAbc1234',
    recordedByName: 'Marko Gamil',
    recordedAt: '2026-03-01T09:00:00Z',
    entries: [],
  });
  dataset.classes[0].servantIds.push('u_1700000000123');

  const report = buildDuplicateServantAuditReport(dataset, {
    currentAdminAuthUid: 'hD1bLpWVMtSGpue8GQVUSsg6kWM2',
    currentAdminAuthEmail: 'marcogamil404@gmail.com',
  });

  // person_dup_1 is referenced by family -> MUST BE KEPT; person_dup_2 is isolated -> safe to delete
  assert.equal(report.cleanupPlan.safeToDeletePersonDocIds.includes('person_dup_1'), false);
  assert.equal(report.cleanupPlan.safeToDeletePersonDocIds.includes('person_dup_2'), true);
  assert.equal(report.cleanupPlan.keptPersonDocIds.includes('person_dup_1'), true);

  // Class removal targets ONLY duplicate ID, never protected UID
  assert.equal(report.cleanupPlan.classesToRemoveServantIdsFrom.length, 1);
  assert.deepEqual(report.cleanupPlan.classesToRemoveServantIdsFrom[0].servantIdsToRemove, [
    'u_1700000000123',
  ]);

  // Historical attendance is preserved and logged
  assert.ok(
    report.cleanupPlan.preservedHistoricalNotes.some((n) => n.includes('1 سجل تاريخي'))
  );
});
