import test from 'node:test';
import assert from 'node:assert/strict';
import { User, AttendanceRecord, VisitationFollowUp, Student } from '../types/church.ts';
import { canUserManage } from './churchLogic.ts';

/**
 * EXACT SIMULATION OF FIRESTORE SECURITY RULES (firestore.rules)
 * 
 * This suite evaluates the Boolean evaluation logic of each rule function and match block in /firestore.rules:
 * - isServant()
 * - isServantAssignedToClass()
 * - isServantInServiceGroup()
 * - isServantPermittedForStudent()
 * - match /attendance_records/{recordId} (get, list, create, update, delete)
 * - match /visitation_notes/{noteId} (get, list, create, update, delete)
 * - match /students/{studentId} (get, list, create, update, delete)
 * 
 * Note: These are pure TypeScript rule simulation tests verifying logic correctness;
 * they do not require an active Java Firestore Emulator process.
 */

// Simulation of getUserData() & helper functions from firestore.rules
function simulateGetStageServiceGroup(stId: string | undefined): string {
  if (!stId) return 'general';
  if (stId === 'stage_nursery') return 'nursery';
  if (stId === 'stage_prim_a') return 'primary_a';
  if (stId === 'stage_prim_b') return 'primary_b';
  if (stId === 'stage_prep') return 'prep';
  if (stId === 'stage_sec') return 'sec';
  if (stId === 'stage_youth') return 'youth';
  return 'general';
}

function simulateIsAdmin(user: Partial<User> | null): boolean {
  if (!user) return false;
  return (
    user.id === 'hD1bLpWVMtSGpue8GQVUSsg6kWM2' ||
    user.email === 'marcogamil404@gmail.com' ||
    user.role === 'admin'
  );
}

function simulateIsServant(user: Partial<User> | null): boolean {
  if (simulateIsAdmin(user)) return true;
  return !!user && user.role === 'servant' && user.isActive === true;
}

function simulateIsServantInServiceGroup(userDoc: Partial<User> | null, targetGroup: string): boolean {
  if (simulateIsAdmin(userDoc)) return true;
  if (!simulateIsServant(userDoc) || !userDoc) return false;

  const hasGroups = 'assignedServiceGroups' in userDoc && Array.isArray(userDoc.assignedServiceGroups);
  const hasStages = 'assignedStageIds' in userDoc && Array.isArray(userDoc.assignedStageIds);

  const groupMatches =
    hasGroups &&
    (userDoc.assignedServiceGroups!.includes(targetGroup as any) ||
      ((targetGroup === 'primary_a' || targetGroup === 'primary_b') &&
        userDoc.assignedServiceGroups!.includes('primary' as any)));

  const stageMatches =
    hasStages &&
    ((targetGroup === 'primary_a' && userDoc.assignedStageIds!.includes('stage_prim_a')) ||
      (targetGroup === 'primary_b' && userDoc.assignedStageIds!.includes('stage_prim_b')) ||
      (targetGroup === 'prep' && userDoc.assignedStageIds!.includes('stage_prep')) ||
      (targetGroup === 'sec' && userDoc.assignedStageIds!.includes('stage_sec')) ||
      (targetGroup === 'nursery' && userDoc.assignedStageIds!.includes('stage_nursery')) ||
      (targetGroup === 'youth' && userDoc.assignedStageIds!.includes('stage_youth')));

  return groupMatches || stageMatches;
}

function simulateIsServantAssignedToClass(
  userDoc: Partial<User> | null,
  stageId?: string,
  classId?: string
): boolean {
  if (simulateIsAdmin(userDoc)) return true;
  if (!simulateIsServant(userDoc) || !userDoc) return false;

  const isStageWide = 'permissionScope' in userDoc && userDoc.permissionScope === 'stage_wide';
  const hasStages =
    'assignedStageIds' in userDoc &&
    Array.isArray(userDoc.assignedStageIds) &&
    userDoc.assignedStageIds.length > 0;
  const hasClasses =
    'assignedClassIds' in userDoc &&
    Array.isArray(userDoc.assignedClassIds) &&
    userDoc.assignedClassIds.length > 0;

  if (isStageWide) {
    return hasStages && typeof stageId === 'string' && userDoc.assignedStageIds!.includes(stageId);
  }
  return hasClasses && typeof classId === 'string' && userDoc.assignedClassIds!.includes(classId);
}

function simulateIsServantPermittedForStudent(
  userDoc: Partial<User> | null,
  stageId?: string,
  classId?: string
): boolean {
  if (simulateIsAdmin(userDoc)) return true;
  if (!simulateIsServant(userDoc) || !userDoc) return false;

  const hasStages =
    'assignedStageIds' in userDoc &&
    Array.isArray(userDoc.assignedStageIds) &&
    userDoc.assignedStageIds.length > 0;

  const stageMatches = hasStages && typeof stageId === 'string' && userDoc.assignedStageIds!.includes(stageId);
  const groupMatches = simulateIsServantInServiceGroup(userDoc, simulateGetStageServiceGroup(stageId));

  return stageMatches || groupMatches;
}

// ---------------------------------------------------------------------------
// Match Block Evaluators for attendance_records
// ---------------------------------------------------------------------------

function evaluateAttendanceGet(
  user: Partial<User> | null,
  record: { stageId: string; classId: string }
): boolean {
  return simulateIsServantAssignedToClass(user, record.stageId, record.classId);
}

/**
 * In Firestore: A query evaluates rules against potential matching documents.
 * If query has no filter, it fails because it could return documents where isServantAssignedToClass is false.
 * If query filters by classId in [assignedClassIds], every matching doc satisfies the rule, so it succeeds.
 */
function evaluateAttendanceListQuery(
  user: Partial<User> | null,
  queryFilter?: { field: string; op: '==' | 'in'; values: string[] }
): boolean {
  if (simulateIsAdmin(user)) return true;
  if (!simulateIsServant(user)) return false;

  // Unfiltered list query (e.g. getDocs(collection(db, 'attendance_records')))
  if (!queryFilter) {
    return false; // REJECTED by rule because non-admin cannot prove all documents in collection belong to their class
  }

  // Filtered by classId: every value in filter must satisfy isServantAssignedToClass
  if (queryFilter.field === 'classId') {
    return queryFilter.values.every((val) =>
      simulateIsServantAssignedToClass(user, undefined, val)
    );
  }

  // Filtered by stageId (for general stage supervisors)
  if (queryFilter.field === 'stageId') {
    return queryFilter.values.every((val) =>
      simulateIsServantAssignedToClass(user, val, undefined)
    );
  }

  return false;
}

function evaluateAttendanceUpdate(
  user: Partial<User> | null,
  existingRecord: { id: string; stageId: string; classId: string },
  incomingRecord: { id: string; stageId: string; classId: string }
): boolean {
  return (
    simulateIsServantAssignedToClass(user, existingRecord.stageId, existingRecord.classId) &&
    simulateIsServantAssignedToClass(user, incomingRecord.stageId, incomingRecord.classId) &&
    incomingRecord.id === existingRecord.id &&
    incomingRecord.stageId === existingRecord.stageId &&
    incomingRecord.classId === existingRecord.classId
  );
}

// ---------------------------------------------------------------------------
// Match Block Evaluators for visitation_notes
// ---------------------------------------------------------------------------

function evaluateVisitationGet(
  user: Partial<User> | null,
  note: { servantId?: string; serviceGroup?: string }
): boolean {
  if (simulateIsAdmin(user)) return true;
  if (!simulateIsServant(user) || !user) return false;

  const isAuthor = note.servantId === user.id;
  const inGroup = !!note.serviceGroup && simulateIsServantInServiceGroup(user, note.serviceGroup);
  return isAuthor || inGroup;
}

function evaluateVisitationListQuery(
  user: Partial<User> | null,
  queryFilter?: { field: string; values: string[] }
): boolean {
  if (simulateIsAdmin(user)) return true;
  if (!simulateIsServant(user) || !user) return false;

  // Unfiltered list query: REJECTED because could return notes of other service groups
  if (!queryFilter) return false;

  if (queryFilter.field === 'serviceGroup') {
    return queryFilter.values.every((group) =>
      simulateIsServantInServiceGroup(user, group)
    );
  }

  if (queryFilter.field === 'servantId') {
    return queryFilter.values.every((sId) => sId === user.id);
  }

  return false;
}

// ---------------------------------------------------------------------------
// Match Block Evaluators for students
// ---------------------------------------------------------------------------

const DEFAULT_ACTIVE_STAGE_IDS = new Set([
  'stage_prim_a',
  'stage_prim_b',
  'stage_prep',
  'stage_sec',
  'stage_youth',
  'stage_nursery',
]);

const DEFAULT_ACTIVE_CLASSES_BY_ID = new Map<string, { stageId: string }>([
  ['cls_prim_1', { stageId: 'stage_prim_a' }],
  ['cls_prim_2', { stageId: 'stage_prim_a' }],
  ['cls_prim_4', { stageId: 'stage_prim_b' }],
  ['cls_prep_1', { stageId: 'stage_prep' }],
  ['cls_sec_1', { stageId: 'stage_sec' }],
]);

function simulateHasActiveStageAndClass(
  stageId: string,
  classId: string,
  activeStages = DEFAULT_ACTIVE_STAGE_IDS,
  activeClasses = DEFAULT_ACTIVE_CLASSES_BY_ID
): boolean {
  const validId = (v: string) => typeof v === 'string' && v.length <= 128 && /^[a-zA-Z0-9_-]+$/.test(v);
  if (!validId(stageId) || !validId(classId)) return false;
  if (!activeStages.has(stageId)) return false;
  const cls = activeClasses.get(classId);
  return Boolean(cls && cls.stageId === stageId);
}

function simulateIsValidEgyptianMobile(phone: unknown): boolean {
  return typeof phone === 'string' && /^01[0125][0-9]{8}$/.test(phone);
}

function simulateIsValidEgyptianNationalId(nid: unknown): boolean {
  if (typeof nid !== 'string' || !/^[23][0-9]{13}$/.test(nid)) return false;
  if (/^(0{14}|1{14}|2{14}|3{14}|4{14}|5{14}|6{14}|7{14}|8{14}|9{14})$/.test(nid)) return false;
  if (/^[23](0{13}|1{13}|2{13}|3{13}|4{13}|5{13}|6{13}|7{13}|8{13}|9{13})$/.test(nid)) return false;
  const year = (nid.slice(0, 1) === '2' ? 1900 : 2000) + Number(nid.slice(1, 3));
  const month = Number(nid.slice(3, 5));
  const day = Number(nid.slice(5, 7));
  if (month < 1 || month > 12 || day < 1) return false;
  const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  if (month === 2) return day <= (isLeap ? 29 : 28);
  if ([4, 6, 9, 11].includes(month)) return day <= 30;
  return day <= 31;
}

function simulateIsOptionalValidNationalId(nid: unknown): boolean {
  return typeof nid === 'string' && (nid === '' || simulateIsValidEgyptianNationalId(nid));
}

function evaluateStudentGet(
  user: Partial<User> | null,
  student: { stageId: string; classId: string }
): boolean {
  if (simulateIsAdmin(user)) return true;
  return simulateIsServantPermittedForStudent(user, student.stageId, student.classId);
}

function evaluateStudentCreate(
  user: Partial<User> | null,
  student: {
    stageId: string;
    classId: string;
    fullName: string;
    parentPhone?: string;
    nationalId?: string;
    phone?: string;
    dataIssues?: unknown[];
  },
  activeStages = DEFAULT_ACTIVE_STAGE_IDS,
  activeClasses = DEFAULT_ACTIVE_CLASSES_BY_ID
): boolean {
  const roleOk =
    simulateIsAdmin(user) ||
    (simulateIsServantAssignedToClass(user, student.stageId, student.classId) &&
      simulateHasActiveStageAndClass(student.stageId, student.classId, activeStages, activeClasses) &&
      typeof student.fullName === 'string' &&
      student.fullName.length > 0 &&
      student.fullName.length <= 150);
  if (!roleOk) return false;

  const effectiveParentPhone = 'parentPhone' in student ? student.parentPhone : '01012345678';
  const parentPhoneOk = simulateIsValidEgyptianMobile(effectiveParentPhone);
  const nationalIdOk = !('nationalId' in student) || simulateIsOptionalValidNationalId(student.nationalId);
  const phoneOk = !('phone' in student) || student.phone === '' || simulateIsValidEgyptianMobile(student.phone);
  const issuesOk =
    !('dataIssues' in student) || (Array.isArray(student.dataIssues) && student.dataIssues.length <= 20);

  return parentPhoneOk && nationalIdOk && phoneOk && issuesOk;
}

function evaluateStudentUpdate(
  user: Partial<User> | null,
  existingStudent: {
    id: string;
    stageId: string;
    classId: string;
    fullName: string;
    parentPhone?: string;
    nationalId?: string;
    phone?: string;
    statusHistory?: unknown[];
  },
  incomingStudent: {
    id: string;
    stageId: string;
    classId: string;
    fullName: string;
    parentPhone?: string;
    nationalId?: string;
    phone?: string;
    dataIssues?: unknown[];
    statusHistory?: unknown[];
  },
  activeStages = DEFAULT_ACTIVE_STAGE_IDS,
  activeClasses = DEFAULT_ACTIVE_CLASSES_BY_ID
): boolean {
  const roleOk =
    simulateIsAdmin(user) ||
    (simulateIsServantAssignedToClass(user, existingStudent.stageId, existingStudent.classId) &&
      simulateHasActiveStageAndClass(incomingStudent.stageId, incomingStudent.classId, activeStages, activeClasses) &&
      ((incomingStudent.stageId === existingStudent.stageId && incomingStudent.classId === existingStudent.classId) ||
        (simulateIsServantAssignedToClass(user, incomingStudent.stageId, incomingStudent.classId) &&
          (incomingStudent.statusHistory?.length ?? 0) > (existingStudent.statusHistory?.length ?? 0))) &&
      (!('id' in existingStudent) || incomingStudent.id === existingStudent.id) &&
      typeof incomingStudent.fullName === 'string' &&
      incomingStudent.fullName.length > 0 &&
      incomingStudent.fullName.length <= 150);
  if (!roleOk) return false;

  const nationalIdOk =
    !('nationalId' in incomingStudent) ||
    incomingStudent.nationalId === '' ||
    ('nationalId' in existingStudent && incomingStudent.nationalId === existingStudent.nationalId) ||
    simulateIsValidEgyptianNationalId(incomingStudent.nationalId);

  const parentPhoneOk =
    (!('parentPhone' in existingStudent) && !('parentPhone' in incomingStudent)) ||
    ('parentPhone' in existingStudent && incomingStudent.parentPhone === existingStudent.parentPhone) ||
    ('parentPhone' in incomingStudent && simulateIsValidEgyptianMobile(incomingStudent.parentPhone));

  const phoneOk =
    !('phone' in incomingStudent) ||
    incomingStudent.phone === '' ||
    ('phone' in existingStudent && incomingStudent.phone === existingStudent.phone) ||
    simulateIsValidEgyptianMobile(incomingStudent.phone);

  const issuesOk =
    !('dataIssues' in incomingStudent) ||
    (Array.isArray(incomingStudent.dataIssues) && incomingStudent.dataIssues.length <= 20);

  return nationalIdOk && parentPhoneOk && phoneOk && issuesOk;
}

// ===========================================================================
// Test Fixtures
// ===========================================================================

const adminUser: User = {
  id: 'hD1bLpWVMtSGpue8GQVUSsg6kWM2',
  name: 'ماركو جميل',
  username: 'marcogamil404',
  role: 'admin',
  phone: '01222222222',
  email: 'marcogamil404@gmail.com',
  assignedStageIds: ['stage_prim_a', 'stage_prim_b', 'stage_prep', 'stage_sec'],
  isActive: true,
  createdAt: '2026-01-01',
};

const servantPrim1: User = {
  id: 'servant_prim_1',
  name: 'خادم أولى ابتدائي',
  username: 'servant_prim1',
  role: 'servant',
  phone: '01211111111',
  email: 'servant1@church.org',
  assignedStageIds: ['stage_prim_a'],
  assignedClassIds: ['cls_prim_1'],
  assignedServiceGroups: ['primary_a'],
  isActive: true,
  createdAt: '2026-01-01',
};

const servantPrim2: User = {
  id: 'servant_prim_2',
  name: 'خادم تانية ابتدائي',
  username: 'servant_prim2',
  role: 'servant',
  phone: '01222222223',
  email: 'servant2@church.org',
  assignedStageIds: ['stage_prim_a'],
  assignedClassIds: ['cls_prim_2'],
  assignedServiceGroups: ['primary_a'],
  isActive: true,
  createdAt: '2026-01-01',
};

const servantPrimB: User = {
  id: 'servant_prim_b',
  name: 'خادم رابعة ابتدائي (Primary B)',
  username: 'servant_primb',
  role: 'servant',
  phone: '01266666667',
  email: 'primb@church.org',
  assignedStageIds: ['stage_prim_b'],
  assignedClassIds: ['cls_prim_4'],
  assignedServiceGroups: ['primary_b'],
  isActive: true,
  createdAt: '2026-01-01',
};

const servantPrep: User = {
  id: 'servant_prep',
  name: 'خادم إعدادي',
  username: 'servant_prep',
  role: 'servant',
  phone: '01244444445',
  email: 'prep@church.org',
  assignedStageIds: ['stage_prep'],
  assignedClassIds: ['cls_prep_1'],
  assignedServiceGroups: ['prep'],
  isActive: true,
  createdAt: '2026-01-01',
};

const servantSec: User = {
  id: 'servant_sec',
  name: 'خادم ثانوي',
  username: 'servant_sec',
  role: 'servant',
  phone: '01255555556',
  email: 'sec@church.org',
  assignedStageIds: ['stage_sec'],
  assignedClassIds: ['cls_sec_1'],
  assignedServiceGroups: ['sec'],
  isActive: true,
  createdAt: '2026-01-01',
};

// ===========================================================================
// TEST SUITE: Strict Firestore Security Rule Evaluations
// ===========================================================================

test('R1. [Attendance] Grade 1 Primary servant reading Grade 2 doc via getDoc() is DENIED', () => {
  const grade2Record = { stageId: 'stage_prim_a', classId: 'cls_prim_2' };
  const allowed = evaluateAttendanceGet(servantPrim1, grade2Record);
  assert.equal(allowed, false, 'Direct getDoc on an unassigned class record must be rejected');
});

test('R2. [Attendance] Grade 1 Primary servant reading Grade 1 doc via getDoc() is ALLOWED', () => {
  const grade1Record = { stageId: 'stage_prim_a', classId: 'cls_prim_1' };
  const allowed = evaluateAttendanceGet(servantPrim1, grade1Record);
  assert.equal(allowed, true, 'Direct getDoc on an assigned class record must be permitted');
});

test('R3. [Attendance] Unfiltered list query getDocs(collection("attendance_records")) by a servant is DENIED', () => {
  const allowed = evaluateAttendanceListQuery(servantPrim1, undefined);
  assert.equal(allowed, false, 'Unfiltered collection queries must be denied for non-admin servants');
});

test('R4. [Attendance] Query scoped by where("classId", "in", ["cls_prim_1"]) for Grade 1 servant is ALLOWED', () => {
  const allowed = evaluateAttendanceListQuery(servantPrim1, {
    field: 'classId',
    op: 'in',
    values: ['cls_prim_1'],
  });
  assert.equal(allowed, true, 'Scoped query on assigned classId must be permitted');
});

test('R5. [Attendance] Query scoped by where("classId", "in", ["cls_prim_2"]) for Grade 1 servant is DENIED', () => {
  const allowed = evaluateAttendanceListQuery(servantPrim1, {
    field: 'classId',
    op: 'in',
    values: ['cls_prim_2'],
  });
  assert.equal(allowed, false, 'Direct query attempting to list unassigned classId must be rejected');
});

test('R6. [Attendance] Attendance record update cannot modify classId or stageId to bypass authorization', () => {
  const existingRecord = { id: 'rec_100', stageId: 'stage_prim_a', classId: 'cls_prim_1' };
  
  // Normal edit: same class & stage -> ALLOWED
  const normalUpdate = { id: 'rec_100', stageId: 'stage_prim_a', classId: 'cls_prim_1' };
  assert.equal(evaluateAttendanceUpdate(servantPrim1, existingRecord, normalUpdate), true);

  // Malicious edit: trying to change classId to cls_prim_2 -> DENIED
  const tamperedClass = { id: 'rec_100', stageId: 'stage_prim_a', classId: 'cls_prim_2' };
  assert.equal(evaluateAttendanceUpdate(servantPrim1, existingRecord, tamperedClass), false);

  // Malicious edit: trying to change stageId -> DENIED
  const tamperedStage = { id: 'rec_100', stageId: 'stage_prep', classId: 'cls_prim_1' };
  assert.equal(evaluateAttendanceUpdate(servantPrim1, existingRecord, tamperedStage), false);
});

test('R7. [Pastoral Notes] Grade 1 Primary servant reading Grade 2 Primary notes (same group) is ALLOWED', () => {
  const grade2Note = { servantId: 'servant_prim_2', serviceGroup: 'primary_a' };
  const allowed = evaluateVisitationGet(servantPrim1, grade2Note);
  assert.equal(allowed, true, 'Cross-class pastoral reading within same service group must be permitted');
});

test('R8. [Pastoral Notes] Preparatory servant reading Primary notes via getDoc is DENIED', () => {
  const primaryNote = { servantId: 'servant_prim_1', serviceGroup: 'primary_a' };
  const allowed = evaluateVisitationGet(servantPrep, primaryNote);
  assert.equal(allowed, false, 'Preparatory servant must not access Primary notes');
});

test('R9. [Pastoral Notes] Secondary servant reading Preparatory or Primary notes via getDoc is DENIED', () => {
  const primaryNote = { servantId: 'servant_prim_1', serviceGroup: 'primary_a' };
  const prepNote = { servantId: 'servant_prep', serviceGroup: 'prep' };
  assert.equal(evaluateVisitationGet(servantSec, primaryNote), false);
  assert.equal(evaluateVisitationGet(servantSec, prepNote), false);
});

test('R10. [Pastoral Notes] Unfiltered list query on visitation_notes is DENIED for non-admins', () => {
  assert.equal(evaluateVisitationListQuery(servantPrim1, undefined), false);
  assert.equal(evaluateVisitationListQuery(servantPrep, undefined), false);
});

test('R11. [Pastoral Notes] Scoped query where("serviceGroup", "==", "primary_a") is ALLOWED for Primary A, DENIED for Prep', () => {
  const primaryQuery = { field: 'serviceGroup', values: ['primary_a'] };
  assert.equal(evaluateVisitationListQuery(servantPrim1, primaryQuery), true, 'Primary servant queries primary_a notes');
  assert.equal(evaluateVisitationListQuery(servantPrep, primaryQuery), false, 'Prep servant cannot query primary_a notes');
});

test('R12. [Defensive Field Handling] Missing or undefined assignedStageIds / assignedClassIds does not crash and denies access', () => {
  const incompleteUser: Partial<User> = {
    id: 'user_incomplete',
    role: 'servant',
    isActive: true,
    // assignedStageIds and assignedClassIds are intentionally undefined!
  };

  // Must safely evaluate to false without throwing reference/type error
  assert.equal(simulateIsServantAssignedToClass(incompleteUser, 'stage_prim_a', 'cls_prim_1'), false);
  assert.equal(simulateIsServantInServiceGroup(incompleteUser, 'primary'), false);
  assert.equal(simulateIsServantPermittedForStudent(incompleteUser, 'stage_prim_a', 'cls_prim_1'), false);
  assert.equal(evaluateAttendanceGet(incompleteUser, { stageId: 'stage_prim_a', classId: 'cls_prim_1' }), false);
  assert.equal(evaluateAttendanceListQuery(incompleteUser, { field: 'classId', op: 'in', values: ['cls_prim_1'] }), false);
});

test('R13. [Defensive Field Handling] Empty arrays [] safely evaluate and deny access', () => {
  const emptyArraysUser: Partial<User> = {
    id: 'user_empty',
    role: 'servant',
    isActive: true,
    assignedStageIds: [],
    assignedClassIds: [],
    assignedServiceGroups: [],
  };

  assert.equal(simulateIsServantAssignedToClass(emptyArraysUser, 'stage_prim_a', 'cls_prim_1'), false);
  assert.equal(simulateIsServantInServiceGroup(emptyArraysUser, 'primary'), false);
  assert.equal(simulateIsServantPermittedForStudent(emptyArraysUser, 'stage_prim_a', 'cls_prim_1'), false);
  assert.equal(evaluateAttendanceGet(emptyArraysUser, { stageId: 'stage_prim_a', classId: 'cls_prim_1' }), false);
  assert.equal(evaluateAttendanceListQuery(emptyArraysUser, { field: 'classId', op: 'in', values: ['cls_prim_1'] }), false);
});

test('R14. [General Admin] Administrator retains unrestricted read & query access across all collections', () => {
  // Can read any document
  assert.equal(evaluateAttendanceGet(adminUser, { stageId: 'stage_prim_a', classId: 'cls_prim_2' }), true);
  assert.equal(evaluateVisitationGet(adminUser, { serviceGroup: 'primary' }), true);
  assert.equal(evaluateVisitationGet(adminUser, { serviceGroup: 'prep' }), true);
  assert.equal(evaluateVisitationGet(adminUser, { serviceGroup: 'sec' }), true);

  // Can run unfiltered collection queries
  assert.equal(evaluateAttendanceListQuery(adminUser, undefined), true);
  assert.equal(evaluateVisitationListQuery(adminUser, undefined), true);
});

test('R15. [Service Group Separation] Primary A servant reading Primary B note is DENIED', () => {
  const notePrimB = { servantId: 'servant_prim_b', serviceGroup: 'primary_b' };
  assert.equal(evaluateVisitationGet(servantPrim1, notePrimB), false, 'Primary A cannot read Primary B note');
});

test('R16. [Service Group Separation] Primary B servant reading Primary A note is DENIED', () => {
  const notePrimA = { servantId: 'servant_prim_1', serviceGroup: 'primary_a' };
  assert.equal(evaluateVisitationGet(servantPrimB, notePrimA), false, 'Primary B cannot read Primary A note');
});

test('R17. [Service Group Separation] Primary B servant reading Primary B note is ALLOWED', () => {
  const notePrimB = { servantId: 'servant_prim_b', serviceGroup: 'primary_b' };
  assert.equal(evaluateVisitationGet(servantPrimB, notePrimB), true, 'Primary B servant can read Primary B note');
});

test('R18. [Query Scope Separation] Primary A servant querying serviceGroup primary_b is DENIED', () => {
  const queryPrimB = { field: 'serviceGroup', values: ['primary_b'] };
  assert.equal(evaluateVisitationListQuery(servantPrim1, queryPrimB), false, 'Querying another service group must be rejected');
});

test('R19. [Legacy Notes Security] Legacy note without serviceGroup is accessible ONLY to author', () => {
  const legacyNote = { servantId: 'servant_prim_1' }; // No serviceGroup
  // Author can read via servantId == auth.uid
  assert.equal(evaluateVisitationGet(servantPrim1, legacyNote), true, 'Author reads their own legacy note');
  // Servant in Primary B is DENIED
  assert.equal(evaluateVisitationGet(servantPrimB, legacyNote), false, 'Other servant cannot read unverified legacy note');
  // Prep servant is DENIED
  assert.equal(evaluateVisitationGet(servantPrep, legacyNote), false, 'Prep servant cannot read unverified legacy note');
});

test('R20. [Student Scope] Primary A servant cannot access Primary B student document via getDoc', () => {
  // student in Primary A
  assert.equal(simulateIsServantPermittedForStudent(servantPrim1, 'stage_prim_a', 'cls_prim_2'), true);
  // student in Primary B
  assert.equal(simulateIsServantPermittedForStudent(servantPrim1, 'stage_prim_b', 'cls_prim_4'), false);
  // servant of Primary B accessing student in Primary B
  assert.equal(simulateIsServantPermittedForStudent(servantPrimB, 'stage_prim_b', 'cls_prim_4'), true);
});

test('R21. [Student Write] Administrator can create or update any student in any class/stage without being assigned as servant', () => {
  const newStudent = { stageId: 'stage_prim_a', classId: 'cls_prim_1', fullName: 'مخدوم جديد في أولى' };
  assert.equal(evaluateStudentCreate(adminUser, newStudent), true, 'Admin can create student in Primary A');

  const newStudentPrimB = { stageId: 'stage_prim_b', classId: 'cls_prim_4', fullName: 'مخدوم جديد في رابعة' };
  assert.equal(evaluateStudentCreate(adminUser, newStudentPrimB), true, 'Admin can create student in Primary B');

  const existingStudent = { id: 'std_101', stageId: 'stage_prep', classId: 'cls_prep_1', fullName: 'مخدوم إعدادي' };
  const updatedStudent = { id: 'std_101', stageId: 'stage_prep', classId: 'cls_prep_1', fullName: 'مخدوم إعدادي معدل' };
  assert.equal(evaluateStudentUpdate(adminUser, existingStudent, updatedStudent), true, 'Admin can update student in Prep');
});

test('R22. [Student Write] Servant can create and update students ONLY in their assigned class', () => {
  const studentInAssignedClass = { stageId: 'stage_prim_a', classId: 'cls_prim_1', fullName: 'مخدوم جديد في أولى' };
  assert.equal(evaluateStudentCreate(servantPrim1, studentInAssignedClass), true, 'Servant can create student in assigned class');

  const studentInOtherClass = { stageId: 'stage_prim_a', classId: 'cls_prim_2', fullName: 'مخدوم في تانية' };
  assert.equal(evaluateStudentCreate(servantPrim1, studentInOtherClass), false, 'Servant cannot create student in unassigned class');

  const studentInOtherGroup = { stageId: 'stage_prim_b', classId: 'cls_prim_4', fullName: 'مخدوم في رابعة' };
  assert.equal(evaluateStudentCreate(servantPrim1, studentInOtherGroup), false, 'Servant cannot create student in other service group');
});

// ===========================================================================
// Step 2.3 Hardening Rules Simulations: /users, /families, /people
// ===========================================================================

function simulateUserRead(requester: Partial<User> | null, targetUserId: string): boolean {
  if (!requester) return false;
  return requester.id === targetUserId || simulateIsAdmin(requester);
}

function simulateIsServantInAnyGroup(user: Partial<User> | null, groupsList: unknown): boolean {
  if (simulateIsAdmin(user)) return true;
  if (!simulateIsServant(user) || !Array.isArray(groupsList)) return false;
  return groupsList.some((g) => typeof g === 'string' && simulateIsServantInServiceGroup(user, g));
}

function simulateValidFamily(data: Record<string, any>, familyId: string): boolean {
  const required = ['id', 'familyName', 'headOfHousehold', 'phone', 'address', 'createdAt', 'members'];
  const allowed = [
    'id', 'familyName', 'headOfHousehold', 'phone', 'secondaryPhone',
    'address', 'area', 'confessionFather', 'notes', 'serviceGroups',
    'createdAt', 'createdBy', 'updatedAt', 'updatedBy', 'members',
  ];
  return (
    required.every((k) => k in data) &&
    Object.keys(data).every((k) => allowed.includes(k)) &&
    data.id === familyId &&
    typeof data.familyName === 'string' && data.familyName.length > 0 &&
    typeof data.headOfHousehold === 'string' && data.headOfHousehold.length > 0 &&
    typeof data.phone === 'string' && data.phone.length > 0 &&
    typeof data.address === 'string' && data.address.length > 0 &&
    Array.isArray(data.members) &&
    (!('serviceGroups' in data) || (Array.isArray(data.serviceGroups) && data.serviceGroups.length <= 10))
  );
}

function simulateValidPerson(data: Record<string, any>, personId: string): boolean {
  const required = ['id', 'fullName', 'createdAt'];
  const allowed = [
    'id', 'fullName', 'nationalId', 'phone', 'secondaryPhone',
    'dateOfBirth', 'gender', 'address', 'area', 'confessionFather',
    'notes', 'healthNotes', 'occupation', 'serviceGroups',
    'createdAt', 'updatedAt', 'createdBy', 'updatedBy',
  ];
  return (
    required.every((k) => k in data) &&
    Object.keys(data).every((k) => allowed.includes(k)) &&
    data.id === personId &&
    typeof data.fullName === 'string' && data.fullName.length > 0 &&
    typeof data.createdAt === 'string' &&
    (!('serviceGroups' in data) || (Array.isArray(data.serviceGroups) && data.serviceGroups.length <= 10))
  );
}

function simulateFamilyGet(user: Partial<User> | null, fam: Record<string, any>): boolean {
  if (simulateIsAdmin(user)) return true;
  return simulateIsServant(user) && 'serviceGroups' in fam && simulateIsServantInAnyGroup(user, fam.serviceGroups);
}

function simulateFamilyListQuery(user: Partial<User> | null, queryGroups?: string[]): boolean {
  if (simulateIsAdmin(user)) return true;
  if (!simulateIsServant(user)) return false;
  if (!queryGroups || queryGroups.length === 0) return false;
  return queryGroups.every((g) => simulateIsServantInServiceGroup(user, g));
}

function simulateIsValidFamilyPhone(phone: unknown): boolean {
  return typeof phone === 'string' && (phone === 'غير مسجل' || simulateIsValidEgyptianMobile(phone));
}

function simulateFamilyCreate(user: Partial<User> | null, fam: Record<string, any>, famId: string): boolean {
  if (!simulateValidFamily(fam, famId)) return false;
  if (!simulateIsValidFamilyPhone(fam.phone)) return false;
  if ('secondaryPhone' in fam && fam.secondaryPhone !== '' && !simulateIsValidEgyptianMobile(fam.secondaryPhone)) {
    return false;
  }
  if (simulateIsAdmin(user)) return true;
  return (
    simulateIsServant(user) &&
    Array.isArray(fam.serviceGroups) &&
    fam.serviceGroups.length > 0 &&
    simulateIsServantInAnyGroup(user, fam.serviceGroups)
  );
}

function simulateFamilyUpdate(
  user: Partial<User> | null,
  existingFam: Record<string, any>,
  incomingFam: Record<string, any>,
  famId: string
): boolean {
  const roleOk =
    (simulateIsAdmin(user) &&
      (!('serviceGroups' in incomingFam) ||
        (Array.isArray(incomingFam.serviceGroups) && incomingFam.serviceGroups.length <= 10))) ||
    (simulateValidFamily(incomingFam, famId) &&
      incomingFam.id === existingFam.id &&
      incomingFam.createdAt === existingFam.createdAt &&
      simulateIsServant(user) &&
      Array.isArray(existingFam.serviceGroups) &&
      simulateIsServantInAnyGroup(user, existingFam.serviceGroups) &&
      Array.isArray(incomingFam.serviceGroups) &&
      incomingFam.serviceGroups.length > 0 &&
      simulateIsServantInAnyGroup(user, incomingFam.serviceGroups));
  if (!roleOk) return false;

  const phoneOk =
    (!('phone' in existingFam) && !('phone' in incomingFam)) ||
    ('phone' in existingFam && incomingFam.phone === existingFam.phone) ||
    ('phone' in incomingFam && simulateIsValidFamilyPhone(incomingFam.phone));
  const secPhoneOk =
    !('secondaryPhone' in incomingFam) ||
    incomingFam.secondaryPhone === '' ||
    ('secondaryPhone' in existingFam && incomingFam.secondaryPhone === existingFam.secondaryPhone) ||
    simulateIsValidEgyptianMobile(incomingFam.secondaryPhone);

  return phoneOk && secPhoneOk;
}

function simulatePersonCreate(user: Partial<User> | null, person: Record<string, any>, personId: string): boolean {
  if (!simulateValidPerson(person, personId)) return false;
  if ('nationalId' in person && !simulateIsOptionalValidNationalId(person.nationalId)) return false;
  if ('phone' in person && person.phone !== '' && !simulateIsValidEgyptianMobile(person.phone)) return false;
  if (
    'secondaryPhone' in person &&
    person.secondaryPhone !== '' &&
    !simulateIsValidEgyptianMobile(person.secondaryPhone)
  ) {
    return false;
  }
  if (simulateIsAdmin(user)) return true;
  return (
    simulateIsServant(user) &&
    Array.isArray(person.serviceGroups) &&
    person.serviceGroups.length > 0 &&
    simulateIsServantInAnyGroup(user, person.serviceGroups)
  );
}

function simulatePersonUpdate(
  user: Partial<User> | null,
  existingPerson: Record<string, any>,
  incomingPerson: Record<string, any>,
  personId: string
): boolean {
  const roleOk =
    (simulateIsAdmin(user) &&
      (!('serviceGroups' in incomingPerson) ||
        (Array.isArray(incomingPerson.serviceGroups) && incomingPerson.serviceGroups.length <= 10))) ||
    (simulateValidPerson(incomingPerson, personId) &&
      incomingPerson.id === existingPerson.id &&
      incomingPerson.createdAt === existingPerson.createdAt &&
      simulateIsServant(user) &&
      Array.isArray(existingPerson.serviceGroups) &&
      simulateIsServantInAnyGroup(user, existingPerson.serviceGroups) &&
      Array.isArray(incomingPerson.serviceGroups) &&
      incomingPerson.serviceGroups.length > 0 &&
      simulateIsServantInAnyGroup(user, incomingPerson.serviceGroups));
  if (!roleOk) return false;

  const nidOk =
    !('nationalId' in incomingPerson) ||
    incomingPerson.nationalId === '' ||
    ('nationalId' in existingPerson && incomingPerson.nationalId === existingPerson.nationalId) ||
    simulateIsValidEgyptianNationalId(incomingPerson.nationalId);
  const phoneOk =
    !('phone' in incomingPerson) ||
    incomingPerson.phone === '' ||
    ('phone' in existingPerson && incomingPerson.phone === existingPerson.phone) ||
    simulateIsValidEgyptianMobile(incomingPerson.phone);
  const secPhoneOk =
    !('secondaryPhone' in incomingPerson) ||
    incomingPerson.secondaryPhone === '' ||
    ('secondaryPhone' in existingPerson && incomingPerson.secondaryPhone === existingPerson.secondaryPhone) ||
    simulateIsValidEgyptianMobile(incomingPerson.secondaryPhone);

  return nidOk && phoneOk && secPhoneOk;
}

function simulatePersonGet(user: Partial<User> | null, person: Record<string, any>): boolean {
  if (simulateIsAdmin(user)) return true;
  return simulateIsServant(user) && 'serviceGroups' in person && simulateIsServantInAnyGroup(user, person.serviceGroups);
}

test('R23. [Users PII Isolation] Non-admin servant can read ONLY their own /users/{uid} document, never other servants PII', () => {
  assert.equal(simulateUserRead(servantPrim1, servantPrim1.id), true);
  assert.equal(simulateUserRead(servantPrim1, servantPrim2.id), false);
  assert.equal(simulateUserRead(servantPrim1, servantPrep.id), false);
  assert.equal(simulateUserRead(adminUser, servantPrim1.id), true);
  assert.equal(simulateUserRead(adminUser, servantPrep.id), true);
});

test('R24. [Families Scope] Servant reads ONLY families matching their serviceGroups; Admin reads all (including unlinked)', () => {
  const famPrimA = { id: 'fam_a', serviceGroups: ['primary_a'] };
  const famPrep = { id: 'fam_p', serviceGroups: ['prep'] };
  const famMulti = { id: 'fam_m', serviceGroups: ['primary_a', 'prep'] };
  const famUnlinked = { id: 'fam_u' }; // No serviceGroups (admin only)

  assert.equal(simulateFamilyGet(servantPrim1, famPrimA), true);
  assert.equal(simulateFamilyGet(servantPrim1, famMulti), true);
  assert.equal(simulateFamilyGet(servantPrim1, famPrep), false, 'Primary A cannot read Prep family');
  assert.equal(simulateFamilyGet(servantPrim1, famUnlinked), false, 'Servant cannot read unlinked family without serviceGroups');
  assert.equal(simulateFamilyGet(adminUser, famUnlinked), true, 'Admin reads unlinked families');
});

test('R25. [Families List Query] Unfiltered families query is DENIED for servants and scoped query outside group is DENIED', () => {
  assert.equal(simulateFamilyListQuery(servantPrim1, undefined), false);
  assert.equal(simulateFamilyListQuery(servantPrim1, ['primary_a']), true);
  assert.equal(simulateFamilyListQuery(servantPrim1, ['primary_a', 'prep']), false);
  assert.equal(simulateFamilyListQuery(adminUser, undefined), true);
});

test('R26. [Families Create & Shadow Field Rejection] Servant create requires permitted serviceGroups and rejects extraneous fields', () => {
  const validServantFam = {
    id: 'fam_1',
    familyName: 'أسرة 1',
    headOfHousehold: 'أب 1',
    phone: '01200000000',
    address: 'كفر أسعد',
    createdAt: '2026-01-01',
    members: [],
    serviceGroups: ['primary_a'],
  };
  assert.equal(simulateFamilyCreate(servantPrim1, validServantFam, 'fam_1'), true);
  assert.equal(simulateFamilyCreate(servantPrim1, { ...validServantFam, serviceGroups: ['prep'] }, 'fam_1'), false);
  assert.equal(simulateFamilyCreate(servantPrim1, { ...validServantFam, shadowInjectedField: true }, 'fam_1'), false);
});

test('R27. [People Scope & Validation] People documents follow identical serviceGroups isolation and reject unauthorized keys', () => {
  const perPrep = { id: 'per_1', fullName: 'مخدوم إعدادي', createdAt: '2026-01-01', serviceGroups: ['prep'] };
  assert.equal(simulatePersonGet(servantPrep, perPrep), true);
  assert.equal(simulatePersonGet(servantPrim1, perPrep), false);
  assert.equal(simulatePersonGet(adminUser, { id: 'per_u', fullName: 'بلا مرحلة', createdAt: '2026-01-01' }), true);
  assert.equal(simulateValidPerson({ ...perPrep, unknownExtra: 'x' }, 'per_1'), false);
});

test('R28. [Admins Registry PII Isolation] Servants cannot read /admins/{otherUid}; Admin or doc owner only', () => {
  const simulateAdminDocRead = (requester: Partial<User> | null, targetAdminUid: string) => {
    if (!requester) return false;
    return requester.id === targetAdminUid || simulateIsAdmin(requester);
  };
  assert.equal(simulateAdminDocRead(servantPrim1, adminUser.id), false);
  assert.equal(simulateAdminDocRead(servantPrep, adminUser.id), false);
  assert.equal(simulateAdminDocRead(adminUser, 'other_admin'), true);
});

test('R29. [Families Validation] validFamily accepts optional createdBy while rejecting shadow fields', () => {
  const famWithCreator = {
    id: 'fam_creator',
    familyName: 'أسرة مع منشئ',
    headOfHousehold: 'أب 2',
    phone: '01200000001',
    address: 'كفر أسعد',
    createdAt: '2026-01-01',
    createdBy: 'servant_prim_1',
    members: [],
    serviceGroups: ['primary_a'],
  };
  assert.equal(simulateFamilyCreate(servantPrim1, { ...famWithCreator }, 'fam_creator'), true);
});

test('R30. [Migration Rules] Admin can normalize visitation_notes serviceGroup while non-admin servant cannot alter serviceGroup', () => {
  const simulateVisitationUpdate = (
    user: Partial<User> | null,
    existingNote: { studentId: string; servantId: string; serviceGroup?: string },
    incomingNote: { studentId: string; servantId: string; serviceGroup?: string; notes?: string }
  ): boolean => {
    if (simulateIsAdmin(user)) {
      return incomingNote.notes === undefined || (typeof incomingNote.notes === 'string' && incomingNote.notes.length <= 1000);
    }
    return (
      simulateIsServant(user) &&
      existingNote.servantId === user?.id &&
      (!existingNote.serviceGroup || simulateIsServantInServiceGroup(user, existingNote.serviceGroup)) &&
      incomingNote.studentId === existingNote.studentId &&
      incomingNote.servantId === existingNote.servantId &&
      (!existingNote.serviceGroup || incomingNote.serviceGroup === existingNote.serviceGroup) &&
      typeof incomingNote.notes === 'string' &&
      incomingNote.notes.length <= 1000
    );
  };

  const existing = { studentId: 'st_1', servantId: 'servant_prim_1', serviceGroup: 'primary' };
  const migrated = { studentId: 'st_1', servantId: 'servant_prim_1', serviceGroup: 'primary_a', notes: 'متابعة' };

  assert.equal(simulateVisitationUpdate(adminUser, existing, migrated), true);
  assert.equal(simulateVisitationUpdate(servantPrim1, existing, migrated), false);
});

test('R31. [Migration Rules] Admin can update serviceGroups on legacy family/person missing createdAt while servants still require strict schema', () => {
  const simulateFamilyUpdate = (
    user: Partial<User> | null,
    existingFam: Record<string, any>,
    incomingFam: Record<string, any>,
    familyId: string
  ): boolean => {
    if (simulateIsAdmin(user)) {
      return (
        !('serviceGroups' in incomingFam) ||
        (Array.isArray(incomingFam.serviceGroups) && incomingFam.serviceGroups.length <= 10)
      );
    }
    return (
      simulateValidFamily(incomingFam, familyId) &&
      incomingFam.id === existingFam.id &&
      incomingFam.createdAt === existingFam.createdAt &&
      simulateIsServant(user) &&
      Array.isArray(existingFam.serviceGroups) &&
      simulateIsServantInAnyGroup(user, existingFam.serviceGroups) &&
      Array.isArray(incomingFam.serviceGroups) &&
      incomingFam.serviceGroups.length > 0 &&
      simulateIsServantInAnyGroup(user, incomingFam.serviceGroups)
    );
  };

  const legacyFam = { familyName: 'أسرة قديمة', headOfHousehold: 'رب أسرة', phone: '', address: 'كفر أسعد', members: [] };
  const mergedFam = { ...legacyFam, serviceGroups: ['primary_a'] };

  assert.equal(simulateFamilyUpdate(adminUser, legacyFam, mergedFam, 'fam_legacy'), true);
  assert.equal(simulateFamilyUpdate(servantPrim1, legacyFam, mergedFam, 'fam_legacy'), false);
});

test('R32. [Attendance Create Rules] Authorized servant creates valid deterministic attendance sheet; invalid ID or unassigned class is DENIED', () => {
  const isValidId = (id: string) =>
    typeof id === 'string' && id.length <= 128 && /^[a-zA-Z0-9_-]+$/.test(id);

  const simulateAttendanceCreate = (
    user: Partial<User> | null,
    recordId: string,
    incoming: Record<string, any>
  ): boolean => {
    if (simulateIsAdmin(user)) return true;
    return (
      isValidId(recordId) &&
      simulateIsServantAssignedToClass(user, incoming.stageId, incoming.classId) &&
      incoming.id === recordId &&
      typeof incoming.stageId === 'string' &&
      incoming.stageId.length > 0 &&
      typeof incoming.classId === 'string' &&
      incoming.classId.length > 0 &&
      typeof incoming.date === 'string' &&
      incoming.date.length > 0 &&
      incoming.date.length <= 32 &&
      typeof incoming.meetingType === 'string' &&
      incoming.meetingType.length > 0 &&
      incoming.meetingType.length <= 40 &&
      Array.isArray(incoming.entries) &&
      incoming.entries.length <= 200
    );
  };

  const validDocId = 'rec_cls_prim_1_2026-11-22_sunday_school';
  const validSheet = {
    id: validDocId,
    stageId: 'stage_prim_a',
    classId: 'cls_prim_1',
    date: '2026-11-22',
    meetingType: 'sunday_school',
    entries: [{ studentId: 'st_1', status: 'present' }],
  };

  // Authorized servant creates new sheet in assigned class
  assert.equal(simulateAttendanceCreate(servantPrim1, validDocId, validSheet), true);
  // Servant cannot create sheet for another class in same stage
  assert.equal(
    simulateAttendanceCreate(servantPrim1, 'rec_cls_prim_2_2026-11-22_sunday_school', {
      ...validSheet,
      id: 'rec_cls_prim_2_2026-11-22_sunday_school',
      classId: 'cls_prim_2',
    }),
    false
  );
  // Mismatched document ID and payload.id is rejected
  assert.equal(simulateAttendanceCreate(servantPrim1, 'rec_other_id', validSheet), false);
  // Missing date is rejected
  assert.equal(simulateAttendanceCreate(servantPrim1, validDocId, { ...validSheet, date: '' }), false);
  // Admin retains full create ability
  assert.equal(simulateAttendanceCreate(adminUser, validDocId, validSheet), true);
});

test('R33. [Attendance Scoped List Check] Class-assigned and stage-supervisor queries succeed for empty/non-empty checks without getDoc', () => {
  const stageSupervisor: User = {
    ...servantPrim1,
    id: 'sup_prim_a',
    permissionScope: 'stage_wide',
    assignedClassIds: [],
    assignedStageIds: ['stage_prim_a'],
  };

  // Class-assigned servant uses where('classId', '==', 'cls_prim_1')
  assert.equal(
    evaluateAttendanceListQuery(servantPrim1, { field: 'classId', op: '==', values: ['cls_prim_1'] }),
    true
  );
  // Class-assigned servant trying stageId filter (broader than class) is denied
  assert.equal(
    evaluateAttendanceListQuery(servantPrim1, { field: 'stageId', op: '==', values: ['stage_prim_a'] }),
    false
  );
  // General stage supervisor uses where('stageId', '==', 'stage_prim_a')
  assert.equal(
    evaluateAttendanceListQuery(stageSupervisor, { field: 'stageId', op: '==', values: ['stage_prim_a'] }),
    true
  );
  // Stage supervisor trying another stage is denied
  assert.equal(
    evaluateAttendanceListQuery(stageSupervisor, { field: 'stageId', op: '==', values: ['stage_prep'] }),
    false
  );
});

// ===========================================================================
// Verified-Email Account Binding Rules Simulations (/auth_links, /users)
// ===========================================================================

interface AuthContextSim {
  uid: string;
  email?: string;
  emailVerified: boolean;
}

function simulateAuthLinkCreate(
  authCtx: AuthContextSim | null,
  authUidParam: string,
  incoming: { authUid?: string; userId?: string; linkedAt?: string; [k: string]: unknown },
  targetUserDoc: Partial<User> | null,
  callerIsAdmin = false
): boolean {
  if (!authCtx) return false;
  const required = ['authUid', 'userId', 'linkedAt'];
  const keys = Object.keys(incoming);
  const validShape =
    required.every((k) => k in incoming) &&
    keys.every((k) => required.includes(k)) &&
    incoming.authUid === authUidParam &&
    typeof incoming.userId === 'string' &&
    /^[a-zA-Z0-9_-]+$/.test(incoming.userId) &&
    typeof incoming.linkedAt === 'string' &&
    incoming.linkedAt.length > 0;
  if (!validShape) return false;
  if (callerIsAdmin) return true;

  return (
    authCtx.uid === authUidParam &&
    authCtx.emailVerified === true &&
    typeof authCtx.email === 'string' &&
    authCtx.email.length > 0 &&
    targetUserDoc !== null &&
    targetUserDoc.role === 'servant' &&
    targetUserDoc.isActive === true &&
    typeof targetUserDoc.email === 'string' &&
    targetUserDoc.email === authCtx.email &&
    (!targetUserDoc.authUid || targetUserDoc.authUid === '' || targetUserDoc.authUid === authCtx.uid)
  );
}

function simulateUserListByCaller(
  authCtx: AuthContextSim | null,
  docItem: Partial<User>,
  callerIsAdmin = false
): boolean {
  if (!authCtx) return false;
  if (callerIsAdmin) return true;
  return (
    authCtx.emailVerified === true &&
    typeof authCtx.email === 'string' &&
    authCtx.email.length > 0 &&
    typeof docItem.email === 'string' &&
    docItem.email === authCtx.email
  );
}

function simulateUserUpdateByNonAdmin(
  authCtx: AuthContextSim | null,
  targetUserId: string,
  existingDoc: Partial<User>,
  incomingDoc: Partial<User>
): boolean {
  if (!authCtx) return false;
  const changedKeys = Array.from(
    new Set([...Object.keys(existingDoc), ...Object.keys(incomingDoc)])
  ).filter((k) => JSON.stringify((existingDoc as any)[k]) !== JSON.stringify((incomingDoc as any)[k]));

  const ownerAllowed =
    authCtx.uid === targetUserId &&
    changedKeys.every((k) => ['lastLogin', 'phone', 'avatar', 'authUid', 'emailVerifiedAt'].includes(k)) &&
    incomingDoc.role === existingDoc.role &&
    incomingDoc.isActive === existingDoc.isActive &&
    incomingDoc.email === existingDoc.email &&
    (!incomingDoc.authUid || incomingDoc.authUid === authCtx.uid) &&
    (!existingDoc.authUid || existingDoc.authUid === '' || existingDoc.authUid === authCtx.uid);

  const verifiedBindAllowed =
    authCtx.emailVerified === true &&
    typeof authCtx.email === 'string' &&
    existingDoc.role === 'servant' &&
    existingDoc.isActive === true &&
    existingDoc.email === authCtx.email &&
    (!existingDoc.authUid || existingDoc.authUid === '' || existingDoc.authUid === authCtx.uid) &&
    incomingDoc.authUid === authCtx.uid &&
    changedKeys.every((k) => ['authUid', 'lastLogin', 'emailVerifiedAt', 'avatar'].includes(k)) &&
    incomingDoc.role === existingDoc.role &&
    incomingDoc.isActive === existingDoc.isActive &&
    incomingDoc.email === existingDoc.email;

  return ownerAllowed || verifiedBindAllowed;
}

test('R34. [AuthLink Rules] Verified Google servant can create auth_link ONLY for active servant doc matching their verified email', () => {
  const preRegistered: Partial<User> = {
    id: 'u_003857',
    role: 'servant',
    isActive: true,
    email: 'marcogamil217@gmail.com',
  };
  const authCtx: AuthContextSim = {
    uid: 'GoogleUid_Marco',
    email: 'marcogamil217@gmail.com',
    emailVerified: true,
  };
  const payload = { authUid: 'GoogleUid_Marco', userId: 'u_003857', linkedAt: '2026-11-19T12:00:00Z' };

  assert.equal(simulateAuthLinkCreate(authCtx, 'GoogleUid_Marco', payload, preRegistered), true);
  // Spoofing another user's auth_link doc ID is denied
  assert.equal(simulateAuthLinkCreate(authCtx, 'OtherUid', { ...payload, authUid: 'OtherUid' }, preRegistered), false);
});

test('R35. [AuthLink Rules] Unverified email cannot create auth_link even if email matches', () => {
  const preRegistered: Partial<User> = {
    id: 'u_003857',
    role: 'servant',
    isActive: true,
    email: 'marcogamil217@gmail.com',
  };
  const unverifiedCtx: AuthContextSim = {
    uid: 'AttackerUid',
    email: 'marcogamil217@gmail.com',
    emailVerified: false,
  };
  const payload = { authUid: 'AttackerUid', userId: 'u_003857', linkedAt: '2026-11-19T12:00:00Z' };

  assert.equal(simulateAuthLinkCreate(unverifiedCtx, 'AttackerUid', payload, preRegistered), false);
});

test('R36. [AuthLink Rules] Auto-linking is DENIED for inactive servant docs and admin docs', () => {
  const authCtx: AuthContextSim = {
    uid: 'SomeUid',
    email: 'x@gmail.com',
    emailVerified: true,
  };
  const payload = { authUid: 'SomeUid', userId: 'u_target', linkedAt: '2026-11-19T12:00:00Z' };

  assert.equal(
    simulateAuthLinkCreate(authCtx, 'SomeUid', payload, {
      id: 'u_target',
      role: 'servant',
      isActive: false,
      email: 'x@gmail.com',
    }),
    false
  );
  assert.equal(
    simulateAuthLinkCreate(authCtx, 'SomeUid', payload, {
      id: 'u_target',
      role: 'admin',
      isActive: true,
      email: 'x@gmail.com',
    }),
    false
  );
});

test('R37. [Users List PII Rules] Verified servant can list ONLY docs matching their verified token email; unverified or mismatched queries are DENIED', () => {
  const verifiedCtx: AuthContextSim = {
    uid: 'GoogleUid_Marco',
    email: 'marcogamil217@gmail.com',
    emailVerified: true,
  };
  const unverifiedCtx: AuthContextSim = { ...verifiedCtx, emailVerified: false };

  assert.equal(simulateUserListByCaller(verifiedCtx, { email: 'marcogamil217@gmail.com' }), true);
  assert.equal(simulateUserListByCaller(verifiedCtx, { email: 'other@gmail.com' }), false);
  assert.equal(simulateUserListByCaller(unverifiedCtx, { email: 'marcogamil217@gmail.com' }), false);
});

test('R38. [Users Update Rules] Servant cannot edit own email, role, isActive, or assignedStageIds; verified bind only updates authUid/lastLogin', () => {
  const authCtx: AuthContextSim = {
    uid: 'GoogleUid_Marco',
    email: 'marcogamil217@gmail.com',
    emailVerified: true,
  };
  const existingDoc: Partial<User> = {
    id: 'u_003857',
    role: 'servant',
    isActive: true,
    email: 'marcogamil217@gmail.com',
    assignedStageIds: ['stage_prim_a'],
  };

  // Valid verified-email UID bind
  assert.equal(
    simulateUserUpdateByNonAdmin(authCtx, 'u_003857', existingDoc, {
      ...existingDoc,
      authUid: 'GoogleUid_Marco',
      lastLogin: '2026-11-19',
      emailVerifiedAt: '2026-11-19T12:00:00Z',
    }),
    true
  );

  // Attempting to change own email
  assert.equal(
    simulateUserUpdateByNonAdmin(authCtx, 'u_003857', existingDoc, {
      ...existingDoc,
      email: 'hijacked@gmail.com',
    }),
    false
  );

  // Attempting to escalate role to admin
  assert.equal(
    simulateUserUpdateByNonAdmin(authCtx, 'u_003857', existingDoc, {
      ...existingDoc,
      role: 'admin',
      authUid: 'GoogleUid_Marco',
    }),
    false
  );

  // Attempting to modify assignedStageIds
  assert.equal(
    simulateUserUpdateByNonAdmin(authCtx, 'u_003857', existingDoc, {
      ...existingDoc,
      assignedStageIds: ['stage_prim_a', 'stage_sec'],
    }),
    false
  );
});

// ===========================================================================
// Servant Join Requests Rules Simulations (/servant_join_requests)
// ===========================================================================

function simulateJoinRequestCreate(
  requestId: string,
  incoming: Record<string, any>,
  serverTimeToken = 'SERVER_TIME'
): boolean {
  const validId = typeof requestId === 'string' && requestId.length <= 128 && /^[a-zA-Z0-9_-]+$/.test(requestId);
  if (!validId) return false;
  const reqKeys = ['id', 'fullName', 'phone', 'email', 'status', 'createdAt'];
  const allowedCreateKeys = [
    'id',
    'fullName',
    'phone',
    'email',
    'requestedStageOrService',
    'status',
    'createdAt',
  ];
  const keys = Object.keys(incoming);
  return (
    reqKeys.every((k) => k in incoming) &&
    keys.every((k) => allowedCreateKeys.includes(k)) &&
    incoming.id === requestId &&
    typeof incoming.fullName === 'string' &&
    incoming.fullName.length >= 2 &&
    incoming.fullName.length <= 150 &&
    typeof incoming.phone === 'string' &&
    incoming.phone.length >= 6 &&
    incoming.phone.length <= 30 &&
    typeof incoming.email === 'string' &&
    incoming.email.length >= 5 &&
    incoming.email.length <= 150 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(incoming.email) &&
    (!('requestedStageOrService' in incoming) ||
      (typeof incoming.requestedStageOrService === 'string' &&
        incoming.requestedStageOrService.length <= 150)) &&
    incoming.status === 'pending' &&
    incoming.createdAt === serverTimeToken
  );
}

function simulateJoinRequestAdminUpdate(
  requester: Partial<User> | null,
  requestId: string,
  existingDoc: Record<string, any>,
  incomingDoc: Record<string, any>,
  serverTimeToken = 'SERVER_TIME'
): boolean {
  if (!simulateIsAdmin(requester)) return false;
  const validId = typeof requestId === 'string' && requestId.length <= 128 && /^[a-zA-Z0-9_-]+$/.test(requestId);
  if (!validId) return false;
  const allowedKeys = [
    'id',
    'fullName',
    'phone',
    'email',
    'requestedStageOrService',
    'status',
    'createdAt',
    'reviewedAt',
    'reviewedBy',
    'approvedUserId',
    'adminNotes',
  ];
  if (!Object.keys(incomingDoc).every((k) => allowedKeys.includes(k))) return false;
  const changedKeys = Array.from(
    new Set([...Object.keys(existingDoc), ...Object.keys(incomingDoc)])
  ).filter((k) => JSON.stringify(existingDoc[k]) !== JSON.stringify(incomingDoc[k]));

  return (
    incomingDoc.id === existingDoc.id &&
    incomingDoc.fullName === existingDoc.fullName &&
    incomingDoc.phone === existingDoc.phone &&
    incomingDoc.email === existingDoc.email &&
    incomingDoc.createdAt === existingDoc.createdAt &&
    ['pending', 'approved', 'rejected'].includes(incomingDoc.status) &&
    changedKeys.every((k) =>
      ['status', 'reviewedAt', 'reviewedBy', 'approvedUserId', 'adminNotes'].includes(k)
    ) &&
    (!('reviewedAt' in incomingDoc) || incomingDoc.reviewedAt === serverTimeToken)
  );
}

test('R39. [Join Requests Create] Prospective servant can create strictly pending request; forged status/fields/timestamps are DENIED', () => {
  const reqId = 'req_abcd1234';
  const validPayload = {
    id: reqId,
    fullName: 'مينا مجدي',
    phone: '01234567890',
    email: 'mina@gmail.com',
    requestedStageOrService: 'أولى ابتدائي',
    status: 'pending',
    createdAt: 'SERVER_TIME',
  };

  assert.equal(simulateJoinRequestCreate(reqId, validPayload), true);
  // Attempting self-approval is DENIED
  assert.equal(simulateJoinRequestCreate(reqId, { ...validPayload, status: 'approved' }), false);
  // Attempting shadow admin fields (approvedUserId, reviewedBy, isActive) is DENIED
  assert.equal(
    simulateJoinRequestCreate(reqId, { ...validPayload, approvedUserId: 'u_admin' }),
    false
  );
  // Forging timestamp is DENIED
  assert.equal(
    simulateJoinRequestCreate(reqId, { ...validPayload, createdAt: '2026-01-01' }),
    false
  );
  // Invalid email or oversized name is DENIED
  assert.equal(simulateJoinRequestCreate(reqId, { ...validPayload, email: 'bad' }), false);
  assert.equal(
    simulateJoinRequestCreate(reqId, { ...validPayload, fullName: 'أ'.repeat(151) }),
    false
  );
});

test('R40. [Join Requests PII & Lifecycle] Only Admin can read/list/approve/reject/delete join requests', () => {
  const reqId = 'req_abcd1234';
  const existing = {
    id: reqId,
    fullName: 'مينا مجدي',
    phone: '01234567890',
    email: 'mina@gmail.com',
    status: 'pending',
    createdAt: 'TS_1',
  };

  const canReadOrList = (requester: Partial<User> | null) => simulateIsAdmin(requester);
  assert.equal(canReadOrList(null), false);
  assert.equal(canReadOrList(servantPrim1), false);
  assert.equal(canReadOrList(adminUser), true);

  // Non-admin servant cannot approve request
  assert.equal(
    simulateJoinRequestAdminUpdate(servantPrim1, reqId, existing, {
      ...existing,
      status: 'approved',
    }),
    false
  );

  // Admin can approve with metadata, while identity fields remain immutable
  assert.equal(
    simulateJoinRequestAdminUpdate(adminUser, reqId, existing, {
      ...existing,
      status: 'approved',
      reviewedAt: 'SERVER_TIME',
      reviewedBy: adminUser.id,
      approvedUserId: 'u_new_mina',
    }),
    true
  );
  assert.equal(
    simulateJoinRequestAdminUpdate(adminUser, reqId, existing, {
      ...existing,
      email: 'tampered@gmail.com',
      status: 'approved',
    }),
    false
  );
});

test('R41. [Privilege Escalation Prevention] Empty assignedClassIds without permissionScope == stage_wide denies class/stage attendance & student writes', () => {
  const emptiedClassesServant: User = {
    ...servantPrim1,
    id: 'srv_emptied',
    permissionScope: 'classes_only',
    assignedClassIds: [],
    assignedStageIds: ['stage_prim_a'],
  };
  const legacyNoScopeServant: User = {
    ...servantPrim1,
    id: 'srv_legacy_noscope',
    assignedClassIds: [],
    assignedStageIds: ['stage_prim_a'],
  };

  assert.equal(evaluateAttendanceGet(emptiedClassesServant, { stageId: 'stage_prim_a', classId: 'cls_prim_1' }), false);
  assert.equal(evaluateAttendanceGet(legacyNoScopeServant, { stageId: 'stage_prim_a', classId: 'cls_prim_1' }), false);
  assert.equal(
    evaluateAttendanceListQuery(emptiedClassesServant, { field: 'stageId', op: '==', values: ['stage_prim_a'] }),
    false
  );
  assert.equal(
    evaluateStudentCreate(emptiedClassesServant, { stageId: 'stage_prim_a', classId: 'cls_prim_1', fullName: 'مخدوم' }),
    false
  );
});

test('R42. [Referential Integrity Rules] Non-admin student writes referencing deleted stage/class or mismatched class->stage are DENIED', () => {
  const activeStagesWithoutPrimA = new Set(['stage_prim_b', 'stage_prep']);
  const activeClassesWithDeletedClass1 = new Map<string, { stageId: string }>([
    ['cls_prim_2', { stageId: 'stage_prim_a' }],
    ['cls_prim_4', { stageId: 'stage_prim_b' }],
  ]);

  // Deleted class rejected on create
  assert.equal(
    evaluateStudentCreate(
      servantPrim1,
      { stageId: 'stage_prim_a', classId: 'cls_prim_1', fullName: 'مخدوم' },
      DEFAULT_ACTIVE_STAGE_IDS,
      activeClassesWithDeletedClass1
    ),
    false
  );

  // Deleted stage rejected on update (even for stage_wide supervisor)
  const stageWideSup: User = {
    ...servantPrim1,
    permissionScope: 'stage_wide',
    assignedClassIds: [],
  };
  assert.equal(
    evaluateStudentUpdate(
      stageWideSup,
      { id: 'std_1', stageId: 'stage_prim_a', classId: 'cls_prim_2', fullName: 'مخدوم' },
      { id: 'std_1', stageId: 'stage_prim_a', classId: 'cls_prim_2', fullName: 'مخدوم معدل' },
      activeStagesWithoutPrimA,
      DEFAULT_ACTIVE_CLASSES_BY_ID
    ),
    false
  );

  // Mismatched class->stage rejected
  assert.equal(
    evaluateStudentCreate(
      stageWideSup,
      { stageId: 'stage_prim_a', classId: 'cls_prim_4', fullName: 'مخدوم' },
      DEFAULT_ACTIVE_STAGE_IDS,
      DEFAULT_ACTIVE_CLASSES_BY_ID
    ),
    false
  );
});

test('R43. [Stage-Wide Permission Parity] Client canUserManage matches Firestore isServantAssignedToClass across stage_wide and classes_only cases', () => {
  const stageWideWithStaleClass: User = {
    ...servantPrim1,
    id: 'sup_parity',
    permissionScope: 'stage_wide',
    assignedStageIds: ['stage_prim_a'],
    assignedClassIds: ['cls_prep_1'], // Stale leftover class outside assignedStageIds
  };
  const classesOnlyWithExtraStage: User = {
    ...servantPrim1,
    id: 'cls_only_parity',
    permissionScope: 'classes_only',
    assignedStageIds: ['stage_prim_a', 'stage_prep'],
    assignedClassIds: ['cls_prim_1'],
  };

  const matrix: Array<[User, string, string]> = [
    [stageWideWithStaleClass, 'stage_prim_a', 'cls_prim_1'],
    [stageWideWithStaleClass, 'stage_prim_a', 'cls_prim_2'],
    [stageWideWithStaleClass, 'stage_prep', 'cls_prep_1'],
    [classesOnlyWithExtraStage, 'stage_prim_a', 'cls_prim_1'],
    [classesOnlyWithExtraStage, 'stage_prim_a', 'cls_prim_2'],
    [classesOnlyWithExtraStage, 'stage_prep', 'cls_prep_1'],
  ];

  for (const [u, stId, clsId] of matrix) {
    assert.equal(
      canUserManage(u, stId, clsId),
      simulateIsServantAssignedToClass(u, stId, clsId),
      `Mismatch for user=${u.id}, stage=${stId}, class=${clsId}`
    );
  }
});

test('R44. [Referential Integrity Rules] Attendance create and Visitation create/update reject deleted or mismatched stage/class for non-admins', () => {
  const validId = (id: unknown) =>
    typeof id === 'string' && id.length <= 128 && /^[a-zA-Z0-9_-]+$/.test(id);

  const evaluateAttendanceCreateWithRefs = (
    user: Partial<User> | null,
    recordId: string,
    incoming: Record<string, any>,
    activeStages = DEFAULT_ACTIVE_STAGE_IDS,
    activeClasses = DEFAULT_ACTIVE_CLASSES_BY_ID
  ) => {
    if (simulateIsAdmin(user)) return true;
    return (
      validId(recordId) &&
      simulateIsServantAssignedToClass(user, incoming.stageId, incoming.classId) &&
      simulateHasActiveStageAndClass(incoming.stageId, incoming.classId, activeStages, activeClasses) &&
      incoming.id === recordId &&
      typeof incoming.date === 'string' &&
      incoming.date.length > 0 &&
      typeof incoming.meetingType === 'string' &&
      incoming.meetingType.length > 0 &&
      Array.isArray(incoming.entries)
    );
  };

  const simulateHasValidVisitationStageAndClass = (
    data: Record<string, any>,
    activeStages = DEFAULT_ACTIVE_STAGE_IDS,
    activeClasses = DEFAULT_ACTIVE_CLASSES_BY_ID
  ): boolean => {
    const stageOk =
      !('stageId' in data) || (validId(data.stageId) && activeStages.has(data.stageId));
    const cls = 'classId' in data && validId(data.classId) ? activeClasses.get(data.classId) : undefined;
    const classOk =
      !('classId' in data) ||
      (validId(data.classId) &&
        Boolean(cls) &&
        (!('stageId' in data) || cls!.stageId === data.stageId));
    return stageOk && classOk;
  };

  const evaluateVisitationCreateWithRefs = (
    user: Partial<User> | null,
    incoming: Record<string, any>,
    activeStages = DEFAULT_ACTIVE_STAGE_IDS,
    activeClasses = DEFAULT_ACTIVE_CLASSES_BY_ID
  ): boolean => {
    if (!user) return false;
    const notesOk = typeof incoming.notes === 'string' && incoming.notes.length <= 1000;
    if (!notesOk) return false;
    if (simulateIsAdmin(user)) return true;
    return (
      simulateIsServant(user) &&
      incoming.servantId === user.id &&
      typeof incoming.serviceGroup === 'string' &&
      simulateIsServantInServiceGroup(user, incoming.serviceGroup) &&
      simulateHasValidVisitationStageAndClass(incoming, activeStages, activeClasses)
    );
  };

  const activeWithoutPrim1 = new Map<string, { stageId: string }>([
    ['cls_prim_2', { stageId: 'stage_prim_a' }],
    ['cls_prim_4', { stageId: 'stage_prim_b' }],
  ]);

  assert.equal(
    evaluateAttendanceCreateWithRefs(
      servantPrim1,
      'rec_cls_prim_1_2026-11-26_sunday_school',
      {
        id: 'rec_cls_prim_1_2026-11-26_sunday_school',
        stageId: 'stage_prim_a',
        classId: 'cls_prim_1',
        date: '2026-11-26',
        meetingType: 'sunday_school',
        entries: [],
      },
      DEFAULT_ACTIVE_STAGE_IDS,
      activeWithoutPrim1
    ),
    false,
    'Attendance create targeting deleted cls_prim_1 must be rejected'
  );

  assert.equal(
    evaluateVisitationCreateWithRefs(
      servantPrim1,
      {
        servantId: servantPrim1.id,
        serviceGroup: 'primary_a',
        stageId: 'stage_prim_a',
        classId: 'cls_prim_1',
        notes: 'افتقاد',
      },
      DEFAULT_ACTIVE_STAGE_IDS,
      activeWithoutPrim1
    ),
    false,
    'Visitation create targeting deleted cls_prim_1 must be rejected'
  );

  assert.equal(
    evaluateVisitationCreateWithRefs(
      servantPrim1,
      {
        servantId: servantPrim1.id,
        serviceGroup: 'primary_a',
        stageId: 'stage_prim_a',
        notes: 'افتقاد عام على المرحلة',
      },
      DEFAULT_ACTIVE_STAGE_IDS,
      activeWithoutPrim1
    ),
    true,
    'Visitation create on active stage without optional classId remains permitted'
  );
});

test('R45. [Student Data Validation Rules] Both Admin and Servant are DENIED when creating students with invalid National ID or Parent Phone', () => {
  const baseValid = {
    stageId: 'stage_prim_a',
    classId: 'cls_prim_1',
    fullName: 'مخدوم صحيح',
    parentPhone: '01012345678',
    nationalId: '31805011300155',
  };

  // Valid creates pass for both Admin & assigned Servant
  assert.equal(evaluateStudentCreate(adminUser, baseValid), true);
  assert.equal(evaluateStudentCreate(servantPrim1, baseValid), true);
  // Empty nationalId allowed
  assert.equal(evaluateStudentCreate(adminUser, { ...baseValid, nationalId: '' }), true);
  assert.equal(evaluateStudentCreate(servantPrim1, { ...baseValid, nationalId: '' }), true);

  // Invalid nationalIds blocked even for Admin!
  for (const badNid of ['22222222222222', '00000000000000', '21111111111111', '30102291300123', '29913011300155', '1234']) {
    assert.equal(evaluateStudentCreate(adminUser, { ...baseValid, nationalId: badNid }), false, `Admin blocked for bad NID ${badNid}`);
    assert.equal(evaluateStudentCreate(servantPrim1, { ...baseValid, nationalId: badNid }), false, `Servant blocked for bad NID ${badNid}`);
  }

  // Invalid or empty parentPhone blocked even for Admin!
  for (const badPhone of ['', '0', '00', '01312345678', '01012345', '1012345678']) {
    assert.equal(evaluateStudentCreate(adminUser, { ...baseValid, parentPhone: badPhone }), false, `Admin blocked for bad phone ${badPhone}`);
    assert.equal(evaluateStudentCreate(servantPrim1, { ...baseValid, parentPhone: badPhone }), false, `Servant blocked for bad phone ${badPhone}`);
  }
});

test('R46. [Student Update Legacy Preservation] Untouched legacy bad parentPhone/nationalId stays allowed on status toggle/transfer, while NEW invalid writes are DENIED for Admin & Servant', () => {
  const legacyBadStudent = {
    id: 'std_legacy_1',
    stageId: 'stage_prim_a',
    classId: 'cls_prim_1',
    fullName: 'مخدوم قديم',
    parentPhone: '00',
    nationalId: '12345',
    statusHistory: [],
  };

  // Status toggle or class transfer without changing legacy bad parentPhone/nationalId succeeds
  assert.equal(
    evaluateStudentUpdate(adminUser, legacyBadStudent, { ...legacyBadStudent, fullName: 'مخدوم قديم (تفعيل)' }),
    true
  );
  assert.equal(
    evaluateStudentUpdate(servantPrim1, legacyBadStudent, { ...legacyBadStudent, fullName: 'مخدوم قديم معدل' }),
    true
  );

  // Writing a NEW invalid parentPhone or nationalId is DENIED even for Admin
  assert.equal(
    evaluateStudentUpdate(adminUser, legacyBadStudent, { ...legacyBadStudent, parentPhone: '01399999999' }),
    false
  );
  assert.equal(
    evaluateStudentUpdate(adminUser, legacyBadStudent, { ...legacyBadStudent, nationalId: '22222222222222' }),
    false
  );

  // Fixing them to valid Egyptian mobile + National ID succeeds
  assert.equal(
    evaluateStudentUpdate(adminUser, legacyBadStudent, {
      ...legacyBadStudent,
      parentPhone: '01212345678',
      nationalId: '31605011300155',
      dataIssues: [],
    }),
    true
  );
});

test('R47. [Families & People Exceptions] Preserves legitimate Excel "غير مسجل" family phone and optional empty Person phone', () => {
  const excelImportedFamily = {
    id: 'fam_excel_1',
    familyName: 'أسرة رقم 15 - شنودة',
    headOfHousehold: 'شنودة',
    phone: 'غير مسجل',
    address: 'كفر أسعد',
    createdAt: '2026-12-05',
    members: [],
    serviceGroups: ['primary_a'],
  };
  assert.equal(simulateFamilyCreate(adminUser, excelImportedFamily, 'fam_excel_1'), true);
  assert.equal(simulateFamilyCreate(servantPrim1, excelImportedFamily, 'fam_excel_1'), true);
  assert.equal(
    simulateFamilyUpdate(
      adminUser,
      excelImportedFamily,
      { ...excelImportedFamily, address: 'كفر أسعد - شارع 2' },
      'fam_excel_1'
    ),
    true
  );

  const personNoPhone = {
    id: 'per_servant_1',
    fullName: 'مارك بطرس',
    createdAt: '2026-12-05',
    serviceGroups: ['primary_a'],
  };
  assert.equal(simulatePersonCreate(adminUser, personNoPhone, 'per_servant_1'), true);
  assert.equal(simulatePersonCreate(servantPrim1, personNoPhone, 'per_servant_1'), true);
  assert.equal(simulatePersonCreate(adminUser, { ...personNoPhone, phone: '' }, 'per_servant_1'), true);
});

test('R48. [Phone Hardening] Both Admin and Servant are DENIED when writing invalid mobile phones on Families and People', () => {
  const validFam = {
    id: 'fam_phone_check',
    familyName: 'أسرة صالحة',
    headOfHousehold: 'مينا',
    phone: '01012345678',
    address: 'كفر أسعد',
    createdAt: '2026-12-05',
    members: [],
    serviceGroups: ['primary_a'],
  };
  const validPerson = {
    id: 'per_phone_check',
    fullName: 'مينا بطرس',
    phone: '01212345678',
    createdAt: '2026-12-05',
    serviceGroups: ['primary_a'],
  };

  for (const badPhone of ['01312345678', '0502223333', '00', '1012345678', 'abc']) {
    assert.equal(
      simulateFamilyCreate(adminUser, { ...validFam, phone: badPhone }, 'fam_phone_check'),
      false,
      `Admin must be blocked creating Family with invalid phone ${badPhone}`
    );
    assert.equal(
      simulateFamilyCreate(servantPrim1, { ...validFam, phone: badPhone }, 'fam_phone_check'),
      false,
      `Servant must be blocked creating Family with invalid phone ${badPhone}`
    );
    assert.equal(
      simulateFamilyUpdate(adminUser, validFam, { ...validFam, secondaryPhone: badPhone }, 'fam_phone_check'),
      false,
      `Admin must be blocked updating Family secondaryPhone to ${badPhone}`
    );
    assert.equal(
      simulatePersonCreate(adminUser, { ...validPerson, phone: badPhone }, 'per_phone_check'),
      false,
      `Admin must be blocked creating Person with invalid phone ${badPhone}`
    );
    assert.equal(
      simulatePersonUpdate(servantPrim1, validPerson, { ...validPerson, phone: badPhone }, 'per_phone_check'),
      false,
      `Servant must be blocked updating Person phone to ${badPhone}`
    );
  }
});

test('R49. [Legacy Untouched Preservation] Updating unrelated fields preserves legacy invalid Family/Person phones & NIDs while blocking changing them to invalid values', () => {
  const legacyFamily = {
    id: 'fam_legacy_landline',
    familyName: 'أسرة قديمة',
    headOfHousehold: 'عادل',
    phone: '0502223333', // legacy landline
    secondaryPhone: '00',
    address: 'كفر أسعد',
    createdAt: '2022-01-01',
    members: [],
    serviceGroups: ['primary_a'],
  };
  assert.equal(
    simulateFamilyUpdate(adminUser, legacyFamily, { ...legacyFamily, address: 'عنوان محدث' }, 'fam_legacy_landline'),
    true
  );
  assert.equal(
    simulateFamilyUpdate(servantPrim1, legacyFamily, { ...legacyFamily, address: 'عنوان محدث' }, 'fam_legacy_landline'),
    true
  );
  assert.equal(
    simulateFamilyUpdate(adminUser, legacyFamily, { ...legacyFamily, phone: '01300000000' }, 'fam_legacy_landline'),
    false
  );
  assert.equal(
    simulateFamilyUpdate(adminUser, legacyFamily, { ...legacyFamily, phone: '01112345678' }, 'fam_legacy_landline'),
    true
  );

  const legacyPerson = {
    id: 'per_legacy_bad',
    fullName: 'شخص قديم',
    phone: '0509998888',
    nationalId: '12345',
    createdAt: '2022-01-01',
    serviceGroups: ['primary_a'],
  };
  assert.equal(
    simulatePersonUpdate(adminUser, legacyPerson, { ...legacyPerson, occupation: 'موظف' }, 'per_legacy_bad'),
    true
  );
  assert.equal(
    simulatePersonUpdate(servantPrim1, legacyPerson, { ...legacyPerson, occupation: 'موظف' }, 'per_legacy_bad'),
    true
  );
  assert.equal(
    simulatePersonUpdate(adminUser, legacyPerson, { ...legacyPerson, phone: '01400000000' }, 'per_legacy_bad'),
    false
  );
  assert.equal(
    simulatePersonUpdate(servantPrim1, legacyPerson, { ...legacyPerson, nationalId: '22222222222222' }, 'per_legacy_bad'),
    false
  );
  assert.equal(
    simulatePersonUpdate(
      adminUser,
      legacyPerson,
      { ...legacyPerson, phone: '01512345678', nationalId: '29001011300155' },
      'per_legacy_bad'
    ),
    true
  );
});

