/**
 * Pure logic and definitions for Automatic Stage & Class Assignment
 * كنيسة السيدة العذراء والملاك ميخائيل بكفر أسعد
 */

import { Person, Student, Stage, ClassRoom, Family } from '../types/church.ts';
import { normalizeArabicText } from './churchLogic.ts';

export type AssignmentStatus =
  | 'ready_new' // Has matching class, no current assignment -> will create new assignment
  | 'ready_change' // Has matching class, currently assigned to a different class/stage -> will transfer/update
  | 'already_assigned' // Already assigned to the correct matching class and stage -> no change needed
  | 'missing_stage' // Educational stage is empty or undefined -> manual review
  | 'unmatched_stage' // Educational stage does not match any existing class in church -> manual review
  | 'ambiguous_stage'; // Multiple conflicting classes match -> manual review

export interface ClassMatchResult {
  classRoom?: ClassRoom;
  stage?: Stage;
  confidence: 'exact' | 'high' | 'medium' | 'none';
  reason: string;
}

export interface PersonAssignmentPreview {
  person: Person;
  currentStageText: string;
  currentStudent?: Student;
  currentAssignedStage?: Stage;
  currentAssignedClass?: ClassRoom;
  proposedStage?: Stage;
  proposedClass?: ClassRoom;
  status: AssignmentStatus;
  statusLabel: string;
  statusColor: string;
  requiresReview: boolean;
  reviewReason?: string;
  canAutoAssign: boolean;
  isNewAssignment: boolean;
  isAssignmentChange: boolean;
  isAlreadyAssigned: boolean;
}

export interface AssignmentSummaryStats {
  totalExamined: number;
  readyForAssignment: number; // ready_new + ready_change
  alreadyCorrectlyAssigned: number;
  assignmentsWillChange: number;
  newAssignments: number;
  missingEducationalStages: number;
  unmatchedEducationalStages: number;
  requiringManualReview: number;
}

/**
 * Standardizes normalized keywords for stage and grade level detection
 */
interface GradeSignature {
  gradeNumber?: number; // 1 to 6
  stageKind?: 'nursery' | 'primary' | 'prep' | 'sec' | 'youth';
  isInfant?: boolean; // الرضع
  isKg1?: boolean;
  isKg2?: boolean;
  isVocational?: boolean;
  isGraduated?: boolean;
  isWorker?: boolean;
  isGenericStudent?: boolean;
}

/**
 * Parses semantic educational grade signature from Arabic text
 */
export function parseGradeSignature(rawText?: string): GradeSignature {
  if (!rawText || !rawText.trim()) return {};
  const t = normalizeArabicText(rawText.trim());

  const sig: GradeSignature = {};

  // 1. Check Nursery / KG / Infants
  if (/(رضع|رضيع)/.test(t)) {
    sig.stageKind = 'nursery';
    sig.isInfant = true;
    return sig;
  }
  if (/(كي\s*جي\s*1|kg1|روض[هة]\s*اول|حضانه\s*1)/.test(t)) {
    sig.stageKind = 'nursery';
    sig.isKg1 = true;
    sig.gradeNumber = 1;
    return sig;
  }
  if (/(كي\s*جي\s*2|kg2|روض[هة]\s*ثان|روض[هة]\s*تان|حضانه\s*2)/.test(t)) {
    sig.stageKind = 'nursery';
    sig.isKg2 = true;
    sig.gradeNumber = 2;
    return sig;
  }

  // 2. Identify Stage Kind
  if (/(ابتد[اءئ]|ابتدا)/.test(t)) {
    sig.stageKind = 'primary';
  } else if (/(اعداد)/.test(t)) {
    sig.stageKind = 'prep';
  } else if (/(ثانو|تانو)/.test(t)) {
    sig.stageKind = 'sec';
  } else if (/(جامع|كلي|شباب)/.test(t)) {
    sig.stageKind = 'youth';
  } else if (/(دبلوم|صنايع|تجار|زراع|فوق\s*متوسط|معهد)/.test(t)) {
    sig.isVocational = true;
  } else if (/(خريج|مؤهل\s*عال|ليسانس|بكالوريوس)/.test(t)) {
    sig.isGraduated = true;
  } else if (/(موظف|يعمل|عامل|اعمال\s*حر|رب[هة]\s*منزل|معاش|مهندس|طبيب|محام|محاسب)/.test(t)) {
    sig.isWorker = true;
  } else if (/^طالب/.test(t)) {
    sig.isGenericStudent = true;
  }

  // 3. Identify Grade Number (Check 3 before 2, and require yaa/taa for 2 so thanawy does not match)
  if (/(ثالث|تالت|3)/.test(t)) sig.gradeNumber = 3;
  else if (/(ثان[يىه]|تان[يىه]|2)/.test(t)) sig.gradeNumber = 2;
  else if (/(اول|1)/.test(t)) sig.gradeNumber = 1;
  else if (/(رابع|4)/.test(t)) sig.gradeNumber = 4;
  else if (/(خامس|5)/.test(t)) sig.gradeNumber = 5;
  else if (/(سادس|6)/.test(t)) sig.gradeNumber = 6;

  return sig;
}

/**
 * Dynamically finds the matching class and parent stage for a person's recorded educational stage
 */
export function findMatchingClassForStage(
  rawStageText: string | undefined,
  stages: Stage[],
  classes: ClassRoom[]
): ClassMatchResult {
  if (!rawStageText || !rawStageText.trim()) {
    return {
      confidence: 'none',
      reason: 'المرحلة التعليمية غير مسجلة (فارغة).',
    };
  }

  const personSig = parseGradeSignature(rawStageText);

  // If generic student or worker/graduated with no student stage
  if (personSig.isGenericStudent) {
    return {
      confidence: 'none',
      reason: 'مسجل كمسمى عام («طالب») دون تحديد السنة أو المرحلة الدراسية.',
    };
  }

  if (personSig.isWorker || personSig.isGraduated || personSig.isVocational) {
    // Check if there is a general youth / graduates class available
    const youthClasses = classes.filter((c) => {
      const parentStage = stages.find((s) => s.id === c.stageId);
      const combined = normalizeArabicText(`${c.name} ${c.gradeLevel} ${parentStage?.name || ''}`);
      return /(خريج|شباب وخريج|جامع[يى] وخريج)/.test(combined);
    });

    if (youthClasses.length === 1 && personSig.isGraduated) {
      const matchedClass = youthClasses[0];
      const parentStage = stages.find((s) => s.id === matchedClass.stageId);
      return {
        classRoom: matchedClass,
        stage: parentStage,
        confidence: 'medium',
        reason: 'مطابقة لفصل الخريجين والشباب.',
      };
    }

    return {
      confidence: 'none',
      reason: 'المرحلة المسجلة تخص خريجاً أو مجال عمل وسوق وظائف لا يتبع فصول مدارس الأحد المدرسية.',
    };
  }

  if (!personSig.stageKind && !personSig.isInfant) {
    return {
      confidence: 'none',
      reason: `المرحلة المسجلة («${rawStageText}») غير مصنفة ضمن المراحل الدراسية المعروفة.`,
    };
  }

  // Score each class dynamically based on actual stages and classes in Firestore
  const candidates: { classRoom: ClassRoom; stage: Stage; score: number }[] = [];

  for (const cls of classes) {
    const parentStage = stages.find((s) => s.id === cls.stageId);
    if (!parentStage) continue;

    const classSig = parseGradeSignature(`${cls.name} ${cls.gradeLevel || ''}`);
    const stageSig = parseGradeSignature(parentStage.name);

    const effectiveStageKind = classSig.stageKind || stageSig.stageKind;
    let score = 0;

    // Check Infants
    if (personSig.isInfant) {
      if (classSig.isInfant || /رضع/.test(normalizeArabicText(cls.name))) {
        score += 100;
      } else if (effectiveStageKind === 'nursery') {
        score += 10;
      }
    }
    // Check KG1
    else if (personSig.isKg1) {
      if (classSig.isKg1 || /(kg1|كي جي 1|روض[هة] اول[ىي])/.test(normalizeArabicText(`${cls.name} ${cls.gradeLevel}`))) {
        score += 100;
      } else if (effectiveStageKind === 'nursery' && classSig.gradeNumber === 1) {
        score += 80;
      }
    }
    // Check KG2
    else if (personSig.isKg2) {
      if (classSig.isKg2 || /(kg2|كي جي 2|روض[هة] ثاني[هة])/.test(normalizeArabicText(`${cls.name} ${cls.gradeLevel}`))) {
        score += 100;
      } else if (effectiveStageKind === 'nursery' && classSig.gradeNumber === 2) {
        score += 80;
      }
    }
    // Check Primary / Prep / Sec / Youth
    else if (personSig.stageKind && effectiveStageKind === personSig.stageKind) {
      score += 40;

      // Grade number match (1 to 6)
      if (personSig.gradeNumber && classSig.gradeNumber === personSig.gradeNumber) {
        score += 60;
      }

      // Special handling for primary subgroups: Primary A (1-3) vs Primary B (4-6)
      if (personSig.stageKind === 'primary' && personSig.gradeNumber) {
        const stageNorm = normalizeArabicText(parentStage.name);
        const isPrimA = parentStage.id.includes('prim_a') || /ابتد.*[أا]|\(1-3\)|1-3/.test(stageNorm);
        const isPrimB = parentStage.id.includes('prim_b') || /ابتد.*ب|\(4-6\)|4-6/.test(stageNorm);
        if (personSig.gradeNumber <= 3 && isPrimA) score += 20;
        if (personSig.gradeNumber >= 4 && isPrimB) score += 20;
      }

      // Check youth stage (1st university, 2nd university, or general youth)
      if (personSig.stageKind === 'youth') {
        if (personSig.gradeNumber && classSig.gradeNumber === personSig.gradeNumber) {
          score += 50;
        } else if (!classSig.gradeNumber) {
          score += 30; // general youth class (e.g. جامعة وشباب)
        }
      }
    }

    if (score >= 60) {
      candidates.push({ classRoom: cls, stage: parentStage, score });
    }
  }

  // Sort descending by score
  candidates.sort((a, b) => b.score - a.score);

  if (candidates.length === 0) {
    return {
      confidence: 'none',
      reason: `لم يتم العثور على فصل دراسي يطابق «${rawStageText}» في هيكل الفصول الحالي.`,
    };
  }

  // Top candidate
  const top = candidates[0];

  // Ambiguity check: if 2 candidates have identical top score
  if (candidates.length > 1 && candidates[1].score === top.score && candidates[1].classRoom.id !== top.classRoom.id) {
    return {
      classRoom: top.classRoom,
      stage: top.stage,
      confidence: 'medium',
      reason: `توجد فصول متعددة متقاربة تطابق «${rawStageText}» («${top.classRoom.name}» و «${candidates[1].classRoom.name}»). تحتاج مراجعة يدوية.`,
    };
  }

  return {
    classRoom: top.classRoom,
    stage: top.stage,
    confidence: top.score >= 90 ? 'exact' : 'high',
    reason: `مطابقة مباشرة لفصل «${top.classRoom.name}» التابع لمرحلة «${top.stage.name}».`,
  };
}

/**
 * Constructs complete preview for every person in the database
 */
export function buildAssignmentPreviews(
  people: Person[],
  students: Student[],
  stages: Stage[],
  classes: ClassRoom[],
  families: Family[] = []
): { previews: PersonAssignmentPreview[]; stats: AssignmentSummaryStats } {
  // Map students by personId
  const studentByPersonId = new Map<string, Student>();
  for (const st of students) {
    if (st.personId) {
      studentByPersonId.set(st.personId, st);
    }
  }

  const stageMap = new Map<string, Stage>(stages.map((s) => [s.id, s]));
  const classMap = new Map<string, ClassRoom>(classes.map((c) => [c.id, c]));

  let readyForAssignment = 0;
  let alreadyCorrectlyAssigned = 0;
  let assignmentsWillChange = 0;
  let newAssignments = 0;
  let missingEducationalStages = 0;
  let unmatchedEducationalStages = 0;
  let requiringManualReview = 0;

  const previews: PersonAssignmentPreview[] = [];

  for (const person of people) {
    const currentStageText = (person.occupation || '').trim();
    const currentStudent = studentByPersonId.get(person.id);
    const currentAssignedStage = currentStudent?.stageId ? stageMap.get(currentStudent.stageId) : undefined;
    const currentAssignedClass = currentStudent?.classId ? classMap.get(currentStudent.classId) : undefined;

    let status: AssignmentStatus;
    let statusLabel: string;
    let statusColor: string;
    let requiresReview = false;
    let reviewReason: string | undefined = undefined;
    let proposedStage: Stage | undefined = undefined;
    let proposedClass: ClassRoom | undefined = undefined;

    if (!currentStageText) {
      status = 'missing_stage';
      statusLabel = 'بدون مرحلة دراسية';
      statusColor = 'bg-rose-50 text-rose-800 border-rose-200';
      requiresReview = true;
      reviewReason = 'المرحلة التعليمية / الوظيفة غير مسجلة لهذا الشخص.';
      missingEducationalStages++;
      requiringManualReview++;
    } else {
      const match = findMatchingClassForStage(currentStageText, stages, classes);

      if (!match.classRoom || !match.stage || match.confidence === 'none') {
        status = 'unmatched_stage';
        statusLabel = 'لا تطابق فصلاً حالياً';
        statusColor = 'bg-slate-100 text-slate-700 border-slate-200';
        requiresReview = true;
        reviewReason = match.reason;
        unmatchedEducationalStages++;
        requiringManualReview++;
      } else if (match.confidence === 'medium') {
        // Ambiguous match
        proposedStage = match.stage;
        proposedClass = match.classRoom;
        status = 'ambiguous_stage';
        statusLabel = 'تطابق متعدد (يحتاج تدقيق)';
        statusColor = 'bg-amber-50 text-amber-800 border-amber-200';
        requiresReview = true;
        reviewReason = match.reason;
        requiringManualReview++;
      } else {
        // Definite match
        proposedStage = match.stage;
        proposedClass = match.classRoom;

        // Check against current assignment
        if (
          currentStudent &&
          currentStudent.stageId === proposedStage.id &&
          currentStudent.classId === proposedClass.id
        ) {
          status = 'already_assigned';
          statusLabel = 'موزع بالفعل بشكل مطابق';
          statusColor = 'bg-blue-50 text-blue-800 border-blue-200';
          alreadyCorrectlyAssigned++;
        } else if (currentStudent) {
          status = 'ready_change';
          statusLabel = 'تعديل التوزيع الحالي';
          statusColor = 'bg-amber-50 text-amber-800 border-amber-300 font-bold';
          assignmentsWillChange++;
          readyForAssignment++;
        } else {
          status = 'ready_new';
          statusLabel = 'توزيع جديد';
          statusColor = 'bg-emerald-50 text-emerald-800 border-emerald-300 font-bold';
          newAssignments++;
          readyForAssignment++;
        }
      }
    }

    const canAutoAssign = (status === 'ready_new' || status === 'ready_change') && !requiresReview;

    previews.push({
      person,
      currentStageText,
      currentStudent,
      currentAssignedStage,
      currentAssignedClass,
      proposedStage,
      proposedClass,
      status,
      statusLabel,
      statusColor,
      requiresReview,
      reviewReason,
      canAutoAssign,
      isNewAssignment: status === 'ready_new',
      isAssignmentChange: status === 'ready_change',
      isAlreadyAssigned: status === 'already_assigned',
    });
  }

  const stats: AssignmentSummaryStats = {
    totalExamined: people.length,
    readyForAssignment,
    alreadyCorrectlyAssigned,
    assignmentsWillChange,
    newAssignments,
    missingEducationalStages,
    unmatchedEducationalStages,
    requiringManualReview,
  };

  return { previews, stats };
}
