/**
 * Pure Offline Outbox, Conflict Detection/Resolution, and Sensitive Operation Guards.
 * Zero Firebase SDK or DOM dependencies for deterministic unit testing.
 */

import {
  AttendanceEntry,
  AttendanceRecord,
  ClassRoom,
  Family,
  FamilyMember,
  Person,
  Stage,
  Student,
  User,
} from '../types/church.ts';
import type { DeviceMode } from './deviceSessionLogic.ts';
import { buildAttendanceRecordId, canUserManage } from './churchLogic.ts';
import { evaluateStudentDataIssues } from './dataValidationLogic.ts';

export type OutboxEntityCollection =
  | 'attendance_records'
  | 'visitation_notes'
  | 'students'
  | 'families'
  | 'people'
  | 'ministries'
  | 'church_events'
  | 'church_assets'
  | 'church_documents'
  | 'church_tasks';

export type OutboxOperationType =
  | 'attendance_save'
  | 'visitation_add'
  | 'student_save'
  | 'student_toggle'
  | 'student_transfer'
  | 'family_save'
  | 'family_member_add'
  | 'family_member_update'
  | 'family_member_remove'
  | 'person_save'
  | 'ministry_save'
  | 'event_save'
  | 'asset_save'
  | 'document_save'
  | 'task_save';

export type OutboxItemStatus = 'pending' | 'syncing' | 'conflict' | 'failed';
export type OutboxOperationMode = 'create' | 'update';

export interface FieldConflictDetail {
  field: string;
  label: string;
  localValue: unknown;
  serverValue: unknown;
}

export interface ReferenceConflictDetail {
  stageId: string;
  classId: string;
  missingStage: boolean;
  missingClass: boolean;
  classStageMismatch: boolean;
  reason: string;
}

export interface StudentReferenceValidationResult {
  valid: boolean;
  missingStage: boolean;
  missingClass: boolean;
  classStageMismatch: boolean;
  reason?: string;
}

export interface EntityReferenceCheckOptions {
  requireClassId?: boolean;
}

export type VerifyStageClassReferencesFn = (
  stageId: string,
  classId: string,
  options?: EntityReferenceCheckOptions
) => Promise<StudentReferenceValidationResult>;

export interface OutboxItem<T = Record<string, any>> {
  id: string;
  ownerUid: string;
  collection: OutboxEntityCollection;
  docId: string;
  operationType: OutboxOperationType;
  operationMode?: OutboxOperationMode;
  label: string;
  payload: T;
  baseRecord?: T;
  baseTimestamp?: string;
  queuedAt: string;
  updatedAt: string;
  retryCount: number;
  status: OutboxItemStatus;
  lastError?: string;
  serverSnapshot?: T;
  conflicts?: FieldConflictDetail[];
  referenceConflict?: ReferenceConflictDetail;
}

export type OutboxConflictResolutionStrategy =
  | 'keep_local'
  | 'accept_server'
  | 'merge_prefer_local';

export type SensitiveOfflineOperation =
  | 'excel_import'
  | 'clear_all_families_people'
  | 'edu_stage_single'
  | 'edu_stage_bulk'
  | 'auto_stage_assign'
  | 'backup_restore'
  | 'user_manage'
  | 'stage_manage'
  | 'class_manage'
  | 'delete_record'
  | 'sync_legacy_entities';

const ADMIN_ONLY_OPERATIONS = new Set<SensitiveOfflineOperation>([
  'excel_import',
  'clear_all_families_people',
  'edu_stage_single',
  'edu_stage_bulk',
  'auto_stage_assign',
  'backup_restore',
  'user_manage',
  'stage_manage',
  'class_manage',
  'delete_record',
  'sync_legacy_entities',
]);

const OPERATION_ARABIC_NAMES: Record<SensitiveOfflineOperation, string> = {
  excel_import: 'استيراد ملفات الإكسل الجماعي للأسر',
  clear_all_families_people: 'مسح وتصفير بيانات الأسر والأفراد',
  edu_stage_single: 'تعديل المرحلة التعليمية لفرد',
  edu_stage_bulk: 'التحديث الجماعي للمراحل التعليمية',
  auto_stage_assign: 'التوزيع التلقائي على الفصول والمراحل',
  backup_restore: 'استرجاع نسخة احتياطية كاملة',
  user_manage: 'إدارة حسابات الخدام والصلاحيات',
  stage_manage: 'إدارة وتعديل المراحل',
  class_manage: 'إدارة وتعديل الفصول',
  delete_record: 'حذف السجلات من قاعدة البيانات',
  sync_legacy_entities: 'مزامنة وتوفيق السجلات المركزية القديمة',
};

/**
 * Blocks sensitive administrative and bulk operations whenever the user is offline or not an Admin.
 */
export function guardSensitiveOfflineOperation(
  operation: SensitiveOfflineOperation,
  user: User | null,
  isOnline: boolean
): { allowed: boolean; reason?: string } {
  if (!user || !user.isActive) {
    return {
      allowed: false,
      reason: 'يجب تسجيل الدخول بحساب معتمد ونشط لتنفيذ هذا الإجراء.',
    };
  }

  if (ADMIN_ONLY_OPERATIONS.has(operation) && user.role !== 'admin') {
    return {
      allowed: false,
      reason: `غير مصرح لغير المشرف العام (Admin) بتنفيذ: ${OPERATION_ARABIC_NAMES[operation]}.`,
    };
  }

  if (!isOnline) {
    return {
      allowed: false,
      reason: `عملية «${OPERATION_ARABIC_NAMES[operation]}» غير مسموحة بدون اتصال بالإنترنت لمنع تلف البيانات أو تضاربها. يرجى الاتصال بالإنترنت أولًا.`,
    };
  }

  return { allowed: true };
}

/**
 * Checks whether an offline edit can be safely queued locally.
 * Shared devices use memoryLocalCache() ONLY and never queue offline edits locally.
 */
export function canWriteInDeviceMode(
  deviceMode: DeviceMode,
  isOnline: boolean,
  user: User | null
): { allowed: boolean; reason?: string } {
  if (!user || !user.isActive) {
    return {
      allowed: false,
      reason: 'يجب تسجيل الدخول بحساب خادم معتمد ونشط لإجراء التعديلات.',
    };
  }

  if (!isOnline && deviceMode === 'shared') {
    return {
      allowed: false,
      reason:
        'هذا الجهاز مضبوط على وضع «جهاز مشترك» (ذاكرة مؤقتة فقط)، ولا يُسمح بحفظ تعديلات محلية أثناء انقطاع الإنترنت حفاظًا على الخصوصية وعدم ضياع البيانات.',
    };
  }

  return { allowed: true };
}

/**
 * Resolves effective operationMode with safe backwards compatibility for legacy queued items
 * that do not have `operationMode` stored explicitly.
 */
export function resolveEffectiveOperationMode(item: Pick<OutboxItem<any>, 'operationMode' | 'baseRecord'>): OutboxOperationMode {
  if (item.operationMode === 'create' || item.operationMode === 'update') {
    return item.operationMode;
  }
  return item.baseRecord !== undefined ? 'update' : 'create';
}

/**
 * Enqueues a new operation or coalesces with an existing queued operation targeting the same document.
 * - Preserves `operationMode: 'create'` + `baseRecord: undefined` across multiple offline edits to a brand-new record.
 * - Preserves the original `baseRecord` / `baseTimestamp` for updates so conflict detection compares against the starting server state.
 */
export function enqueueOrCoalesceOutboxItem<T extends Record<string, any>>(
  queue: OutboxItem<T>[],
  incoming: Omit<OutboxItem<T>, 'id' | 'retryCount' | 'status' | 'queuedAt' | 'updatedAt'> & {
    id?: string;
    nowIso?: string;
  }
): OutboxItem<T>[] {
  const nowIso = incoming.nowIso || new Date().toISOString();
  const incomingMode = resolveEffectiveOperationMode(incoming);
  const existingIdx = queue.findIndex(
    (item) =>
      item.ownerUid === incoming.ownerUid &&
      item.collection === incoming.collection &&
      item.docId === incoming.docId
  );

  if (existingIdx >= 0) {
    const prev = queue[existingIdx];
    const prevMode = resolveEffectiveOperationMode(prev);
    const mergedMode: OutboxOperationMode = prevMode === 'create' ? 'create' : incomingMode;

    const updated: OutboxItem<T> = {
      ...prev,
      operationType: incoming.operationType,
      operationMode: mergedMode,
      label: incoming.label,
      payload: incoming.payload,
      baseRecord:
        mergedMode === 'create'
          ? undefined
          : prev.baseRecord !== undefined
            ? prev.baseRecord
            : incoming.baseRecord,
      baseTimestamp:
        mergedMode === 'create'
          ? undefined
          : prev.baseTimestamp !== undefined
            ? prev.baseTimestamp
            : incoming.baseTimestamp,
      updatedAt: nowIso,
      status: 'pending',
      lastError: undefined,
      conflicts: undefined,
      referenceConflict: undefined,
      serverSnapshot: undefined,
    };
    const next = [...queue];
    next[existingIdx] = updated;
    return next;
  }

  const newItem: OutboxItem<T> = {
    id:
      incoming.id ||
      `obx_${incoming.collection}_${incoming.docId}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    ownerUid: incoming.ownerUid,
    collection: incoming.collection,
    docId: incoming.docId,
    operationType: incoming.operationType,
    operationMode: incomingMode,
    label: incoming.label,
    payload: incoming.payload,
    baseRecord: incomingMode === 'create' ? undefined : incoming.baseRecord,
    baseTimestamp: incomingMode === 'create' ? undefined : incoming.baseTimestamp,
    queuedAt: nowIso,
    updatedAt: nowIso,
    retryCount: 0,
    status: 'pending',
  };

  return [...queue, newItem];
}

export function evaluateLogoutWithOutbox(items: OutboxItem<any>[]): {
  hasUnsynced: boolean;
  pendingCount: number;
  conflictedCount: number;
  failedCount: number;
  totalUnsyncedCount: number;
} {
  const pendingCount = items.filter((i) => i.status === 'pending' || i.status === 'syncing').length;
  const conflictedCount = items.filter((i) => i.status === 'conflict').length;
  const failedCount = items.filter((i) => i.status === 'failed').length;
  const totalUnsyncedCount = items.length;
  return {
    hasUnsynced: totalUnsyncedCount > 0,
    pendingCount,
    conflictedCount,
    failedCount,
    totalUnsyncedCount,
  };
}

function stableEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === undefined && b === undefined) return true;
  if (a === null && b === null) return true;
  if (typeof a !== typeof b) return false;
  if (typeof a === 'object' && a !== null && b !== null) {
    return JSON.stringify(a) === JSON.stringify(b);
  }
  return false;
}

function getEntityTimestamp(doc: Record<string, any> | undefined): string | undefined {
  if (!doc) return undefined;
  return doc.lastModifiedAt || doc.updatedAt || doc.recordedAt || doc.createdAt || undefined;
}

export interface ConflictDetectionResult<T = Record<string, any>> {
  outcome: 'clean' | 'auto_merged' | 'conflict';
  mergedPayload: T;
  conflicts: FieldConflictDetail[];
  reason?: string;
}

/**
 * Detects and resolves conflicts for AttendanceRecord sheets:
 * - If no server doc exists or timestamp matches base -> 'clean'
 * - If server changed disjoint students from local vs base -> 'auto_merged'
 * - If the same student status/notes changed differently on server and local -> 'conflict'
 */
export function detectAttendanceConflict(
  item: OutboxItem<AttendanceRecord>,
  serverDoc: AttendanceRecord | null
): ConflictDetectionResult<AttendanceRecord> {
  const local = item.payload;
  if (!serverDoc) {
    return { outcome: 'clean', mergedPayload: local, conflicts: [] };
  }

  const serverTs = getEntityTimestamp(serverDoc);
  const baseTs = item.baseTimestamp || getEntityTimestamp(item.baseRecord);

  if (baseTs && serverTs && serverTs === baseTs) {
    return { outcome: 'clean', mergedPayload: local, conflicts: [] };
  }

  // Build maps of entries by studentId
  const baseMap = new Map<string, AttendanceEntry>();
  for (const e of item.baseRecord?.entries || []) {
    baseMap.set(e.studentId, e);
  }
  const serverMap = new Map<string, AttendanceEntry>();
  for (const e of serverDoc.entries || []) {
    serverMap.set(e.studentId, e);
  }
  const localMap = new Map<string, AttendanceEntry>();
  for (const e of local.entries || []) {
    localMap.set(e.studentId, e);
  }

  // Without a base snapshot, compare local vs server directly for entry mismatches
  const allStudentIds = new Set<string>([
    ...Array.from(serverMap.keys()),
    ...Array.from(localMap.keys()),
  ]);

  const conflicts: FieldConflictDetail[] = [];
  const mergedEntries: AttendanceEntry[] = [];
  let tookFromServer = false;
  let tookFromLocal = false;

  for (const sid of allStudentIds) {
    const baseE = baseMap.get(sid);
    const serverE = serverMap.get(sid);
    const localE = localMap.get(sid);

    if (stableEqual(serverE, localE)) {
      if (localE) mergedEntries.push(localE);
      continue;
    }

    if (item.baseRecord) {
      const localChanged = !stableEqual(localE, baseE);
      const serverChanged = !stableEqual(serverE, baseE);

      if (localChanged && !serverChanged) {
        if (localE) mergedEntries.push(localE);
        tookFromLocal = true;
      } else if (!localChanged && serverChanged) {
        if (serverE) mergedEntries.push(serverE);
        tookFromServer = true;
      } else {
        // Both modified the exact same student differently -> explicit conflict
        conflicts.push({
          field: `entries.${sid}`,
          label: `حالة الحضور للمخدوم (${sid})`,
          localValue: localE ? `${localE.status}${localE.notes ? ` - ${localE.notes}` : ''}` : 'غير موجود',
          serverValue: serverE ? `${serverE.status}${serverE.notes ? ` - ${serverE.notes}` : ''}` : 'غير موجود',
        });
        if (localE) mergedEntries.push(localE);
      }
    } else {
      // No base record and server differs
      conflicts.push({
        field: `entries.${sid}`,
        label: `حالة الحضور للمخدوم (${sid})`,
        localValue: localE ? localE.status : 'غير موجود',
        serverValue: serverE ? serverE.status : 'غير موجود',
      });
      if (localE) mergedEntries.push(localE);
    }
  }

  // Check sheet-level notes
  let mergedNotes = local.notes;
  if (local.notes !== serverDoc.notes) {
    if (item.baseRecord) {
      const localNotesChanged = local.notes !== item.baseRecord.notes;
      const serverNotesChanged = serverDoc.notes !== item.baseRecord.notes;
      if (!localNotesChanged && serverNotesChanged) {
        mergedNotes = serverDoc.notes;
        tookFromServer = true;
      } else if (localNotesChanged && serverNotesChanged) {
        conflicts.push({
          field: 'notes',
          label: 'ملاحظات الكشف',
          localValue: local.notes || 'فارغ',
          serverValue: serverDoc.notes || 'فارغ',
        });
      }
    } else if (serverDoc.notes && serverDoc.notes !== local.notes) {
      conflicts.push({
        field: 'notes',
        label: 'ملاحظات الكشف',
        localValue: local.notes || 'فارغ',
        serverValue: serverDoc.notes || 'فارغ',
      });
    }
  }

  // Historical attendance sheets NEVER alter their canonical date, stageId, or classId on merge
  const mergedRecord: AttendanceRecord = {
    ...serverDoc,
    ...local,
    date: serverDoc.date,
    stageId: serverDoc.stageId,
    classId: serverDoc.classId,
    notes: mergedNotes,
    entries: mergedEntries,
  };

  if (conflicts.length > 0) {
    return {
      outcome: 'conflict',
      mergedPayload: mergedRecord,
      conflicts,
      reason: 'يوجد تعديل متزامن على نفس كشف الحضور من خادم آخر.',
    };
  }

  if (tookFromServer && tookFromLocal) {
    return {
      outcome: 'auto_merged',
      mergedPayload: mergedRecord,
      conflicts: [],
      reason: 'تم دمج تعديلات الخادمين تلقائيًا على الطلاب المختلفين دون فقد بيانات.',
    };
  }

  return {
    outcome: tookFromServer ? 'auto_merged' : 'clean',
    mergedPayload: mergedRecord,
    conflicts: [],
  };
}

const SCALAR_CONFLICT_LABELS: Record<string, string> = {
  familyName: 'اسم العائلة',
  headOfHousehold: 'رب الأسرة',
  phone: 'رقم الهاتف',
  secondaryPhone: 'الهاتف الثانوي',
  address: 'العنوان',
  area: 'المنطقة',
  confessionFather: 'أب الاعتراف',
  notes: 'الملاحظات',
  fullName: 'الاسم الكامل',
  parentPhone: 'هاتف ولي الأمر',
  parentName: 'اسم ولي الأمر',
  stageId: 'المرحلة',
  classId: 'الفصل',
  isActive: 'حالة النشاط',
  birthDate: 'تاريخ الميلاد',
  dateOfBirth: 'تاريخ الميلاد',
  occupation: 'المرحلة الدراسية / المهنة',
  nationalId: 'الرقم القومي',
  serviceGroups: 'مجموعات الخدمة',
  dataIssues: 'ملاحظات صحة البيانات',
};

const IGNORED_DIFF_KEYS = new Set(['updatedAt', 'updatedBy', 'lastModifiedAt', 'lastModifiedBy', 'lastModifiedById']);

/**
 * Generic three-way merge & conflict detection for Family, Person, Student, etc.
 */
export function detectGenericEntityConflict<T extends Record<string, any>>(
  item: OutboxItem<T>,
  serverDoc: T | null,
  options?: { stages?: Stage[] }
): ConflictDetectionResult<T> {
  const local = item.payload;
  if (!serverDoc) {
    return { outcome: 'clean', mergedPayload: local, conflicts: [] };
  }

  if (item.collection === 'attendance_records') {
    return detectAttendanceConflict(
      item as unknown as OutboxItem<AttendanceRecord>,
      serverDoc as unknown as AttendanceRecord
    ) as unknown as ConflictDetectionResult<T>;
  }

  const serverTs = getEntityTimestamp(serverDoc);
  const baseTs = item.baseTimestamp || getEntityTimestamp(item.baseRecord);
  if (baseTs && serverTs && serverTs === baseTs) {
    return { outcome: 'clean', mergedPayload: local, conflicts: [] };
  }

  const base = item.baseRecord || ({} as Record<string, any>);
  const allKeys = new Set<string>([...Object.keys(serverDoc), ...Object.keys(local)]);
  const merged: Record<string, any> = { ...serverDoc };
  const conflicts: FieldConflictDetail[] = [];
  let tookFromServer = false;
  let tookFromLocal = false;

  for (const key of allKeys) {
    if (item.collection === 'students' && key === 'dataIssues') {
      continue;
    }
    if (IGNORED_DIFF_KEYS.has(key)) {
      if (local[key] !== undefined) merged[key] = local[key];
      continue;
    }

    const sVal = serverDoc[key];
    const lVal = local[key];
    const bVal = base[key];

    if (stableEqual(sVal, lVal)) {
      merged[key] = lVal;
      continue;
    }

    // Special three-way merge for Family.members by member ID
    if (item.collection === 'families' && key === 'members' && Array.isArray(sVal) && Array.isArray(lVal)) {
      const baseMembers = Array.isArray(bVal) ? (bVal as FamilyMember[]) : [];
      const baseMemMap = new Map(baseMembers.map((m) => [m.id, m]));
      const serverMemMap = new Map((sVal as FamilyMember[]).map((m) => [m.id, m]));
      const localMemMap = new Map((lVal as FamilyMember[]).map((m) => [m.id, m]));
      const allMemIds = new Set([...serverMemMap.keys(), ...localMemMap.keys()]);
      const mergedMembers: FamilyMember[] = [];

      for (const mId of allMemIds) {
        const bm = baseMemMap.get(mId);
        const sm = serverMemMap.get(mId);
        const lm = localMemMap.get(mId);
        if (stableEqual(sm, lm)) {
          if (lm) mergedMembers.push(lm);
          continue;
        }
        if (item.baseRecord) {
          const lChanged = !stableEqual(lm, bm);
          const sChanged = !stableEqual(sm, bm);
          if (lChanged && !sChanged) {
            if (lm) mergedMembers.push(lm);
            tookFromLocal = true;
          } else if (!lChanged && sChanged) {
            if (sm) mergedMembers.push(sm);
            tookFromServer = true;
          } else {
            conflicts.push({
              field: `members.${mId}`,
              label: `بيانات فرد الأسرة (${lm?.name || sm?.name || mId})`,
              localValue: lm ? `${lm.name} (${lm.phone || '-'})` : 'محذوف',
              serverValue: sm ? `${sm.name} (${sm.phone || '-'})` : 'محذوف',
            });
            if (lm) mergedMembers.push(lm);
          }
        } else {
          conflicts.push({
            field: `members.${mId}`,
            label: `بيانات فرد الأسرة (${lm?.name || sm?.name || mId})`,
            localValue: lm ? lm.name : 'محذوف',
            serverValue: sm ? sm.name : 'محذوف',
          });
          if (lm) mergedMembers.push(lm);
        }
      }
      merged[key] = mergedMembers;
      continue;
    }

    if (item.baseRecord) {
      const localChanged = !stableEqual(lVal, bVal);
      const serverChanged = !stableEqual(sVal, bVal);

      if (localChanged && !serverChanged) {
        merged[key] = lVal;
        tookFromLocal = true;
      } else if (!localChanged && serverChanged) {
        merged[key] = sVal;
        tookFromServer = true;
      } else {
        conflicts.push({
          field: key,
          label: SCALAR_CONFLICT_LABELS[key] || key,
          localValue: lVal ?? 'فارغ',
          serverValue: sVal ?? 'فارغ',
        });
        merged[key] = lVal;
      }
    } else {
      conflicts.push({
        field: key,
        label: SCALAR_CONFLICT_LABELS[key] || key,
        localValue: lVal ?? 'فارغ',
        serverValue: sVal ?? 'فارغ',
      });
      merged[key] = lVal;
    }
  }

  if (item.collection === 'students') {
    merged.dataIssues = evaluateStudentDataIssues(merged as unknown as Student, options?.stages);
  }

  if (conflicts.length > 0) {
    return {
      outcome: 'conflict',
      mergedPayload: merged as T,
      conflicts,
      reason: 'تم تعديل نفس الحقول على السيرفر أثناء العمل بدون إنترنت.',
    };
  }

  return {
    outcome: tookFromServer && tookFromLocal ? 'auto_merged' : tookFromServer ? 'auto_merged' : 'clean',
    mergedPayload: merged as T,
    conflicts: [],
    reason: tookFromServer ? 'تم دمج التعديلات غير المتعارضة تلقائيًا.' : undefined,
  };
}

/**
 * Applies a manual conflict resolution choice chosen by the user in UI.
 */
export function applyManualConflictResolution<T extends Record<string, any>>(
  item: OutboxItem<T>,
  serverDoc: T | null | undefined,
  strategy: OutboxConflictResolutionStrategy,
  overrideRefs?: { stageId: string; classId: string },
  options?: { stages?: Stage[] }
): T {
  if (strategy === 'accept_server' && serverDoc) {
    return serverDoc;
  }

  let resolved: T;
  if (strategy === 'keep_local' || !serverDoc) {
    resolved = item.payload;
  } else if (item.collection === 'attendance_records') {
    const det = detectAttendanceConflict(
      item as unknown as OutboxItem<AttendanceRecord>,
      serverDoc as unknown as AttendanceRecord
    );
    resolved = det.mergedPayload as unknown as T;
  } else {
    const det = detectGenericEntityConflict(item, serverDoc, options);
    resolved = det.mergedPayload;
  }

  // Historical existing attendance sheets NEVER alter their canonical date, stageId, or classId on merge;
  // brand-new offline creates without serverDoc/baseRecord may remap into a permitted active class if their target was deleted.
  if (item.collection === 'attendance_records') {
    const anchor = (serverDoc || item.baseRecord) as Partial<AttendanceRecord> | undefined;
    if (anchor) {
      return {
        ...resolved,
        ...(anchor.date ? { date: anchor.date } : {}),
        ...(anchor.stageId ? { stageId: anchor.stageId } : {}),
        ...(anchor.classId ? { classId: anchor.classId } : {}),
      };
    }
    if (overrideRefs?.stageId && overrideRefs?.classId) {
      return {
        ...resolved,
        stageId: overrideRefs.stageId,
        classId: overrideRefs.classId,
        id: buildAttendanceRecordId(
          overrideRefs.classId,
          String(resolved.date || ''),
          String(resolved.meetingType || 'sunday_school')
        ),
      };
    }
    return resolved;
  }

  if (
    (item.collection === 'students' || item.collection === 'visitation_notes') &&
    overrideRefs?.stageId &&
    (item.collection === 'visitation_notes' || overrideRefs?.classId)
  ) {
    const withOverrides = {
      ...resolved,
      stageId: overrideRefs.stageId,
      ...(overrideRefs.classId ? { classId: overrideRefs.classId } : {}),
    };
    if (item.collection === 'students') {
      return {
        ...withOverrides,
        dataIssues: evaluateStudentDataIssues(withOverrides as unknown as Student, options?.stages),
      };
    }
    return withOverrides;
  }

  if (item.collection === 'students') {
    return {
      ...resolved,
      dataIssues: evaluateStudentDataIssues(resolved as unknown as Student, options?.stages),
    };
  }

  return resolved;
}

const REFERENCE_VALIDATED_COLLECTIONS = new Set<OutboxEntityCollection>([
  'students',
  'attendance_records',
  'visitation_notes',
]);

function getEntityArabicLabel(collection: OutboxEntityCollection): string {
  switch (collection) {
    case 'attendance_records':
      return 'كشف الحضور';
    case 'visitation_notes':
      return 'ملاحظة الافتقاد';
    default:
      return 'المخدوم';
  }
}

export async function validateEntityPayloadReferences(
  collection: OutboxEntityCollection,
  payload: Record<string, any> | undefined,
  verifyReferences?: VerifyStageClassReferencesFn
): Promise<{ valid: true } | { valid: false; detail: ReferenceConflictDetail }> {
  if (!REFERENCE_VALIDATED_COLLECTIONS.has(collection)) {
    return { valid: true };
  }

  const stageId = String(payload?.stageId || '').trim();
  const classId = String(payload?.classId || '').trim();
  const entityLabel = getEntityArabicLabel(collection);
  const isVisitation = collection === 'visitation_notes';

  // Visitation notes created without classId/stageId legacy metadata are skipped ONLY when neither is present.
  // Any visitation note carrying stageId or classId MUST reference active server entities.
  if (isVisitation && !stageId && !classId) {
    return { valid: true };
  }

  if (!isVisitation && (!stageId || !classId)) {
    return {
      valid: false,
      detail: {
        stageId,
        classId,
        missingStage: !stageId,
        missingClass: !classId,
        classStageMismatch: false,
        reason: `بيانات ${entityLabel} تفتقد معرّف المرحلة أو الفصل؛ يرجى اختيار مرحلة وفصل نشطين قبل المزامنة.`,
      },
    };
  }

  if (isVisitation && classId && !stageId) {
    return {
      valid: false,
      detail: {
        stageId,
        classId,
        missingStage: true,
        missingClass: false,
        classStageMismatch: false,
        reason: `بيانات ${entityLabel} تشير إلى فصل دون مرحلة؛ يرجى اختيار مرحلة وفصل نشطين قبل المزامنة.`,
      },
    };
  }

  if (!verifyReferences) {
    return { valid: true };
  }

  const check = await verifyReferences(stageId, classId, {
    requireClassId: !isVisitation || Boolean(classId),
  });
  if (check.valid) {
    return { valid: true };
  }

  let defaultReason = `المرحلة أو الفصل المرتبط بـ${entityLabel} لم يعد موجودًا على السيرفر؛ يرجى اختيار مرحلة وفصل بديلين لحفظ تعديلاتك.`;
  if (check.missingStage && check.missingClass) {
    defaultReason = `المرحلة والفصل المرتبطان بـ${entityLabel} تم حذفهما من السيرفر؛ اختر مرحلة وفصلًا نشطين لإتمام المزامنة دون فقد تعديلاتك.`;
  } else if (check.missingStage) {
    defaultReason = `المرحلة المرتبطة بـ${entityLabel} لم تعد موجودة على السيرفر؛ يرجى اختيار مرحلة وفصل نشطين.`;
  } else if (check.missingClass) {
    defaultReason = `الفصل المرتبط بـ${entityLabel} تم حذفه من السيرفر؛ يرجى اختيار فصل بديل نشط لاستكمال المزامنة.`;
  } else if (check.classStageMismatch) {
    defaultReason = `الفصل المحدد لم يعد تابعًا لهذه المرحلة على السيرفر؛ يرجى إعادة اختيار المرحلة والفصل المطابقين.`;
  }

  return {
    valid: false,
    detail: {
      stageId,
      classId,
      missingStage: check.missingStage,
      missingClass: check.missingClass,
      classStageMismatch: check.classStageMismatch,
      reason: check.reason || defaultReason,
    },
  };
}

export async function validateStudentPayloadReferences(
  payload: Record<string, any> | undefined,
  verifyStudentReferences?: VerifyStageClassReferencesFn
): Promise<{ valid: true } | { valid: false; detail: ReferenceConflictDetail }> {
  return validateEntityPayloadReferences('students', payload, verifyStudentReferences);
}

/**
 * Filters replacement stages and classes in the Outbox conflict picker strictly to what the current user
 * is authorized to manage (Admin sees all active stages/classes; non-admin servants see ONLY permitted stages/classes).
 */
export function filterPermittedOutboxOverrideOptions(params: {
  user: User | null;
  stages: Stage[];
  classes: ClassRoom[];
}): {
  permittedStages: Stage[];
  permittedClasses: ClassRoom[];
  getClassesForStage: (stageId: string) => ClassRoom[];
} {
  const { user, stages, classes } = params;
  const activeStages = stages.filter((s) => s.isActive !== false);
  const activeStageIds = new Set(activeStages.map((s) => s.id));

  if (!user || !user.isActive) {
    return {
      permittedStages: [],
      permittedClasses: [],
      getClassesForStage: () => [],
    };
  }

  const permittedClasses =
    user.role === 'admin'
      ? classes.filter((c) => activeStageIds.has(c.stageId))
      : classes.filter((c) => activeStageIds.has(c.stageId) && canUserManage(user, c.stageId, c.id));

  const permittedStages =
    user.role === 'admin'
      ? activeStages
      : activeStages.filter((s) => permittedClasses.some((c) => c.stageId === s.id));

  return {
    permittedStages,
    permittedClasses,
    getClassesForStage: (stageId: string) =>
      permittedClasses.filter((c) => c.stageId === stageId),
  };
}

export async function prepareEntityResolutionPayload<T extends Record<string, any>>(params: {
  item: OutboxItem<T>;
  serverDoc: T | null | undefined;
  strategy: OutboxConflictResolutionStrategy;
  overrideRefs?: { stageId: string; classId: string };
  verifyReferences?: VerifyStageClassReferencesFn;
  verifyStudentReferences?: VerifyStageClassReferencesFn;
  stages?: Stage[];
}): Promise<
  | { allowed: true; payload: T; targetDocId: string }
  | { allowed: false; referenceConflict?: ReferenceConflictDetail; error: string }
> {
  const {
    item,
    serverDoc,
    strategy,
    overrideRefs,
    verifyReferences,
    verifyStudentReferences,
    stages,
  } = params;
  const refVerifier = verifyReferences || verifyStudentReferences;

  if (strategy === 'accept_server') {
    if (!serverDoc) {
      return {
        allowed: false,
        error: 'لا توجد نسخة محفوظة على السيرفر لهذا العنصر لقبولها.',
      };
    }
    return { allowed: true, payload: serverDoc, targetDocId: item.docId };
  }

  const resolvedPayload = applyManualConflictResolution(item, serverDoc, strategy, overrideRefs, { stages });
  if (REFERENCE_VALIDATED_COLLECTIONS.has(item.collection)) {
    const refCheck = await validateEntityPayloadReferences(
      item.collection,
      resolvedPayload,
      refVerifier
    );
    if (!refCheck.valid) {
      return {
        allowed: false,
        referenceConflict: refCheck.detail,
        error: refCheck.detail.reason,
      };
    }
  }

  const nextDocId =
    item.collection === 'attendance_records' && !serverDoc && !item.baseRecord && resolvedPayload.id
      ? String(resolvedPayload.id)
      : item.docId;

  return { allowed: true, payload: resolvedPayload, targetDocId: nextDocId };
}

export async function prepareStudentResolutionPayload<T extends Record<string, any>>(params: {
  item: OutboxItem<T>;
  serverDoc: T | null | undefined;
  strategy: OutboxConflictResolutionStrategy;
  overrideRefs?: { stageId: string; classId: string };
  verifyStudentReferences?: VerifyStageClassReferencesFn;
  stages?: Stage[];
}): Promise<
  | { allowed: true; payload: T }
  | { allowed: false; referenceConflict?: ReferenceConflictDetail; error: string }
> {
  const res = await prepareEntityResolutionPayload(params);
  if (!res.allowed) return res;
  return { allowed: true, payload: res.payload };
}

export type FamilyMemberPayload = FamilyMember;
export type PersonPayload = Person;
export type StudentPayload = Student;
export type FamilyPayload = Family;

export function isPermanentPermissionOrValidationError(err: unknown): boolean {
  const code =
    err && typeof err === 'object' && 'code' in err
      ? String((err as { code?: unknown }).code).toLowerCase()
      : '';
  return code === 'permission-denied' || code === 'invalid-argument';
}

export function isNetworkOrUnavailableError(err: unknown): boolean {
  const code =
    err && typeof err === 'object' && 'code' in err
      ? String((err as { code?: unknown }).code).toLowerCase()
      : '';
  if (code === 'unavailable' || code === 'deadline-exceeded' || code === 'failed-precondition') {
    return true;
  }
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    msg.includes('offline') ||
    msg.includes('unavailable') ||
    msg.includes('network') ||
    msg.includes('could not reach cloud firestore backend')
  );
}

export interface ProcessOutboxQueueParams {
  items: OutboxItem<any>[];
  checkServerDocOnCreate: (item: OutboxItem<any>) => Promise<Record<string, any> | null>;
  getServerDocOnUpdate: (collection: OutboxEntityCollection, docId: string) => Promise<Record<string, any> | null>;
  verifyStudentReferences?: VerifyStageClassReferencesFn;
  verifyEntityReferences?: VerifyStageClassReferencesFn;
  stages?: Stage[];
  createDoc: (collection: OutboxEntityCollection, docId: string, payload: Record<string, any>) => Promise<void>;
  mergeDoc: (collection: OutboxEntityCollection, docId: string, payload: Record<string, any>) => Promise<void>;
  sanitizePayload?: (payload: Record<string, any>) => Record<string, any>;
  onQueueProgress?: (remainingItems: OutboxItem<any>[]) => void;
  isOnlineNow?: () => boolean;
  nowIso?: () => string;
}

export interface ProcessOutboxQueueResult {
  syncedCount: number;
  autoMergedCount: number;
  conflictCount: number;
  failedCount: number;
  stoppedDueToOffline: boolean;
  remainingItems: OutboxItem<any>[];
}

/**
 * Deterministic, testable Outbox sync engine:
 * - Distinguishes `create` vs `update`: never requires reading a non-existent doc with `allow get` before creating it.
 * - For deterministic-ID creates (e.g. `attendance_records`), checks server via scoped query; if a colleague already created it, runs conflict detection instead of overwriting.
 * - Validates stageId/classId references across students, attendance_records, and visitation_notes against live server state before committing, surfacing referenceConflict instead of reattaching to deleted stages/classes.
 * - Never removes an item before the Firestore write succeeds, and persists queue progress incrementally after every item.
 */
export async function processOutboxQueue(
  params: ProcessOutboxQueueParams
): Promise<ProcessOutboxQueueResult> {
  const {
    items,
    checkServerDocOnCreate,
    getServerDocOnUpdate,
    verifyStudentReferences,
    verifyEntityReferences,
    stages,
    createDoc,
    mergeDoc,
    sanitizePayload = (p) => p,
    onQueueProgress,
    isOnlineNow,
    nowIso = () => new Date().toISOString(),
  } = params;

  const refVerifier = verifyEntityReferences || verifyStudentReferences;

  let syncedCount = 0;
  let autoMergedCount = 0;
  let conflictCount = 0;
  let failedCount = 0;
  let stoppedDueToOffline = false;
  const processedRemaining: OutboxItem<any>[] = [];

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const tail = items.slice(i + 1);

    if (item.status === 'conflict') {
      conflictCount++;
      processedRemaining.push(item);
      continue;
    }

    if (isOnlineNow && !isOnlineNow()) {
      stoppedDueToOffline = true;
      processedRemaining.push(item, ...tail);
      onQueueProgress?.(processedRemaining);
      break;
    }

    const effectiveMode = resolveEffectiveOperationMode(item);

    try {
      if (effectiveMode === 'create') {
        const existingServerDoc = await checkServerDocOnCreate(item);
        if (existingServerDoc) {
          const conflictCheck = detectGenericEntityConflict(item, existingServerDoc, { stages });
          const refCheck = await validateEntityPayloadReferences(
            item.collection,
            conflictCheck.mergedPayload,
            refVerifier
          );

          if (conflictCheck.outcome === 'conflict' || !refCheck.valid) {
            conflictCount++;
            processedRemaining.push({
              ...item,
              operationMode: 'update',
              status: 'conflict',
              serverSnapshot: existingServerDoc,
              conflicts: conflictCheck.conflicts,
              referenceConflict: refCheck.valid ? undefined : refCheck.detail,
              lastError: !refCheck.valid
                ? refCheck.detail.reason
                : conflictCheck.reason || 'تضارب مع نسخة السيرفر',
              updatedAt: nowIso(),
            });
            onQueueProgress?.([...processedRemaining, ...tail]);
            continue;
          }
          await mergeDoc(item.collection, item.docId, sanitizePayload(conflictCheck.mergedPayload));
          syncedCount++;
          if (conflictCheck.outcome === 'auto_merged') {
            autoMergedCount++;
          }
          onQueueProgress?.([...processedRemaining, ...tail]);
        } else {
          const refCheck = await validateEntityPayloadReferences(
            item.collection,
            item.payload,
            refVerifier
          );
          if (!refCheck.valid) {
            conflictCount++;
            processedRemaining.push({
              ...item,
              status: 'conflict',
              referenceConflict: refCheck.detail,
              lastError: refCheck.detail.reason,
              updatedAt: nowIso(),
            });
            onQueueProgress?.([...processedRemaining, ...tail]);
            continue;
          }
          await createDoc(item.collection, item.docId, sanitizePayload(item.payload));
          syncedCount++;
          onQueueProgress?.([...processedRemaining, ...tail]);
        }
      } else {
        const serverDoc = await getServerDocOnUpdate(item.collection, item.docId);
        const conflictCheck = detectGenericEntityConflict(item, serverDoc, { stages });
        const refCheck = await validateEntityPayloadReferences(
          item.collection,
          conflictCheck.mergedPayload,
          refVerifier
        );

        if (conflictCheck.outcome === 'conflict' || !refCheck.valid) {
          conflictCount++;
          processedRemaining.push({
            ...item,
            status: 'conflict',
            serverSnapshot: serverDoc || undefined,
            conflicts: conflictCheck.conflicts,
            referenceConflict: refCheck.valid ? undefined : refCheck.detail,
            lastError: !refCheck.valid
              ? refCheck.detail.reason
              : conflictCheck.reason || 'تضارب مع نسخة السيرفر',
            updatedAt: nowIso(),
          });
          onQueueProgress?.([...processedRemaining, ...tail]);
          continue;
        }

        const payloadToWrite = sanitizePayload(conflictCheck.mergedPayload);
        if (serverDoc === null) {
          await createDoc(item.collection, item.docId, payloadToWrite);
        } else {
          await mergeDoc(item.collection, item.docId, payloadToWrite);
        }

        syncedCount++;
        if (conflictCheck.outcome === 'auto_merged') {
          autoMergedCount++;
        }
        onQueueProgress?.([...processedRemaining, ...tail]);
      }
    } catch (err) {
      failedCount++;
      const errMsg = err instanceof Error ? err.message : String(err);
      const isPerm = isPermanentPermissionOrValidationError(err);
      const isNetworkErr = isNetworkOrUnavailableError(err) || (isOnlineNow ? !isOnlineNow() : false);

      processedRemaining.push({
        ...item,
        status: 'failed',
        retryCount: (item.retryCount || 0) + 1,
        lastError: isPerm
          ? `رفض السيرفر التعديل (تحقق من الصلاحية): ${errMsg}`
          : isNetworkErr
            ? `انقطع الاتصال بالإنترنت أثناء المزامنة، سيبقى التعديل محفوظًا: ${errMsg}`
            : `تعذر الإرسال مؤقتًا: ${errMsg}`,
        updatedAt: nowIso(),
      });

      if (isNetworkErr) {
        stoppedDueToOffline = true;
        processedRemaining.push(...tail);
        onQueueProgress?.(processedRemaining);
        break;
      }

      onQueueProgress?.([...processedRemaining, ...tail]);
    }
  }

  return {
    syncedCount,
    autoMergedCount,
    conflictCount,
    failedCount,
    stoppedDueToOffline,
    remainingItems: processedRemaining,
  };
}
