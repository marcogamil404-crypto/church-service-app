/**
 * Service to execute automatic stage and class assignments in Firestore
 * كنيسة السيدة العذراء والملاك ميخائيل بكفر أسعد
 */

import {
  doc,
  writeBatch,
  Firestore,
  WriteBatch,
  DocumentReference,
} from 'firebase/firestore';
import { db } from './firebase.ts';
import { COLLECTIONS, sanitizeForFirestore } from './churchFirestore.ts';
import { handleFirestoreError, OperationType } from './firestoreErrors.ts';
import { Person, Student, Stage, ClassRoom, Family, User, TransferRecord } from '../types/church.ts';
import { ensureAdminUser, ServiceDependencies } from './educationalStageService.ts';
import {
  evaluateStudentDataIssues,
  NATIONAL_ID_ERROR_MSG,
  normalizeAndValidateNationalId,
  PARENT_PHONE_ERROR_MSG,
  prepareStudentPayloadForSave,
  validateEgyptianPhone,
} from '../utils/dataValidationLogic.ts';

export interface AssignmentExecutionItem {
  personId: string;
  targetStageId: string;
  targetClassId: string;
}

export interface AssignmentExecutionResult {
  success: boolean;
  updatedStudents: Student[];
  createdCount: number;
  modifiedCount: number;
  unchangedCount: number;
  failedCount: number;
  errors: string[];
  message: string;
}

/**
 * Executes approved stage & class assignments safely in Firestore batch writes
 */
export async function executeStageClassAssignments(
  assignments: AssignmentExecutionItem[],
  existingPeople: Person[],
  existingStudents: Student[],
  existingStages: Stage[],
  existingClasses: ClassRoom[],
  existingFamilies: Family[] = [],
  adminUser: User | null,
  deps: ServiceDependencies = {},
  onProgress?: (current: number, total: number) => void
): Promise<AssignmentExecutionResult> {
  ensureAdminUser(adminUser);

  if (!assignments || assignments.length === 0) {
    return {
      success: true,
      updatedStudents: [],
      createdCount: 0,
      modifiedCount: 0,
      unchangedCount: 0,
      failedCount: 0,
      errors: [],
      message: 'لا توجد أفراد محددين للتوزيع.',
    };
  }

  const firestoreDb = deps._injectedDb || db;
  const docFn = deps._injectedDoc || doc;
  const batchFactory = deps._injectedWriteBatch || (() => writeBatch(firestoreDb));

  const peopleMap = new Map<string, Person>(existingPeople.map((p) => [p.id, p]));
  const studentByPersonId = new Map<string, Student>();
  for (const st of existingStudents) {
    if (st.personId) {
      studentByPersonId.set(st.personId, st);
    }
  }

  const stageMap = new Map<string, Stage>(existingStages.map((s) => [s.id, s]));
  const classMap = new Map<string, ClassRoom>(existingClasses.map((c) => [c.id, c]));

  // Index families by member personId for parent details
  const familyByPersonId = new Map<string, { family: Family; memberName: string }>();
  for (const fam of existingFamilies) {
    for (const mem of fam.members || []) {
      if (mem.personId) {
        familyByPersonId.set(mem.personId, { family: fam, memberName: mem.name });
      }
    }
  }

  const updatedStudents: Student[] = [];
  const errors: string[] = [];
  let createdCount = 0;
  let modifiedCount = 0;
  let unchangedCount = 0;
  let failedCount = 0;

  const BATCH_SIZE = 350;
  let currentBatch = batchFactory();
  let operationsInBatch = 0;

  const todayIsoDate = new Date().toISOString().split('T')[0];

  for (let i = 0; i < assignments.length; i++) {
    const item = assignments[i];
    const person = peopleMap.get(item.personId);

    if (!person) {
      failedCount++;
      errors.push(`لم يتم العثور على الفرد بالمعرف: ${item.personId}`);
      continue;
    }

    const targetStage = stageMap.get(item.targetStageId);
    const targetClass = classMap.get(item.targetClassId);

    if (!targetStage || !targetClass) {
      failedCount++;
      errors.push(`المرحلة أو الفصل غير موجود للشخص: ${person.fullName}`);
      continue;
    }

    // Check if target class belongs to target stage
    if (targetClass.stageId !== targetStage.id) {
      failedCount++;
      errors.push(`الفصل «${targetClass.name}» لا يتبع المرحلة «${targetStage.name}» للشخص ${person.fullName}`);
      continue;
    }

    const existingStudent = studentByPersonId.get(person.id);

    let finalStudent: Student;

    if (existingStudent) {
      // If already exactly in target stage and class
      if (existingStudent.stageId === targetStage.id && existingStudent.classId === targetClass.id) {
        unchangedCount++;
        continue;
      }

      // Record transfer record in status history (never block legacy incomplete records)
      const transferRecord: TransferRecord = {
        id: `tr_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
        date: todayIsoDate,
        fromStageId: existingStudent.stageId,
        fromClassId: existingStudent.classId,
        toStageId: targetStage.id,
        toClassId: targetClass.id,
        reason: 'توزيع تلقائي معتمد حسب المرحلة الدراسية الحالية',
        transferredByServantName: adminUser?.name || 'المشرف العام',
      };

      const nextStudent: Student = {
        ...existingStudent,
        stageId: targetStage.id,
        classId: targetClass.id,
        statusHistory: [...(existingStudent.statusHistory || []), transferRecord],
      };
      finalStudent = {
        ...nextStudent,
        dataIssues: evaluateStudentDataIssues(nextStudent, existingStages),
      };
      modifiedCount++;
    } else {
      // Create new student document using the exact same shared validation as ChurchContext.saveStudent
      const famInfo = familyByPersonId.get(person.id);
      const parentName = famInfo?.family.headOfHousehold || '';

      // Extract a real, valid Egyptian mobile from existing family/person data (never invent fake values)
      const parentPhoneCandidates = [
        famInfo?.family.phone && famInfo.family.phone !== 'غير مسجل' ? famInfo.family.phone : '',
        famInfo?.family.secondaryPhone || '',
        person.secondaryPhone || '',
        person.phone || '',
      ];
      let resolvedParentPhone = '';
      for (const candidate of parentPhoneCandidates) {
        const check = validateEgyptianPhone(candidate, { required: true });
        if (check.isValid) {
          resolvedParentPhone = check.normalized;
          break;
        }
      }

      const rawPersonPhone =
        person.phone && person.phone !== 'غير مسجل' ? person.phone.trim() : '';
      const personPhoneCheck = validateEgyptianPhone(rawPersonPhone, { required: false });
      const safeOptionalStudentPhone =
        rawPersonPhone && !personPhoneCheck.isEmpty && personPhoneCheck.isValid
          ? personPhoneCheck.normalized
          : '';

      const nidCheck = normalizeAndValidateNationalId(person.nationalId);
      const stableDocId = `std_p_${person.id.replace(/[^a-zA-Z0-9_-]/g, '_')}`;

      const draftStudent: Student = {
        id: stableDocId,
        personId: person.id,
        fullName: person.fullName,
        gender: person.gender || 'male',
        birthDate: person.dateOfBirth?.trim() || nidCheck.birthDate || '',
        nationalId: person.nationalId,
        phone: safeOptionalStudentPhone,
        parentName,
        parentPhone: resolvedParentPhone,
        parentJob: '',
        address: person.address || 'كفر أسعد',
        stageId: targetStage.id,
        classId: targetClass.id,
        assignedServantId: '',
        confessionFather: person.confessionFather || 'أبونا ميخائيل',
        notes: person.notes || '',
        healthNotes: person.healthNotes || '',
        isActive: true,
        registrationDate: todayIsoDate,
        statusHistory: [],
      };

      try {
        finalStudent = prepareStudentPayloadForSave(draftStudent, existingStages, {
          hadExistingNationalId: false,
        });
      } catch (validationErr) {
        failedCount++;
        const rawErrMsg =
          validationErr instanceof Error
            ? validationErr.message
            : PARENT_PHONE_ERROR_MSG;
        const clearMsg =
          !resolvedParentPhone && rawErrMsg === PARENT_PHONE_ERROR_MSG
            ? `تعذر إنشاء سجل المخدوم «${person.fullName}»: لا يوجد رقم هاتف ولي أمر صحيح في بيانات الأسرة أو الفرد (${PARENT_PHONE_ERROR_MSG}).`
            : rawErrMsg === NATIONAL_ID_ERROR_MSG
              ? `تعذر إنشاء سجل المخدوم «${person.fullName}»: ${NATIONAL_ID_ERROR_MSG}`
              : `تعذر إنشاء سجل المخدوم «${person.fullName}»: ${rawErrMsg}`;
        errors.push(clearMsg);
        continue;
      }

      createdCount++;
    }

    updatedStudents.push(finalStudent);
    studentByPersonId.set(person.id, finalStudent);

    const cleanStudent = sanitizeForFirestore(finalStudent);
    const studentRef = docFn(firestoreDb, COLLECTIONS.STUDENTS, finalStudent.id);
    currentBatch.set(studentRef, cleanStudent, { merge: true });
    operationsInBatch++;

    if (operationsInBatch >= BATCH_SIZE) {
      try {
        await currentBatch.commit();
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, COLLECTIONS.STUDENTS);
      }
      currentBatch = batchFactory();
      operationsInBatch = 0;
    }

    if (onProgress) {
      onProgress(i + 1, assignments.length);
    }
  }

  if (operationsInBatch > 0) {
    try {
      await currentBatch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, COLLECTIONS.STUDENTS);
    }
  }

  const totalAssigned = createdCount + modifiedCount;

  return {
    success: errors.length === 0 || totalAssigned > 0,
    updatedStudents,
    createdCount,
    modifiedCount,
    unchangedCount,
    failedCount,
    errors,
    message:
      totalAssigned > 0
        ? `تم توزيع ${totalAssigned} فرداً بنجاح (${createdCount} توزيع جديد، ${modifiedCount} تعديل توزيع قائم${unchangedCount > 0 ? `، ${unchangedCount} مطابق مسبقاً` : ''}${failedCount > 0 ? `، تعذر توزيع ${failedCount}` : ''}).`
        : failedCount > 0
          ? `تعذر إنشاء أو توزيع ${failedCount} فرداً: ${errors[0] || 'يرجى استكمال البيانات المطلوبة.'}`
          : 'لا توجد تغييرات جديدة للتوزيع.',
  };
}
