import type { ClassRoom, Stage, Student } from '../types/church.ts';

export type NormalizedStudentGender = 'male' | 'female' | 'unknown';

export interface ClassRosterGroup {
  id: string;
  name: string;
  gradeLevel?: string;
  stageId: string;
  students: Student[];
  studentCount: number;
  isFallbackGroup: boolean;
}

export interface StageRosterGroup {
  stage: Stage;
  classes: ClassRosterGroup[];
  classCount: number;
  totalStudentCount: number;
  boysCount: number;
  girlsCount: number;
  unspecifiedGenderCount: number;
}

export interface ChurchRosterHierarchy {
  stageGroups: StageRosterGroup[];
  unassignedStageStudents: Student[];
  totalActiveStudents: number;
}

/**
 * Reads explicit gender from the student record without guessing from the student's name.
 */
export function normalizeStudentGender(rawGender: unknown): NormalizedStudentGender {
  if (typeof rawGender !== 'string') {
    return 'unknown';
  }
  const normalized = rawGender.trim().toLowerCase();
  if (
    normalized === 'male' ||
    normalized === 'm' ||
    normalized === 'ذكر' ||
    normalized === 'ولد'
  ) {
    return 'male';
  }
  if (
    normalized === 'female' ||
    normalized === 'f' ||
    normalized === 'أنثى' ||
    normalized === 'انثى' ||
    normalized === 'بنت'
  ) {
    return 'female';
  }
  return 'unknown';
}

function getGenderSortRank(student: Student): number {
  const gender = normalizeStudentGender(student.gender);
  if (gender === 'male') return 0;
  if (gender === 'female') return 1;
  return 2;
}

/**
 * Sorts students into a single continuous list: boys first, then girls,
 * then any records with missing/unrecognized gender — sorted alphabetically within each group.
 */
export function sortStudentsBoysFirstThenGirls(students: Student[]): Student[] {
  return [...students].sort((a, b) => {
    const rankDiff = getGenderSortRank(a) - getGenderSortRank(b);
    if (rankDiff !== 0) {
      return rankDiff;
    }
    return (a.fullName || '').localeCompare(b.fullName || '', 'ar');
  });
}

function getClassSortWeight(cls: ClassRoom): number {
  const text = `${cls.gradeLevel || ''} ${cls.name || ''}`.toLowerCase();
  if (/(رضع|infant)/.test(text)) return 0;
  if (/(kg\s*1|كي\s*جي\s*1|روضة\s*أول|حضانه\s*1)/.test(text)) return 1;
  if (/(kg\s*2|كي\s*جي\s*2|روضة\s*ثان|حضانه\s*2)/.test(text)) return 2;
  if (/(أول|اول|1)/.test(text)) return 11;
  if (/(ثان[يىة]|تان[يىة]|2)/.test(text)) return 12;
  if (/(ثالث|تالت|3)/.test(text)) return 13;
  if (/(رابع|4)/.test(text)) return 14;
  if (/(خامس|5)/.test(text)) return 15;
  if (/(سادس|6)/.test(text)) return 16;
  return 99;
}

/**
 * Deterministic ordering for classrooms belonging to a stage without creating or mutating any data.
 */
export function sortClassesWithinStage(classes: ClassRoom[]): ClassRoom[] {
  return [...classes].sort((a, b) => {
    const weightDiff = getClassSortWeight(a) - getClassSortWeight(b);
    if (weightDiff !== 0) {
      return weightDiff;
    }
    return (a.name || '').localeCompare(b.name || '', 'ar', { numeric: true });
  });
}

/**
 * Groups existing stages, their child classes, and active students into a strict
 * Stage -> Class -> Unified Student List hierarchy.
 *
 * Guarantees:
 * - Never promotes classrooms to independent stages.
 * - Never creates synthetic stages/classes in the database.
 * - Safely preserves active students whose classId or stageId is missing/unmatched
 *   inside read-only fallback buckets only when such records exist.
 */
export function buildStageRosterHierarchy(params: {
  stages: Stage[];
  classes: ClassRoom[];
  students: Student[];
}): ChurchRosterHierarchy {
  const orderedStages = [...params.stages].sort((a, b) => (a.order || 0) - (b.order || 0));
  const stageIds = new Set(orderedStages.map((s) => s.id));
  const classMap = new Map<string, ClassRoom>(params.classes.map((c) => [c.id, c]));

  // Deduplicate by student id so no student can ever be double-counted
  const uniqueActiveById = new Map<string, Student>();
  for (const student of params.students) {
    if (student && student.id && Boolean(student.isActive) && !uniqueActiveById.has(student.id)) {
      uniqueActiveById.set(student.id, student);
    }
  }
  const activeStudents = Array.from(uniqueActiveById.values());

  const studentsByClassId = new Map<string, Student[]>();
  const unassignedClassStudentsByStageId = new Map<string, Student[]>();
  const unassignedStageStudents: Student[] = [];

  for (const student of activeStudents) {
    const matchedClass = student.classId ? classMap.get(student.classId) : undefined;
    if (matchedClass && stageIds.has(matchedClass.stageId)) {
      const bucket = studentsByClassId.get(matchedClass.id) || [];
      bucket.push(student);
      studentsByClassId.set(matchedClass.id, bucket);
      continue;
    }

    if (student.stageId && stageIds.has(student.stageId)) {
      const stageBucket = unassignedClassStudentsByStageId.get(student.stageId) || [];
      stageBucket.push(student);
      unassignedClassStudentsByStageId.set(student.stageId, stageBucket);
      continue;
    }

    unassignedStageStudents.push(student);
  }

  const stageGroups: StageRosterGroup[] = orderedStages.map((stage) => {
    const stageClasses = sortClassesWithinStage(
      params.classes.filter((c) => c.stageId === stage.id)
    );

    const classGroups: ClassRosterGroup[] = stageClasses.map((cls) => {
      const sortedStudents = sortStudentsBoysFirstThenGirls(studentsByClassId.get(cls.id) || []);
      return {
        id: cls.id,
        name: cls.name,
        gradeLevel: cls.gradeLevel,
        stageId: stage.id,
        students: sortedStudents,
        studentCount: sortedStudents.length,
        isFallbackGroup: false,
      };
    });

    const missingClassStudents = sortStudentsBoysFirstThenGirls(
      unassignedClassStudentsByStageId.get(stage.id) || []
    );
    if (missingClassStudents.length > 0) {
      classGroups.push({
        id: `__unassigned_class_${stage.id}`,
        name: 'مخدومون بدون فصل محدد',
        stageId: stage.id,
        students: missingClassStudents,
        studentCount: missingClassStudents.length,
        isFallbackGroup: true,
      });
    }

    let totalStudentCount = 0;
    let boysCount = 0;
    let girlsCount = 0;
    let unspecifiedGenderCount = 0;

    for (const clsGroup of classGroups) {
      for (const student of clsGroup.students) {
        totalStudentCount++;
        const gender = normalizeStudentGender(student.gender);
        if (gender === 'male') {
          boysCount++;
        } else if (gender === 'female') {
          girlsCount++;
        } else {
          unspecifiedGenderCount++;
        }
      }
    }

    return {
      stage,
      classes: classGroups,
      classCount: stageClasses.length,
      totalStudentCount,
      boysCount,
      girlsCount,
      unspecifiedGenderCount,
    };
  });

  return {
    stageGroups,
    unassignedStageStudents: sortStudentsBoysFirstThenGirls(unassignedStageStudents),
    totalActiveStudents: activeStudents.length,
  };
}
