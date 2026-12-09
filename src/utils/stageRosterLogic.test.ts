import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildStageRosterHierarchy,
  normalizeStudentGender,
  sortClassesWithinStage,
  sortStudentsBoysFirstThenGirls,
} from './stageRosterLogic.ts';
import type { ClassRoom, Stage, Student } from '../types/church.ts';

function makeStudent(partial: Partial<Student> & { id: string; fullName: string }): Student {
  return {
    gender: 'male',
    birthDate: '2018-01-01',
    parentName: 'ولي الأمر',
    parentPhone: '01000000000',
    address: 'كفر أسعد',
    stageId: 'stage_nursery',
    classId: 'cls_kg1',
    isActive: true,
    registrationDate: '2026-01-01',
    statusHistory: [],
    ...partial,
  };
}

const STAGES: Stage[] = [
  {
    id: 'stage_prim_a',
    name: 'مرحلة ابتدائي أ',
    description: 'الصفوف 1-3',
    code: 'PRIM_A',
    iconName: 'BookOpen',
    meetingDay: 'الجمعة',
    meetingTime: '10:30 ص',
    order: 2,
    isActive: true,
  },
  {
    id: 'stage_nursery',
    name: 'مرحلة حضانة',
    description: 'فصول KG 1 و KG 2',
    code: 'NURSERY',
    iconName: 'Baby',
    meetingDay: 'الجمعة',
    meetingTime: '09:00 ص',
    order: 1,
    isActive: true,
  },
];

const CLASSES: ClassRoom[] = [
  { id: 'cls_kg2', stageId: 'stage_nursery', name: 'KG 2', gradeLevel: 'KG2', servantIds: [] },
  { id: 'cls_kg1', stageId: 'stage_nursery', name: 'KG 1', gradeLevel: 'KG1', servantIds: [] },
  { id: 'cls_p1', stageId: 'stage_prim_a', name: 'أولى ابتدائي', gradeLevel: 'الصف الأول', servantIds: [] },
];

test('SR1. Stages remain parent containers with classes strictly nested under their parent stage', () => {
  const students: Student[] = [
    makeStudent({ id: 's1', fullName: 'بيشوي مجدي', gender: 'male', stageId: 'stage_nursery', classId: 'cls_kg1' }),
    makeStudent({ id: 's2', fullName: 'مارينا عادل', gender: 'female', stageId: 'stage_nursery', classId: 'cls_kg2' }),
    makeStudent({ id: 's3', fullName: 'كيرلس سامي', gender: 'male', stageId: 'stage_prim_a', classId: 'cls_p1' }),
  ];

  const hierarchy = buildStageRosterHierarchy({
    stages: STAGES,
    classes: CLASSES,
    students,
  });

  // Stages sorted by order: Nursery (1), Primary A (2) — classes NOT promoted to stages
  assert.equal(hierarchy.stageGroups.length, 2);
  assert.equal(hierarchy.stageGroups[0].stage.id, 'stage_nursery');
  assert.equal(hierarchy.stageGroups[0].classCount, 2);
  assert.equal(hierarchy.stageGroups[0].totalStudentCount, 2);
  assert.deepEqual(
    hierarchy.stageGroups[0].classes.map((c) => c.name),
    ['KG 1', 'KG 2']
  );

  assert.equal(hierarchy.stageGroups[1].stage.id, 'stage_prim_a');
  assert.equal(hierarchy.stageGroups[1].classCount, 1);
  assert.equal(hierarchy.stageGroups[1].totalStudentCount, 1);
  assert.equal(hierarchy.totalActiveStudents, 3);
});

test('SR2. Students inside a class are sorted boys first then girls in one unified list, alphabetically within each', () => {
  const mixed: Student[] = [
    makeStudent({ id: 'g2', fullName: 'يوستينا هاني', gender: 'female' }),
    makeStudent({ id: 'b2', fullName: 'يوسف عماد', gender: 'male' }),
    makeStudent({ id: 'g1', fullName: 'إيريني ماجد', gender: 'female' }),
    makeStudent({ id: 'b1', fullName: 'أبانوب أشرف', gender: 'male' }),
  ];

  const sorted = sortStudentsBoysFirstThenGirls(mixed);
  assert.deepEqual(
    sorted.map((s) => `${s.gender}:${s.fullName}`),
    [
      'male:أبانوب أشرف',
      'male:يوسف عماد',
      'female:إيريني ماجد',
      'female:يوستينا هاني',
    ]
  );
});

test('SR3. Missing or incomplete gender/class/stage data is handled safely without guessing or hiding students', () => {
  assert.equal(normalizeStudentGender(undefined), 'unknown');
  assert.equal(normalizeStudentGender(''), 'unknown');
  assert.equal(normalizeStudentGender('ذكر'), 'male');
  assert.equal(normalizeStudentGender('أنثى'), 'female');

  const students: Student[] = [
    makeStudent({ id: 'b1', fullName: 'مينا سمير', gender: 'male', stageId: 'stage_nursery', classId: 'cls_kg1' }),
    // Missing gender: must NOT be guessed from name, placed after boys & girls
    makeStudent({
      id: 'u1',
      fullName: 'مريم وجيه',
      gender: undefined as unknown as 'male' | 'female',
      stageId: 'stage_nursery',
      classId: 'cls_kg1',
    }),
    makeStudent({ id: 'g1', fullName: 'تريزا نبيل', gender: 'female', stageId: 'stage_nursery', classId: 'cls_kg1' }),
    // Missing classId inside stage_nursery: preserved safely in stage fallback bucket
    makeStudent({ id: 'nc1', fullName: 'كراس جرجس', gender: 'male', stageId: 'stage_nursery', classId: '' }),
    // Orphaned stage & class: preserved in unassignedStageStudents, never dropped
    makeStudent({ id: 'ns1', fullName: 'ديفيد رأفت', gender: 'male', stageId: 'missing_stage', classId: 'missing_cls' }),
    // Inactive student excluded from active counts
    makeStudent({ id: 'inact', fullName: 'طالب غير مفعل', isActive: false, stageId: 'stage_nursery', classId: 'cls_kg1' }),
  ];

  const hierarchy = buildStageRosterHierarchy({
    stages: STAGES,
    classes: CLASSES,
    students,
  });

  const nursery = hierarchy.stageGroups[0];
  const kg1 = nursery.classes.find((c) => c.id === 'cls_kg1')!;
  assert.deepEqual(
    kg1.students.map((s) => s.id),
    ['b1', 'g1', 'u1']
  );

  // Fallback class bucket created in-memory only because nc1 lacked a valid classId
  const fallbackBucket = nursery.classes.find((c) => c.isFallbackGroup);
  assert.ok(fallbackBucket);
  assert.equal(fallbackBucket!.studentCount, 1);
  assert.equal(nursery.totalStudentCount, 4);
  // Real classCount remains 2 (no fake class added to classCount)
  assert.equal(nursery.classCount, 2);

  assert.equal(hierarchy.unassignedStageStudents.length, 1);
  assert.equal(hierarchy.unassignedStageStudents[0].id, 'ns1');
  assert.equal(hierarchy.totalActiveStudents, 5);
});

test('SR4. sortClassesWithinStage orders KG1 -> KG2 and grades 1..6 cleanly', () => {
  const unordered: ClassRoom[] = [
    { id: 'c3', stageId: 's', name: 'ثالثة ابتدائي', gradeLevel: 'الصف الثالث', servantIds: [] },
    { id: 'c1', stageId: 's', name: 'أولى ابتدائي', gradeLevel: 'الصف الأول', servantIds: [] },
    { id: 'c2', stageId: 's', name: 'ثانية ابتدائي', gradeLevel: 'الصف الثاني', servantIds: [] },
  ];
  assert.deepEqual(
    sortClassesWithinStage(unordered).map((c) => c.id),
    ['c1', 'c2', 'c3']
  );
});

test('SR5. Stage statistics count boys, girls, unspecified gender, and total without duplicates', () => {
  const sDup = makeStudent({ id: 'b1', fullName: 'مينا سمير', gender: 'male', stageId: 'stage_nursery', classId: 'cls_kg1' });
  const students: Student[] = [
    sDup,
    // Duplicate entry with same ID must not double-count
    { ...sDup },
    makeStudent({ id: 'b2', fullName: 'كيرلس أشرف', gender: 'male', stageId: 'stage_nursery', classId: 'cls_kg2' }),
    makeStudent({ id: 'g1', fullName: 'مارينا عادل', gender: 'female', stageId: 'stage_nursery', classId: 'cls_kg1' }),
    // Active student inside stage with missing classId & missing gender
    makeStudent({
      id: 'u1',
      fullName: 'يوسف بدون نوع',
      gender: undefined as unknown as 'male' | 'female',
      stageId: 'stage_nursery',
      classId: '',
    }),
    // Inactive student excluded from stage counts
    makeStudent({ id: 'inact', fullName: 'غير مفعل', gender: 'female', isActive: false, stageId: 'stage_nursery', classId: 'cls_kg1' }),
  ];

  const hierarchy = buildStageRosterHierarchy({
    stages: STAGES,
    classes: CLASSES,
    students,
  });

  const nursery = hierarchy.stageGroups.find((g) => g.stage.id === 'stage_nursery')!;
  assert.equal(nursery.boysCount, 2);
  assert.equal(nursery.girlsCount, 1);
  assert.equal(nursery.unspecifiedGenderCount, 1);
  assert.equal(nursery.totalStudentCount, 4);
  assert.equal(
    nursery.boysCount + nursery.girlsCount + nursery.unspecifiedGenderCount,
    nursery.totalStudentCount
  );

  const primA = hierarchy.stageGroups.find((g) => g.stage.id === 'stage_prim_a')!;
  assert.equal(primA.boysCount, 0);
  assert.equal(primA.girlsCount, 0);
  assert.equal(primA.unspecifiedGenderCount, 0);
  assert.equal(primA.totalStudentCount, 0);
});

test('SR6. Stage stats update dynamically on add, transfer, gender change, deactivate, and reactivate', () => {
  let roster: Student[] = [
    makeStudent({ id: 's1', fullName: 'مارك', gender: 'male', stageId: 'stage_nursery', classId: 'cls_kg1', isActive: true }),
  ];

  const getCounts = (stageId: string) => {
    const h = buildStageRosterHierarchy({ stages: STAGES, classes: CLASSES, students: roster });
    const g = h.stageGroups.find((x) => x.stage.id === stageId)!;
    return { boys: g.boysCount, girls: g.girlsCount, total: g.totalStudentCount };
  };

  assert.deepEqual(getCounts('stage_nursery'), { boys: 1, girls: 0, total: 1 });

  // 1. Add a girl to nursery
  roster = [...roster, makeStudent({ id: 's2', fullName: 'ساندرا', gender: 'female', stageId: 'stage_nursery', classId: 'cls_kg2', isActive: true })];
  assert.deepEqual(getCounts('stage_nursery'), { boys: 1, girls: 1, total: 2 });

  // 2. Edit gender of s1 from male -> female
  roster = roster.map((s) => (s.id === 's1' ? { ...s, gender: 'female' } : s));
  assert.deepEqual(getCounts('stage_nursery'), { boys: 0, girls: 2, total: 2 });

  // 3. Transfer s1 to stage_prim_a / cls_p1
  roster = roster.map((s) => (s.id === 's1' ? { ...s, stageId: 'stage_prim_a', classId: 'cls_p1' } : s));
  assert.deepEqual(getCounts('stage_nursery'), { boys: 0, girls: 1, total: 1 });
  assert.deepEqual(getCounts('stage_prim_a'), { boys: 0, girls: 1, total: 1 });

  // 4. Deactivate s1
  roster = roster.map((s) => (s.id === 's1' ? { ...s, isActive: false } : s));
  assert.deepEqual(getCounts('stage_prim_a'), { boys: 0, girls: 0, total: 0 });

  // 5. Reactivate s1
  roster = roster.map((s) => (s.id === 's1' ? { ...s, isActive: true } : s));
  assert.deepEqual(getCounts('stage_prim_a'), { boys: 0, girls: 1, total: 1 });
});
