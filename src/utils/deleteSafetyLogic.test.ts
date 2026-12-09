import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateBaseDeletePermissions,
  checkUserDeleteSafety,
  checkStageDeleteSafety,
  checkClassDeleteSafety,
  checkStudentDeleteSafety,
  checkPersonDeleteSafety,
  checkFamilyDeleteSafety,
  checkFamilyMemberRemoveSafety,
  checkMinistryDeleteSafety,
  checkSimpleEntityDeleteSafety,
} from './deleteSafetyLogic.ts';
import type {
  AttendanceRecord,
  ChurchAsset,
  ChurchDocument,
  ChurchEvent,
  ChurchTask,
  ClassRoom,
  Family,
  FamilyMember,
  FinancialRecord,
  Ministry,
  Person,
  Stage,
  Student,
  User,
  VisitationFollowUp,
} from '../types/church.ts';

const adminUser: User = {
  id: 'admin_1',
  name: 'ماركو جميل',
  username: 'admin',
  role: 'admin',
  phone: '01200000000',
  assignedStageIds: [],
  isActive: true,
  createdAt: '2026-01-01',
};

const servantUser: User = {
  id: 'servant_1',
  personId: 'person_servant_1',
  name: 'خادم تجريبي',
  username: 'servant1',
  role: 'servant',
  phone: '01211111111',
  assignedStageIds: ['stage_1'],
  assignedClassIds: ['class_1'],
  isActive: true,
  createdAt: '2026-01-01',
};

const sampleStage: Stage = {
  id: 'stage_1',
  name: 'ابتدائي أ',
  description: 'الصفوف الأولى',
  code: 'PRIM_A',
  iconName: 'BookOpen',
  meetingDay: 'الجمعة',
  meetingTime: '09:00',
  order: 1,
  isActive: true,
};

const sampleClass: ClassRoom = {
  id: 'class_1',
  stageId: 'stage_1',
  name: 'أولى ابتدائي',
  gradeLevel: 'الصف الأول',
  servantIds: ['servant_1'],
};

const sampleStudent: Student = {
  id: 'student_1',
  personId: 'person_student_1',
  fullName: 'يوسف ماركو جميل',
  gender: 'male',
  birthDate: '2016-05-01',
  parentName: 'ماركو جميل',
  parentPhone: '01222222222',
  address: 'كفر أسعد',
  stageId: 'stage_1',
  classId: 'class_1',
  assignedServantId: 'servant_1',
  isActive: true,
  registrationDate: '2026-01-01',
  statusHistory: [],
};

const samplePerson: Person = {
  id: 'person_1',
  fullName: 'شخص مركزي تجريبي',
  nationalId: '29801011600123',
  gender: 'male',
  createdAt: '2026-01-01',
};

const sampleAttendance: AttendanceRecord = {
  id: 'att_1',
  date: '2026-03-01',
  meetingType: 'sunday_school',
  stageId: 'stage_1',
  classId: 'class_1',
  recordedByServantId: 'servant_1',
  recordedByName: 'خادم تجريبي',
  recordedAt: '2026-03-01T10:00:00Z',
  entries: [{ studentId: 'student_1', status: 'present' }],
};

const sampleVisitation: VisitationFollowUp = {
  id: 'vis_1',
  studentId: 'student_1',
  stageId: 'stage_1',
  servantId: 'servant_1',
  servantName: 'خادم تجريبي',
  date: '2026-03-02',
  type: 'visit',
  status: 'completed',
  notes: 'زيارة منزلية',
};

const sampleMinistry: Ministry = {
  id: 'min_1',
  name: 'خدمة الكشافة',
  description: 'فريق الكشافة',
  category: 'scouts',
  responsibleServantIds: ['servant_1'],
  memberPersonIds: ['person_1'],
  isActive: true,
  createdAt: '2026-01-01',
};

const sampleEvent: ChurchEvent = {
  id: 'evt_1',
  title: 'يوم روحي',
  eventType: 'spiritual_day',
  date: '2026-04-01',
  startTime: '09:00',
  location: 'الكنيسة',
  ministryId: 'min_1',
  organizerServantId: 'servant_1',
  participantPersonIds: ['person_1'],
  status: 'upcoming',
  createdAt: '2026-01-01',
};

const sampleFinance: FinancialRecord = {
  id: 'fin_1',
  type: 'donation',
  amount: 500,
  category: 'donations',
  description: 'تبرع للكنيسة',
  date: '2026-03-01',
  paymentMethod: 'cash',
  donorPersonId: 'person_1',
  recordedByUserId: 'servant_1',
  recordedByName: 'خادم تجريبي',
  verified: false,
  createdAt: '2026-03-01',
};

const sampleAsset: ChurchAsset = {
  id: 'ast_1',
  name: 'بروجكتور',
  inventoryNumber: 'AST-001',
  category: 'audio_visual',
  quantity: 1,
  location: 'قاعة الشباب',
  condition: 'good',
  responsiblePersonId: 'person_1',
  createdAt: '2026-01-01',
};

const sampleTask: ChurchTask = {
  id: 'tsk_1',
  title: 'تجهيز كشوف المهرجان',
  assignedToPersonId: 'person_1',
  assignedToServantId: 'servant_1',
  assignedToName: 'خادم تجريبي',
  dueDate: '2026-04-10',
  priority: 'high',
  status: 'pending',
  category: 'administrative',
  createdAt: '2026-03-01',
  createdBy: 'admin_1',
};

const sampleDoc: ChurchDocument = {
  id: 'doc_1',
  title: 'محضر اجتماع الكشافة',
  category: 'minutes',
  issueDate: '2026-03-01',
  summary: 'مناقشة خطة الصيف',
  relatedMinistryId: 'min_1',
  recordedBy: 'admin_1',
  createdAt: '2026-03-01',
};

const sampleMemberWithStudent: FamilyMember = {
  id: 'mem_1',
  personId: 'person_1',
  name: 'يوسف ماركو جميل',
  relationship: 'son',
  gender: 'male',
  studentId: 'student_1',
};

const sampleFamilyWithStudent: Family = {
  id: 'fam_1',
  familyName: 'جميل',
  headOfHousehold: 'ماركو جميل',
  phone: '01222222222',
  address: 'كفر أسعد',
  createdAt: '2026-01-01',
  members: [sampleMemberWithStudent],
};

// ---------------- evaluateBaseDeletePermissions ----------------

test('evaluateBaseDeletePermissions blocks unauthenticated, inactive, servant, and offline sessions', () => {
  assert.equal(evaluateBaseDeletePermissions(null, true, 'السجل').allowed, false);
  assert.equal(evaluateBaseDeletePermissions({ ...adminUser, isActive: false }, true, 'السجل').allowed, false);
  assert.equal(evaluateBaseDeletePermissions(servantUser, true, 'السجل').allowed, false);
  assert.equal(evaluateBaseDeletePermissions(adminUser, false, 'السجل').allowed, false);
  assert.equal(evaluateBaseDeletePermissions(adminUser, true, 'السجل').allowed, true);
});

// ---------------- checkUserDeleteSafety ----------------

test('checkUserDeleteSafety blocks deleting current active admin user', () => {
  const res = checkUserDeleteSafety(adminUser, {
    currentUserId: adminUser.id,
    attendanceRecords: [],
    visitationNotes: [],
    classes: [],
    students: [],
    ministries: [],
    events: [],
    tasks: [],
    financialRecords: [],
  });
  assert.equal(res.canHardDelete, false);
  assert.equal(res.canDeactivate, false);
  assert.ok(res.blockingReasons.some((r) => r.includes('تستخدمه حاليًا')));
});

test('checkUserDeleteSafety detects all 8 linked collections and offers deactivation', () => {
  const res = checkUserDeleteSafety(servantUser, {
    currentUserId: adminUser.id,
    attendanceRecords: [sampleAttendance],
    visitationNotes: [sampleVisitation],
    classes: [sampleClass],
    students: [sampleStudent],
    ministries: [sampleMinistry],
    events: [sampleEvent],
    tasks: [sampleTask],
    financialRecords: [sampleFinance],
  });
  assert.equal(res.canHardDelete, false);
  assert.equal(res.canDeactivate, true);
  assert.equal(res.blockingReasons.length, 8);
  assert.ok(res.warnings.some((w) => w.includes('Firebase Auth')));
  assert.ok(res.warnings.some((w) => w.includes('people')));
});

test('checkUserDeleteSafety allows deleting completely unlinked inactive servant while warning about Auth', () => {
  const unlinkedServant: User = { ...servantUser, id: 'servant_free', personId: undefined, isActive: false };
  const res = checkUserDeleteSafety(unlinkedServant, {
    currentUserId: adminUser.id,
    attendanceRecords: [],
    visitationNotes: [],
    classes: [],
    students: [],
    ministries: [],
    events: [],
    tasks: [],
    financialRecords: [],
  });
  assert.equal(res.canHardDelete, true);
  assert.equal(res.canDeactivate, false);
  assert.equal(res.blockingReasons.length, 0);
  assert.ok(res.warnings.some((w) => w.includes('Firebase Auth')));
});

// ---------------- checkStageDeleteSafety & checkClassDeleteSafety ----------------

test('checkStageDeleteSafety blocks orphan cascade when classes, students, attendance, or visitation exist', () => {
  const res = checkStageDeleteSafety(sampleStage, {
    classes: [sampleClass],
    students: [sampleStudent],
    attendanceRecords: [sampleAttendance],
    visitationNotes: [sampleVisitation],
  });
  assert.equal(res.canHardDelete, false);
  assert.equal(res.canDeactivate, true);
  assert.equal(res.blockingReasons.length, 4);
  assert.ok(res.warnings.some((w) => w.includes('يتيمة')));
});

test('checkStageDeleteSafety permits hard delete only when completely empty', () => {
  const res = checkStageDeleteSafety(sampleStage, {
    classes: [],
    students: [],
    attendanceRecords: [],
    visitationNotes: [],
  });
  assert.equal(res.canHardDelete, true);
  assert.equal(res.blockingReasons.length, 0);
});

test('checkClassDeleteSafety blocks when students, attendance, or assigned servant users reference the class', () => {
  const res = checkClassDeleteSafety(sampleClass, {
    students: [sampleStudent],
    attendanceRecords: [sampleAttendance],
    users: [servantUser],
  });
  assert.equal(res.canHardDelete, false);
  assert.equal(res.blockingReasons.length, 3);
});

// ---------------- checkStudentDeleteSafety ----------------

test('checkStudentDeleteSafety blocks when linked to attendance, visitation, or family card and preserves central Person', () => {
  const res = checkStudentDeleteSafety(sampleStudent, {
    attendanceRecords: [sampleAttendance],
    visitationNotes: [sampleVisitation],
    families: [sampleFamilyWithStudent],
  });
  assert.equal(res.canHardDelete, false);
  assert.equal(res.canDeactivate, true);
  assert.equal(res.blockingReasons.length, 3);
  assert.ok(res.warnings.some((w) => w.includes('people')));
});

// ---------------- checkPersonDeleteSafety ----------------

test('checkPersonDeleteSafety checks all 8 referencing collections before allowing central person deletion', () => {
  const linkedPerson: Person = { ...samplePerson, id: 'person_1' };
  const linkedStudent: Student = { ...sampleStudent, personId: 'person_1' };
  const linkedServant: User = { ...servantUser, personId: 'person_1' };

  const blockedRes = checkPersonDeleteSafety(linkedPerson, {
    students: [linkedStudent],
    users: [linkedServant],
    families: [sampleFamilyWithStudent],
    ministries: [sampleMinistry],
    events: [sampleEvent],
    financialRecords: [sampleFinance],
    assets: [sampleAsset],
    tasks: [sampleTask],
  });
  assert.equal(blockedRes.canHardDelete, false);
  assert.equal(blockedRes.blockingReasons.length, 8);

  const cleanRes = checkPersonDeleteSafety(linkedPerson, {
    students: [],
    users: [],
    families: [],
    ministries: [],
    events: [],
    financialRecords: [],
    assets: [],
    tasks: [],
  });
  assert.equal(cleanRes.canHardDelete, true);
  assert.equal(cleanRes.blockingReasons.length, 0);
});

// ---------------- checkFamilyDeleteSafety & checkFamilyMemberRemoveSafety ----------------

test('checkFamilyDeleteSafety blocks hard delete when members link to active Sunday School students', () => {
  const blocked = checkFamilyDeleteSafety(sampleFamilyWithStudent, {
    students: [sampleStudent],
  });
  assert.equal(blocked.canHardDelete, false);
  assert.equal(blocked.blockingReasons.length, 1);

  const unlinkedFamily: Family = {
    ...sampleFamilyWithStudent,
    members: [{ ...sampleMemberWithStudent, studentId: undefined }],
  };
  const allowed = checkFamilyDeleteSafety(unlinkedFamily, {
    students: [sampleStudent],
  });
  assert.equal(allowed.canHardDelete, true);
  assert.ok(allowed.warnings.some((w) => w.includes('people')));
});

test('checkFamilyMemberRemoveSafety uses remove_link actionKind and confirms Person and Student stay preserved', () => {
  const res = checkFamilyMemberRemoveSafety(sampleMemberWithStudent, 'عائلة جميل', {
    students: [sampleStudent],
  });
  assert.equal(res.canHardDelete, true);
  assert.equal(res.actionKind, 'remove_link');
  assert.ok(res.warnings.some((w) => w.includes('people')));
  assert.ok(res.warnings.some((w) => w.includes(sampleStudent.fullName)));
});

// ---------------- checkMinistryDeleteSafety & checkSimpleEntityDeleteSafety ----------------

test('checkMinistryDeleteSafety blocks on linked events or archive documents and offers deactivation', () => {
  const blocked = checkMinistryDeleteSafety(sampleMinistry, {
    events: [sampleEvent],
    documents: [sampleDoc],
  });
  assert.equal(blocked.canHardDelete, false);
  assert.equal(blocked.canDeactivate, true);
  assert.equal(blocked.blockingReasons.length, 2);
  assert.ok(blocked.warnings[0].includes('1'));

  const clean = checkMinistryDeleteSafety(sampleMinistry, {
    events: [],
    documents: [],
  });
  assert.equal(clean.canHardDelete, true);
});

test('checkSimpleEntityDeleteSafety builds permanent delete payload cleanly', () => {
  const res = checkSimpleEntityDeleteSafety({
    targetName: 'قيد مالي #10',
    entityTypeLabel: 'القيد المالي',
    canDeactivate: false,
    warnings: ['سيتم حذف القيد نهائياً'],
  });
  assert.equal(res.canHardDelete, true);
  assert.equal(res.actionKind, 'permanent');
  assert.equal(res.canDeactivate, false);
  assert.equal(res.warnings.length, 1);
});
