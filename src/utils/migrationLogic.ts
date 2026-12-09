/**
 * Pure, idempotent, non-destructive Migration Logic for Step 2.2.
 * Computes `serviceGroups` and non-PII class/student servant display labels
 * without touching phone numbers, addresses, notes, or [ترتيب_الاستيراد: XXXX] tags.
 */

import {
  ClassRoom,
  Family,
  Person,
  ServiceGroup,
  Student,
  User,
  VisitationFollowUp,
} from '../types/church.ts';
import {
  deriveFamilyServiceGroupsFromLinks,
  getServiceGroupForStage,
  normalizeServiceGroups,
} from './churchLogic.ts';

export interface MigrationDocUpdate<T> {
  id: string;
  before: T;
  after: T;
  addedFieldsSummary: string;
}

export interface MigrationCompatibilityIssue {
  collection: string;
  docId: string;
  severity: 'error' | 'warning';
  rule: string;
  details: string;
}

export interface RawFirestoreDocRecord {
  id: string;
  rawData: Record<string, any>;
}

export interface FirebaseErrorDetails {
  code: string;
  message: string;
  rawError: string;
}

export interface MigrationOperation {
  col: string;
  id: string;
  data: Record<string, any>;
}

export interface MigrationErrorDetail {
  scope: 'preflight' | 'batch' | 'document';
  batchIndex?: number;
  collection: string;
  docId?: string;
  code: string;
  message: string;
  rawError: string;
  payloadKeys?: string[];
  affectedDocIds?: string[];
}

export interface MigrationExecutionReport {
  committedOperations: number;
  failedOperations: number;
  totalBatches: number;
  succeededBatches: number;
  failedBatches: number;
  succeededDocs: Array<{ col: string; id: string }>;
  failedDocs: Array<{ col: string; id: string; code: string; message: string }>;
  errorDetails: MigrationErrorDetail[];
  errors: string[];
  collectionSummary: Record<string, { total: number; succeeded: number; failed: number }>;
  authContext?: {
    uid: string | null;
    email: string | null;
    databaseId?: string;
  };
}

export interface MigrationPlan {
  familyUpdates: MigrationDocUpdate<Family>[];
  personUpdates: MigrationDocUpdate<Person>[];
  visitationUpdates: MigrationDocUpdate<VisitationFollowUp>[];
  classUpdates: MigrationDocUpdate<ClassRoom>[];
  studentUpdates: MigrationDocUpdate<Student>[];
  totalOperationsCount: number;
  isAlreadyUpToDate: boolean;
  compatibilityIssues?: MigrationCompatibilityIssue[];
  stats: {
    totalFamiliesScanned: number;
    familiesUpdated: number;
    familiesAlreadyUpToDate: number;
    familiesLeftAdminOnly: number;
    totalPeopleScanned: number;
    peopleUpdated: number;
    peopleAlreadyUpToDate: number;
    peopleLeftAdminOnly: number;
    totalVisitationScanned: number;
    visitationUpdated: number;
    visitationAlreadyUpToDate: number;
    visitationMissingStageId: number;
    totalClassesScanned: number;
    classesUpdated: number;
    classesAlreadyUpToDate: number;
    totalStudentsScanned: number;
    studentsUpdated: number;
    studentsAlreadyUpToDate: number;
    studentsMissingAssignedServantUser: number;
    ambiguousRelationsCount: number;
    importOrderTagsCount: number;
    importOrderTagsPreservedCount: number;
    piiAndNotesUntouched: boolean;
  };
}

export interface MigrationRollbackSnapshot {
  createdAt: string;
  families: Family[];
  people: Person[];
  visitationNotes: VisitationFollowUp[];
  classes: ClassRoom[];
  students: Student[];
}

function sameStringArray(a?: string[], b?: string[]): boolean {
  const arrA = a || [];
  const arrB = b || [];
  if (arrA.length !== arrB.length) return false;
  return arrA.every((val, idx) => val === arrB[idx]);
}

function sameRecordString(a?: Record<string, string>, b?: Record<string, string>): boolean {
  const recA = a || {};
  const recB = b || {};
  const keysA = Object.keys(recA).sort();
  const keysB = Object.keys(recB).sort();
  if (!sameStringArray(keysA, keysB)) return false;
  return keysA.every((k) => recA[k] === recB[k]);
}

const IMPORT_ORDER_REGEX = /\[ترتيب_الاستيراد:\s*\d+\]/;

/**
 * Builds an idempotent, non-destructive migration plan.
 * Running this on already-migrated collections yields 0 updates (`totalOperationsCount === 0`).
 */
export function buildMigrationPlan(input: {
  families: Family[];
  people: Person[];
  visitationNotes: VisitationFollowUp[];
  students: Student[];
  classes: ClassRoom[];
  users: User[];
}): MigrationPlan {
  const familyUpdates: MigrationDocUpdate<Family>[] = [];
  const personUpdates: MigrationDocUpdate<Person>[] = [];
  const visitationUpdates: MigrationDocUpdate<VisitationFollowUp>[] = [];
  const classUpdates: MigrationDocUpdate<ClassRoom>[] = [];
  const studentUpdates: MigrationDocUpdate<Student>[] = [];

  const userNameMap = new Map<string, string>();
  for (const u of input.users) {
    if (u.id && u.name) {
      userNameMap.set(u.id, u.name);
    }
  }

  // Track effective families map after step 1 so people migration uses up-to-date family groups
  const effectiveFamilyGroupsById = new Map<string, ServiceGroup[]>();
  let familiesLeftAdminOnly = 0;
  let familiesAlreadyUpToDate = 0;
  let ambiguousRelationsCount = 0;
  let importOrderTagsCount = 0;
  let importOrderTagsPreservedCount = 0;

  // Quick lookup for strict ID vs fallback matching check
  const studentIdsSet = new Set(input.students.map((s) => s.id));
  const studentPersonIdsSet = new Set(input.students.map((s) => s.personId).filter(Boolean) as string[]);

  // 1. Families migration
  for (const fam of input.families) {
    const hasImportTag = Boolean(fam.notes && IMPORT_ORDER_REGEX.test(fam.notes));
    if (hasImportTag) importOrderTagsCount++;

    const derived = deriveFamilyServiceGroupsFromLinks(fam, input.students);
    const existingStored = normalizeServiceGroups(fam.serviceGroups);

    // Check if linkage used strong IDs/phones vs fallback name-only heuristic
    const hasDirectLink = (fam.members || []).some(
      (m) => (m.studentId && studentIdsSet.has(m.studentId)) || (m.personId && studentPersonIdsSet.has(m.personId))
    );
    if (derived.length > 0 && !hasDirectLink) {
      ambiguousRelationsCount++;
    }

    // If linked students exist, compute canonical serviceGroups; otherwise keep existing stored groups (or omit)
    const targetGroups: ServiceGroup[] =
      derived.length > 0 ? derived : existingStored;

    effectiveFamilyGroupsById.set(fam.id, targetGroups);

    if (targetGroups.length === 0) {
      familiesLeftAdminOnly++;
      if (hasImportTag) importOrderTagsPreservedCount++;
      continue;
    }

    if (!sameStringArray(existingStored, targetGroups)) {
      const updatedFamily: Family = {
        ...fam,
        serviceGroups: targetGroups,
      };
      if (hasImportTag && updatedFamily.notes === fam.notes) {
        importOrderTagsPreservedCount++;
      }
      familyUpdates.push({
        id: fam.id,
        before: fam,
        after: updatedFamily,
        addedFieldsSummary: `serviceGroups: [${targetGroups.join(', ')}]`,
      });
    } else {
      familiesAlreadyUpToDate++;
      if (hasImportTag) importOrderTagsPreservedCount++;
    }
  }

  // Build quick lookup from personId/fullName -> student groups
  const studentGroupsByPersonId = new Map<string, Set<ServiceGroup>>();
  const studentGroupsByName = new Map<string, Set<ServiceGroup>>();
  const studentById = new Map<string, Student>();

  for (const st of input.students) {
    studentById.set(st.id, st);
    const grp = getServiceGroupForStage(st.stageId);
    if (st.personId) {
      if (!studentGroupsByPersonId.has(st.personId)) {
        studentGroupsByPersonId.set(st.personId, new Set());
      }
      studentGroupsByPersonId.get(st.personId)!.add(grp);
    }
    if (st.fullName?.trim()) {
      const key = st.fullName.trim();
      if (!studentGroupsByName.has(key)) {
        studentGroupsByName.set(key, new Set());
      }
      studentGroupsByName.get(key)!.add(grp);
    }
  }

  // Build lookup from member personId/name -> family serviceGroups
  const familyGroupsByPersonId = new Map<string, Set<ServiceGroup>>();
  const familyGroupsByName = new Map<string, Set<ServiceGroup>>();

  for (const fam of input.families) {
    const fGroups = effectiveFamilyGroupsById.get(fam.id) || [];
    if (fGroups.length === 0) continue;
    for (const mem of fam.members || []) {
      if (mem.personId) {
        if (!familyGroupsByPersonId.has(mem.personId)) {
          familyGroupsByPersonId.set(mem.personId, new Set());
        }
        fGroups.forEach((g) => familyGroupsByPersonId.get(mem.personId!)!.add(g));
      }
      if (mem.name?.trim()) {
        const key = mem.name.trim();
        if (!familyGroupsByName.has(key)) {
          familyGroupsByName.set(key, new Set());
        }
        fGroups.forEach((g) => familyGroupsByName.get(key)!.add(g));
      }
    }
  }

  // 2. People migration
  let peopleAlreadyUpToDate = 0;
  let peopleLeftAdminOnly = 0;
  for (const person of input.people) {
    const groupsSet = new Set<ServiceGroup>();
    const hasIdStudentMatch = studentGroupsByPersonId.has(person.id);
    const hasIdFamilyMatch = familyGroupsByPersonId.has(person.id);

    studentGroupsByPersonId.get(person.id)?.forEach((g) => groupsSet.add(g));
    if (person.fullName?.trim()) {
      studentGroupsByName.get(person.fullName.trim())?.forEach((g) => groupsSet.add(g));
    }
    familyGroupsByPersonId.get(person.id)?.forEach((g) => groupsSet.add(g));
    if (person.fullName?.trim()) {
      familyGroupsByName.get(person.fullName.trim())?.forEach((g) => groupsSet.add(g));
    }

    const derivedGroups = normalizeServiceGroups(Array.from(groupsSet));
    if (derivedGroups.length > 0 && !hasIdStudentMatch && !hasIdFamilyMatch) {
      ambiguousRelationsCount++;
    }

    const existingStored = normalizeServiceGroups(person.serviceGroups);
    const targetGroups = derivedGroups.length > 0 ? derivedGroups : existingStored;

    if (targetGroups.length === 0) {
      peopleLeftAdminOnly++;
      continue;
    }

    if (!sameStringArray(existingStored, targetGroups)) {
      const updatedPerson: Person = {
        ...person,
        serviceGroups: targetGroups,
      };
      personUpdates.push({
        id: person.id,
        before: person,
        after: updatedPerson,
        addedFieldsSummary: `serviceGroups: [${targetGroups.join(', ')}]`,
      });
    } else {
      peopleAlreadyUpToDate++;
    }
  }

  // 3. Visitation Notes missing stageId / canonical serviceGroup
  let visitationAlreadyUpToDate = 0;
  let visitationMissingStageId = 0;
  for (const note of input.visitationNotes) {
    const st = studentById.get(note.studentId);
    const resolvedStageId = note.stageId || st?.stageId;
    if (!resolvedStageId) visitationMissingStageId++;
    const rawGroup = note.serviceGroup;
    const needsGroupFix = !rawGroup || rawGroup === 'primary' || rawGroup === 'general';
    const resolvedGroup = needsGroupFix && resolvedStageId
      ? getServiceGroupForStage(resolvedStageId)
      : rawGroup;

    if (
      resolvedStageId !== note.stageId ||
      (resolvedGroup && resolvedGroup !== note.serviceGroup)
    ) {
      const updatedNote: VisitationFollowUp = {
        ...note,
        ...(resolvedStageId ? { stageId: resolvedStageId } : {}),
        ...(resolvedGroup ? { serviceGroup: resolvedGroup } : {}),
      };
      visitationUpdates.push({
        id: note.id,
        before: note,
        after: updatedNote,
        addedFieldsSummary: `stageId=${resolvedStageId || '-'}, serviceGroup=${resolvedGroup || '-'}`,
      });
    } else {
      visitationAlreadyUpToDate++;
    }
  }

  // 4. Classes non-PII servantNames map (so servants do not need /users collection read access)
  let classesAlreadyUpToDate = 0;
  for (const cls of input.classes) {
    const nextServantNames: Record<string, string> = {};
    for (const sId of cls.servantIds || []) {
      const name = userNameMap.get(sId) || cls.servantNames?.[sId];
      if (name) {
        nextServantNames[sId] = name;
      }
    }

    if (
      Object.keys(nextServantNames).length > 0 &&
      !sameRecordString(cls.servantNames, nextServantNames)
    ) {
      classUpdates.push({
        id: cls.id,
        before: cls,
        after: {
          ...cls,
          servantNames: nextServantNames,
        },
        addedFieldsSummary: `servantNames (${Object.keys(nextServantNames).length})`,
      });
    } else {
      classesAlreadyUpToDate++;
    }
  }

  // 5. Students assignedServantName cache
  let studentsAlreadyUpToDate = 0;
  let studentsMissingAssignedServantUser = 0;
  for (const st of input.students) {
    if (!st.assignedServantId) {
      studentsAlreadyUpToDate++;
      continue;
    }
    const resolvedName = userNameMap.get(st.assignedServantId);
    if (!resolvedName) {
      studentsMissingAssignedServantUser++;
      continue;
    }
    if (st.assignedServantName !== resolvedName) {
      studentUpdates.push({
        id: st.id,
        before: st,
        after: {
          ...st,
          assignedServantName: resolvedName,
        },
        addedFieldsSummary: `assignedServantName: ${resolvedName}`,
      });
    } else {
      studentsAlreadyUpToDate++;
    }
  }

  // Verify programmatically that no PII (phones, addresses) or notes were modified anywhere in plan
  const piiAndNotesUntouched =
    familyUpdates.every(
      (u) =>
        u.before.phone === u.after.phone &&
        u.before.secondaryPhone === u.after.secondaryPhone &&
        u.before.address === u.after.address &&
        u.before.notes === u.after.notes
    ) &&
    personUpdates.every(
      (u) =>
        u.before.phone === u.after.phone &&
        u.before.secondaryPhone === u.after.secondaryPhone &&
        u.before.address === u.after.address &&
        u.before.notes === u.after.notes
    );

  const totalOperationsCount =
    familyUpdates.length +
    personUpdates.length +
    visitationUpdates.length +
    classUpdates.length +
    studentUpdates.length;

  return {
    familyUpdates,
    personUpdates,
    visitationUpdates,
    classUpdates,
    studentUpdates,
    totalOperationsCount,
    isAlreadyUpToDate: totalOperationsCount === 0,
    stats: {
      totalFamiliesScanned: input.families.length,
      familiesUpdated: familyUpdates.length,
      familiesAlreadyUpToDate,
      familiesLeftAdminOnly,
      totalPeopleScanned: input.people.length,
      peopleUpdated: personUpdates.length,
      peopleAlreadyUpToDate,
      peopleLeftAdminOnly,
      totalVisitationScanned: input.visitationNotes.length,
      visitationUpdated: visitationUpdates.length,
      visitationAlreadyUpToDate,
      visitationMissingStageId,
      totalClassesScanned: input.classes.length,
      classesUpdated: classUpdates.length,
      classesAlreadyUpToDate,
      totalStudentsScanned: input.students.length,
      studentsUpdated: studentUpdates.length,
      studentsAlreadyUpToDate,
      studentsMissingAssignedServantUser,
      ambiguousRelationsCount,
      importOrderTagsCount,
      importOrderTagsPreservedCount,
      piiAndNotesUntouched,
    },
  };
}

export function buildMigrationRollbackSnapshot(plan: MigrationPlan): MigrationRollbackSnapshot {
  return {
    createdAt: new Date().toISOString(),
    families: plan.familyUpdates.map((u) => u.before),
    people: plan.personUpdates.map((u) => u.before),
    visitationNotes: plan.visitationUpdates.map((u) => u.before),
    classes: plan.classUpdates.map((u) => u.before),
    students: plan.studentUpdates.map((u) => u.before),
  };
}

/**
 * Extracts exact raw Firebase error code and message without masking behind generic copy.
 */
export function extractFirebaseErrorDetails(err: unknown): FirebaseErrorDetails {
  if (err && typeof err === 'object') {
    const anyErr = err as { code?: unknown; message?: unknown; name?: unknown; customData?: unknown };
    const rawMsg =
      typeof anyErr.message === 'string' && anyErr.message.trim().length > 0
        ? anyErr.message.trim()
        : String(err);

    let code = typeof anyErr.code === 'string' && anyErr.code.trim().length > 0 ? anyErr.code.trim() : '';

    if (!code) {
      const parenMatch = rawMsg.match(/\(([a-z0-9-]+\/[a-z0-9-]+|permission-denied|invalid-argument|unavailable|unauthenticated|failed-precondition|not-found|aborted|deadline-exceeded)\)/i);
      if (parenMatch) {
        code = parenMatch[1].toLowerCase();
      } else if (/missing or insufficient permissions|permission[-_ ]denied/i.test(rawMsg)) {
        code = 'permission-denied';
      } else if (/invalid[-_ ]argument/i.test(rawMsg)) {
        code = 'invalid-argument';
      } else if (/unauthenticated/i.test(rawMsg)) {
        code = 'unauthenticated';
      } else if (/unavailable|offline|network/i.test(rawMsg)) {
        code = 'unavailable';
      } else if (/failed[-_ ]precondition/i.test(rawMsg)) {
        code = 'failed-precondition';
      } else {
        code = 'unknown';
      }
    }

    return {
      code,
      message: rawMsg,
      rawError: `[${code}] ${rawMsg}`,
    };
  }

  const msg = String(err || 'Unknown error');
  return {
    code: 'unknown',
    message: msg,
    rawError: `[unknown] ${msg}`,
  };
}

const VALID_DOC_ID_REGEX = /^[a-zA-Z0-9_-]+$/;
const VALID_FAMILY_KEYS = new Set([
  'id',
  'familyName',
  'headOfHousehold',
  'phone',
  'secondaryPhone',
  'address',
  'area',
  'confessionFather',
  'notes',
  'serviceGroups',
  'createdAt',
  'createdBy',
  'updatedAt',
  'updatedBy',
  'members',
]);
const VALID_PERSON_KEYS = new Set([
  'id',
  'fullName',
  'nationalId',
  'phone',
  'secondaryPhone',
  'dateOfBirth',
  'gender',
  'address',
  'area',
  'confessionFather',
  'notes',
  'healthNotes',
  'occupation',
  'serviceGroups',
  'createdAt',
  'updatedAt',
  'createdBy',
  'updatedBy',
]);

/**
 * Inspects RAW Firestore server documents (before client `{ ...d.data(), id: d.id }` injection)
 * against strict legacy Firestore rules invariants to detect silent batch killers before execution.
 */
export function inspectMigrationRuleCompatibility(input: {
  plan: MigrationPlan;
  rawFamilies?: RawFirestoreDocRecord[];
  rawPeople?: RawFirestoreDocRecord[];
  rawVisitationNotes?: RawFirestoreDocRecord[];
}): MigrationCompatibilityIssue[] {
  const issues: MigrationCompatibilityIssue[] = [];

  if (input.rawFamilies && input.plan.familyUpdates.length > 0) {
    const rawFamMap = new Map(input.rawFamilies.map((r) => [r.id, r.rawData]));
    for (const u of input.plan.familyUpdates) {
      const raw = rawFamMap.get(u.id);
      if (!raw) continue;

      if (!VALID_DOC_ID_REGEX.test(u.id) || u.id.length > 128) {
        issues.push({
          collection: 'families',
          docId: u.id,
          severity: 'error',
          rule: 'isValidId',
          details: `معرف الوثيقة "${u.id}" لا يطابق ^[a-zA-Z0-9_-]+$ أو يتجاوز 128 حرفًا.`,
        });
      }
      if (raw.id !== u.id) {
        issues.push({
          collection: 'families',
          docId: u.id,
          severity: 'error',
          rule: 'validFamily.id / incoming.id == existing.id',
          details: `الحقل الداخلي "id" مفقود أو لا يطابق معرف الوثيقة (${String(raw.id)} != ${u.id}).`,
        });
      }
      if (typeof raw.createdAt !== 'string' || raw.createdAt.length === 0) {
        issues.push({
          collection: 'families',
          docId: u.id,
          severity: 'error',
          rule: 'validFamily.createdAt',
          details: 'حقل createdAt مفقود أو ليس نصًا في وثيقة الأسرة على الخادم.',
        });
      }
      const extraKeys = Object.keys(raw).filter((k) => !VALID_FAMILY_KEYS.has(k));
      if (extraKeys.length > 0) {
        issues.push({
          collection: 'families',
          docId: u.id,
          severity: 'error',
          rule: 'validFamily.hasOnly',
          details: `حقول غير مدرجة في القاعدة الصارمة القديمة: ${extraKeys.join(', ')}`,
        });
      }
      if (typeof raw.phone !== 'string' || raw.phone.length === 0 || raw.phone.length > 50) {
        issues.push({
          collection: 'families',
          docId: u.id,
          severity: 'error',
          rule: 'validFamily.phone',
          details: `حقل phone غير مطابق (الطول=${typeof raw.phone === 'string' ? raw.phone.length : typeof raw.phone}).`,
        });
      }
      if (typeof raw.address !== 'string' || raw.address.length === 0 || raw.address.length > 250) {
        issues.push({
          collection: 'families',
          docId: u.id,
          severity: 'error',
          rule: 'validFamily.address',
          details: `حقل address غير مطابق (الطول=${typeof raw.address === 'string' ? raw.address.length : typeof raw.address}).`,
        });
      }
      if (!Array.isArray(raw.members) || raw.members.length > 50) {
        issues.push({
          collection: 'families',
          docId: u.id,
          severity: 'error',
          rule: 'validFamily.members',
          details: `حقل members غير صالح أو يتجاوز 50 فردًا (${Array.isArray(raw.members) ? raw.members.length : typeof raw.members}).`,
        });
      }
    }
  }

  if (input.rawPeople && input.plan.personUpdates.length > 0) {
    const rawPersonMap = new Map(input.rawPeople.map((r) => [r.id, r.rawData]));
    for (const u of input.plan.personUpdates) {
      const raw = rawPersonMap.get(u.id);
      if (!raw) continue;

      if (!VALID_DOC_ID_REGEX.test(u.id) || u.id.length > 128) {
        issues.push({
          collection: 'people',
          docId: u.id,
          severity: 'error',
          rule: 'isValidId',
          details: `معرف الفرد "${u.id}" لا يطابق ^[a-zA-Z0-9_-]+$ أو يتجاوز 128 حرفًا.`,
        });
      }
      if (raw.id !== u.id) {
        issues.push({
          collection: 'people',
          docId: u.id,
          severity: 'error',
          rule: 'validPerson.id / incoming.id == existing.id',
          details: `الحقل الداخلي "id" مفقود أو لا يطابق معرف الوثيقة (${String(raw.id)} != ${u.id}).`,
        });
      }
      if (typeof raw.createdAt !== 'string' || raw.createdAt.length === 0) {
        issues.push({
          collection: 'people',
          docId: u.id,
          severity: 'error',
          rule: 'validPerson.createdAt',
          details: 'حقل createdAt مفقود أو ليس نصًا في وثيقة الفرد على الخادم.',
        });
      }
      if (typeof raw.fullName !== 'string' || raw.fullName.length === 0 || raw.fullName.length > 150) {
        issues.push({
          collection: 'people',
          docId: u.id,
          severity: 'error',
          rule: 'validPerson.fullName',
          details: `حقل fullName غير مطابق (الطول=${typeof raw.fullName === 'string' ? raw.fullName.length : typeof raw.fullName}).`,
        });
      }
      const extraKeys = Object.keys(raw).filter((k) => !VALID_PERSON_KEYS.has(k));
      if (extraKeys.length > 0) {
        issues.push({
          collection: 'people',
          docId: u.id,
          severity: 'error',
          rule: 'validPerson.hasOnly',
          details: `حقول غير مدرجة في القاعدة الصارمة القديمة: ${extraKeys.join(', ')}`,
        });
      }
    }
  }

  if (input.rawVisitationNotes && input.plan.visitationUpdates.length > 0) {
    const rawVisMap = new Map(input.rawVisitationNotes.map((r) => [r.id, r.rawData]));
    for (const u of input.plan.visitationUpdates) {
      const raw = rawVisMap.get(u.id);
      if (!raw) continue;

      if (
        typeof raw.serviceGroup === 'string' &&
        u.after.serviceGroup &&
        raw.serviceGroup !== u.after.serviceGroup
      ) {
        issues.push({
          collection: 'visitation_notes',
          docId: u.id,
          severity: 'warning',
          rule: 'visitation_notes.update.serviceGroup_immutable',
          details: `القواعد غير المحدثة تمنع تغيير serviceGroup من "${raw.serviceGroup}" إلى "${u.after.serviceGroup}" حتى للمشرف.`,
        });
      }
      if (typeof raw.servantId !== 'string' || typeof raw.studentId !== 'string') {
        issues.push({
          collection: 'visitation_notes',
          docId: u.id,
          severity: 'warning',
          rule: 'visitation_notes.update.missing_ids',
          details: 'الوثيقة تفتقد servantId أو studentId في البيانات المخزنة على الخادم.',
        });
      }
    }
  }

  return issues;
}

/**
 * Builds collection-grouped operations from a MigrationPlan so a rule rejection
 * in one collection (e.g. visitation_notes) cannot abort commits in another (e.g. people).
 */
export function buildMigrationOperationsList(plan: MigrationPlan): MigrationOperation[] {
  return [
    ...plan.familyUpdates.map((u) => ({
      col: 'families',
      id: u.id,
      data: { serviceGroups: u.after.serviceGroups },
    })),
    ...plan.personUpdates.map((u) => ({
      col: 'people',
      id: u.id,
      data: { serviceGroups: u.after.serviceGroups },
    })),
    ...plan.visitationUpdates.map((u) => ({
      col: 'visitation_notes',
      id: u.id,
      data: {
        ...(u.after.stageId ? { stageId: u.after.stageId } : {}),
        ...(u.after.serviceGroup ? { serviceGroup: u.after.serviceGroup } : {}),
      },
    })),
    ...plan.classUpdates.map((u) => ({
      col: 'classes',
      id: u.id,
      data: { servantNames: u.after.servantNames },
    })),
    ...plan.studentUpdates.map((u) => ({
      col: 'students',
      id: u.id,
      data: { assignedServantName: u.after.assignedServantName },
    })),
  ];
}

/**
 * Executes chunked writes grouped per collection with adaptive error isolation:
 * - Commits valid batches atomically.
 * - If a batch fails, logs the exact raw Firebase error code + message.
 * - Uses 3-point probing to detect collection-wide rejections immediately (no 300 redundant failed RPCs).
 * - Otherwise binary-splits failed chunks to commit valid docs and pinpoint exact failing doc IDs.
 */
export async function executeMigrationOperationsWithIsolation(params: {
  operations: MigrationOperation[];
  chunkSize?: number;
  commitBatch: (ops: MigrationOperation[]) => Promise<void>;
  commitSingle: (op: MigrationOperation) => Promise<void>;
  onProgress?: (completedOps: number, totalOps: number) => void;
  authContext?: { uid: string | null; email: string | null; databaseId?: string };
}): Promise<MigrationExecutionReport> {
  const { operations, commitBatch, commitSingle, onProgress, authContext } = params;
  const chunkSize = Math.max(1, Math.min(params.chunkSize ?? 200, 450));

  // Group strictly per collection so one collection's rules never roll back another collection
  const byCollection = new Map<string, MigrationOperation[]>();
  for (const op of operations) {
    if (!byCollection.has(op.col)) {
      byCollection.set(op.col, []);
    }
    byCollection.get(op.col)!.push(op);
  }

  const topChunks: Array<{ col: string; ops: MigrationOperation[]; batchIndex: number }> = [];
  let runningBatchIdx = 0;
  for (const [col, colOps] of byCollection.entries()) {
    for (let i = 0; i < colOps.length; i += chunkSize) {
      runningBatchIdx++;
      topChunks.push({
        col,
        ops: colOps.slice(i, i + chunkSize),
        batchIndex: runningBatchIdx,
      });
    }
  }

  const totalBatches = topChunks.length;
  let committedOperations = 0;
  let failedOperations = 0;
  let succeededBatches = 0;
  let failedBatches = 0;
  const succeededDocs: Array<{ col: string; id: string }> = [];
  const failedDocs: Array<{ col: string; id: string; code: string; message: string }> = [];
  const errorDetails: MigrationErrorDetail[] = [];
  const errors: string[] = [];

  const collectionSummary: Record<string, { total: number; succeeded: number; failed: number }> = {};
  for (const op of operations) {
    if (!collectionSummary[op.col]) {
      collectionSummary[op.col] = { total: 0, succeeded: 0, failed: 0 };
    }
    collectionSummary[op.col].total++;
  }

  const recordDocSuccess = (op: MigrationOperation) => {
    committedOperations++;
    succeededDocs.push({ col: op.col, id: op.id });
    collectionSummary[op.col].succeeded++;
  };

  const recordDocFailure = (
    op: MigrationOperation,
    errInfo: FirebaseErrorDetails,
    batchIndex: number,
    emitErrorDetail = true
  ) => {
    failedOperations++;
    failedDocs.push({
      col: op.col,
      id: op.id,
      code: errInfo.code,
      message: errInfo.message,
    });
    collectionSummary[op.col].failed++;
    if (emitErrorDetail) {
      errorDetails.push({
        scope: 'document',
        batchIndex,
        collection: op.col,
        docId: op.id,
        code: errInfo.code,
        message: errInfo.message,
        rawError: errInfo.rawError,
        payloadKeys: Object.keys(op.data),
      });
    }
  };

  const bisectOrIsolate = async (chunk: MigrationOperation[], batchIndex: number): Promise<void> => {
    if (chunk.length === 0) return;
    if (chunk.length === 1) {
      const singleOp = chunk[0];
      try {
        await commitSingle(singleOp);
        recordDocSuccess(singleOp);
      } catch (singleErr) {
        const errInfo = extractFirebaseErrorDetails(singleErr);
        recordDocFailure(singleOp, errInfo, batchIndex, true);
      }
      return;
    }

    // Try committing the sub-chunk as a batch first
    try {
      await commitBatch(chunk);
      for (const op of chunk) {
        recordDocSuccess(op);
      }
      return;
    } catch {
      // Sub-chunk failed; split in half recursively
      const mid = Math.ceil(chunk.length / 2);
      await bisectOrIsolate(chunk.slice(0, mid), batchIndex);
      await bisectOrIsolate(chunk.slice(mid), batchIndex);
    }
  };

  for (const item of topChunks) {
    const { col, ops, batchIndex } = item;
    try {
      await commitBatch(ops);
      succeededBatches++;
      for (const op of ops) {
        recordDocSuccess(op);
      }
    } catch (batchErr) {
      failedBatches++;
      const batchErrInfo = extractFirebaseErrorDetails(batchErr);
      errorDetails.push({
        scope: 'batch',
        batchIndex,
        collection: col,
        code: batchErrInfo.code,
        message: batchErrInfo.message,
        rawError: batchErrInfo.rawError,
        affectedDocIds: ops.slice(0, 20).map((o) => o.id),
      });
      errors.push(
        `دفعة #${batchIndex} (${col} - ${ops.length} وثيقة): [${batchErrInfo.code}] ${batchErrInfo.message}`
      );

      // 3-point probe on larger failing batches to detect collection-wide rejections quickly
      if (ops.length >= 6) {
        const midIdx = Math.floor(ops.length / 2);
        const lastIdx = ops.length - 1;
        const probeIndices = [0, midIdx, lastIdx];
        const probeFailures: Array<{ idx: number; err: FirebaseErrorDetails }> = [];
        const probeSucceededIndices = new Set<number>();

        for (const pIdx of probeIndices) {
          const pOp = ops[pIdx];
          try {
            await commitSingle(pOp);
            recordDocSuccess(pOp);
            probeSucceededIndices.add(pIdx);
          } catch (pErr) {
            const pErrInfo = extractFirebaseErrorDetails(pErr);
            recordDocFailure(pOp, pErrInfo, batchIndex, true);
            probeFailures.push({ idx: pIdx, err: pErrInfo });
          }
        }

        const remainingOps = ops.filter((_, idx) => !probeIndices.includes(idx));

        // All 3 probes failed with the exact same systemic error code (e.g. permission-denied / unauthenticated)
        if (
          probeSucceededIndices.size === 0 &&
          probeFailures.length === 3 &&
          probeFailures.every((f) => f.err.code === probeFailures[0].err.code)
        ) {
          const systemicErr = probeFailures[0].err;
          for (const remOp of remainingOps) {
            recordDocFailure(remOp, systemicErr, batchIndex, false);
          }
          errorDetails.push({
            scope: 'batch',
            batchIndex,
            collection: col,
            code: systemicErr.code,
            message: `رفض جماعي على مستوى مجموعة "${col}" (تطابق الفشل في 3 عينات: أول/وسط/آخر وثيقة): ${systemicErr.message}`,
            rawError: systemicErr.rawError,
            affectedDocIds: remainingOps.slice(0, 20).map((o) => o.id),
          });
        } else {
          // Mixed / isolated failure inside the collection batch: bisect remaining docs cleanly
          await bisectOrIsolate(remainingOps, batchIndex);
        }
      } else {
        await bisectOrIsolate(ops, batchIndex);
      }
    }

    onProgress?.(committedOperations, operations.length);
  }

  return {
    committedOperations,
    failedOperations,
    totalBatches,
    succeededBatches,
    failedBatches,
    succeededDocs,
    failedDocs,
    errorDetails,
    errors,
    collectionSummary,
    authContext,
  };
}

