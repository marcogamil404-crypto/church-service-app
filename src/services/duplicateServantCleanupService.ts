import {
  collection,
  deleteDoc,
  doc,
  getDocFromServer,
  getDocsFromServer,
  updateDoc,
} from 'firebase/firestore';
import { auth, db } from './firebase.ts';
import { COLLECTIONS } from './churchFirestore.ts';
import { guardSensitiveOfflineOperation } from '../utils/offlineOutboxLogic.ts';
import {
  buildDuplicateServantAuditReport,
  type DuplicateAuditDataset,
  type DuplicateServantAuditReport,
  type RawServerAdmin,
  type RawServerUser,
} from '../utils/duplicateServantAudit.ts';
import type {
  AttendanceRecord,
  ChurchAsset,
  ChurchDocument,
  ChurchEvent,
  ChurchTask,
  ClassRoom,
  Family,
  FinancialRecord,
  Ministry,
  Person,
  Stage,
  Student,
  User,
  VisitationFollowUp,
} from '../types/church.ts';

function isNetworkOnlineNow(): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.onLine !== 'boolean') {
    return true;
  }
  return navigator.onLine;
}

async function fetchRawUsersFromServer(): Promise<RawServerUser[]> {
  const snap = await getDocsFromServer(collection(db, COLLECTIONS.USERS));
  return snap.docs.map((d) => {
    const data = d.data() as Record<string, any>;
    return {
      ...(data as User),
      id: d.id,
      rawDocId: d.id,
      rawInternalId: typeof data.id === 'string' ? data.id : undefined,
      rawUidField: typeof data.uid === 'string' ? data.uid : undefined,
    };
  });
}

async function fetchRawAdminsFromServer(): Promise<RawServerAdmin[]> {
  const snap = await getDocsFromServer(collection(db, COLLECTIONS.ADMINS));
  return snap.docs.map((d) => {
    const data = d.data() as Record<string, any>;
    return {
      ...data,
      id: d.id,
      rawDocId: d.id,
    };
  });
}

async function fetchCollectionDocsFromServer<T>(colName: string): Promise<T[]> {
  const snap = await getDocsFromServer(collection(db, colName));
  return snap.docs.map((d) => ({ ...(d.data() as object), id: d.id } as T));
}

/**
 * STRICT READ-ONLY inspection against live Cloud Firestore server.
 * Fetches all 15 collections directly from server (`getDocsFromServer`),
 * never modifies any document, never deletes Auth accounts.
 */
export async function runDuplicateServantServerAudit(
  adminUser: User | null
): Promise<DuplicateServantAuditReport> {
  const guard = guardSensitiveOfflineOperation(
    'user_manage',
    adminUser,
    isNetworkOnlineNow()
  );
  if (!guard.allowed) {
    throw new Error(
      guard.reason || 'فحص تكرار الخدام يتطلب صلاحية المشرف العام والاتصال بالإنترنت.'
    );
  }

  const fbUser = auth.currentUser;
  if (!fbUser) {
    throw new Error('لا توجد جلسة Firebase Auth نشطة حاليًا.');
  }

  const [
    users,
    admins,
    stages,
    classes,
    students,
    attendanceRecords,
    visitationNotes,
    families,
    people,
    ministries,
    events,
    financialRecords,
    assets,
    documents,
    tasks,
  ] = await Promise.all([
    fetchRawUsersFromServer(),
    fetchRawAdminsFromServer(),
    fetchCollectionDocsFromServer<Stage>(COLLECTIONS.STAGES),
    fetchCollectionDocsFromServer<ClassRoom>(COLLECTIONS.CLASSES),
    fetchCollectionDocsFromServer<Student>(COLLECTIONS.STUDENTS),
    fetchCollectionDocsFromServer<AttendanceRecord>(COLLECTIONS.ATTENDANCE),
    fetchCollectionDocsFromServer<VisitationFollowUp>(COLLECTIONS.VISITATION),
    fetchCollectionDocsFromServer<Family>(COLLECTIONS.FAMILIES),
    fetchCollectionDocsFromServer<Person>(COLLECTIONS.PEOPLE),
    fetchCollectionDocsFromServer<Ministry>(COLLECTIONS.MINISTRIES),
    fetchCollectionDocsFromServer<ChurchEvent>(COLLECTIONS.EVENTS),
    fetchCollectionDocsFromServer<FinancialRecord>(COLLECTIONS.FINANCES),
    fetchCollectionDocsFromServer<ChurchAsset>(COLLECTIONS.ASSETS),
    fetchCollectionDocsFromServer<ChurchDocument>(COLLECTIONS.DOCUMENTS),
    fetchCollectionDocsFromServer<ChurchTask>(COLLECTIONS.TASKS),
  ]);

  const dataset: DuplicateAuditDataset = {
    users,
    admins,
    stages,
    classes,
    students,
    attendanceRecords,
    visitationNotes,
    families,
    people,
    ministries,
    events,
    financialRecords,
    assets,
    documents,
    tasks,
  };

  return buildDuplicateServantAuditReport(dataset, {
    currentAdminAuthUid: fbUser.uid,
    currentAdminAuthEmail: fbUser.email || adminUser?.email || '',
  });
}

export interface DuplicateCleanupExecutionReceipt {
  executedAt: string;
  deletedUserDocIds: string[];
  deletedAdminDocIds: string[];
  deletedPersonDocIds: string[];
  updatedClassIds: string[];
  skippedOrFailed: Array<{ path: string; reason: string }>;
  protectedAccountVerifiedIntact: boolean;
  protectedDocId: string;
}

export const REQUIRED_CLEANUP_CONFIRMATION_PHRASE = 'نعم احذف التكرار';

/**
 * Targeted, verified, non-bulk Firestore cleanup of ONLY the inspected duplicate records.
 * Strictly Admin + Online only. Never deletes Firebase Auth accounts, never deletes
 * historical records, and always verifies @user_003857 remains untouched before and after.
 */
export async function executeVerifiedDuplicateCleanup(
  adminUser: User | null,
  auditReport: DuplicateServantAuditReport,
  options: {
    backupDownloaded: boolean;
    explicitConfirmationAccepted: boolean;
    confirmationPhrase: string;
  }
): Promise<DuplicateCleanupExecutionReceipt> {
  const guard = guardSensitiveOfflineOperation(
    'delete_record',
    adminUser,
    isNetworkOnlineNow()
  );
  if (!guard.allowed) {
    throw new Error(
      guard.reason || 'تنفيذ التنظيف يتطلب صلاحية المشرف العام والاتصال بالإنترنت.'
    );
  }

  if (!options.backupDownloaded) {
    throw new Error('يجب تنزيل نسخة احتياطية كاملة (JSON) قبل تنفيذ أي حذف.');
  }
  if (
    !options.explicitConfirmationAccepted ||
    options.confirmationPhrase.trim() !== REQUIRED_CLEANUP_CONFIRMATION_PHRASE
  ) {
    throw new Error(`يرجى كتابة عبارة التأكيد المطابقة: «${REQUIRED_CLEANUP_CONFIRMATION_PHRASE}».`);
  }
  if (!auditReport.isProtectedAccountIntact || auditReport.protectedAccounts.length === 0) {
    throw new Error(
      'تم إيقاف التنفيذ تلقائيًا: تعذر التحقق الكامل من أمان الحساب الصحيح @user_003857.'
    );
  }

  const fbUser = auth.currentUser;
  if (!fbUser) {
    throw new Error('لا توجد جلسة Firebase Auth نشطة.');
  }

  const protectedIds = new Set<string>([
    'hD1bLpWVMtSGpue8GQVUSsg6kWM2',
    fbUser.uid,
    ...auditReport.protectedAccounts.map((p) => p.docId),
  ]);
  const protectedPersonIds = new Set<string>(
    auditReport.protectedAccounts
      .map((p) => p.user.personId || '')
      .filter(Boolean)
  );

  const deletedUserDocIds: string[] = [];
  const deletedAdminDocIds: string[] = [];
  const deletedPersonDocIds: string[] = [];
  const updatedClassIds: string[] = [];
  const skippedOrFailed: Array<{ path: string; reason: string }> = [];

  // 1. Clean class assignments referencing duplicate IDs first (surgical update only)
  for (const clsPlan of auditReport.cleanupPlan.classesToRemoveServantIdsFrom) {
    const classPath = `${COLLECTIONS.CLASSES}/${clsPlan.classId}`;
    try {
      const snap = await getDocFromServer(doc(db, COLLECTIONS.CLASSES, clsPlan.classId));
      if (!snap.exists()) {
        skippedOrFailed.push({ path: classPath, reason: 'الفصل غير موجود على الخادم.' });
        continue;
      }
      const clsData = snap.data() as ClassRoom;
      const removeSet = new Set(
        clsPlan.servantIdsToRemove.filter((id) => !protectedIds.has(id))
      );
      const nextServantIds = (clsData.servantIds || []).filter((id) => !removeSet.has(id));
      const updatePayload: Record<string, any> = {
        servantIds: nextServantIds,
      };
      if (clsData.servantNames && typeof clsData.servantNames === 'object') {
        const nextServantNames = { ...clsData.servantNames };
        for (const remId of removeSet) {
          delete nextServantNames[remId];
        }
        updatePayload.servantNames = nextServantNames;
      }
      await updateDoc(doc(db, COLLECTIONS.CLASSES, clsPlan.classId), updatePayload);
      updatedClassIds.push(clsPlan.classId);
    } catch (err: any) {
      skippedOrFailed.push({
        path: classPath,
        reason: err?.message || 'تعذر إزالة التعيين من الفصل.',
      });
    }
  }

  // 2. Delete verified duplicate admin docs
  for (const adminDocId of auditReport.cleanupPlan.safeToDeleteAdminDocIds) {
    const adminPath = `${COLLECTIONS.ADMINS}/${adminDocId}`;
    if (protectedIds.has(adminDocId)) {
      skippedOrFailed.push({
        path: adminPath,
        reason: 'محظور: المعرف يخص الحساب المحمي أو الجلسة الحالية.',
      });
      continue;
    }
    try {
      const snap = await getDocFromServer(doc(db, COLLECTIONS.ADMINS, adminDocId));
      if (snap.exists()) {
        await deleteDoc(doc(db, COLLECTIONS.ADMINS, adminDocId));
        deletedAdminDocIds.push(adminDocId);
      }
    } catch (err: any) {
      skippedOrFailed.push({
        path: adminPath,
        reason: err?.message || 'تعذر حذف وثيقة admins.',
      });
    }
  }

  // 3. Delete verified duplicate user docs
  for (const userDocId of auditReport.cleanupPlan.safeToDeleteUserDocIds) {
    const userPath = `${COLLECTIONS.USERS}/${userDocId}`;
    if (protectedIds.has(userDocId)) {
      skippedOrFailed.push({
        path: userPath,
        reason: 'محظور: المعرف يخص الحساب الصحيح @user_003857 أو الجلسة الحالية.',
      });
      continue;
    }
    try {
      const snap = await getDocFromServer(doc(db, COLLECTIONS.USERS, userDocId));
      if (!snap.exists()) {
        skippedOrFailed.push({ path: userPath, reason: 'الوثيقة غير موجودة بالفعل.' });
        continue;
      }
      const dupAuthUid = (snap.data()?.authUid as string | undefined) || '';
      await deleteDoc(doc(db, COLLECTIONS.USERS, userDocId));
      if (dupAuthUid && !protectedIds.has(dupAuthUid)) {
        try {
          await deleteDoc(doc(db, COLLECTIONS.AUTH_LINKS, dupAuthUid));
        } catch {
          // ignore if no auth_link exists
        }
      }
      deletedUserDocIds.push(userDocId);
    } catch (err: any) {
      skippedOrFailed.push({
        path: userPath,
        reason: err?.message || 'تعذر حذف وثيقة users.',
      });
    }
  }

  // 4. Delete strictly isolated duplicate people docs (never touch protectedPersonIds)
  for (const personId of auditReport.cleanupPlan.safeToDeletePersonDocIds) {
    const personPath = `${COLLECTIONS.PEOPLE}/${personId}`;
    if (protectedPersonIds.has(personId)) {
      skippedOrFailed.push({
        path: personPath,
        reason: 'محظور: ملف الشخص مرتبط بالحساب الصحيح @user_003857.',
      });
      continue;
    }
    try {
      const snap = await getDocFromServer(doc(db, COLLECTIONS.PEOPLE, personId));
      if (snap.exists()) {
        await deleteDoc(doc(db, COLLECTIONS.PEOPLE, personId));
        deletedPersonDocIds.push(personId);
      }
    } catch (err: any) {
      skippedOrFailed.push({
        path: personPath,
        reason: err?.message || 'تعذر حذف ملف الشخص المعزول.',
      });
    }
  }

  // 5. Final server verification that @user_003857 remains completely intact
  const primaryProtected = auditReport.protectedAccounts[0];
  let protectedAccountVerifiedIntact = false;
  if (primaryProtected) {
    const protectedSnap = await getDocFromServer(
      doc(db, COLLECTIONS.USERS, primaryProtected.docId)
    );
    if (protectedSnap.exists()) {
      const serverData = protectedSnap.data() as User;
      protectedAccountVerifiedIntact =
        serverData.isActive === true &&
        (serverData.assignedStageIds || []).length ===
          (primaryProtected.user.assignedStageIds || []).length &&
        (serverData.assignedClassIds || []).length ===
          (primaryProtected.user.assignedClassIds || []).length;
    }
  }

  return {
    executedAt: new Date().toISOString(),
    deletedUserDocIds,
    deletedAdminDocIds,
    deletedPersonDocIds,
    updatedClassIds,
    skippedOrFailed,
    protectedAccountVerifiedIntact,
    protectedDocId: primaryProtected?.docId || '',
  };
}
