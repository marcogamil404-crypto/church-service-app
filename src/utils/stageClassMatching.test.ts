/**
 * Unit & Integration Tests for Automatic Stage & Class Assignment
 * كنيسة السيدة العذراء والملاك ميخائيل بكفر أسعد
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  findMatchingClassForStage,
  buildAssignmentPreviews,
} from './stageClassMatching.ts';
import {
  executeStageClassAssignments,
  AssignmentExecutionItem,
} from '../services/stageAssignmentService.ts';
import { Person, Student, Stage, ClassRoom, Family, User } from '../types/church.ts';

// Sample test stages and classes
const mockStages: Stage[] = [
  { id: 'stg_nur', name: 'حضانة', description: '', code: 'STAGE_1', iconName: '', meetingDay: 'الجمعة', meetingTime: '', order: 1, isActive: true },
  { id: 'stg_prim_a', name: 'ابتدائي أ', description: '', code: 'STAGE_2', iconName: '', meetingDay: 'الجمعة', meetingTime: '', order: 2, isActive: true },
  { id: 'stg_prim_b', name: 'ابتدائي ب', description: '', code: 'STAGE_3', iconName: '', meetingDay: 'الجمعة', meetingTime: '', order: 3, isActive: true },
  { id: 'stg_prep', name: 'إعدادي', description: '', code: 'STAGE_4', iconName: '', meetingDay: 'الجمعة', meetingTime: '', order: 4, isActive: true },
  { id: 'stg_sec', name: 'ثانوي', description: '', code: 'STAGE_5', iconName: '', meetingDay: 'الخميس', meetingTime: '', order: 5, isActive: true },
  { id: 'stg_youth', name: 'الشباب والخريجين', description: '', code: 'STAGE_6', iconName: '', meetingDay: 'الأحد', meetingTime: '', order: 6, isActive: true },
];

const mockClasses: ClassRoom[] = [
  // Nursery
  { id: 'cls_kg1', stageId: 'stg_nur', name: 'kg1', gradeLevel: 'KG1', servantIds: [] },
  { id: 'cls_kg2', stageId: 'stg_nur', name: 'kg2', gradeLevel: 'KG2', servantIds: [] },
  { id: 'cls_infants', stageId: 'stg_nur', name: 'الرضّع', gradeLevel: 'رضع', servantIds: [] },

  // Primary A
  { id: 'cls_p1', stageId: 'stg_prim_a', name: 'أولى ابتدائي', gradeLevel: 'الصف الأول', servantIds: [] },
  { id: 'cls_p2', stageId: 'stg_prim_a', name: 'تانية ابتدائي', gradeLevel: 'الصف الثاني', servantIds: [] },
  { id: 'cls_p3', stageId: 'stg_prim_a', name: 'تالتة ابتدائي', gradeLevel: 'الصف الثالث', servantIds: [] },

  // Primary B
  { id: 'cls_p4', stageId: 'stg_prim_b', name: 'رابعة ابتدائي', gradeLevel: 'الصف الرابع', servantIds: [] },
  { id: 'cls_p5', stageId: 'stg_prim_b', name: 'خامسة ابتدائي', gradeLevel: 'الصف الخامس', servantIds: [] },
  { id: 'cls_p6', stageId: 'stg_prim_b', name: 'سادسة ابتدائي', gradeLevel: 'الصف السادس', servantIds: [] },

  // Prep
  { id: 'cls_prep1', stageId: 'stg_prep', name: 'أولى إعدادي', gradeLevel: 'الأول الإعدادي', servantIds: [] },
  { id: 'cls_prep2', stageId: 'stg_prep', name: 'ثانية إعدادي', gradeLevel: 'الثاني الإعدادي', servantIds: [] },
  { id: 'cls_prep3', stageId: 'stg_prep', name: 'ثالثة إعدادي', gradeLevel: 'الثالث الإعدادي', servantIds: [] },

  // Sec
  { id: 'cls_sec1', stageId: 'stg_sec', name: 'أولى ثانوي', gradeLevel: 'الأول الثانوي', servantIds: [] },
  { id: 'cls_sec2', stageId: 'stg_sec', name: 'تانية ثانوي', gradeLevel: 'الثاني الثانوي', servantIds: [] },
  { id: 'cls_sec3', stageId: 'stg_sec', name: 'ثالثة ثانوي', gradeLevel: 'الثالث الثانوي', servantIds: [] },

  // Youth
  { id: 'cls_u1', stageId: 'stg_youth', name: 'أولى جامعة', gradeLevel: 'جامعي', servantIds: [] },
  { id: 'cls_u2', stageId: 'stg_youth', name: 'تانية جامعة', gradeLevel: 'جامعي', servantIds: [] },
];

const adminUser: User = {
  id: 'u_admin',
  name: 'المشرف العام',
  username: 'admin',
  role: 'admin',
  phone: '01220000000',
  assignedStageIds: [],
  isActive: true,
  createdAt: '2026-01-01T00:00:00.000Z',
};

// ==========================================
// 1. MATCHING TESTS: Every stage maps to class & parent stage
// ==========================================

test('1. Correct mapping of every educational stage to its class and parent stage', () => {
  const cases: [string, string, string][] = [
    // [educationalStage, expectedClassId, expectedStageId]
    ['أولى ابتدائي', 'cls_p1', 'stg_prim_a'],
    ['تانية ابتدائي', 'cls_p2', 'stg_prim_a'],
    ['ثانية ابتدائي', 'cls_p2', 'stg_prim_a'],
    ['تالتة ابتدائي', 'cls_p3', 'stg_prim_a'],
    ['ثالثة ابتدائي', 'cls_p3', 'stg_prim_a'],
    ['رابعة ابتدائي', 'cls_p4', 'stg_prim_b'],
    ['خامسة ابتدائي', 'cls_p5', 'stg_prim_b'],
    ['سادسة ابتدائي', 'cls_p6', 'stg_prim_b'],
    ['أولى إعدادي', 'cls_prep1', 'stg_prep'],
    ['ثانية إعدادي', 'cls_prep2', 'stg_prep'],
    ['تانية إعدادي', 'cls_prep2', 'stg_prep'],
    ['ثالثة إعدادي', 'cls_prep3', 'stg_prep'],
    ['أولى ثانوي', 'cls_sec1', 'stg_sec'],
    ['تانية ثانوي', 'cls_sec2', 'stg_sec'],
    ['ثانية ثانوي', 'cls_sec2', 'stg_sec'],
    ['ثالثة ثانوي', 'cls_sec3', 'stg_sec'],
    ['kg1', 'cls_kg1', 'stg_nur'],
    ['كي جي 1', 'cls_kg1', 'stg_nur'],
    ['kg2', 'cls_kg2', 'stg_nur'],
    ['الرضع', 'cls_infants', 'stg_nur'],
    ['الرضّع', 'cls_infants', 'stg_nur'],
    ['أولى جامعة', 'cls_u1', 'stg_youth'],
    ['تانية جامعة', 'cls_u2', 'stg_youth'],
    ['ثانية جامعة', 'cls_u2', 'stg_youth'],
  ];

  for (const [text, expectedClassId, expectedStageId] of cases) {
    const res = findMatchingClassForStage(text, mockStages, mockClasses);
    assert.ok(res.classRoom, `Must match class for: ${text}`);
    assert.equal(res.classRoom.id, expectedClassId, `Class ID for "${text}" must be ${expectedClassId}`);
    assert.ok(res.stage, `Must match stage for: ${text}`);
    assert.equal(res.stage.id, expectedStageId, `Stage ID for "${text}" must be ${expectedStageId}`);
  }
});

// ==========================================
// 2. MISSING & UNMATCHED STAGES ARE FLAGGED
// ==========================================

test('2. Missing and unknown educational stages are safely flagged and excluded from auto-assignment', () => {
  // Empty stage
  const resEmpty = findMatchingClassForStage('', mockStages, mockClasses);
  assert.equal(resEmpty.confidence, 'none');

  // Generic student
  const resStudent = findMatchingClassForStage('طالب', mockStages, mockClasses);
  assert.equal(resStudent.confidence, 'none');
  assert.ok(resStudent.reason.includes('طالب'));

  // Housewife / Worker
  const resHousewife = findMatchingClassForStage('ربة منزل', mockStages, mockClasses);
  assert.equal(resHousewife.confidence, 'none');

  const resWorker = findMatchingClassForStage('موظف بالبريد', mockStages, mockClasses);
  assert.equal(resWorker.confidence, 'none');

  // Non-existent grade in school
  const resUnknown = findMatchingClassForStage('سباحة وغطس', mockStages, mockClasses);
  assert.equal(resUnknown.confidence, 'none');
});

// ==========================================
// 3. PREVIEW & CATEGORIZATION OF ALL PEOPLE
// ==========================================

test('3. buildAssignmentPreviews categorizes new, change, already-assigned, missing, and unmatched accurately', () => {
  const people: Person[] = [
    // 1. New assignment (P1: 1st primary, no student record)
    { id: 'p_1', fullName: 'مينا كمال', occupation: 'أولى ابتدائي', createdAt: '2026-01-01' },
    // 2. Already assigned (P2: 2nd primary, student already in cls_p2)
    { id: 'p_2', fullName: 'مارينا سامي', occupation: 'تانية ابتدائي', createdAt: '2026-01-01' },
    // 3. Change assignment (P3: 1st prep, but student record is still in primary 6 cls_p6)
    { id: 'p_3', fullName: 'كيرلس ماجد', occupation: 'أولى إعدادي', createdAt: '2026-01-01' },
    // 4. Missing stage (P4: empty occupation)
    { id: 'p_4', fullName: 'سارة نبيل', occupation: '', createdAt: '2026-01-01' },
    // 5. Unmatched stage (P5: housewife)
    { id: 'p_5', fullName: 'وفاء عزمي', occupation: 'ربة منزل', createdAt: '2026-01-01' },
  ];

  const students: Student[] = [
    {
      id: 'std_2',
      personId: 'p_2',
      fullName: 'مارينا سامي',
      gender: 'female',
      birthDate: '2018-01-01',
      parentName: '',
      parentPhone: '',
      address: '',
      stageId: 'stg_prim_a',
      classId: 'cls_p2', // Matching!
      isActive: true,
      registrationDate: '2024-01-01',
      statusHistory: [],
    },
    {
      id: 'std_3',
      personId: 'p_3',
      fullName: 'كيرلس ماجد',
      gender: 'male',
      birthDate: '2014-01-01',
      parentName: '',
      parentPhone: '',
      address: '',
      stageId: 'stg_prim_b',
      classId: 'cls_p6', // Needs update to prep 1!
      isActive: true,
      registrationDate: '2024-01-01',
      statusHistory: [],
    },
  ];

  const { previews, stats } = buildAssignmentPreviews(people, students, mockStages, mockClasses);

  assert.equal(stats.totalExamined, 5);
  assert.equal(stats.newAssignments, 1);
  assert.equal(stats.alreadyCorrectlyAssigned, 1);
  assert.equal(stats.assignmentsWillChange, 1);
  assert.equal(stats.missingEducationalStages, 1);
  assert.equal(stats.unmatchedEducationalStages, 1);
  assert.equal(stats.readyForAssignment, 2); // p_1 (new) + p_3 (change)
  assert.equal(stats.requiringManualReview, 2); // p_4 + p_5

  // P1 Preview
  const prev1 = previews.find((p) => p.person.id === 'p_1');
  assert.ok(prev1);
  assert.equal(prev1.status, 'ready_new');
  assert.equal(prev1.proposedClass?.id, 'cls_p1');
  assert.equal(prev1.proposedStage?.id, 'stg_prim_a');

  // P2 Preview (already assigned)
  const prev2 = previews.find((p) => p.person.id === 'p_2');
  assert.ok(prev2);
  assert.equal(prev2.status, 'already_assigned');

  // P3 Preview (assignment will change)
  const prev3 = previews.find((p) => p.person.id === 'p_3');
  assert.ok(prev3);
  assert.equal(prev3.status, 'ready_change');
  assert.equal(prev3.proposedClass?.id, 'cls_prep1');
  assert.equal(prev3.proposedStage?.id, 'stg_prep');
  assert.equal(prev3.currentAssignedClass?.id, 'cls_p6');

  // P4 Preview (missing stage)
  const prev4 = previews.find((p) => p.person.id === 'p_4');
  assert.ok(prev4);
  assert.equal(prev4.status, 'missing_stage');
  assert.equal(prev4.canAutoAssign, false);

  // P5 Preview (unmatched stage)
  const prev5 = previews.find((p) => p.person.id === 'p_5');
  assert.ok(prev5);
  assert.equal(prev5.status, 'unmatched_stage');
  assert.equal(prev5.canAutoAssign, false);
});

// ==========================================
// 4. EXECUTION: Creates new, updates existing with transfer history, preserves IDs
// ==========================================

test('4. executeStageClassAssignments creates new students, transfers existing, and preserves personal info', async () => {
  const people: Person[] = [
    {
      id: 'person_new_1',
      fullName: 'توماس رأفت',
      nationalId: '31505051300888',
      phone: '01221111111',
      dateOfBirth: '2015-05-05',
      gender: 'male',
      address: 'كفر أسعد',
      occupation: 'رابعة ابتدائي',
      createdAt: '2026-01-01',
    },
    {
      id: 'person_transfer_1',
      fullName: 'بيشوي عادل',
      nationalId: '31003031300777',
      phone: '01222222222',
      dateOfBirth: '2010-03-03',
      gender: 'male',
      address: 'كفر أسعد - شرق البلد',
      occupation: 'أولى ثانوي',
      createdAt: '2026-01-01',
    },
  ];

  const existingStudents: Student[] = [
    {
      id: 'std_bishoy_old',
      personId: 'person_transfer_1',
      fullName: 'بيشوي عادل',
      nationalId: '31003031300777',
      phone: '01222222222',
      gender: 'male',
      birthDate: '2010-03-03',
      parentName: 'عادل لطيف',
      parentPhone: '01009999999',
      address: 'كفر أسعد - شرق البلد',
      stageId: 'stg_prep',
      classId: 'cls_prep3', // Currently in 3rd prep
      isActive: true,
      registrationDate: '2023-01-01',
      statusHistory: [],
    },
  ];

  const families: Family[] = [
    {
      id: 'fam_thomas',
      familyName: 'عائلة رأفت بطرس',
      headOfHousehold: 'رأفت بطرس',
      phone: '01223334444',
      address: 'كفر أسعد',
      createdAt: '2026-01-01',
      members: [
        {
          id: 'mem_1',
          personId: 'person_new_1',
          name: 'توماس رأفت',
          relationship: 'son',
          gender: 'male',
        },
      ],
    },
  ];

  const writtenDocs: { path: string; id: string; data: any }[] = [];
  const mockDb = {} as any;
  const mockWriteBatch = () => ({
    set: (docRef: any, data: any) => {
      writtenDocs.push({ path: docRef.path, id: docRef.id, data });
    },
    commit: async () => {},
  });
  const mockDoc = (_db: any, path: string, id: string) => ({ path, id });

  const assignments = [
    { personId: 'person_new_1', targetStageId: 'stg_prim_b', targetClassId: 'cls_p4' },
    { personId: 'person_transfer_1', targetStageId: 'stg_sec', targetClassId: 'cls_sec1' },
  ];

  const res = await executeStageClassAssignments(
    assignments,
    people,
    existingStudents,
    mockStages,
    mockClasses,
    families,
    adminUser,
    {
      _injectedDb: mockDb,
      _injectedWriteBatch: mockWriteBatch as any,
      _injectedDoc: mockDoc as any,
    }
  );

  assert.equal(res.success, true);
  assert.equal(res.createdCount, 1, 'Should create 1 new student');
  assert.equal(res.modifiedCount, 1, 'Should transfer 1 existing student');
  assert.equal(res.updatedStudents.length, 2);

  // Verify newly created student
  const newStudent = res.updatedStudents.find((s) => s.personId === 'person_new_1');
  assert.ok(newStudent);
  assert.equal(newStudent.stageId, 'stg_prim_b');
  assert.equal(newStudent.classId, 'cls_p4');
  assert.equal(newStudent.nationalId, '31505051300888');
  assert.equal(newStudent.parentName, 'رأفت بطرس', 'Must populate parentName from family');
  assert.equal(newStudent.parentPhone, '01223334444', 'Must populate parentPhone from family');

  // Verify transferred student
  const transferred = res.updatedStudents.find((s) => s.personId === 'person_transfer_1');
  assert.ok(transferred);
  assert.equal(transferred.id, 'std_bishoy_old', 'Must preserve original student ID');
  assert.equal(transferred.stageId, 'stg_sec');
  assert.equal(transferred.classId, 'cls_sec1');
  assert.equal(transferred.statusHistory.length, 1, 'Must record transfer history');
  assert.equal(transferred.statusHistory[0].fromStageId, 'stg_prep');
  assert.equal(transferred.statusHistory[0].fromClassId, 'cls_prep3');
  assert.equal(transferred.statusHistory[0].toStageId, 'stg_sec');
  assert.equal(transferred.statusHistory[0].toClassId, 'cls_sec1');
});

// ==========================================
// 5. SECURITY: UNAUTHORIZED USERS BLOCKED
// ==========================================

test('5. Non-admin users are strictly blocked from executing stage assignments', async () => {
  const servantUser: User = {
    id: 'u_servant',
    name: 'خادم',
    username: 'servant',
    role: 'servant', // Not admin!
    phone: '01220000000',
    assignedStageIds: [],
    isActive: true,
    createdAt: '2026-01-01',
  };

  await assert.rejects(
    async () => {
      await executeStageClassAssignments(
        [{ personId: 'p_1', targetStageId: 'stg_prim_a', targetClassId: 'cls_p1' }],
        [],
        [],
        mockStages,
        mockClasses,
        [],
        servantUser
      );
    },
    (err: any) => {
      assert.ok(err.message.includes('غير مصرح'));
      return true;
    }
  );
});

// ==========================================
// 6. BATCH OPERATIONS FOR LARGE VOLUMES
// ==========================================

test('6. Batch operation handles large numbers of people across multiple chunks safely', async () => {
  // Generate 450 people to exceed a single 350-write batch limit
  const largePeople: Person[] = [];
  const largeAssignments: AssignmentExecutionItem[] = [];

  for (let i = 1; i <= 450; i++) {
    const id = `person_large_${i}`;
    largePeople.push({
      id,
      fullName: `طالب تجربة ${i}`,
      phone: '01010000001',
      occupation: 'أولى ثانوي',
      createdAt: '2026-01-01',
    });
    largeAssignments.push({
      personId: id,
      targetStageId: 'stg_sec',
      targetClassId: 'cls_sec1',
    });
  }

  let batchCommitCount = 0;
  const writtenDocs: any[] = [];
  const mockDb = {} as any;
  const mockWriteBatch = () => ({
    set: (docRef: any, data: any) => {
      writtenDocs.push({ id: docRef.id, data });
    },
    commit: async () => {
      batchCommitCount++;
    },
  });
  const mockDoc = (_db: any, path: string, id: string) => ({ path, id });

  const res = await executeStageClassAssignments(
    largeAssignments,
    largePeople,
    [],
    mockStages,
    mockClasses,
    [],
    adminUser,
    {
      _injectedDb: mockDb,
      _injectedWriteBatch: mockWriteBatch as any,
      _injectedDoc: mockDoc as any,
    }
  );

  assert.equal(res.success, true);
  assert.equal(res.createdCount, 450);
  assert.equal(writtenDocs.length, 450);
  // 450 items with 350 limit per batch must commit in 2 batches (350 + 100)
  assert.equal(batchCommitCount, 2, 'Must commit across 2 chunks');
});

// ==========================================
// 7. VALIDATION & ATOMIC SAFETY FOR AUTO-CREATED STUDENTS
// ==========================================

test('7. Auto-assignment rejects invalid National ID cleanly with clear Arabic error and zero partial writes', async () => {
  const people: Person[] = [
    {
      id: 'p_bad_nid',
      fullName: 'مينا عزيز',
      nationalId: '22222222222222', // Invalid uniform digits
      phone: '01012345678',
      occupation: 'أولى ابتدائي',
      createdAt: '2026-01-01',
    },
  ];
  const families: Family[] = [
    {
      id: 'fam_bad_nid',
      familyName: 'أسرة عزيز',
      headOfHousehold: 'عزيز',
      phone: '01012345678',
      address: 'كفر أسعد',
      createdAt: '2026-01-01',
      members: [{ id: 'm1', personId: 'p_bad_nid', name: 'مينا عزيز', gender: 'male', relationship: 'son' }],
    },
  ];
  const snapshotPerson = JSON.stringify(people[0]);
  const snapshotFamily = JSON.stringify(families[0]);

  const writtenDocs: any[] = [];
  let commitCalls = 0;
  const res = await executeStageClassAssignments(
    [{ personId: 'p_bad_nid', targetStageId: 'stg_prim_a', targetClassId: 'cls_p1' }],
    people,
    [],
    mockStages,
    mockClasses,
    families,
    adminUser,
    {
      _injectedDb: {} as any,
      _injectedWriteBatch: () => ({
        set: (docRef: any, data: any) => writtenDocs.push({ id: docRef.id, data }),
        commit: async () => {
          commitCalls++;
        },
      }) as any,
      _injectedDoc: ((_db: any, path: string, id: string) => ({ path, id })) as any,
    }
  );

  assert.equal(res.success, false);
  assert.equal(res.createdCount, 0);
  assert.equal(res.failedCount, 1);
  assert.equal(res.errors.length, 1);
  assert.ok(res.errors[0].includes('الرقم القومي'));
  assert.equal(writtenDocs.length, 0, 'Failed validation must write zero docs to batch');
  assert.equal(commitCalls, 0, 'No empty batch should be committed on total validation failure');
  assert.equal(JSON.stringify(people[0]), snapshotPerson, 'Original Person must remain untouched');
  assert.equal(JSON.stringify(families[0]), snapshotFamily, 'Original Family must remain untouched');
});

test('8. Auto-assignment rejects student creation without valid parent mobile phone and leaves zero partial writes', async () => {
  const people: Person[] = [
    {
      id: 'p_no_phone',
      fullName: 'كيرلس هاني',
      nationalId: '31805011300155',
      occupation: 'أولى ابتدائي',
      createdAt: '2026-01-01',
    },
  ];
  const families: Family[] = [
    {
      id: 'fam_no_phone',
      familyName: 'أسرة هاني',
      headOfHousehold: 'هاني',
      phone: 'غير مسجل',
      address: 'كفر أسعد',
      createdAt: '2026-01-01',
      members: [{ id: 'm1', personId: 'p_no_phone', name: 'كيرلس هاني', gender: 'male', relationship: 'son' }],
    },
  ];

  const writtenDocs: any[] = [];
  let commitCalls = 0;
  const res = await executeStageClassAssignments(
    [{ personId: 'p_no_phone', targetStageId: 'stg_prim_a', targetClassId: 'cls_p1' }],
    people,
    [],
    mockStages,
    mockClasses,
    families,
    adminUser,
    {
      _injectedDb: {} as any,
      _injectedWriteBatch: () => ({
        set: (docRef: any, data: any) => writtenDocs.push({ id: docRef.id, data }),
        commit: async () => {
          commitCalls++;
        },
      }) as any,
      _injectedDoc: ((_db: any, path: string, id: string) => ({ path, id })) as any,
    }
  );

  assert.equal(res.success, false);
  assert.equal(res.createdCount, 0);
  assert.equal(res.failedCount, 1);
  assert.equal(res.errors.length, 1);
  assert.ok(res.errors[0].includes('010 أو 011 أو 012 أو 015'));
  assert.equal(writtenDocs.length, 0);
  assert.equal(commitCalls, 0);
});

test('9. Auto-assignment allows empty National ID when valid parent phone exists and stamps missing_national_id in dataIssues', async () => {
  const people: Person[] = [
    {
      id: 'p_empty_nid',
      fullName: 'بولا مجدي',
      dateOfBirth: '2018-04-10',
      occupation: 'أولى ابتدائي',
      createdAt: '2026-01-01',
    },
  ];
  const families: Family[] = [
    {
      id: 'fam_valid_sec_phone',
      familyName: 'أسرة مجدي',
      headOfHousehold: 'مجدي',
      phone: 'غير مسجل',
      secondaryPhone: '١٠١٢٣٤٥٦٧٨', // 10 Arabic digits on family secondaryPhone
      address: 'كفر أسعد',
      createdAt: '2026-01-01',
      members: [{ id: 'm1', personId: 'p_empty_nid', name: 'بولا مجدي', gender: 'male', relationship: 'son' }],
    },
  ];

  const writtenDocs: any[] = [];
  const res = await executeStageClassAssignments(
    [{ personId: 'p_empty_nid', targetStageId: 'stg_prim_a', targetClassId: 'cls_p1' }],
    people,
    [],
    mockStages,
    mockClasses,
    families,
    adminUser,
    {
      _injectedDb: {} as any,
      _injectedWriteBatch: () => ({
        set: (docRef: any, data: any) => writtenDocs.push({ id: docRef.id, data }),
        commit: async () => {},
      }) as any,
      _injectedDoc: ((_db: any, path: string, id: string) => ({ path, id })) as any,
    }
  );

  assert.equal(res.success, true);
  assert.equal(res.createdCount, 1);
  assert.equal(res.failedCount, 0);
  assert.equal(writtenDocs.length, 1);
  const created = res.updatedStudents[0];
  assert.equal(created.nationalId, undefined);
  assert.equal(created.parentPhone, '01012345678');
  assert.ok(created.dataIssues?.some((i) => i.code === 'missing_national_id'));
});

