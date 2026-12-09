import {
  AttendanceRecord,
  ChurchAsset,
  ChurchDocument,
  ChurchTask,
  ClassRoom,
  Family,
  Person,
  Stage,
  Student,
} from '../types/church.ts';
import {
  sanitizeFamilyForFirestoreSave,
  sanitizePersonForFirestoreSave,
  sanitizeStudentForBackupRestore,
} from './dataValidationLogic.ts';

/**
 * Pure Backup Payload & Metadata Helpers.
 * Zero Firebase SDK or DOM dependencies so backup structure, doc counts,
 * non-overwriting filenames, and restore sanitization can be unit-tested deterministically.
 */

export const ALL_BACKUP_COLLECTION_KEYS = [
  'users',
  'admins',
  'stages',
  'classes',
  'students',
  'attendanceRecords',
  'visitationNotes',
  'families',
  'people',
  'ministries',
  'events',
  'financialRecords',
  'assets',
  'documents',
  'tasks',
] as const;

export type BackupCollectionKey = (typeof ALL_BACKUP_COLLECTION_KEYS)[number];

export type FullBackupDataset = Record<BackupCollectionKey, any[]>;

export interface BuiltBackupArtifact {
  version: '3.1';
  exportDate: string;
  filename: string;
  counts: Record<BackupCollectionKey, number>;
  totalDocuments: number;
  byteSize: number;
  jsonString: string;
}

export function buildNonOverwritingBackupFilename(
  prefix: 'kafrasad_church_backup' | 'kafrasad_migration_rollback' | 'kafrasad_migration_diagnostics',
  isoTimestamp = new Date().toISOString()
): string {
  const safeStamp = isoTimestamp.replace(/[:.]/g, '-');
  return `${prefix}_${safeStamp}.json`;
}

export function formatBackupByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function buildFullBackupArtifact(
  dataset: FullBackupDataset,
  options?: {
    exportDate?: string;
    source?: 'firestore_server_live' | 'client_state_snapshot';
    exportedByEmail?: string;
    projectId?: string;
    databaseId?: string;
  }
): BuiltBackupArtifact {
  const exportDate = options?.exportDate || new Date().toISOString();
  const counts = {} as Record<BackupCollectionKey, number>;
  let totalDocuments = 0;

  for (const key of ALL_BACKUP_COLLECTION_KEYS) {
    const arr = Array.isArray(dataset[key]) ? dataset[key] : [];
    counts[key] = arr.length;
    totalDocuments += arr.length;
  }

  const payload = {
    version: '3.1' as const,
    exportDate,
    source: options?.source || 'firestore_server_live',
    projectId: options?.projectId,
    databaseId: options?.databaseId,
    exportedByEmail: options?.exportedByEmail,
    church: 'كنيسة السيدة العذراء ورئيس الملائكة ميخائيل بكفر أسعد',
    diocese: 'إيبارشية الزقازيق ومنيا القمح',
    counts,
    totalDocuments,
    ...dataset,
  };

  const jsonString = JSON.stringify(payload, null, 2);
  const byteSize =
    typeof TextEncoder !== 'undefined'
      ? new TextEncoder().encode(jsonString).byteLength
      : Buffer.byteLength(jsonString, 'utf8');

  return {
    version: '3.1',
    exportDate,
    filename: buildNonOverwritingBackupFilename('kafrasad_church_backup', exportDate),
    counts,
    totalDocuments,
    byteSize,
    jsonString,
  };
}

export interface BackupRestoreIssueDetail {
  collection: string;
  docId: string;
  recordName: string;
  kind: 'preserved_in_notes' | 'unrestored';
  field?: 'nationalId' | 'phone' | 'secondaryPhone' | 'parentPhone';
  originalValue?: string;
  reason: string;
}

export interface BackupRestoreResult {
  success: boolean;
  partialSuccess?: boolean;
  message: string;
  totalWritten?: number;
  restoredCount: number;
  skippedCount: number;
  invalidDataCount: number;
  failedCount: number;
  normalizedPhonesCount: number;
  preservedIssues: BackupRestoreIssueDetail[];
  unrestoredDetails: BackupRestoreIssueDetail[];
}

export interface BackupRestoreWriters {
  saveStage: (stage: Stage) => Promise<void>;
  saveClass: (cls: ClassRoom) => Promise<void>;
  saveStudent: (student: Student) => Promise<void>;
  saveFamily: (family: Family) => Promise<void>;
  savePerson: (person: Person) => Promise<void>;
  saveAttendance: (record: AttendanceRecord) => Promise<void>;
  saveTask: (task: ChurchTask) => Promise<void>;
  saveDocument: (doc: ChurchDocument) => Promise<void>;
  saveAsset: (asset: ChurchAsset) => Promise<void>;
}

export interface ExecuteBackupRestoreParams {
  parsed: any;
  existingIds: {
    stages: Set<string>;
    classes: Set<string>;
    students: Set<string>;
    families: Set<string>;
    people: Set<string>;
    attendanceRecords: Set<string>;
    tasks: Set<string>;
    documents: Set<string>;
    assets: Set<string>;
  };
  existingStages: Stage[];
  writers: BackupRestoreWriters;
  today?: Date;
}

function getErrMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err || 'خطأ غير متوقع أثناء الحفظ');
}

/**
 * Restores missing records from a JSON backup non-destructively:
 * - Existing IDs are NEVER overwritten or modified.
 * - New people, families, and students pass through the shared normalization/sanitization logic.
 * - Landline or invalid phones / National IDs on people/families/optional student fields are preserved in `notes`.
 * - Every write is isolated inside `try/catch` so one failure never stops the rest or deletes data.
 * - `success` is strictly `false` when any record failed to restore (`failedCount > 0`).
 */
export async function executeNonDestructiveBackupRestore(
  params: ExecuteBackupRestoreParams
): Promise<BackupRestoreResult> {
  const { parsed, existingIds, existingStages, writers, today = new Date() } = params;

  const seenStageIds = new Set(existingIds.stages);
  const seenClassIds = new Set(existingIds.classes);
  const seenStudentIds = new Set(existingIds.students);
  const seenFamilyIds = new Set(existingIds.families);
  const seenPeopleIds = new Set(existingIds.people);
  const seenAttendanceIds = new Set(existingIds.attendanceRecords);
  const seenTaskIds = new Set(existingIds.tasks);
  const seenDocIds = new Set(existingIds.documents);
  const seenAssetIds = new Set(existingIds.assets);

  const effectiveStages: Stage[] = [...existingStages];

  let restoredCount = 0;
  let skippedCount = 0;
  let invalidDataCount = 0;
  let failedCount = 0;
  let normalizedPhonesCount = 0;
  const preservedIssues: BackupRestoreIssueDetail[] = [];
  const unrestoredDetails: BackupRestoreIssueDetail[] = [];

  // 1. Stages
  if (Array.isArray(parsed.stages)) {
    for (const st of parsed.stages) {
      if (!st || !st.id) continue;
      if (seenStageIds.has(st.id)) {
        skippedCount++;
        continue;
      }
      try {
        const clone = { ...st } as Stage;
        await writers.saveStage(clone);
        seenStageIds.add(clone.id);
        effectiveStages.push(clone);
        restoredCount++;
      } catch (err) {
        failedCount++;
        unrestoredDetails.push({
          collection: 'stages',
          docId: st.id,
          recordName: st.name || st.id,
          kind: 'unrestored',
          reason: getErrMessage(err),
        });
      }
    }
  }

  // 2. Classes
  if (Array.isArray(parsed.classes)) {
    for (const cl of parsed.classes) {
      if (!cl || !cl.id) continue;
      if (seenClassIds.has(cl.id)) {
        skippedCount++;
        continue;
      }
      try {
        const clone = { ...cl } as ClassRoom;
        await writers.saveClass(clone);
        seenClassIds.add(clone.id);
        restoredCount++;
      } catch (err) {
        failedCount++;
        unrestoredDetails.push({
          collection: 'classes',
          docId: cl.id,
          recordName: cl.name || cl.id,
          kind: 'unrestored',
          reason: getErrMessage(err),
        });
      }
    }
  }

  // 3. People (sanitize & preserve invalid/landline fields in notes)
  if (Array.isArray(parsed.people)) {
    for (const p of parsed.people) {
      if (!p || !p.id) continue;
      if (seenPeopleIds.has(p.id)) {
        skippedCount++;
        continue;
      }
      const san = sanitizePersonForFirestoreSave(p as Person, 'استرجاع نسخة احتياطية');
      normalizedPhonesCount += san.normalizedMobileCount;
      try {
        await writers.savePerson(san.person);
        seenPeopleIds.add(p.id);
        restoredCount++;
        if (san.issues.length > 0) {
          invalidDataCount++;
          for (const issue of san.issues) {
            preservedIssues.push({
              collection: 'people',
              docId: p.id,
              recordName: san.person.fullName || p.id,
              kind: 'preserved_in_notes',
              field: issue.field,
              originalValue: issue.originalValue,
              reason: issue.reason,
            });
          }
        }
      } catch (err) {
        failedCount++;
        if (san.issues.length > 0) invalidDataCount++;
        unrestoredDetails.push({
          collection: 'people',
          docId: p.id,
          recordName: san.person.fullName || p.id,
          kind: 'unrestored',
          reason: getErrMessage(err),
        });
      }
    }
  }

  // 4. Families (sanitize family phone + members & preserve invalid/landline values in notes)
  if (Array.isArray(parsed.families)) {
    for (const fam of parsed.families) {
      if (!fam || !fam.id) continue;
      if (seenFamilyIds.has(fam.id)) {
        skippedCount++;
        continue;
      }
      const san = sanitizeFamilyForFirestoreSave(fam as Family, 'استرجاع نسخة احتياطية');
      normalizedPhonesCount += san.normalizedMobileCount;
      const totalFamilyIssues = san.issues.length + san.memberIssues.length;
      try {
        await writers.saveFamily(san.family);
        seenFamilyIds.add(fam.id);
        restoredCount++;
        if (totalFamilyIssues > 0) {
          invalidDataCount++;
          for (const issue of san.issues) {
            preservedIssues.push({
              collection: 'families',
              docId: fam.id,
              recordName: san.family.familyName || fam.id,
              kind: 'preserved_in_notes',
              field: issue.field,
              originalValue: issue.originalValue,
              reason: issue.reason,
            });
          }
          for (const mIssue of san.memberIssues) {
            preservedIssues.push({
              collection: 'families',
              docId: fam.id,
              recordName: `${san.family.familyName || fam.id} — ${mIssue.memberName}`,
              kind: 'preserved_in_notes',
              field: mIssue.field,
              originalValue: mIssue.originalValue,
              reason: mIssue.reason,
            });
          }
        }
      } catch (err) {
        failedCount++;
        if (totalFamilyIssues > 0) invalidDataCount++;
        unrestoredDetails.push({
          collection: 'families',
          docId: fam.id,
          recordName: san.family.familyName || fam.id,
          kind: 'unrestored',
          reason: getErrMessage(err),
        });
      }
    }
  }

  // 5. Students (sanitize optional fields & enforce /students parentPhone mobile rule without faking numbers)
  if (Array.isArray(parsed.students)) {
    for (const std of parsed.students) {
      if (!std || !std.id) continue;
      if (seenStudentIds.has(std.id)) {
        skippedCount++;
        continue;
      }
      const san = sanitizeStudentForBackupRestore(
        std as Student,
        effectiveStages,
        'استرجاع نسخة احتياطية',
        today
      );
      normalizedPhonesCount += san.normalizedMobileCount;

      if (!san.canSave) {
        failedCount++;
        invalidDataCount++;
        unrestoredDetails.push({
          collection: 'students',
          docId: std.id,
          recordName: std.fullName || std.id,
          kind: 'unrestored',
          field: 'parentPhone',
          originalValue: std.parentPhone !== undefined && std.parentPhone !== null ? String(std.parentPhone) : '',
          reason: san.blockingReason || 'رقم هاتف ولي الأمر غير صالح لقواعد الحماية',
        });
        continue;
      }

      try {
        await writers.saveStudent(san.student);
        seenStudentIds.add(std.id);
        restoredCount++;
        if (san.issues.length > 0) {
          invalidDataCount++;
          for (const issue of san.issues) {
            preservedIssues.push({
              collection: 'students',
              docId: std.id,
              recordName: san.student.fullName || std.id,
              kind: 'preserved_in_notes',
              field: issue.field,
              originalValue: issue.originalValue,
              reason: issue.reason,
            });
          }
        }
      } catch (err) {
        failedCount++;
        if (san.issues.length > 0) invalidDataCount++;
        unrestoredDetails.push({
          collection: 'students',
          docId: std.id,
          recordName: san.student.fullName || std.id,
          kind: 'unrestored',
          reason: getErrMessage(err),
        });
      }
    }
  }

  // 6. Attendance Records
  if (Array.isArray(parsed.attendanceRecords)) {
    for (const att of parsed.attendanceRecords) {
      if (!att || !att.id) continue;
      if (seenAttendanceIds.has(att.id)) {
        skippedCount++;
        continue;
      }
      try {
        const clone = { ...att } as AttendanceRecord;
        await writers.saveAttendance(clone);
        seenAttendanceIds.add(clone.id);
        restoredCount++;
      } catch (err) {
        failedCount++;
        unrestoredDetails.push({
          collection: 'attendanceRecords',
          docId: att.id,
          recordName: att.date ? `كشف حضور ${att.date}` : att.id,
          kind: 'unrestored',
          reason: getErrMessage(err),
        });
      }
    }
  }

  // 7. Tasks
  if (Array.isArray(parsed.tasks)) {
    for (const tsk of parsed.tasks) {
      if (!tsk || !tsk.id) continue;
      if (seenTaskIds.has(tsk.id)) {
        skippedCount++;
        continue;
      }
      try {
        const clone = { ...tsk } as ChurchTask;
        await writers.saveTask(clone);
        seenTaskIds.add(clone.id);
        restoredCount++;
      } catch (err) {
        failedCount++;
        unrestoredDetails.push({
          collection: 'tasks',
          docId: tsk.id,
          recordName: tsk.title || tsk.id,
          kind: 'unrestored',
          reason: getErrMessage(err),
        });
      }
    }
  }

  // 8. Documents
  if (Array.isArray(parsed.documents)) {
    for (const docItem of parsed.documents) {
      if (!docItem || !docItem.id) continue;
      if (seenDocIds.has(docItem.id)) {
        skippedCount++;
        continue;
      }
      try {
        const clone = { ...docItem } as ChurchDocument;
        await writers.saveDocument(clone);
        seenDocIds.add(clone.id);
        restoredCount++;
      } catch (err) {
        failedCount++;
        unrestoredDetails.push({
          collection: 'documents',
          docId: docItem.id,
          recordName: docItem.title || docItem.id,
          kind: 'unrestored',
          reason: getErrMessage(err),
        });
      }
    }
  }

  // 9. Assets
  if (Array.isArray(parsed.assets)) {
    for (const ast of parsed.assets) {
      if (!ast || !ast.id) continue;
      if (seenAssetIds.has(ast.id)) {
        skippedCount++;
        continue;
      }
      try {
        const clone = { ...ast } as ChurchAsset;
        await writers.saveAsset(clone);
        seenAssetIds.add(clone.id);
        restoredCount++;
      } catch (err) {
        failedCount++;
        unrestoredDetails.push({
          collection: 'assets',
          docId: ast.id,
          recordName: ast.name || ast.id,
          kind: 'unrestored',
          reason: getErrMessage(err),
        });
      }
    }
  }

  const success = failedCount === 0;
  const partialSuccess = restoredCount > 0 && failedCount > 0;

  let message: string;
  if (success) {
    message =
      `تم التحقق من النسخة الاحتياطية واستعادتها بأمان: تم استرجاع ${restoredCount} سجل جديد، وتجاوز ${skippedCount} سجل موجود مسبقاً دون المساس به.` +
      (invalidDataCount > 0
        ? ` (تم حفظ القيم غير المتوافقة في ${invalidDataCount} سجل داخل الملاحظات وتسجيل التنبيهات بأمان).`
        : '');
  } else if (partialSuccess) {
    message =
      `تم استرجاع ${restoredCount} سجل وتجاوز ${skippedCount} سجل موجود، لكن تعذر استرجاع ${failedCount} سجل (راجع تقرير الأخطاء والتفاصيل أدناه).`;
  } else {
    message =
      `تعذر استرجاع ${failedCount} سجل من النسخة الاحتياطية (تم تجاوز ${skippedCount} سجل موجود دون المساس به). راجع سبب الفشل أدناه.`;
  }

  return {
    success,
    partialSuccess,
    message,
    totalWritten: restoredCount,
    restoredCount,
    skippedCount,
    invalidDataCount,
    failedCount,
    normalizedPhonesCount,
    preservedIssues,
    unrestoredDetails,
  };
}

