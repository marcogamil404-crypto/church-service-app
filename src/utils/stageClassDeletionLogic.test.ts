import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeClassDeletionDependencies,
  analyzeStageDeletionDependencies,
  buildClassDeleteMutations,
  buildStageDeleteMutations,
  createInitialClassDeletePlan,
  createInitialStageDeletePlan,
  executeStageClassDeletePlanWithBatchRunner,
  SAFE_ATOMIC_BATCH_LIMIT,
  splitStageClassDeleteMutations,
  validateClassDeletePlan,
  validateStageDeletePlan,
} from './stageClassDeletionLogic.ts';
import { canUserManage } from './churchLogic.ts';
import { evaluateBaseDeletePermissions } from './deleteSafetyLogic.ts';
import type {
  AttendanceRecord,
  ClassRoom,
  Stage,
  Student,
  User,
  VisitationFollowUp,
} from '../types/church.ts';

const adminUser: User = {
  id: 'admin_1',
  name: 'المشرف العام',
  username: 'admin',
  role: 'admin',
  phone: '01200000000',
  assignedStageIds: [],
  isActive: true,
  createdAt: '2026-01-01',
};

const stages: Stage[] = [
  {
    id: 'stage_youth',
    name: 'مرحلة الشباب والخريجين',
    description: 'اجتماع الشباب',
    code: 'YOUTH',
    iconName: 'Users',
    meetingDay: 'الجمعة',
    meetingTime: '07:00 م',
    order: 6,
    isActive: true,
  },
  {
    id: 'stage_sec',
    name: 'المرحلة الثانوية',
    description: 'ثانوي',
    code: 'SEC',
    iconName: 'BookOpen',
    meetingDay: 'الجمعة',
    meetingTime: '05:00 م',
    order: 5,
    isActive: true,
  },
  {
    id: 'stage_general',
    name: 'الخدمة العامة',
    description: 'خدمة عامة',
    code: 'GEN',
    iconName: 'Sparkles',
    meetingDay: 'السبت',
    meetingTime: '06:00 م',
    order: 7,
    isActive: true,
  },
];

const classes: ClassRoom[] = [
  {
    id: 'cls_univ_1',
    stageId: 'stage_youth',
    name: 'أولى جامعة',
    gradeLevel: 'الأولى جامعة',
    servantIds: ['srv_1', 'srv_2', 'srv_5'],
    servantNames: { srv_1: 'خادم 1', srv_2: 'خادم 2', srv_5: 'خادم غير نشط' },
  },
  {
    id: 'cls_grads',
    stageId: 'stage_youth',
    name: 'الخريجين',
    gradeLevel: 'خريجين',
    servantIds: ['srv_3'],
    servantNames: { srv_3: 'خادم 3' },
  },
  {
    id: 'cls_sec_3',
    stageId: 'stage_sec',
    name: 'ثالثة ثانوي',
    gradeLevel: 'الثالث الثانوي',
    servantIds: ['srv_other'],
    servantNames: { srv_other: 'خادم ثانوي' },
  },
  {
    id: 'cls_gen_1',
    stageId: 'stage_general',
    name: 'فصل الأنشطة العام',
    gradeLevel: 'عام',
    servantIds: [],
  },
];

function makeStudent(
  idx: number,
  stageId: string,
  classId: string,
  isActive: boolean
): Student {
  return {
    id: `stu_${idx}`,
    personId: `per_${idx}`,
    fullName: `مخدوم رقم ${idx}`,
    gender: idx % 2 === 0 ? 'male' : 'female',
    birthDate: '2005-05-01',
    parentName: `ولي أمر ${idx}`,
    parentPhone: '01000000000',
    address: 'كفر أسعد',
    stageId,
    classId,
    isActive,
    registrationDate: '2025-09-01',
    statusHistory: [],
  };
}

// 11 active + 35 inactive = 46 students in stage_youth
const youthStudents: Student[] = [
  // 8 active in cls_univ_1 + 20 inactive in cls_univ_1
  ...Array.from({ length: 8 }, (_, i) => makeStudent(i + 1, 'stage_youth', 'cls_univ_1', true)),
  ...Array.from({ length: 20 }, (_, i) => makeStudent(100 + i, 'stage_youth', 'cls_univ_1', false)),
  // 2 active in cls_grads + 14 inactive in cls_grads
  ...Array.from({ length: 2 }, (_, i) => makeStudent(20 + i, 'stage_youth', 'cls_grads', true)),
  ...Array.from({ length: 14 }, (_, i) => makeStudent(200 + i, 'stage_youth', 'cls_grads', false)),
  // 1 active + 1 inactive directly on stage_youth without a valid class
  makeStudent(50, 'stage_youth', 'cls_deleted_legacy', true),
  makeStudent(51, 'stage_youth', '', false),
];

// External student whose past history references stage_youth / cls_univ_1
const graduatedStudent: Student = {
  ...makeStudent(900, 'stage_sec', 'cls_sec_3', true),
  statusHistory: [
    {
      id: 'tr_old_1',
      date: '2025-01-01',
      fromStageId: 'stage_youth',
      fromClassId: 'cls_univ_1',
      toStageId: 'stage_sec',
      toClassId: 'cls_sec_3',
      reason: 'نقل سابق',
      transferredByServantName: 'المشرف العام',
    },
  ],
};

const allStudents: Student[] = [...youthStudents, graduatedStudent];

// 6 servants linked to cls_univ_1 across assignedClassIds & servantIds (active + inactive)
const users: User[] = [
  adminUser,
  {
    id: 'srv_1',
    name: 'خادم 1',
    username: 'srv1',
    role: 'servant',
    phone: '0101',
    assignedStageIds: ['stage_youth', 'stage_sec'],
    assignedClassIds: ['cls_univ_1', 'cls_sec_3'],
    assignedServiceGroups: ['youth', 'sec'],
    isActive: true,
    createdAt: '2025-01-01',
  },
  {
    id: 'srv_2',
    name: 'خادم 2',
    username: 'srv2',
    role: 'servant',
    phone: '0102',
    assignedStageIds: ['stage_youth'],
    assignedClassIds: ['cls_univ_1'],
    assignedServiceGroups: ['youth'],
    isActive: true,
    createdAt: '2025-01-01',
  },
  {
    id: 'srv_3',
    name: 'خادم 3',
    username: 'srv3',
    role: 'servant',
    phone: '0103',
    assignedStageIds: ['stage_youth'],
    assignedClassIds: ['cls_univ_1', 'cls_grads'],
    isActive: true,
    createdAt: '2025-01-01',
  },
  {
    id: 'srv_4',
    name: 'خادم 4 (صلاحية فصل فقط)',
    username: 'srv4',
    role: 'servant',
    phone: '0104',
    assignedStageIds: [],
    assignedClassIds: ['cls_univ_1'],
    isActive: true,
    createdAt: '2025-01-01',
  },
  {
    id: 'srv_5',
    name: 'خادم غير نشط',
    username: 'srv5',
    role: 'servant',
    phone: '0105',
    assignedStageIds: ['stage_youth'],
    assignedClassIds: ['cls_univ_1'],
    isActive: false,
    createdAt: '2025-01-01',
  },
  {
    id: 'srv_6',
    name: 'خادم مكرر سابق',
    username: 'srv6',
    role: 'servant',
    phone: '0106',
    assignedStageIds: ['stage_youth'],
    assignedClassIds: ['cls_univ_1'],
    isActive: false,
    createdAt: '2025-01-01',
  },
  {
    id: 'srv_other',
    name: 'خادم ثانوي',
    username: 'srv_other',
    role: 'servant',
    phone: '0107',
    assignedStageIds: ['stage_sec'],
    assignedClassIds: ['cls_sec_3'],
    isActive: true,
    createdAt: '2025-01-01',
  },
];

const attendanceRecords: AttendanceRecord[] = [
  {
    id: 'rec_cls_univ_1_2026-03-01_sunday_school',
    date: '2026-03-01',
    meetingType: 'sunday_school',
    stageId: 'stage_youth',
    classId: 'cls_univ_1',
    recordedByServantId: 'srv_1',
    recordedByName: 'خادم 1',
    recordedAt: '2026-03-01T10:00:00Z',
    lastModifiedBy: 'المشرف العام',
    lastModifiedById: 'admin_1',
    lastModifiedAt: '2026-03-01T11:00:00Z',
    entries: [{ studentId: 'stu_1', status: 'present' }],
  },
  {
    id: 'rec_cls_grads_2026-03-08_sunday_school',
    date: '2026-03-08',
    meetingType: 'sunday_school',
    stageId: 'stage_youth',
    classId: 'cls_grads',
    recordedByServantId: 'srv_3',
    recordedByName: 'خادم 3',
    recordedAt: '2026-03-08T10:00:00Z',
    entries: [{ studentId: 'stu_20', status: 'absent' }],
  },
];

const visitationNotes: VisitationFollowUp[] = [
  {
    id: 'vis_101',
    studentId: 'stu_1',
    stageId: 'stage_youth',
    serviceGroup: 'youth',
    servantId: 'srv_1',
    servantName: 'خادم 1',
    date: '2026-03-05',
    type: 'visit',
    status: 'completed',
    notes: 'زيارة منزلية مطمئنة',
  },
];

test('D1. Explains exact active vs inactive student count breakdown (11 active + 35 inactive = 46) and 6 class-linked servants', () => {
  const stageAnalysis = analyzeStageDeletionDependencies(stages[0], {
    stages,
    classes,
    students: allStudents,
    users,
    attendanceRecords,
    visitationNotes,
  });

  assert.equal(stageAnalysis.activeStudentCount, 11);
  assert.equal(stageAnalysis.inactiveStudentCount, 35);
  assert.equal(stageAnalysis.allStageStudents.length, 46);
  assert.equal(stageAnalysis.directUnclassedStudents.length, 2);
  assert.equal(stageAnalysis.attendanceRecords.length, 2);
  assert.equal(stageAnalysis.visitationNotes.length, 1);

  const classAnalysis = analyzeClassDeletionDependencies(classes[0], {
    stages,
    classes,
    students: allStudents,
    users,
    attendanceRecords,
    visitationNotes,
  });

  assert.equal(classAnalysis.students.length, 28);
  assert.equal(classAnalysis.activeStudentCount, 8);
  assert.equal(classAnalysis.inactiveStudentCount, 20);
  assert.equal(classAnalysis.assignedServants.length, 6);
  assert.equal(
    classAnalysis.assignedServants.filter((s) => !s.user.isActive).length,
    2
  );
  assert.equal(classAnalysis.transferHistoryRefCount, 1);
});

test('D2. Blocks deletion whenever students, servants, or child classes remain unresolved', () => {
  const classAnalysis = analyzeClassDeletionDependencies(classes[0], {
    stages,
    classes,
    students: allStudents,
    users,
    attendanceRecords,
    visitationNotes,
  });
  const emptyClassPlan = createInitialClassDeletePlan(classAnalysis);
  const classValidation = validateClassDeletePlan(classAnalysis, emptyClassPlan, classes);
  assert.equal(classValidation.valid, false);
  assert.ok(classValidation.unresolvedStepsCount > 0);
  assert.throws(() =>
    buildClassDeleteMutations({
      targetClass: classes[0],
      plan: emptyClassPlan,
      stages,
      classes,
      students: allStudents,
      users,
      attendanceRecords,
      visitationNotes,
      performedByName: 'المشرف العام',
    })
  );

  const stageAnalysis = analyzeStageDeletionDependencies(stages[0], {
    stages,
    classes,
    students: allStudents,
    users,
    attendanceRecords,
    visitationNotes,
  });
  const emptyStagePlan = createInitialStageDeletePlan(stageAnalysis);
  const stageValidation = validateStageDeletePlan(
    stageAnalysis,
    emptyStagePlan,
    classes,
    stages
  );
  assert.equal(stageValidation.valid, false);
  assert.ok(stageValidation.unresolvedStepsCount > 0);

  // Admin & Online enforcement
  assert.equal(evaluateBaseDeletePermissions(users[1], true, 'المرحلة').allowed, false);
  assert.equal(evaluateBaseDeletePermissions(adminUser, false, 'المرحلة').allowed, false);
  assert.equal(evaluateBaseDeletePermissions(adminUser, true, 'المرحلة').allowed, true);
});

test('D3. Class deletion transfers all students without duplication, updates servant permissions safely, and preserves historical records', () => {
  const targetClass = classes[0]; // cls_univ_1
  const analysis = analyzeClassDeletionDependencies(targetClass, {
    stages,
    classes,
    students: allStudents,
    users,
    attendanceRecords,
    visitationNotes,
  });

  const studentTargets: Record<string, string> = {};
  for (const st of analysis.students) {
    studentTargets[st.id] = 'cls_gen_1';
  }

  const servantActions: Record<string, { action: 'reassign_to_class' | 'remove_assignment'; targetClassId?: string }> = {
    srv_1: { action: 'reassign_to_class', targetClassId: 'cls_gen_1' },
    srv_2: { action: 'remove_assignment' },
    srv_3: { action: 'remove_assignment' },
    srv_4: { action: 'reassign_to_class', targetClassId: 'cls_sec_3' },
    srv_5: { action: 'remove_assignment' },
    srv_6: { action: 'remove_assignment' },
  };

  const mutations = buildClassDeleteMutations({
    targetClass,
    plan: {
      classId: targetClass.id,
      studentTargets,
      servantActions,
    },
    stages,
    classes,
    students: allStudents,
    users,
    attendanceRecords,
    visitationNotes,
    performedByName: 'ماركو جميل',
    nowIso: '2026-11-24T12:00:00.000Z',
  });

  assert.deepEqual(mutations.deletedClassIds, ['cls_univ_1']);
  assert.deepEqual(mutations.deletedStageIds, []);

  // All 28 class students moved to cls_gen_1 with IDs intact + 1 historical graduated student enriched
  assert.equal(mutations.updatedStudents.length, 29);
  const movedStu1 = mutations.updatedStudents.find((s) => s.id === 'stu_1')!;
  assert.equal(movedStu1.classId, 'cls_gen_1');
  assert.equal(movedStu1.stageId, 'stage_general');
  assert.equal(movedStu1.statusHistory.length, 1);
  assert.equal(movedStu1.statusHistory[0].fromClassName, 'أولى جامعة');
  assert.equal(movedStu1.statusHistory[0].toClassName, 'فصل الأنشطة العام');

  // Inactive students also moved cleanly without losing inactive status
  const movedInactive = mutations.updatedStudents.find((s) => s.id === 'stu_100')!;
  assert.equal(movedInactive.isActive, false);
  assert.equal(movedInactive.classId, 'cls_gen_1');

  // Graduated student's old statusHistory gains snapshot names
  const updatedGrad = mutations.updatedStudents.find((s) => s.id === 'stu_900')!;
  assert.equal(updatedGrad.statusHistory[0].fromClassName, 'أولى جامعة');
  assert.equal(updatedGrad.statusHistory[0].fromStageName, 'مرحلة الشباب والخريجين');

  // Servant permissions preserved except cls_univ_1
  const u1 = mutations.updatedUsers.find((u) => u.id === 'srv_1')!;
  assert.deepEqual(u1.assignedClassIds, ['cls_sec_3', 'cls_gen_1']);
  assert.ok(u1.assignedStageIds.includes('stage_sec'));
  assert.ok(u1.assignedStageIds.includes('stage_general'));
  assert.deepEqual(u1.assignedServiceGroups, ['youth', 'sec']);

  const u2 = mutations.updatedUsers.find((u) => u.id === 'srv_2')!;
  assert.deepEqual(u2.assignedClassIds, []);
  assert.deepEqual(u2.assignedStageIds, ['stage_youth']);
  assert.deepEqual(u2.assignedServiceGroups, ['youth']);
  assert.equal(u2.permissionScope, 'classes_only');
  assert.equal(canUserManage(u2, 'stage_youth', 'cls_grads'), false, 'Removing last class must never escalate srv_2 to stage-wide');

  // Target class receives reassigned servant
  const updatedGenClass = mutations.updatedClasses.find((c) => c.id === 'cls_gen_1')!;
  assert.ok(updatedGenClass.servantIds.includes('srv_1'));
  assert.equal(updatedGenClass.servantNames?.srv_1, 'خادم 1');

  // Historical attendance & visitation preserved with snapshot names (without fabricating missing classId/className)
  assert.equal(mutations.updatedAttendanceRecords.length, 1);
  assert.equal(mutations.updatedAttendanceRecords[0].id, 'rec_cls_univ_1_2026-03-01_sunday_school');
  assert.equal(mutations.updatedAttendanceRecords[0].stageName, 'مرحلة الشباب والخريجين');
  assert.equal(mutations.updatedAttendanceRecords[0].className, 'أولى جامعة');
  assert.equal(mutations.updatedAttendanceRecords[0].lastModifiedBy, 'المشرف العام');
  assert.equal(mutations.updatedAttendanceRecords[0].entries.length, 1);

  assert.equal(mutations.updatedVisitationNotes.length, 1);
  assert.equal(mutations.updatedVisitationNotes[0].id, 'vis_101');
  assert.equal(mutations.updatedVisitationNotes[0].stageName, 'مرحلة الشباب والخريجين');
  assert.equal(mutations.updatedVisitationNotes[0].classId, undefined);
  assert.equal(mutations.updatedVisitationNotes[0].className, undefined);
});

test('D4. Stage deletion supports moving one class, deleting another with transfers, moving direct students, and preserving all historical data', () => {
  const targetStage = stages[0]; // stage_youth
  const analysis = analyzeStageDeletionDependencies(targetStage, {
    stages,
    classes,
    students: allStudents,
    users,
    attendanceRecords,
    visitationNotes,
  });

  // Move cls_grads to stage_general; delete cls_univ_1 and transfer its students to cls_grads (surviving!)
  const univClass = analysis.childClasses.find((c) => c.cls.id === 'cls_univ_1')!;
  const univTargets: Record<string, string> = {};
  for (const st of univClass.students) {
    univTargets[st.id] = 'cls_grads';
  }
  const univServantActions: Record<string, { action: 'reassign_to_class' | 'remove_assignment'; targetClassId?: string }> = {};
  for (const sInfo of univClass.assignedServants) {
    univServantActions[sInfo.user.id] =
      sInfo.user.id === 'srv_1'
        ? { action: 'reassign_to_class', targetClassId: 'cls_grads' }
        : { action: 'remove_assignment' };
  }

  const directStudentTargets: Record<string, string> = {};
  for (const st of analysis.directUnclassedStudents) {
    directStudentTargets[st.id] = 'cls_sec_3';
  }

  const stageServantActions: Record<string, { action: 'reassign_to_stage' | 'remove_assignment'; targetStageId?: string }> = {};
  for (const u of analysis.assignedStageUsers) {
    stageServantActions[u.id] =
      u.id === 'srv_3'
        ? { action: 'reassign_to_stage', targetStageId: 'stage_general' }
        : { action: 'remove_assignment' };
  }

  const mutations = buildStageDeleteMutations({
    targetStage,
    plan: {
      stageId: targetStage.id,
      classActions: {
        cls_grads: { action: 'move_to_stage', targetStageId: 'stage_general' },
        cls_univ_1: {
          action: 'delete_class',
          studentTargets: univTargets,
          servantActions: univServantActions,
        },
      },
      directStudentTargets,
      servantActions: stageServantActions,
    },
    stages,
    classes,
    students: allStudents,
    users,
    attendanceRecords,
    visitationNotes,
    performedByName: 'ماركو جميل',
    nowIso: '2026-11-24T12:00:00.000Z',
  });

  assert.deepEqual(mutations.deletedStageIds, ['stage_youth']);
  assert.deepEqual(mutations.deletedClassIds, ['cls_univ_1']);

  const movedGrads = mutations.updatedClasses.find((c) => c.id === 'cls_grads')!;
  assert.equal(movedGrads.stageId, 'stage_general');
  assert.ok(movedGrads.servantIds.includes('srv_1'));

  // All 46 youth students + 1 graduated historical student = 47 updated students, ZERO deleted, ZERO duplicates
  const ids = mutations.updatedStudents.map((s) => s.id);
  assert.equal(new Set(ids).size, 47);

  const movedFromUniv = mutations.updatedStudents.find((s) => s.id === 'stu_1')!;
  assert.equal(movedFromUniv.classId, 'cls_grads');
  assert.equal(movedFromUniv.stageId, 'stage_general');

  const movedWithGrads = mutations.updatedStudents.find((s) => s.id === 'stu_20')!;
  assert.equal(movedWithGrads.classId, 'cls_grads');
  assert.equal(movedWithGrads.stageId, 'stage_general');

  const movedDirect = mutations.updatedStudents.find((s) => s.id === 'stu_50')!;
  assert.equal(movedDirect.classId, 'cls_sec_3');
  assert.equal(movedDirect.stageId, 'stage_sec');

  // Stage users updated cleanly
  const updatedSrv3 = mutations.updatedUsers.find((u) => u.id === 'srv_3')!;
  assert.ok(!updatedSrv3.assignedStageIds.includes('stage_youth'));
  assert.ok(updatedSrv3.assignedStageIds.includes('stage_general'));

  // All 2 attendance sheets & 1 visitation note preserved with original stageName/className
  assert.equal(mutations.updatedAttendanceRecords.length, 2);
  assert.ok(
    mutations.updatedAttendanceRecords.every(
      (r) => r.stageName === 'مرحلة الشباب والخريجين'
    )
  );
  assert.equal(mutations.updatedVisitationNotes.length, 1);
  assert.equal(mutations.updatedVisitationNotes[0].stageName, 'مرحلة الشباب والخريجين');
});

test('D5. Prevents deleting a child class into another child class that is ALSO marked for deletion', () => {
  const analysis = analyzeStageDeletionDependencies(stages[0], {
    stages,
    classes,
    students: allStudents,
    users,
    attendanceRecords,
    visitationNotes,
  });

  const univClass = analysis.childClasses.find((c) => c.cls.id === 'cls_univ_1')!;
  const univTargets: Record<string, string> = {};
  for (const st of univClass.students) {
    univTargets[st.id] = 'cls_grads'; // BAD: cls_grads is ALSO deleted below!
  }

  const invalidValidation = validateStageDeletePlan(
    analysis,
    {
      stageId: 'stage_youth',
      classActions: {
        cls_univ_1: {
          action: 'delete_class',
          studentTargets: univTargets,
          servantActions: Object.fromEntries(
            univClass.assignedServants.map((s) => [s.user.id, { action: 'remove_assignment' }])
          ),
        },
        cls_grads: {
          action: 'delete_class',
          studentTargets: Object.fromEntries(
            analysis.childClasses
              .find((c) => c.cls.id === 'cls_grads')!
              .students.map((st) => [st.id, 'cls_sec_3'])
          ),
          servantActions: { srv_3: { action: 'remove_assignment' } },
        },
      },
      directStudentTargets: { stu_50: 'cls_sec_3', stu_51: 'cls_sec_3' },
      servantActions: Object.fromEntries(
        analysis.assignedStageUsers.map((u) => [u.id, { action: 'remove_assignment' }])
      ),
    },
    classes,
    stages
  );

  assert.equal(invalidValidation.valid, false);
  assert.ok(invalidValidation.errors.some((e) => e.includes('أولى جامعة')));
});

test('D6. Visitation notes never fabricate classId/className and preserve their own historical stage', () => {
  const mixedNotes: VisitationFollowUp[] = [
    {
      id: 'vis_no_class',
      studentId: 'stu_1',
      stageId: 'stage_youth',
      serviceGroup: 'youth',
      servantId: 'srv_1',
      servantName: 'خادم 1',
      date: '2026-03-05',
      type: 'visit',
      status: 'completed',
      notes: 'افتقاد بدون classId',
    },
    {
      id: 'vis_explicit_class',
      studentId: 'stu_1',
      stageId: 'stage_youth',
      classId: 'cls_univ_1',
      serviceGroup: 'youth',
      servantId: 'srv_1',
      servantName: 'خادم 1',
      date: '2026-03-06',
      type: 'call',
      status: 'completed',
      notes: 'افتقاد مسجل على الفصل صراحة',
    },
    {
      id: 'vis_other_stage',
      studentId: 'stu_1',
      stageId: 'stage_sec',
      serviceGroup: 'sec',
      servantId: 'srv_other',
      servantName: 'خادم ثانوي',
      date: '2025-05-01',
      type: 'visit',
      status: 'completed',
      notes: 'افتقاد قديم في مرحلة ثانوي قبل النقل',
    },
  ];

  const analysis = analyzeClassDeletionDependencies(classes[0], {
    stages,
    classes,
    students: allStudents,
    users,
    attendanceRecords,
    visitationNotes: mixedNotes,
  });

  const mutations = buildClassDeleteMutations({
    targetClass: classes[0],
    plan: {
      classId: 'cls_univ_1',
      studentTargets: Object.fromEntries(analysis.students.map((s) => [s.id, 'cls_gen_1'])),
      servantActions: Object.fromEntries(
        analysis.assignedServants.map((s) => [s.user.id, { action: 'remove_assignment' as const }])
      ),
    },
    stages,
    classes,
    students: allStudents,
    users,
    attendanceRecords,
    visitationNotes: mixedNotes,
    performedByName: 'ماركو جميل',
    nowIso: '2026-11-24T12:00:00.000Z',
  });

  const n1 = mutations.updatedVisitationNotes.find((n) => n.id === 'vis_no_class')!;
  assert.equal(n1.stageName, 'مرحلة الشباب والخريجين');
  assert.equal(n1.classId, undefined);
  assert.equal(n1.className, undefined);

  const n2 = mutations.updatedVisitationNotes.find((n) => n.id === 'vis_explicit_class')!;
  assert.equal(n2.stageName, 'مرحلة الشباب والخريجين');
  assert.equal(n2.classId, 'cls_univ_1');
  assert.equal(n2.className, 'أولى جامعة');

  const n3 = mutations.updatedVisitationNotes.find((n) => n.id === 'vis_other_stage')!;
  assert.equal(n3.stageName, 'المرحلة الثانوية', 'Older note from stage_sec must keep its own stageName');
  assert.equal(n3.classId, undefined);
});

test('D7. Two-phase batch runner commits Phase 1 chunks before single atomic Phase 2 batch, uses partial updates, and aborts > 450 structural ops cleanly', async () => {
  // 1. Over-limit pre-flight abort (460 moved students > 450 SAFE_ATOMIC_BATCH_LIMIT)
  const manyStudents = Array.from({ length: SAFE_ATOMIC_BATCH_LIMIT + 10 }, (_, i) =>
    makeStudent(i + 1, 'stage_youth', 'cls_univ_1', true)
  );
  const bigMutations = buildClassDeleteMutations({
    targetClass: classes[0],
    plan: {
      classId: 'cls_univ_1',
      studentTargets: Object.fromEntries(manyStudents.map((s) => [s.id, 'cls_gen_1'])),
      servantActions: Object.fromEntries(
        users
          .filter((u) => u.assignedClassIds?.includes('cls_univ_1') || classes[0].servantIds.includes(u.id))
          .map((u) => [u.id, { action: 'remove_assignment' as const }])
      ),
    },
    stages,
    classes,
    students: manyStudents,
    users,
    attendanceRecords,
    visitationNotes,
    performedByName: 'ماركو جميل',
  });

  const splitOver = splitStageClassDeleteMutations(bigMutations);
  assert.equal(splitOver.analysis.exceedsAtomicLimit, true);

  let createdBatchesOnAbort = 0;
  await assert.rejects(
    () =>
      executeStageClassDeletePlanWithBatchRunner(
        bigMutations,
        () => {
          createdBatchesOnAbort++;
          return { update: () => {}, delete: () => {}, commit: async () => {} };
        },
        (col, id) => `${col}/${id}`
      ),
    (err: any) => err?.isAtomicLimitExceeded === true
  );
  assert.equal(createdBatchesOnAbort, 0, 'Must abort pre-flight BEFORE creating or committing any batch');

  // 2. Many preparatory snapshots (> 450) + safe structural ops (<= 450):
  // Phase 1 chunks cleanly in <= 400 batches, Phase 2 executes in 1 single atomic batch using partial update payloads
  const manyAttendanceRecords: AttendanceRecord[] = Array.from({ length: 420 }, (_, i) => ({
    id: `rec_${i}`,
    date: '2026-01-01',
    meetingType: 'sunday_school' as const,
    stageId: 'stage_youth',
    classId: 'cls_univ_1',
    recordedByServantId: 'srv_1',
    recordedByName: 'خادم 1',
    recordedAt: '2026-01-01',
    entries: [],
  }));
  const smallStudents = [makeStudent(1, 'stage_youth', 'cls_univ_1', true), graduatedStudent];
  const safeMutations = buildClassDeleteMutations({
    targetClass: classes[0],
    plan: {
      classId: 'cls_univ_1',
      studentTargets: { stu_1: 'cls_gen_1' },
      servantActions: Object.fromEntries(
        users
          .filter((u) => u.assignedClassIds?.includes('cls_univ_1') || classes[0].servantIds.includes(u.id))
          .map((u) => [u.id, { action: 'remove_assignment' as const }])
      ),
    },
    stages,
    classes,
    students: smallStudents,
    users,
    attendanceRecords: manyAttendanceRecords,
    visitationNotes,
    performedByName: 'ماركو جميل',
  });

  const committedBatches: Array<{
    updates: Array<{ ref: string; data: Record<string, any> }>;
    deletes: string[];
  }> = [];

  await executeStageClassDeletePlanWithBatchRunner<string>(
    safeMutations,
    () => {
      const batchLog = { updates: [] as Array<{ ref: string; data: Record<string, any> }>, deletes: [] as string[] };
      return {
        update: (ref, data) => batchLog.updates.push({ ref, data }),
        delete: (ref) => batchLog.deletes.push(ref),
        commit: async () => {
          committedBatches.push(batchLog);
        },
      };
    },
    (col, id) => `${col}/${id}`
  );

  // 420 attendance + 1 visitation + 1 unmoved graduated student statusHistory = 422 preparatory ops => 2 Phase-1 batches (400 + 22) + 1 Phase-2 atomic batch = 3 batches total
  assert.equal(committedBatches.length, 3);
  assert.equal(committedBatches[0].updates.length, 400);
  assert.equal(committedBatches[0].deletes.length, 0);
  assert.equal(committedBatches[1].updates.length, 22);
  assert.equal(committedBatches[1].deletes.length, 0);

  const phase2 = committedBatches[2];
  assert.deepEqual(phase2.deletes, ['classes/cls_univ_1']);
  const movedStuUpdate = phase2.updates.find((u) => u.ref === 'students/stu_1')!;
  assert.deepEqual(
    Object.keys(movedStuUpdate.data).sort(),
    ['classId', 'dataIssues', 'stageId', 'statusHistory'],
    'Phase 2 must send only structural partial fields + recomputed dataIssues so unrelated profile edits are preserved'
  );
  const prepNoteUpdate = committedBatches[1].updates.find((u) => u.ref === 'visitation_notes/vis_101')!;
  assert.equal(prepNoteUpdate.data.classId, undefined);
});

test('D8. Generates unique TransferRecord IDs across multiple deletions on the same day and skips no-op attendance updates', () => {
  // Student stu_1 already transferred out of a deleted class on 2026-11-24
  const multiStageStudent: Student = {
    ...makeStudent(1, 'stage_sec', 'cls_sec_3', true),
    statusHistory: [
      {
        id: 'tr_clsdel_2026-11-24_cls_old_stu_1',
        date: '2026-11-24',
        fromStageId: 'stage_prep',
        fromClassId: 'cls_old',
        toStageId: 'stage_sec',
        toClassId: 'cls_sec_3',
        transferredByServantName: 'أمين الخدمة',
      },
    ],
  };

  // Attendance record that already has stageName and intentionally has undefined className (direct/unclassed)
  const alreadySnapshottedAtt: AttendanceRecord = {
    id: 'rec_noop_test',
    date: '2026-02-01',
    meetingType: 'sunday_school',
    stageId: 'stage_youth',
    stageName: 'مرحلة الشباب والخريجين',
    classId: 'cls_nonexistent',
    recordedByServantId: 'srv_1',
    recordedByName: 'خادم 1',
    recordedAt: '2026-02-01T08:00:00Z',
    entries: [],
  };

  const clsAnalysis = analyzeClassDeletionDependencies(classes[2], {
    stages,
    classes,
    students: [multiStageStudent],
    users,
    attendanceRecords: [],
    visitationNotes: [],
  });

  const clsMutations = buildClassDeleteMutations({
    targetClass: classes[2], // cls_sec_3
    plan: {
      classId: 'cls_sec_3',
      studentTargets: { stu_1: 'cls_gen_1' },
      servantActions: Object.fromEntries(
        clsAnalysis.assignedServants.map((s) => [s.user.id, { action: 'remove_assignment' as const }])
      ),
    },
    stages,
    classes,
    students: [multiStageStudent],
    users,
    attendanceRecords: [],
    visitationNotes: [],
    performedByName: 'ماركو جميل',
    nowIso: '2026-11-24T12:00:00.000Z',
  });

  // Also test stage deletion on the same day for another student + no-op attendance record
  const youthStudent = { ...multiStageStudent, stageId: 'stage_youth', classId: 'cls_univ_1' };
  const stgAnalysis = analyzeStageDeletionDependencies(stages[0], {
    stages,
    classes,
    students: [youthStudent],
    users,
    attendanceRecords: [alreadySnapshottedAtt],
    visitationNotes: [],
  });

  const stgMutations = buildStageDeleteMutations({
    targetStage: stages[0], // stage_youth
    plan: {
      stageId: 'stage_youth',
      classActions: {
        cls_univ_1: {
          action: 'delete_class',
          studentTargets: { stu_1: 'cls_gen_1' },
          servantActions: Object.fromEntries(
            (stgAnalysis.childClasses.find((c) => c.cls.id === 'cls_univ_1')?.assignedServants ?? []).map((s) => [
              s.user.id,
              { action: 'remove_assignment' as const },
            ])
          ),
        },
        cls_grads: {
          action: 'move_to_stage',
          targetStageId: 'stage_general',
        },
      },
      directStudentTargets: {},
      servantActions: Object.fromEntries(
        stgAnalysis.assignedStageUsers.map((u) => [u.id, { action: 'remove_assignment' as const }])
      ),
    },
    stages,
    classes,
    students: [youthStudent],
    users,
    attendanceRecords: [alreadySnapshottedAtt],
    visitationNotes: [],
    performedByName: 'ماركو جميل',
    nowIso: '2026-11-24T15:00:00.000Z',
  });

  const clsHistory = clsMutations.updatedStudents[0].statusHistory;
  const stgHistory = stgMutations.updatedStudents[0].statusHistory;
  const latestClsId = clsHistory[clsHistory.length - 1].id;
  const latestStgId = stgHistory[stgHistory.length - 1].id;

  assert.notEqual(latestClsId, latestStgId, 'Class delete and Stage delete TransferRecord IDs must never collide');
  assert.notEqual(latestClsId, clsHistory[0].id);
  assert.notEqual(latestStgId, stgHistory[0].id);
  assert.equal(
    stgMutations.updatedAttendanceRecords.some((r) => r.id === 'rec_noop_test'),
    false,
    'Attendance record with already-matching stageName and empty resolvedClassName must not trigger no-op update'
  );
});

/**
 * Exact simulation of firestore.rules `isServantAssignedToClass(stageId, classId)`
 * matching lines 138-146 of /firestore.rules for parity verification.
 */
function simulateFirestoreIsServantAssignedToClass(
  user: User | null,
  stageId: string,
  classId?: string
): boolean {
  if (!user || !user.isActive) return false;
  if (user.role === 'admin') return true;
  if (user.role !== 'servant') return false;

  const isStageWide = user.permissionScope === 'stage_wide';
  const assignedStageIds = Array.isArray(user.assignedStageIds) ? user.assignedStageIds : [];
  const assignedClassIds = Array.isArray(user.assignedClassIds) ? user.assignedClassIds : [];

  if (isStageWide) {
    return assignedStageIds.length > 0 && Boolean(stageId) && assignedStageIds.includes(stageId);
  }
  return assignedClassIds.length > 0 && typeof classId === 'string' && classId.length > 0 && assignedClassIds.includes(classId);
}

function assertParityAcrossAllClasses(user: User, testClasses: ClassRoom[], label: string) {
  for (const cls of testClasses) {
    assert.equal(
      canUserManage(user, cls.stageId, cls.id),
      simulateFirestoreIsServantAssignedToClass(user, cls.stageId, cls.id),
      `${label}: parity mismatch on (${cls.stageId}, ${cls.id})`
    );
  }
}

test('D9. stage_wide servant with move_to_stage + remove_assignment NEVER gains new stage permission and keeps unrelated stages intact', () => {
  const extendedClasses: ClassRoom[] = [
    ...classes,
    {
      id: 'cls_gen_2',
      stageId: 'stage_general',
      name: 'فصل ثانٍ بالعامة',
      gradeLevel: 'عام 2',
      servantIds: [],
    },
  ];
  const swUsers: User[] = [
    adminUser,
    {
      id: 'sw_youth_and_sec',
      name: 'أمين مرحلة الشباب وثانوي',
      username: 'sw1',
      role: 'servant',
      permissionScope: 'stage_wide',
      phone: '0111',
      assignedStageIds: ['stage_youth', 'stage_sec'],
      assignedClassIds: ['cls_grads'],
      isActive: true,
      createdAt: '2025-01-01',
    },
    {
      id: 'sw_sec_only_linked_card',
      name: 'خادم ثانوي مرتبط بالبطاقة',
      username: 'sw2',
      role: 'servant',
      permissionScope: 'stage_wide',
      phone: '0112',
      assignedStageIds: ['stage_sec'],
      assignedClassIds: [],
      isActive: true,
      createdAt: '2025-01-01',
    },
  ];
  const stageClassesWithExtraSw: ClassRoom[] = extendedClasses.map((c) =>
    c.id === 'cls_grads'
      ? { ...c, servantIds: ['sw_youth_and_sec', 'sw_sec_only_linked_card'] }
      : c
  );
  const gradsOnlyStudents = [
    makeStudent(20, 'stage_youth', 'cls_grads', true),
    makeStudent(21, 'stage_youth', 'cls_grads', false),
  ];

  const analysis = analyzeStageDeletionDependencies(stages[0], {
    stages,
    classes: stageClassesWithExtraSw,
    students: gradsOnlyStudents,
    users: swUsers,
    attendanceRecords: [],
    visitationNotes: [],
  });

  const plan = {
    stageId: 'stage_youth',
    classActions: {
      cls_univ_1: {
        action: 'delete_class' as const,
        studentTargets: {},
        servantActions: {},
      },
      cls_grads: {
        action: 'move_to_stage' as const,
        targetStageId: 'stage_general',
      },
    },
    directStudentTargets: {},
    servantActions: {
      sw_youth_and_sec: { action: 'remove_assignment' as const },
    },
  };

  const validation = validateStageDeletePlan(analysis, plan, stageClassesWithExtraSw, stages);
  assert.equal(validation.valid, true);

  const mutations = buildStageDeleteMutations({
    targetStage: stages[0],
    plan,
    stages,
    classes: stageClassesWithExtraSw,
    students: gradsOnlyStudents,
    users: swUsers,
    attendanceRecords: [],
    visitationNotes: [],
    performedByName: 'المشرف العام',
    nowIso: '2026-11-26T10:00:00Z',
  });

  const updatedSw1 = mutations.updatedUsers.find((u) => u.id === 'sw_youth_and_sec')!;
  assert.equal(updatedSw1.permissionScope, 'stage_wide');
  assert.deepEqual(updatedSw1.assignedStageIds, ['stage_sec']);
  assert.ok(!updatedSw1.assignedStageIds.includes('stage_general'));
  assert.ok(!updatedSw1.assignedStageIds.includes('stage_youth'));

  const postClasses: ClassRoom[] = stageClassesWithExtraSw
    .filter((c) => !mutations.deletedClassIds.includes(c.id))
    .map((c) => mutations.updatedClasses.find((u) => u.id === c.id) || c);

  assert.equal(canUserManage(updatedSw1, 'stage_general', 'cls_grads'), false);
  assert.equal(canUserManage(updatedSw1, 'stage_general', 'cls_gen_1'), false);
  assert.equal(canUserManage(updatedSw1, 'stage_general', 'cls_gen_2'), false);
  assert.equal(canUserManage(updatedSw1, 'stage_sec', 'cls_sec_3'), true);
  assertParityAcrossAllClasses(updatedSw1, postClasses, 'D9 sw_youth_and_sec');

  // sw_sec_only_linked_card was never given stage_general
  const maybeSw2 = mutations.updatedUsers.find((u) => u.id === 'sw_sec_only_linked_card') || swUsers[2];
  assert.deepEqual(maybeSw2.assignedStageIds, ['stage_sec']);
  assert.equal(canUserManage(maybeSw2, 'stage_general', 'cls_grads'), false);
  assert.equal(canUserManage(maybeSw2, 'stage_sec', 'cls_sec_3'), true);
  assertParityAcrossAllClasses(maybeSw2, postClasses, 'D9 sw_sec_only_linked_card');
});

test('D10. stage_wide servant blocked from cross-stage single-class reassignment without explicit stage grant, and allowed within existing/explicitly assigned stages', () => {
  const extendedClasses: ClassRoom[] = [
    ...classes,
    {
      id: 'cls_gen_2',
      stageId: 'stage_general',
      name: 'فصل ثانٍ بالعامة',
      gradeLevel: 'عام 2',
      servantIds: [],
    },
  ];
  const swServant: User = {
    id: 'sw_cross',
    name: 'خادم stage_wide',
    username: 'sw_cross',
    role: 'servant',
    permissionScope: 'stage_wide',
    phone: '0113',
    assignedStageIds: ['stage_youth', 'stage_sec'],
    assignedClassIds: ['cls_univ_1'],
    isActive: true,
    createdAt: '2025-01-01',
  };
  const sampleStudents = [makeStudent(1, 'stage_youth', 'cls_univ_1', true)];

  // 1. Class deletion: reassigning stage_wide servant to cls_gen_1 (stage_general, NOT in assignedStageIds) MUST be blocked
  const clsAnalysis = analyzeClassDeletionDependencies(extendedClasses[0], {
    stages,
    classes: extendedClasses,
    students: sampleStudents,
    users: [adminUser, swServant],
    attendanceRecords: [],
    visitationNotes: [],
  });
  const blockedClassPlan = {
    classId: 'cls_univ_1',
    studentTargets: { stu_1: 'cls_gen_1' },
    servantActions: {
      sw_cross: { action: 'reassign_to_class' as const, targetClassId: 'cls_gen_1' },
    },
  };
  const blockedValidation = validateClassDeletePlan(clsAnalysis, blockedClassPlan, extendedClasses);
  assert.equal(blockedValidation.valid, false);
  assert.ok(blockedValidation.errors.some((e) => e.includes('إشراف كامل')));
  assert.throws(() =>
    buildClassDeleteMutations({
      targetClass: extendedClasses[0],
      plan: blockedClassPlan,
      stages,
      classes: extendedClasses,
      students: sampleStudents,
      users: [adminUser, swServant],
      attendanceRecords: [],
      visitationNotes: [],
      performedByName: 'المشرف العام',
    })
  );

  // 2. Class deletion: reassigning to cls_sec_3 (stage_sec ALREADY in swServant.assignedStageIds) OR remove_assignment succeeds safely
  const allowedClassPlan = {
    classId: 'cls_univ_1',
    studentTargets: { stu_1: 'cls_gen_1' },
    servantActions: {
      sw_cross: { action: 'reassign_to_class' as const, targetClassId: 'cls_sec_3' },
    },
  };
  assert.equal(validateClassDeletePlan(clsAnalysis, allowedClassPlan, extendedClasses).valid, true);
  const allowedMutations = buildClassDeleteMutations({
    targetClass: extendedClasses[0],
    plan: allowedClassPlan,
    stages,
    classes: extendedClasses,
    students: sampleStudents,
    users: [adminUser, swServant],
    attendanceRecords: [],
    visitationNotes: [],
    performedByName: 'المشرف العام',
  });
  const updatedSwClassDel = allowedMutations.updatedUsers.find((u) => u.id === 'sw_cross')!;
  assert.equal(updatedSwClassDel.permissionScope, 'stage_wide');
  assert.deepEqual(updatedSwClassDel.assignedStageIds, ['stage_youth', 'stage_sec']);
  assert.ok(!updatedSwClassDel.assignedStageIds.includes('stage_general'));
  assert.equal(canUserManage(updatedSwClassDel, 'stage_general', 'cls_gen_1'), false);
  assert.equal(canUserManage(updatedSwClassDel, 'stage_sec', 'cls_sec_3'), true);
  assertParityAcrossAllClasses(updatedSwClassDel, extendedClasses, 'D10 class delete');

  // 3. Stage deletion: delete_class -> reassign_to_class into stage_general with remove_assignment on stage MUST be blocked
  const stgAnalysis = analyzeStageDeletionDependencies(stages[0], {
    stages,
    classes: extendedClasses,
    students: sampleStudents,
    users: [adminUser, swServant],
    attendanceRecords: [],
    visitationNotes: [],
  });
  const blockedStagePlan = {
    stageId: 'stage_youth',
    classActions: {
      cls_univ_1: {
        action: 'delete_class' as const,
        studentTargets: { stu_1: 'cls_gen_1' },
        servantActions: {
          sw_cross: { action: 'reassign_to_class' as const, targetClassId: 'cls_gen_1' },
        },
      },
      cls_grads: {
        action: 'move_to_stage' as const,
        targetStageId: 'stage_general',
      },
    },
    directStudentTargets: {},
    servantActions: {
      sw_cross: { action: 'remove_assignment' as const },
    },
  };
  assert.equal(validateStageDeletePlan(stgAnalysis, blockedStagePlan, extendedClasses, stages).valid, false);
  assert.throws(() =>
    buildStageDeleteMutations({
      targetStage: stages[0],
      plan: blockedStagePlan,
      stages,
      classes: extendedClasses,
      students: sampleStudents,
      users: [adminUser, swServant],
      attendanceRecords: [],
      visitationNotes: [],
      performedByName: 'المشرف العام',
    })
  );

  // 4. Stage deletion with EXPLICIT reassign_to_stage -> stage_general succeeds cleanly
  const explicitStagePlan = {
    ...blockedStagePlan,
    servantActions: {
      sw_cross: { action: 'reassign_to_stage' as const, targetStageId: 'stage_general' },
    },
  };
  assert.equal(validateStageDeletePlan(stgAnalysis, explicitStagePlan, extendedClasses, stages).valid, true);
  const explicitMutations = buildStageDeleteMutations({
    targetStage: stages[0],
    plan: explicitStagePlan,
    stages,
    classes: extendedClasses,
    students: sampleStudents,
    users: [adminUser, swServant],
    attendanceRecords: [],
    visitationNotes: [],
    performedByName: 'المشرف العام',
  });
  const updatedExplicitSw = explicitMutations.updatedUsers.find((u) => u.id === 'sw_cross')!;
  assert.deepEqual(updatedExplicitSw.assignedStageIds, ['stage_sec', 'stage_general']);
  assert.equal(updatedExplicitSw.permissionScope, 'stage_wide');
  assertParityAcrossAllClasses(updatedExplicitSw, extendedClasses, 'D10 stage explicit reassign');
});

test('D11. classes_only servant retains reassigned class access and student-query stageId without acquiring stage_wide, matching Firestore rules', () => {
  const extendedClasses: ClassRoom[] = [
    ...classes,
    {
      id: 'cls_gen_2',
      stageId: 'stage_general',
      name: 'فصل عام 2',
      gradeLevel: 'عام',
      servantIds: [],
    },
  ];
  const classesOnlyServant: User = {
    id: 'srv_cls_only',
    name: 'خادم فصول محددة',
    username: 'srv_cls_only',
    role: 'servant',
    permissionScope: 'classes_only',
    phone: '0114',
    assignedStageIds: ['stage_youth', 'stage_sec'],
    assignedClassIds: ['cls_univ_1', 'cls_sec_3'],
    isActive: true,
    createdAt: '2025-01-01',
  };
  const testClasses = extendedClasses.map((c) =>
    c.id === 'cls_univ_1'
      ? { ...c, servantIds: ['srv_cls_only'] }
      : c.id === 'cls_grads'
      ? { ...c, servantIds: ['srv_cls_only'] }
      : c
  );
  const testUsers = [adminUser, { ...classesOnlyServant, assignedClassIds: ['cls_univ_1', 'cls_grads', 'cls_sec_3'] }];
  const sampleStudents = [
    makeStudent(1, 'stage_youth', 'cls_univ_1', true),
    makeStudent(20, 'stage_youth', 'cls_grads', true),
  ];

  // 1. Class deletion: reassign classes_only servant from cls_univ_1 -> cls_gen_1
  const clsMutations = buildClassDeleteMutations({
    targetClass: testClasses[0],
    plan: {
      classId: 'cls_univ_1',
      studentTargets: { stu_1: 'cls_gen_1' },
      servantActions: {
        srv_cls_only: { action: 'reassign_to_class', targetClassId: 'cls_gen_1' },
      },
    },
    stages,
    classes: testClasses,
    students: sampleStudents,
    users: testUsers,
    attendanceRecords: [],
    visitationNotes: [],
    performedByName: 'المشرف العام',
  });
  const afterClsUser = clsMutations.updatedUsers.find((u) => u.id === 'srv_cls_only')!;
  assert.equal(afterClsUser.permissionScope, 'classes_only');
  assert.ok(afterClsUser.assignedStageIds.includes('stage_general'), 'Must include stage_general for student queries');
  assert.ok(afterClsUser.assignedStageIds.includes('stage_sec'), 'Must retain unrelated stage_sec');
  assert.ok(afterClsUser.assignedClassIds?.includes('cls_gen_1'));
  assert.ok(afterClsUser.assignedClassIds?.includes('cls_sec_3'));
  assert.equal(canUserManage(afterClsUser, 'stage_general', 'cls_gen_1'), true);
  assert.equal(canUserManage(afterClsUser, 'stage_general', 'cls_gen_2'), false);
  assert.equal(canUserManage(afterClsUser, 'stage_sec', 'cls_sec_3'), true);
  assertParityAcrossAllClasses(afterClsUser, testClasses, 'D11 class delete classes_only');

  // 2. Stage deletion: move cls_grads -> stage_general, delete cls_univ_1 -> reassign to cls_gen_1, remove stage_youth
  const stgMutations = buildStageDeleteMutations({
    targetStage: stages[0],
    plan: {
      stageId: 'stage_youth',
      classActions: {
        cls_grads: { action: 'move_to_stage', targetStageId: 'stage_general' },
        cls_univ_1: {
          action: 'delete_class',
          studentTargets: { stu_1: 'cls_gen_1' },
          servantActions: {
            srv_cls_only: { action: 'reassign_to_class', targetClassId: 'cls_gen_1' },
          },
        },
      },
      directStudentTargets: {},
      servantActions: {
        srv_cls_only: { action: 'remove_assignment' },
      },
    },
    stages,
    classes: testClasses,
    students: sampleStudents,
    users: testUsers,
    attendanceRecords: [],
    visitationNotes: [],
    performedByName: 'المشرف العام',
  });
  const afterStgUser = stgMutations.updatedUsers.find((u) => u.id === 'srv_cls_only')!;
  assert.equal(afterStgUser.permissionScope, 'classes_only');
  assert.deepEqual(afterStgUser.assignedStageIds.sort(), ['stage_general', 'stage_sec']);
  assert.deepEqual(afterStgUser.assignedClassIds?.slice().sort(), ['cls_gen_1', 'cls_grads', 'cls_sec_3']);
  assert.equal(canUserManage(afterStgUser, 'stage_general', 'cls_gen_1'), true);
  assert.equal(canUserManage(afterStgUser, 'stage_general', 'cls_grads'), true);
  assert.equal(canUserManage(afterStgUser, 'stage_general', 'cls_gen_2'), false);
  assert.equal(canUserManage(afterStgUser, 'stage_sec', 'cls_sec_3'), true);
  assertParityAcrossAllClasses(afterStgUser, testClasses, 'D11 stage delete classes_only');
});

test('D12. Exact atomic batch boundaries: 449 and 450 structural ops succeed in single Phase-2 batch (< 500), 451 aborts pre-flight with 0 batches', async () => {
  const emptyTargetClass: ClassRoom = {
    id: 'cls_boundary',
    stageId: 'stage_youth',
    name: 'فصل اختبار الحد',
    gradeLevel: 'عام',
    servantIds: [],
  };
  const boundaryClasses = [...classes, emptyTargetClass];

  const runWithStudentCount = async (studentCount: number) => {
    const batchStudents = Array.from({ length: studentCount }, (_, i) =>
      makeStudent(i + 1, 'stage_youth', 'cls_boundary', true)
    );
    const mutations = buildClassDeleteMutations({
      targetClass: emptyTargetClass,
      plan: {
        classId: 'cls_boundary',
        studentTargets: Object.fromEntries(batchStudents.map((s) => [s.id, 'cls_gen_1'])),
        servantActions: {},
      },
      stages,
      classes: boundaryClasses,
      students: batchStudents,
      users: [adminUser],
      attendanceRecords: [],
      visitationNotes: [],
      performedByName: 'المشرف العام',
    });
    const split = splitStageClassDeleteMutations(mutations);
    const committed: Array<{ updates: number; deletes: number }> = [];
    await executeStageClassDeletePlanWithBatchRunner<string>(
      mutations,
      () => {
        const b = { updates: 0, deletes: 0 };
        return {
          update: () => {
            b.updates++;
          },
          delete: () => {
            b.deletes++;
          },
          commit: async () => {
            committed.push(b);
          },
        };
      },
      (col, id) => `${col}/${id}`
    );
    return { split, committed };
  };

  // 448 moved students + 1 deleted class = 449 structural ops
  const res449 = await runWithStudentCount(448);
  assert.equal(res449.split.analysis.atomicStructuralCount, 449);
  assert.equal(res449.split.analysis.exceedsAtomicLimit, false);
  assert.equal(res449.committed.length, 1);
  assert.equal(res449.committed[0].updates + res449.committed[0].deletes, 449);

  // 449 moved students + 1 deleted class = 450 structural ops (exact limit)
  const res450 = await runWithStudentCount(449);
  assert.equal(res450.split.analysis.atomicStructuralCount, 450);
  assert.equal(res450.split.analysis.exceedsAtomicLimit, false);
  assert.equal(res450.committed.length, 1);
  assert.equal(res450.committed[0].updates + res450.committed[0].deletes, 450);

  // 450 moved students + 1 deleted class = 451 structural ops -> MUST reject before creating any batch
  let createdOn451 = 0;
  const students450 = Array.from({ length: 450 }, (_, i) =>
    makeStudent(i + 1, 'stage_youth', 'cls_boundary', true)
  );
  const mutations451 = buildClassDeleteMutations({
    targetClass: emptyTargetClass,
    plan: {
      classId: 'cls_boundary',
      studentTargets: Object.fromEntries(students450.map((s) => [s.id, 'cls_gen_1'])),
      servantActions: {},
    },
    stages,
    classes: boundaryClasses,
    students: students450,
    users: [adminUser],
    attendanceRecords: [],
    visitationNotes: [],
    performedByName: 'المشرف العام',
  });
  const split451 = splitStageClassDeleteMutations(mutations451);
  assert.equal(split451.analysis.atomicStructuralCount, 451);
  assert.equal(split451.analysis.exceedsAtomicLimit, true);
  await assert.rejects(
    () =>
      executeStageClassDeletePlanWithBatchRunner<string>(
        mutations451,
        () => {
          createdOn451++;
          return { update: () => {}, delete: () => {}, commit: async () => {} };
        },
        (col, id) => `${col}/${id}`
      ),
    (err: any) => err?.isAtomicLimitExceeded === true
  );
  assert.equal(createdOn451, 0);
});

test('D13. Stateful Batch Runner failure & idempotent retry across Phase-1 batch 1, Phase-1 batch 2, and Phase-2 commit', async () => {
  type Store = {
    stages: Map<string, Stage>;
    classes: Map<string, ClassRoom>;
    students: Map<string, Student>;
    users: Map<string, User>;
    attendance_records: Map<string, AttendanceRecord>;
    visitation_notes: Map<string, VisitationFollowUp>;
  };

  const makeInitialStore = (): Store => {
    const swServant: User = {
      id: 'sw_retry',
      name: 'أمين مرحلة الشباب',
      username: 'sw_retry',
      role: 'servant',
      permissionScope: 'stage_wide',
      phone: '0199',
      assignedStageIds: ['stage_youth', 'stage_sec'],
      assignedClassIds: ['cls_grads'],
      isActive: true,
      createdAt: '2025-01-01',
    };
    const clsOnlyServant: User = {
      id: 'srv_cls_retry',
      name: 'خادم أولى جامعة',
      username: 'srv_cls_retry',
      role: 'servant',
      permissionScope: 'classes_only',
      phone: '0198',
      assignedStageIds: ['stage_youth'],
      assignedClassIds: ['cls_univ_1'],
      isActive: true,
      createdAt: '2025-01-01',
    };
    const storeClasses = classes.map((c) =>
      c.id === 'cls_univ_1'
        ? { ...c, servantIds: ['srv_cls_retry'] }
        : c.id === 'cls_grads'
        ? { ...c, servantIds: ['sw_retry'] }
        : { ...c }
    );
    const storeStudents: Student[] = [
      makeStudent(1, 'stage_youth', 'cls_univ_1', true),
      makeStudent(2, 'stage_youth', 'cls_grads', true),
      { ...graduatedStudent, statusHistory: graduatedStudent.statusHistory.map((h) => ({ ...h })) },
    ];
    // 415 attendance sheets + 1 visitation note + 1 graduated student statusHistory = 417 prep ops -> 2 Phase-1 batches (400 + 17)
    const manyAtt: AttendanceRecord[] = Array.from({ length: 415 }, (_, i) => ({
      id: `rec_r_${i}`,
      date: '2026-02-01',
      meetingType: 'sunday_school' as const,
      stageId: 'stage_youth',
      classId: 'cls_univ_1',
      recordedByServantId: 'srv_cls_retry',
      recordedByName: 'خادم',
      recordedAt: '2026-02-01T10:00:00Z',
      entries: [{ studentId: 'stu_1', status: 'present' as const }],
    }));

    return {
      stages: new Map(stages.map((s) => [s.id, { ...s }])),
      classes: new Map(storeClasses.map((c) => [c.id, { ...c, servantIds: [...c.servantIds] }])),
      students: new Map(storeStudents.map((s) => [s.id, { ...s }])),
      users: new Map([adminUser, swServant, clsOnlyServant].map((u) => [u.id, { ...u }])),
      attendance_records: new Map(manyAtt.map((a) => [a.id, { ...a }])),
      visitation_notes: new Map(visitationNotes.map((v) => [v.id, { ...v }])),
    };
  };

  const runStagePlanAgainstStore = async (store: Store, failOnCommitNumber: number | null) => {
    const curStages = Array.from(store.stages.values());
    const curClasses = Array.from(store.classes.values());
    const curStudents = Array.from(store.students.values());
    const curUsers = Array.from(store.users.values());
    const curAttendance = Array.from(store.attendance_records.values());
    const curVisitation = Array.from(store.visitation_notes.values());
    const targetStage = store.stages.get('stage_youth')!;

    const mutations = buildStageDeleteMutations({
      targetStage,
      plan: {
        stageId: 'stage_youth',
        classActions: {
          cls_univ_1: {
            action: 'delete_class',
            studentTargets: { stu_1: 'cls_gen_1' },
            servantActions: {
              srv_cls_retry: { action: 'reassign_to_class', targetClassId: 'cls_gen_1' },
            },
          },
          cls_grads: {
            action: 'move_to_stage',
            targetStageId: 'stage_general',
          },
        },
        directStudentTargets: {},
        servantActions: {
          sw_retry: { action: 'remove_assignment' },
          srv_cls_retry: { action: 'remove_assignment' },
        },
      },
      stages: curStages,
      classes: curClasses,
      students: curStudents,
      users: curUsers,
      attendanceRecords: curAttendance,
      visitationNotes: curVisitation,
      performedByName: 'المشرف العام',
      nowIso: '2026-11-26T12:00:00Z',
    });

    let commitIndex = 0;
    const commitLog: Array<{ updates: number; deletes: number }> = [];

    await executeStageClassDeletePlanWithBatchRunner<{ col: keyof Store; id: string }>(
      mutations,
      () => {
        const ops: Array<
          | { kind: 'update'; ref: { col: keyof Store; id: string }; data: Record<string, any> }
          | { kind: 'delete'; ref: { col: keyof Store; id: string } }
        > = [];
        return {
          update: (ref, data) => ops.push({ kind: 'update', ref, data }),
          delete: (ref) => ops.push({ kind: 'delete', ref }),
          commit: async () => {
            commitIndex++;
            if (failOnCommitNumber !== null && commitIndex === failOnCommitNumber) {
              throw new Error(`Simulated failure on batch #${commitIndex}`);
            }
            for (const op of ops) {
              const colMap = store[op.ref.col] as Map<string, any>;
              if (op.kind === 'delete') {
                colMap.delete(op.ref.id);
              } else {
                const prev = colMap.get(op.ref.id);
                if (prev) {
                  colMap.set(op.ref.id, { ...prev, ...op.data });
                }
              }
            }
            commitLog.push({
              updates: ops.filter((o) => o.kind === 'update').length,
              deletes: ops.filter((o) => o.kind === 'delete').length,
            });
          },
        };
      },
      (col, id) => ({ col: col as keyof Store, id })
    );

    return { commitLog, mutations };
  };

  const assertCleanFinalState = (store: Store) => {
    assert.equal(store.stages.has('stage_youth'), false);
    assert.equal(store.classes.has('cls_univ_1'), false);
    assert.equal(store.classes.get('cls_grads')?.stageId, 'stage_general');

    const stu1 = store.students.get('stu_1')!;
    const stu2 = store.students.get('stu_2')!;
    assert.equal(stu1.classId, 'cls_gen_1');
    assert.equal(stu1.stageId, 'stage_general');
    assert.equal(stu1.statusHistory.length, 1, 'Retry must NEVER duplicate TransferRecord');
    assert.equal(stu2.classId, 'cls_grads');
    assert.equal(stu2.stageId, 'stage_general');
    assert.equal(stu2.statusHistory.length, 1, 'Retry must NEVER duplicate TransferRecord');

    assert.equal(store.attendance_records.size, 415);
    for (const rec of store.attendance_records.values()) {
      assert.equal(rec.stageName, 'مرحلة الشباب والخريجين');
      assert.equal(rec.className, 'أولى جامعة');
    }
    assert.equal(store.visitation_notes.get('vis_101')?.stageName, 'مرحلة الشباب والخريجين');

    const sw = store.users.get('sw_retry')!;
    assert.equal(sw.permissionScope, 'stage_wide');
    assert.deepEqual(sw.assignedStageIds, ['stage_sec']);
    assert.equal(canUserManage(sw, 'stage_general', 'cls_grads'), false);
    assert.equal(canUserManage(sw, 'stage_sec', 'cls_sec_3'), true);

    const clsOnly = store.users.get('srv_cls_retry')!;
    assert.equal(clsOnly.permissionScope, 'classes_only');
    assert.deepEqual(clsOnly.assignedStageIds, ['stage_general']);
    assert.deepEqual(clsOnly.assignedClassIds, ['cls_gen_1']);
    assert.equal(canUserManage(clsOnly, 'stage_general', 'cls_gen_1'), true);
    assert.equal(canUserManage(clsOnly, 'stage_general', 'cls_grads'), false);

    const liveClasses = Array.from(store.classes.values());
    assertParityAcrossAllClasses(sw, liveClasses, 'D13 final sw_retry');
    assertParityAcrossAllClasses(clsOnly, liveClasses, 'D13 final srv_cls_retry');
  };

  // Scenario A: Fail on 1st preparatory batch (#1), verify zero structural/data corruption, then retry
  const storeA = makeInitialStore();
  await assert.rejects(() => runStagePlanAgainstStore(storeA, 1), /Simulated failure on batch #1/);
  assert.equal(storeA.stages.has('stage_youth'), true);
  assert.equal(storeA.classes.has('cls_univ_1'), true);
  assert.equal(storeA.students.get('stu_1')?.stageId, 'stage_youth');
  assert.equal(storeA.students.get('stu_1')?.statusHistory.length, 0);
  await runStagePlanAgainstStore(storeA, null);
  assertCleanFinalState(storeA);

  // Scenario B: Batch #1 succeeds (400 snapshots), Batch #2 (prep) fails -> Phase 2 NEVER runs, then retry
  const storeB = makeInitialStore();
  await assert.rejects(() => runStagePlanAgainstStore(storeB, 2), /Simulated failure on batch #2/);
  assert.equal(storeB.stages.has('stage_youth'), true, 'Stage must remain intact when Phase 1 batch #2 fails');
  assert.equal(storeB.classes.has('cls_univ_1'), true, 'Class must remain intact when Phase 1 batch #2 fails');
  assert.equal(storeB.students.get('stu_1')?.stageId, 'stage_youth');
  assert.equal(storeB.students.get('stu_1')?.statusHistory.length, 0);
  assert.deepEqual(storeB.users.get('sw_retry')?.assignedStageIds, ['stage_youth', 'stage_sec']);
  const retryB = await runStagePlanAgainstStore(storeB, null);
  assert.equal(retryB.commitLog.length, 2, 'Retry only writes remaining 17 prep snapshots + 1 Phase-2 batch');
  assert.equal(retryB.commitLog[0].updates, 17);
  assertCleanFinalState(storeB);

  // Scenario C: All preparatory batches succeed (#1 + #2), Phase 2 atomic batch (#3) fails -> retry
  const storeC = makeInitialStore();
  await assert.rejects(() => runStagePlanAgainstStore(storeC, 3), /Simulated failure on batch #3/);
  assert.equal(storeC.stages.has('stage_youth'), true, 'Stage must remain intact if Phase 2 batch fails');
  assert.equal(storeC.classes.has('cls_univ_1'), true, 'Class must remain intact if Phase 2 batch fails');
  assert.equal(storeC.classes.get('cls_grads')?.stageId, 'stage_youth');
  assert.equal(storeC.students.get('stu_1')?.statusHistory.length, 0);
  assert.equal(storeC.attendance_records.get('rec_r_414')?.stageName, 'مرحلة الشباب والخريجين');
  const retryC = await runStagePlanAgainstStore(storeC, null);
  assert.equal(retryC.commitLog.length, 1, 'Phase 1 already complete; retry executes ONLY single Phase-2 atomic batch');
  assertCleanFinalState(storeC);
});

test('D14. Stage & class deletion transfers recompute dataIssues accurately and NEVER block legacy incomplete students', () => {
  const validationStages: Stage[] = [
    { id: 'stage_prim_a', name: 'ابتدائي أ', description: '', code: 'pa', iconName: '', meetingDay: '', meetingTime: '', order: 1, isActive: true },
    { id: 'stage_sec', name: 'ثانوي', description: '', code: 'sec', iconName: '', meetingDay: '', meetingTime: '', order: 2, isActive: true },
  ];
  const validationClasses: ClassRoom[] = [
    { id: 'cls_p1_del', stageId: 'stage_prim_a', name: 'أولى ابتدائي', gradeLevel: '1', servantIds: [] },
    { id: 'cls_sec_target', stageId: 'stage_sec', name: 'أولى ثانوي', gradeLevel: '1', servantIds: [] },
  ];

  // Clean 8-year-old student in stage_prim_a moved to stage_sec during class deletion -> age mismatch warning added
  const youngCleanStudent: Student = {
    id: 'stu_young_clean',
    fullName: 'كيرلس عماد',
    gender: 'male',
    birthDate: '2018-05-01',
    nationalId: '31805011300155',
    phone: '',
    parentName: 'عماد',
    parentPhone: '01012345678',
    address: 'كفر أسعد',
    stageId: 'stage_prim_a',
    classId: 'cls_p1_del',
    isActive: true,
    registrationDate: '2026-01-01',
    statusHistory: [],
    dataIssues: [],
  };

  // Legacy incomplete student (missing nationalId, empty parentPhone) with existing statusHistory -> never blocked!
  const legacyIncompleteStudent: Student = {
    id: 'stu_legacy_incomplete',
    fullName: 'شنودة قديم',
    gender: 'male',
    birthDate: '2011-05-01', // matches stage_sec (~15 yrs)
    nationalId: '',
    phone: '',
    parentName: 'قديم',
    parentPhone: '',
    address: 'كفر أسعد',
    stageId: 'stage_prim_a',
    classId: 'cls_p1_del',
    isActive: true,
    registrationDate: '2023-01-01',
    statusHistory: [
      {
        id: 'tr_old_keep',
        date: '2024-09-01',
        fromStageId: 'stage_nursery',
        fromClassId: 'cls_kg',
        toStageId: 'stage_prim_a',
        toClassId: 'cls_p1_del',
        reason: 'نقل سابق',
        transferredByServantName: 'أمين سابق',
      },
    ],
  };

  const clsMutations = buildClassDeleteMutations({
    targetClass: validationClasses[0],
    plan: {
      classId: 'cls_p1_del',
      studentTargets: {
        stu_young_clean: 'cls_sec_target',
        stu_legacy_incomplete: 'cls_sec_target',
      },
      servantActions: {},
    },
    stages: validationStages,
    classes: validationClasses,
    students: [youngCleanStudent, legacyIncompleteStudent],
    users: [],
    attendanceRecords: [],
    visitationNotes: [],
    performedByName: 'المشرف العام',
    nowIso: '2026-12-05T10:00:00.000Z',
  });

  const movedYoung = clsMutations.updatedStudents.find((s) => s.id === 'stu_young_clean')!;
  assert.equal(movedYoung.stageId, 'stage_sec');
  assert.ok(
    movedYoung.dataIssues?.some((i) => i.code === 'stage_age_mismatch' && i.message === 'العمر مش مناسب للمرحلة'),
    'Class deletion move into mismatched stage must add age mismatch warning'
  );

  const movedLegacy = clsMutations.updatedStudents.find((s) => s.id === 'stu_legacy_incomplete')!;
  assert.equal(movedLegacy.stageId, 'stage_sec');
  assert.equal(movedLegacy.statusHistory.length, 2, 'Past statusHistory must remain intact + new transfer appended');
  assert.equal(movedLegacy.statusHistory[0].id, 'tr_old_keep');
  assert.ok(movedLegacy.dataIssues?.some((i) => i.code === 'missing_national_id'));
  assert.ok(movedLegacy.dataIssues?.some((i) => i.code === 'missing_parent_phone'));

  // Stage deletion moving movedYoung back to stage_prim_a must clear stage_age_mismatch warning
  const clsToMoveBack: ClassRoom = { ...validationClasses[1] };
  const stgMutations = buildStageDeleteMutations({
    targetStage: validationStages[1], // delete stage_sec
    plan: {
      stageId: 'stage_sec',
      classActions: {
        cls_sec_target: { action: 'move_to_stage', targetStageId: 'stage_prim_a' },
      },
      directStudentTargets: {},
      servantActions: {},
    },
    stages: validationStages,
    classes: [validationClasses[0], clsToMoveBack],
    students: [{ ...movedYoung, classId: 'cls_sec_target', stageId: 'stage_sec' }],
    users: [],
    attendanceRecords: [],
    visitationNotes: [],
    performedByName: 'المشرف العام',
    nowIso: '2026-12-05T11:00:00.000Z',
  });

  const restoredYoung = stgMutations.updatedStudents.find((s) => s.id === 'stu_young_clean')!;
  assert.equal(restoredYoung.stageId, 'stage_prim_a');
  assert.deepEqual(
    restoredYoung.dataIssues,
    [],
    'Stage deletion moving student back to age-matching stage must clear stage_age_mismatch'
  );
});


