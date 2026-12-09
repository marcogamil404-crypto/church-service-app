import {
  COLLECTIONS,
  createDocumentInFirestore,
  findExistingAttendanceRecordFromServer,
  getDocumentFromServer,
  getUserProfileFromServer,
  mergeDocumentInFirestore,
  sanitizeForFirestore,
} from './churchFirestore.ts';
import { auth } from './firebase.ts';
import type { ClassRoom, Stage } from '../types/church.ts';
import type { DeviceMode } from '../utils/deviceSessionLogic.ts';
import {
  enqueueOrCoalesceOutboxItem,
  EntityReferenceCheckOptions,
  OutboxConflictResolutionStrategy,
  OutboxEntityCollection,
  OutboxItem,
  OutboxOperationMode,
  OutboxOperationType,
  prepareEntityResolutionPayload,
  processOutboxQueue,
  StudentReferenceValidationResult,
} from '../utils/offlineOutboxLogic.ts';

export async function verifyStageClassRefsOnServer(
  stageId: string,
  classId: string,
  options?: EntityReferenceCheckOptions
): Promise<StudentReferenceValidationResult> {
  const requireClassId = options?.requireClassId ?? true;
  const cleanStageId = String(stageId || '').trim();
  const cleanClassId = String(classId || '').trim();

  if (!cleanStageId || (requireClassId && !cleanClassId)) {
    return {
      valid: false,
      missingStage: !cleanStageId,
      missingClass: requireClassId && !cleanClassId,
      classStageMismatch: false,
    };
  }

  const stagePromise = getDocumentFromServer<Stage>(COLLECTIONS.STAGES, cleanStageId);
  const classPromise = cleanClassId
    ? getDocumentFromServer<ClassRoom>(COLLECTIONS.CLASSES, cleanClassId)
    : Promise.resolve(null);

  const [stageDoc, classDoc] = await Promise.all([stagePromise, classPromise]);
  const missingStage = !stageDoc;
  const missingClass = cleanClassId ? !classDoc : false;
  const classStageMismatch = Boolean(stageDoc && classDoc && classDoc.stageId !== cleanStageId);
  return {
    valid: !missingStage && !missingClass && !classStageMismatch,
    missingStage,
    missingClass,
    classStageMismatch,
  };
}

export async function verifyStudentRefsOnServer(
  stageId: string,
  classId: string
): Promise<StudentReferenceValidationResult> {
  return verifyStageClassRefsOnServer(stageId, classId, { requireClassId: true });
}

const OUTBOX_STORAGE_PREFIX = 'church_offline_outbox_v1_';

function getStorageKey(uid: string): string {
  return `${OUTBOX_STORAGE_PREFIX}${uid}`;
}

export function loadOutboxForUid(uid: string | undefined | null): OutboxItem<any>[] {
  if (!uid || typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(getStorageKey(uid));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item) => item && item.ownerUid === uid && item.docId && item.collection);
  } catch {
    return [];
  }
}

export function saveOutboxForUid(uid: string | undefined | null, items: OutboxItem<any>[]): void {
  if (!uid || typeof localStorage === 'undefined') return;
  try {
    if (items.length === 0) {
      localStorage.removeItem(getStorageKey(uid));
    } else {
      localStorage.setItem(getStorageKey(uid), JSON.stringify(items));
    }
  } catch (err) {
    console.warn('Failed to persist offline outbox:', err);
  }
}

export function clearOutboxForUid(uid: string | undefined | null): void {
  if (!uid || typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(getStorageKey(uid));
  } catch {
    // ignore storage errors
  }
}

export function exportOutboxBackupJson(items: OutboxItem<any>[], userName?: string): string {
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      exportedBy: userName || 'servant',
      totalItems: items.length,
      items,
    },
    null,
    2
  );
}

export function enqueueOfflineOutboxEdit<T extends Record<string, any>>(params: {
  uid: string;
  deviceMode: DeviceMode;
  collection: OutboxEntityCollection;
  docId: string;
  operationType: OutboxOperationType;
  operationMode?: OutboxOperationMode;
  label: string;
  payload: T;
  baseRecord?: T;
  baseTimestamp?: string;
}): OutboxItem<any>[] {
  if (params.deviceMode !== 'personal') {
    throw new Error('التخزين المحلي للتعديلات متاح فقط في وضع «جهاز شخصي».');
  }
  const existing = loadOutboxForUid(params.uid);
  const next = enqueueOrCoalesceOutboxItem(existing, {
    ownerUid: params.uid,
    collection: params.collection,
    docId: params.docId,
    operationType: params.operationType,
    operationMode: params.operationMode,
    label: params.label,
    payload: params.payload,
    baseRecord: params.baseRecord,
    baseTimestamp: params.baseTimestamp,
  });
  saveOutboxForUid(params.uid, next);
  return next;
}

export function removeOutboxItemForUid(uid: string, itemId: string): OutboxItem<any>[] {
  const existing = loadOutboxForUid(uid);
  const next = existing.filter((i) => i.id !== itemId);
  saveOutboxForUid(uid, next);
  return next;
}

export interface FlushOutboxSummary {
  syncedCount: number;
  autoMergedCount: number;
  conflictCount: number;
  failedCount: number;
  revokedAccount: boolean;
  remainingItems: OutboxItem<any>[];
  message: string;
}

export async function flushOfflineOutbox(params: {
  uid: string;
  deviceMode: DeviceMode;
  stages?: Stage[];
}): Promise<FlushOutboxSummary> {
  const { uid, deviceMode, stages } = params;
  const currentItems = loadOutboxForUid(uid);

  if (deviceMode !== 'personal') {
    return {
      syncedCount: 0,
      autoMergedCount: 0,
      conflictCount: 0,
      failedCount: 0,
      revokedAccount: false,
      remainingItems: currentItems,
      message: 'الأجهزة المشتركة لا تدعم مزامنة تعديلات محلية.',
    };
  }

  if (currentItems.length === 0) {
    return {
      syncedCount: 0,
      autoMergedCount: 0,
      conflictCount: 0,
      failedCount: 0,
      revokedAccount: false,
      remainingItems: [],
      message: 'لا توجد تعديلات معلقة للمزامنة.',
    };
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {
      syncedCount: 0,
      autoMergedCount: 0,
      conflictCount: currentItems.filter((i) => i.status === 'conflict').length,
      failedCount: 0,
      revokedAccount: false,
      remainingItems: currentItems,
      message: 'الجهاز غير متصل بالإنترنت حاليًا.',
    };
  }

  // Re-verify active status from server before pushing queued mutations
  const profileLookup = await getUserProfileFromServer(uid);
  if (profileLookup.status === 'offline_unavailable') {
    return {
      syncedCount: 0,
      autoMergedCount: 0,
      conflictCount: currentItems.filter((i) => i.status === 'conflict').length,
      failedCount: 0,
      revokedAccount: false,
      remainingItems: currentItems,
      message: 'تعذر التحقق من اتصال السيرفر الآن.',
    };
  }
  const authUidNow = auth.currentUser?.uid;
  if (
    profileLookup.status === 'not_found' ||
    !profileLookup.profile.isActive ||
    (authUidNow &&
      profileLookup.profile.id !== authUidNow &&
      profileLookup.profile.authUid !== authUidNow)
  ) {
    return {
      syncedCount: 0,
      autoMergedCount: 0,
      conflictCount: 0,
      failedCount: currentItems.length,
      revokedAccount: true,
      remainingItems: currentItems,
      message: 'تم إيقاف الحساب أو إلغاء ربطه أو سحب صلاحياته على السيرفر.',
    };
  }

  const userProfile = profileLookup.profile;

  const result = await processOutboxQueue({
    items: currentItems,
    checkServerDocOnCreate: async (item) => {
      // Deterministic attendance_records IDs use a rule-scoped query (never getDoc on missing doc!)
      // so concurrent offline/online sheets by two servants are still detected safely without permission-denied.
      if (item.collection === 'attendance_records') {
        return findExistingAttendanceRecordFromServer({
          docId: item.docId,
          stageId: String(item.payload?.stageId || ''),
          classId: String(item.payload?.classId || ''),
          userProfile,
        });
      }
      // Unique IDs (vis_*, std_*, fam_*, per_*, etc.) create directly without reading a missing doc first.
      return null;
    },
    getServerDocOnUpdate: (collectionName, docId) =>
      getDocumentFromServer<Record<string, any>>(collectionName, docId),
    verifyEntityReferences: verifyStageClassRefsOnServer,
    verifyStudentReferences: verifyStudentRefsOnServer,
    stages,
    createDoc: (collectionName, docId, payload) =>
      createDocumentInFirestore(collectionName, docId, payload),
    mergeDoc: (collectionName, docId, payload) =>
      mergeDocumentInFirestore(collectionName, docId, payload),
    sanitizePayload: sanitizeForFirestore,
    onQueueProgress: (remaining) => {
      saveOutboxForUid(uid, remaining);
    },
    isOnlineNow: () => typeof navigator === 'undefined' || navigator.onLine,
  });

  saveOutboxForUid(uid, result.remainingItems);

  let message = '';
  if (result.syncedCount > 0) {
    message += `تمت مزامنة ${result.syncedCount} تعديل بنجاح${result.autoMergedCount > 0 ? ` (منها ${result.autoMergedCount} بدمج تلقائي)` : ''}. `;
  }
  if (result.conflictCount > 0) {
    message += `يوجد ${result.conflictCount} تعديل يحتاج مراجعة وحل التضارب يدويًا.`;
  } else if (result.stoppedDueToOffline) {
    message += 'انقطع الاتصال أثناء المزامنة؛ تم حفظ التعديلات المتبقية لإعادة المحاولة فور عودة الإنترنت.';
  } else if (result.failedCount > 0) {
    message += `تعذرت مزامنة ${result.failedCount} تعديل وسيتكرر المحاولة لاحقًا.`;
  }

  return {
    syncedCount: result.syncedCount,
    autoMergedCount: result.autoMergedCount,
    conflictCount: result.conflictCount,
    failedCount: result.failedCount,
    revokedAccount: false,
    remainingItems: result.remainingItems,
    message: message.trim() || 'تم تحديث حالة المزامنة.',
  };
}

export async function resolveOutboxConflictItem(params: {
  uid: string;
  itemId: string;
  strategy: OutboxConflictResolutionStrategy;
  overrideRefs?: { stageId: string; classId: string };
  stages?: Stage[];
}): Promise<{ resolved: boolean; remainingItems: OutboxItem<any>[]; error?: string }> {
  const items = loadOutboxForUid(params.uid);
  const target = items.find((i) => i.id === params.itemId);
  if (!target) {
    return { resolved: false, remainingItems: items, error: 'العنصر غير موجود في قائمة المزامنة.' };
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { resolved: false, remainingItems: items, error: 'يجب الاتصال بالإنترنت لحفظ قرار حل التضارب.' };
  }

  try {
    let serverDoc: Record<string, any> | null = target.serverSnapshot || null;
    try {
      const freshServerDoc = await getDocumentFromServer<Record<string, any>>(target.collection, target.docId);
      if (freshServerDoc) {
        serverDoc = freshServerDoc;
      }
    } catch (readErr) {
      if (!serverDoc) {
        throw readErr;
      }
    }

    const prep = await prepareEntityResolutionPayload({
      item: target,
      serverDoc,
      strategy: params.strategy,
      overrideRefs: params.overrideRefs,
      verifyReferences: verifyStageClassRefsOnServer,
      stages: params.stages,
    });

    if (!prep.allowed) {
      const updated = items.map((i) =>
        i.id === params.itemId
          ? {
              ...i,
              status: 'conflict' as const,
              referenceConflict: prep.referenceConflict || i.referenceConflict,
              lastError: prep.error,
              updatedAt: new Date().toISOString(),
            }
          : i
      );
      saveOutboxForUid(params.uid, updated);
      return { resolved: false, remainingItems: updated, error: prep.error };
    }

    if (params.strategy === 'accept_server') {
      const next = removeOutboxItemForUid(params.uid, params.itemId);
      return { resolved: true, remainingItems: next };
    }

    if (serverDoc === null) {
      await createDocumentInFirestore(target.collection, prep.targetDocId, prep.payload);
    } else {
      await mergeDocumentInFirestore(target.collection, prep.targetDocId, prep.payload);
    }

    const next = removeOutboxItemForUid(params.uid, params.itemId);
    return { resolved: true, remainingItems: next };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const updated = items.map((i) =>
      i.id === params.itemId
        ? { ...i, status: 'failed' as const, lastError: msg, updatedAt: new Date().toISOString() }
        : i
    );
    saveOutboxForUid(params.uid, updated);
    return { resolved: false, remainingItems: updated, error: msg };
  }
}

export { COLLECTIONS };
