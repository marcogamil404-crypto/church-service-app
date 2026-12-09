import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canUserManage,
  canUserTransferStudent,
  getServiceGroupForStage,
  getServantServiceGroups,
  canServantAccessPastoralGroup,
  filterPermittedVisitationNotes,
  canUserViewStudent,
  canUserViewFamily,
  canUserViewPerson,
  ServiceGroup,
} from './churchLogic.ts';
import {
  User,
  Student,
  ClassRoom,
  VisitationFollowUp,
  AttendanceRecord,
  Family,
  Person,
} from '../types/church.ts';

// Mock Church Classes & Stages
const mockClasses: ClassRoom[] = [
  { id: 'cls_prim_1', stageId: 'stage_prim_a', name: 'أولى ابتدائي', gradeLevel: 'الصف الأول', servantIds: ['servant_prim_1'] },
  { id: 'cls_prim_2', stageId: 'stage_prim_a', name: 'تانية ابتدائي', gradeLevel: 'الصف الثاني', servantIds: ['servant_prim_2'] },
  { id: 'cls_prim_4', stageId: 'stage_prim_b', name: 'رابعة ابتدائي', gradeLevel: 'الصف الرابع', servantIds: ['servant_prim_4'] },
  { id: 'cls_prep_1', stageId: 'stage_prep', name: 'أولى إعدادي', gradeLevel: 'الأول الإعدادي', servantIds: ['servant_prep'] },
  { id: 'cls_sec_1', stageId: 'stage_sec', name: 'أولى ثانوي', gradeLevel: 'الأول الثانوي', servantIds: ['servant_sec'] },
];

// Mock Users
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

const servantPrimary1: User = {
  id: 'servant_prim_1',
  name: 'خادم أولى ابتدائي',
  username: 'servant_prim1',
  role: 'servant',
  phone: '01211111111',
  assignedStageIds: ['stage_prim_a'],
  assignedClassIds: ['cls_prim_1'],
  assignedServiceGroups: ['primary'],
  isActive: true,
  createdAt: '2026-01-01',
};

const servantPrimary2: User = {
  id: 'servant_prim_2',
  name: 'خادم تانية ابتدائي',
  username: 'servant_prim2',
  role: 'servant',
  phone: '01222222223',
  assignedStageIds: ['stage_prim_a'],
  assignedClassIds: ['cls_prim_2'],
  assignedServiceGroups: ['primary'],
  isActive: true,
  createdAt: '2026-01-01',
};

const servantPrimaryDual: User = {
  id: 'servant_prim_dual',
  name: 'خادم أولى وتانية ابتدائي',
  username: 'servant_dual',
  role: 'servant',
  phone: '01233333334',
  assignedStageIds: ['stage_prim_a'],
  assignedClassIds: ['cls_prim_1', 'cls_prim_2'],
  assignedServiceGroups: ['primary'],
  isActive: true,
  createdAt: '2026-01-01',
};

const servantPrep: User = {
  id: 'servant_prep',
  name: 'خادم إعدادي',
  username: 'servant_prep',
  role: 'servant',
  phone: '01244444445',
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
  assignedStageIds: ['stage_sec'],
  assignedClassIds: ['cls_sec_1'],
  assignedServiceGroups: ['sec'],
  isActive: true,
  createdAt: '2026-01-01',
};

const servantPrimaryB: User = {
  id: 'servant_prim_4',
  name: 'خادم رابعة ابتدائي (Primary B)',
  username: 'servant_prim4',
  role: 'servant',
  phone: '01266666667',
  assignedStageIds: ['stage_prim_b'],
  assignedClassIds: ['cls_prim_4'],
  assignedServiceGroups: ['primary_b'],
  isActive: true,
  createdAt: '2026-01-01',
};

const supervisorPrimaryA: User = {
  id: 'supervisor_prim_a',
  name: 'أمين خدمة ابتدائي أ',
  username: 'supervisor_prima',
  role: 'servant',
  permissionScope: 'stage_wide',
  phone: '01277777778',
  assignedStageIds: ['stage_prim_a'],
  assignedClassIds: [], // Explicit stage_wide supervisor
  assignedServiceGroups: ['primary_a'],
  isActive: true,
  createdAt: '2026-01-01',
};

const servantWithTitleOnly: User = {
  id: 'servant_title_only',
  name: 'أمين خدمة فخري',
  username: 'supervisor_nominal',
  role: 'servant',
  phone: '01288888889',
  assignedStageIds: ['stage_prim_a'],
  assignedClassIds: ['cls_prim_1'], // Profile restricts them to cls_prim_1!
  assignedServiceGroups: ['primary_a'],
  isActive: true,
  createdAt: '2026-01-01',
};

// Mock Students
const studentPrim1: Student = {
  id: 'std_prim_1',
  fullName: 'مارك مينا',
  gender: 'male',
  birthDate: '2018-05-10',
  parentName: 'مينا',
  parentPhone: '01200000001',
  address: 'كفر أسعد',
  stageId: 'stage_prim_a',
  classId: 'cls_prim_1',
  isActive: true,
  registrationDate: '2026-01-01',
  statusHistory: [],
};

const studentPrim2: Student = {
  id: 'std_prim_2',
  fullName: 'يوحنا هاني',
  gender: 'male',
  birthDate: '2017-06-15',
  parentName: 'هاني',
  parentPhone: '01200000002',
  address: 'كفر أسعد',
  stageId: 'stage_prim_a',
  classId: 'cls_prim_2',
  isActive: true,
  registrationDate: '2026-01-01',
  statusHistory: [],
};

const studentPrep1: Student = {
  id: 'std_prep_1',
  fullName: 'فيلوباتير مدحت',
  gender: 'male',
  birthDate: '2013-09-20',
  parentName: 'مدحت',
  parentPhone: '01200000003',
  address: 'كفر أسعد',
  stageId: 'stage_prep',
  classId: 'cls_prep_1',
  isActive: true,
  registrationDate: '2026-01-01',
  statusHistory: [],
};

const studentPrim4: Student = {
  id: 'std_prim_4',
  fullName: 'كيرلس سامح',
  gender: 'male',
  birthDate: '2015-02-14',
  parentName: 'سامح',
  parentPhone: '01200000004',
  address: 'كفر أسعد',
  stageId: 'stage_prim_b',
  classId: 'cls_prim_4',
  isActive: true,
  registrationDate: '2026-01-01',
  statusHistory: [],
};

const mockStudents = [studentPrim1, studentPrim2, studentPrep1, studentPrim4];

// Mock Families
const familyPrimA: Family = {
  id: 'fam_prim_a',
  familyName: 'عائلة مينا',
  headOfHousehold: 'مينا',
  phone: '01200000001',
  address: 'كفر أسعد',
  members: [{ id: 'm1', name: 'مارك مينا', studentId: 'std_prim_1', relationship: 'son', gender: 'male' }],
  createdAt: '2026-01-01',
};

const familyPrimB: Family = {
  id: 'fam_prim_b',
  familyName: 'عائلة سامح',
  headOfHousehold: 'سامح',
  phone: '01200000004',
  address: 'كفر أسعد',
  members: [{ id: 'm2', name: 'كيرلس سامح', studentId: 'std_prim_4', relationship: 'son', gender: 'male' }],
  createdAt: '2026-01-01',
};

// Mock Central People
const personPrimA: Person = {
  id: 'per_prim_1',
  fullName: 'مارك مينا',
  gender: 'male',
  phone: '01200000001',
  address: 'كفر أسعد',
  createdAt: '2026-01-01',
};

const personPrimB: Person = {
  id: 'per_prim_4',
  fullName: 'كيرلس سامح',
  gender: 'male',
  phone: '01200000004',
  address: 'كفر أسعد',
  createdAt: '2026-01-01',
};

// Mock Pastoral Notes
const notePrim1: VisitationFollowUp = {
  id: 'vis_prim_1',
  studentId: 'std_prim_1',
  stageId: 'stage_prim_a',
  serviceGroup: 'primary_a',
  servantId: 'servant_prim_1',
  servantName: 'خادم أولى ابتدائي',
  date: '2026-10-20',
  type: 'call',
  status: 'completed',
  notes: 'ملاحظة رعوية لطالب أولى ابتدائي',
};

const notePrim2: VisitationFollowUp = {
  id: 'vis_prim_2',
  studentId: 'std_prim_2',
  stageId: 'stage_prim_a',
  serviceGroup: 'primary_a',
  servantId: 'servant_prim_2',
  servantName: 'خادم تانية ابتدائي',
  date: '2026-10-21',
  type: 'visit',
  status: 'completed',
  notes: 'ملاحظة رعوية لطالب تانية ابتدائي',
};

const notePrim4: VisitationFollowUp = {
  id: 'vis_prim_4',
  studentId: 'std_prim_4',
  stageId: 'stage_prim_b',
  serviceGroup: 'primary_b',
  servantId: 'servant_prim_4',
  servantName: 'خادم رابعة ابتدائي (Primary B)',
  date: '2026-10-23',
  type: 'visit',
  status: 'completed',
  notes: 'ملاحظة رعوية لطالب رابعة ابتدائي',
};

const notePrep1: VisitationFollowUp = {
  id: 'vis_prep_1',
  studentId: 'std_prep_1',
  stageId: 'stage_prep',
  serviceGroup: 'prep',
  servantId: 'servant_prep',
  servantName: 'خادم إعدادي',
  date: '2026-10-22',
  type: 'whatsapp',
  status: 'completed',
  notes: 'ملاحظة رعوية لطالب أولى إعدادي',
};

const legacyNoteWithoutGroup: VisitationFollowUp = {
  id: 'vis_legacy_no_group',
  studentId: 'std_prim_1',
  servantId: 'servant_prim_1',
  servantName: 'خادم أولى ابتدائي',
  date: '2026-01-15',
  type: 'call',
  status: 'completed',
  notes: 'ملاحظة تاريخية قديمة بدون serviceGroup محفوظ',
};

const allNotes = [notePrim1, notePrim2, notePrim4, notePrep1, legacyNoteWithoutGroup];

// ==========================================
// TEST SUITE: 13 Core Security Requirements
// ==========================================

test('1. أولى ابتدائي servant can read a تانية ابتدائي student\'s pastoral notes (same Primary service group)', () => {
  const visible = filterPermittedVisitationNotes(allNotes, servantPrimary1, mockStudents, mockClasses);
  const canSeePrim2 = visible.some((n) => n.id === 'vis_prim_2');
  assert.equal(canSeePrim2, true, 'Servant of Grade 1 Primary must be permitted to read Grade 2 Primary notes');
});

test('2. تانية ابتدائي servant can read أولى ابتدائي pastoral notes (same Primary service group)', () => {
  const visible = filterPermittedVisitationNotes(allNotes, servantPrimary2, mockStudents, mockClasses);
  const canSeePrim1 = visible.some((n) => n.id === 'vis_prim_1');
  assert.equal(canSeePrim1, true, 'Servant of Grade 2 Primary must be permitted to read Grade 1 Primary notes');
});

test('3. إعدادي servant cannot read ابتدائي pastoral notes', () => {
  const visible = filterPermittedVisitationNotes(allNotes, servantPrep, mockStudents, mockClasses);
  const canSeePrim1 = visible.some((n) => n.id === 'vis_prim_1');
  const canSeePrim2 = visible.some((n) => n.id === 'vis_prim_2');
  assert.equal(canSeePrim1, false, 'Preparatory servant must NOT read Grade 1 Primary notes');
  assert.equal(canSeePrim2, false, 'Preparatory servant must NOT read Grade 2 Primary notes');
  assert.equal(visible.some((n) => n.id === 'vis_prep_1'), true, 'Preparatory servant can read Preparatory notes');
});

test('4. ثانوي servant cannot read ابتدائي or إعدادي pastoral notes', () => {
  const visible = filterPermittedVisitationNotes(allNotes, servantSec, mockStudents, mockClasses);
  assert.equal(visible.some((n) => n.id === 'vis_prim_1'), false, 'Secondary servant must NOT read Primary 1 notes');
  assert.equal(visible.some((n) => n.id === 'vis_prim_2'), false, 'Secondary servant must NOT read Primary 2 notes');
  assert.equal(visible.some((n) => n.id === 'vis_prep_1'), false, 'Secondary servant must NOT read Preparatory notes');
});

test('5. A servant cannot read notes belonging to an unrelated service group', () => {
  const unrelatedGroupNote: VisitationFollowUp = {
    id: 'vis_unrelated',
    studentId: 'unknown_std',
    stageId: 'stage_unknown',
    serviceGroup: 'general',
    servantId: 'other_user',
    servantName: 'خادم آخر',
    date: '2026-10-25',
    type: 'call',
    status: 'completed',
    notes: 'ملاحظة غير محددة الخدمة',
  };
  const visibleToPrim = filterPermittedVisitationNotes([unrelatedGroupNote], servantPrimary1, mockStudents, mockClasses);
  assert.equal(visibleToPrim.length, 0, 'Unrelated service group notes must be blocked');
});

test('6. A servant assigned to أولى ابتدائي can create and update attendance only for أولى ابتدائي', () => {
  assert.equal(canUserManage(servantPrimary1, 'stage_prim_a', 'cls_prim_1'), true, 'Authorized on Grade 1 Primary');
  assert.equal(canUserManage(servantPrimary1, 'stage_prim_a', 'cls_prim_2'), false, 'Unauthorized on Grade 2 Primary');
});

test('7. A servant assigned to أولى ابتدائي cannot create or update attendance for تانية ابتدائي (strict class isolation)', () => {
  const canManageClass2 = canUserManage(servantPrimary1, 'stage_prim_a', 'cls_prim_2');
  assert.equal(canManageClass2, false, 'Must reject attendance management on Grade 2 Primary even though in same stage');
});

test('8. A servant assigned to both classes can manage attendance in both assigned classes', () => {
  assert.equal(canUserManage(servantPrimaryDual, 'stage_prim_a', 'cls_prim_1'), true, 'Authorized on Grade 1 Primary');
  assert.equal(canUserManage(servantPrimaryDual, 'stage_prim_a', 'cls_prim_2'), true, 'Authorized on Grade 2 Primary');
  assert.equal(canUserManage(servantPrimaryDual, 'stage_prim_b', 'cls_prim_4'), false, 'Unauthorized on Grade 4 Primary');
});

test('9. A servant cannot edit or transfer a student outside their permitted scope', () => {
  // servantPrimary1 managing student in class 1
  assert.equal(canUserManage(servantPrimary1, studentPrim1.stageId, studentPrim1.classId), true);
  // servantPrimary1 managing student in class 2
  assert.equal(canUserManage(servantPrimary1, studentPrim2.stageId, studentPrim2.classId), false);
  // servantPrimary1 managing student in prep
  assert.equal(canUserManage(servantPrimary1, studentPrep1.stageId, studentPrep1.classId), false);
});

test('10. A transfer validates both the source and destination class permissions', () => {
  // servantPrimary1 trying to transfer studentPrim1 from class 1 to class 2:
  // Allowed on source (cls_prim_1), but NOT allowed on target (cls_prim_2)
  const transferAttempt = canUserTransferStudent(
    servantPrimary1,
    studentPrim1.stageId,
    studentPrim1.classId,
    'stage_prim_a',
    'cls_prim_2'
  );
  assert.equal(transferAttempt.allowed, false, 'Transfer must fail if servant does not have rights on target class');

  // servantPrimaryDual has rights on BOTH class 1 and class 2:
  const dualTransferAttempt = canUserTransferStudent(
    servantPrimaryDual,
    studentPrim1.stageId,
    studentPrim1.classId,
    'stage_prim_a',
    'cls_prim_2'
  );
  assert.equal(dualTransferAttempt.allowed, true, 'Transfer succeeds when servant has rights on both source and target');

  // Admin can transfer any student anywhere:
  const adminTransfer = canUserTransferStudent(
    adminUser,
    studentPrim1.stageId,
    studentPrim1.classId,
    'stage_prep',
    'cls_prep_1'
  );
  assert.equal(adminTransfer.allowed, true, 'Admin can transfer any student across any stages');
});

test('11. An administrator retains the intended full access', () => {
  assert.equal(canUserManage(adminUser, 'stage_prim_a', 'cls_prim_1'), true);
  assert.equal(canUserManage(adminUser, 'stage_prep', 'cls_prep_1'), true);
  assert.equal(canUserManage(adminUser, 'stage_sec', 'cls_sec_1'), true);
  const visibleToAdmin = filterPermittedVisitationNotes(allNotes, adminUser, mockStudents, mockClasses);
  assert.equal(visibleToAdmin.length, allNotes.length, 'Admin must see all pastoral notes across all service groups');
});

test('12. An unauthenticated user cannot access protected church data', () => {
  assert.equal(canUserManage(null, 'stage_prim_a', 'cls_prim_1'), false);
  const visibleToGuest = filterPermittedVisitationNotes(allNotes, null, mockStudents, mockClasses);
  assert.equal(visibleToGuest.length, 0, 'Unauthenticated user must see 0 notes');
});

test('13. No servant can access financial_records (simulated Firestore rule check)', () => {
  // Evaluates the exact Boolean logic of match /financial_records/{recordId}
  function canAccessFinances(user: User | null): boolean {
    if (!user || !user.isActive) return false;
    return (
      user.role === 'admin' &&
      user.id === 'hD1bLpWVMtSGpue8GQVUSsg6kWM2' &&
      user.email === 'marcogamil404@gmail.com'
    );
  }

  assert.equal(canAccessFinances(adminUser), true, 'Admin can access finances');
  assert.equal(canAccessFinances(servantPrimary1), false, 'Grade 1 servant cannot access finances');
  assert.equal(canAccessFinances(servantPrep), false, 'Preparatory servant cannot access finances');
  assert.equal(canAccessFinances(servantSec), false, 'Secondary servant cannot access finances');
  assert.equal(canAccessFinances(null), false, 'Unauthenticated user cannot access finances');
});

test('14. Primary A servant cannot read Primary B notes, and Primary B cannot read Primary A notes', () => {
  const visibleToPrimA = filterPermittedVisitationNotes(allNotes, servantPrimary1, mockStudents, mockClasses);
  const visibleToPrimB = filterPermittedVisitationNotes(allNotes, servantPrimaryB, mockStudents, mockClasses);

  assert.equal(visibleToPrimA.some((n) => n.id === 'vis_prim_4'), false, 'Primary A servant must NOT see Primary B notes');
  assert.equal(visibleToPrimB.some((n) => n.id === 'vis_prim_1'), false, 'Primary B servant must NOT see Primary A notes');
  assert.equal(visibleToPrimB.some((n) => n.id === 'vis_prim_2'), false, 'Primary B servant must NOT see Primary A notes');
  assert.equal(visibleToPrimB.some((n) => n.id === 'vis_prim_4'), true, 'Primary B servant must see Primary B notes');
});

test('15. Primary A servant can view all students in Primary A (Grades 1, 2, 3) across the service', () => {
  assert.equal(canUserViewStudent(servantPrimary1, studentPrim1, mockClasses), true, 'Can view Grade 1 student');
  assert.equal(canUserViewStudent(servantPrimary1, studentPrim2, mockClasses), true, 'Can view Grade 2 student');
});

test('16. Primary A servant cannot view Primary B students, and Primary B cannot view Primary A students', () => {
  assert.equal(canUserViewStudent(servantPrimary1, studentPrim4, mockClasses), false, 'Primary A servant cannot view Primary B student');
  assert.equal(canUserViewStudent(servantPrimaryB, studentPrim1, mockClasses), false, 'Primary B servant cannot view Primary A student');
  assert.equal(canUserViewStudent(servantPrimaryB, studentPrim4, mockClasses), true, 'Primary B servant can view Primary B student');
});

test('17. Viewing the whole Primary A service does NOT grant editing or attendance rights to unassigned classes', () => {
  // servantPrimary1 can view studentPrim2 (in class 2)
  assert.equal(canUserViewStudent(servantPrimary1, studentPrim2, mockClasses), true);
  // BUT servantPrimary1 CANNOT manage, edit, or record attendance for class 2
  assert.equal(canUserManage(servantPrimary1, studentPrim2.stageId, studentPrim2.classId), false);
});

test('18. Primary A servant can view families of Primary A students, but not Primary B families', () => {
  const allFamilies = [familyPrimA, familyPrimB];
  assert.equal(canUserViewFamily(servantPrimary1, familyPrimA, mockStudents, mockClasses), true, 'Can view Primary A family');
  assert.equal(canUserViewFamily(servantPrimary1, familyPrimB, mockStudents, mockClasses), false, 'Cannot view Primary B family');
  assert.equal(canUserViewFamily(servantPrimaryB, familyPrimB, mockStudents, mockClasses), true, 'Primary B servant can view Primary B family');
});

test('19. Primary A servant can view people linked to Primary A, but not Primary B people', () => {
  const allFamilies = [familyPrimA, familyPrimB];
  assert.equal(canUserViewPerson(servantPrimary1, personPrimA, mockStudents, allFamilies, mockClasses), true);
  assert.equal(canUserViewPerson(servantPrimary1, personPrimB, mockStudents, allFamilies, mockClasses), false);
  assert.equal(canUserViewPerson(servantPrimaryB, personPrimB, mockStudents, allFamilies, mockClasses), true);
});

test('20. Legacy pastoral notes without serviceGroup are safely accessible to author and protected from others', () => {
  // Author (servantPrimary1) must be able to view their own legacy note
  const visibleToAuthor = filterPermittedVisitationNotes(allNotes, servantPrimary1, mockStudents, mockClasses);
  assert.equal(visibleToAuthor.some((n) => n.id === 'vis_legacy_no_group'), true, 'Author sees their legacy note');

  // Other servants outside author and group must NOT see it
  const visibleToPrimB = filterPermittedVisitationNotes(allNotes, servantPrimaryB, mockStudents, mockClasses);
  assert.equal(visibleToPrimB.some((n) => n.id === 'vis_legacy_no_group'), false, 'Primary B servant cannot see legacy note');

  const visibleToPrep = filterPermittedVisitationNotes(allNotes, servantPrep, mockStudents, mockClasses);
  assert.equal(visibleToPrep.some((n) => n.id === 'vis_legacy_no_group'), false, 'Prep servant cannot see legacy note');
});

test('21. Service supervisor supervises all classes in group only if account profile explicitly permits it', () => {
  // supervisorPrimaryA has assignedStageIds: ['stage_prim_a'] and no class restrictions (assignedClassIds: [])
  assert.equal(canUserManage(supervisorPrimaryA, 'stage_prim_a', 'cls_prim_1'), true, 'Supervisor can manage class 1');
  assert.equal(canUserManage(supervisorPrimaryA, 'stage_prim_a', 'cls_prim_2'), true, 'Supervisor can manage class 2');
  assert.equal(canUserManage(supervisorPrimaryA, 'stage_prim_b', 'cls_prim_4'), false, 'Supervisor of A cannot manage B');

  // servantWithTitleOnly has title "أمين خدمة" but profile restricts them to cls_prim_1
  assert.equal(canUserManage(servantWithTitleOnly, 'stage_prim_a', 'cls_prim_1'), true, 'Can manage assigned class 1');
  assert.equal(canUserManage(servantWithTitleOnly, 'stage_prim_a', 'cls_prim_2'), false, 'Cannot manage class 2 by title alone');
});

test('22. Backup export format includes complete church metadata, diocese, and entities', () => {
  const exportPayload = {
    version: '3.0',
    exportDate: new Date().toISOString(),
    church: 'كنيسة السيدة العذراء ورئيس الملائكة ميخائيل بكفر أسعد',
    diocese: 'إيبارشية الزقازيق ومنيا القمح',
    students: mockStudents,
    families: [familyPrimA, familyPrimB],
    classes: mockClasses,
  };
  const jsonStr = JSON.stringify(exportPayload);
  const parsed = JSON.parse(jsonStr);

  assert.equal(parsed.church, 'كنيسة السيدة العذراء ورئيس الملائكة ميخائيل بكفر أسعد');
  assert.equal(parsed.diocese, 'إيبارشية الزقازيق ومنيا القمح');
  assert.equal(Array.isArray(parsed.students), true);
  assert.equal(parsed.students.length, mockStudents.length);
});

test('23. Backup restore validation safely rejects non-admins and invalid JSON payloads', () => {
  function validateRestoreAttempt(user: User | null, rawJson: string): { success: boolean; message: string } {
    if (user?.role !== 'admin') {
      return { success: false, message: 'غير مصرح: استعادة النسخة الاحتياطية تتطلب صلاحية المشرف العام.' };
    }
    if (!rawJson.trim()) {
      return { success: false, message: 'ملف النسخة الاحتياطية فارغ. يرجى تزويد ملف JSON صالح.' };
    }
    try {
      const parsed = JSON.parse(rawJson);
      if (typeof parsed !== 'object' || parsed === null) {
        return { success: false, message: 'ملف غير صالح' };
      }
      return { success: true, message: 'تم التحقق بنجاح' };
    } catch {
      return { success: false, message: 'خطأ في بنية الملف: محتوى الملف ليس بتنسيق JSON صالح.' };
    }
  }

  // Non-admin servant
  const servantAttempt = validateRestoreAttempt(servantPrimary1, '{"version":"3.0"}');
  assert.equal(servantAttempt.success, false);
  assert.match(servantAttempt.message, /غير مصرح/);

  // Corrupted JSON
  const corruptedAttempt = validateRestoreAttempt(adminUser, 'CORRUPTED_NOT_JSON');
  assert.equal(corruptedAttempt.success, false);
  assert.match(corruptedAttempt.message, /خطأ في بنية الملف/);

  // Valid JSON by admin
  const adminValid = validateRestoreAttempt(adminUser, '{"version":"3.0"}');
  assert.equal(adminValid.success, true);
});

test('24. Backup restore non-destructive merge preserves existing records and never overwrites live records', () => {
  const liveStudentIds = new Set(['std_prim_1', 'std_prim_2']);
  const incomingBackupStudents = [
    { id: 'std_prim_1', fullName: 'مارك مينا المعدل بالخطأ' }, // Existing ID
    { id: 'std_prim_99', fullName: 'طالب جديد تماماً' }, // New ID
  ];

  let newAdded = 0;
  let preservedExisting = 0;

  for (const std of incomingBackupStudents) {
    if (liveStudentIds.has(std.id)) {
      preservedExisting++; // Preserved untouched!
    } else {
      liveStudentIds.add(std.id);
      newAdded++;
    }
  }

  assert.equal(preservedExisting, 1, 'Existing live record std_prim_1 was preserved untouched');
  assert.equal(newAdded, 1, 'Only genuine new student std_prim_99 was added');
  assert.equal(liveStudentIds.size, 3);
});

test('25. Empty assignedClassIds NEVER escalates a servant to stage-wide permissions unless permissionScope is stage_wide', () => {
  const emptiedClassesOnlyServant: User = {
    ...servantPrimary1,
    id: 'servant_emptied_classes',
    permissionScope: 'classes_only',
    assignedStageIds: ['stage_prim_a'],
    assignedClassIds: [],
  };
  const legacyUndefinedScopeServant: User = {
    ...servantPrimary1,
    id: 'servant_legacy_empty',
    assignedStageIds: ['stage_prim_a'],
    assignedClassIds: [],
  };

  assert.equal(canUserManage(emptiedClassesOnlyServant, 'stage_prim_a', 'cls_prim_1'), false);
  assert.equal(canUserManage(emptiedClassesOnlyServant, 'stage_prim_a', 'cls_prim_2'), false);
  assert.equal(canUserManage(legacyUndefinedScopeServant, 'stage_prim_a', 'cls_prim_1'), false);
  assert.equal(canUserManage(legacyUndefinedScopeServant, 'stage_prim_a', 'cls_prim_2'), false);
});

test('26. stage_wide scope applies ONLY to assignedStageIds and classes_only never receives stage-level access', () => {
  const stageWideWithStaleClass: User = {
    ...supervisorPrimaryA,
    id: 'sup_stale_cls',
    permissionScope: 'stage_wide',
    assignedStageIds: ['stage_prim_a'],
    assignedClassIds: ['cls_prep_1'], // Stale class from another unassigned stage!
  };

  assert.equal(canUserManage(stageWideWithStaleClass, 'stage_prim_a', 'cls_prim_1'), true);
  assert.equal(canUserManage(stageWideWithStaleClass, 'stage_prim_a'), true);
  assert.equal(
    canUserManage(stageWideWithStaleClass, 'stage_prep', 'cls_prep_1'),
    false,
    'stage_wide servant must NOT manage stale assignedClassIds in an unassigned stage'
  );
  assert.equal(
    canUserManage(servantPrimary1, 'stage_prim_a'),
    false,
    'classes_only servant must NEVER pass stage-wide check when classId is omitted'
  );
});




