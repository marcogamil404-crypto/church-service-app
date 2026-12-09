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

export interface RawServerUser extends User {
  rawDocId: string;
  rawInternalId?: string;
  rawUidField?: string;
}

export interface RawServerAdmin {
  id: string;
  rawDocId: string;
  email?: string;
  name?: string;
  assignedAt?: string;
  [key: string]: any;
}

export interface DuplicateAuditDataset {
  users: RawServerUser[];
  admins: RawServerAdmin[];
  stages: Stage[];
  classes: ClassRoom[];
  students: Student[];
  attendanceRecords: AttendanceRecord[];
  visitationNotes: VisitationFollowUp[];
  families: Family[];
  people: Person[];
  ministries: Ministry[];
  events: ChurchEvent[];
  financialRecords: FinancialRecord[];
  assets: ChurchAsset[];
  documents: ChurchDocument[];
  tasks: ChurchTask[];
}

export type UidFormatClassification =
  | 'firebase_auth_uid_doc'
  | 'manual_app_doc_id'
  | 'other_doc_id';

export interface HistoricalReferenceSummary {
  attendanceCreatedOrEditedIds: string[];
  visitationNoteIds: string[];
  ministryResponsibleIds: string[];
  eventOrganizerIds: string[];
  taskAssignedOrCreatedIds: string[];
  financialRecordedOrVerifiedIds: string[];
  documentRecordedIds: string[];
  familyCreatedOrUpdatedIds: string[];
  studentAssignedIds: string[];
  totalHistoricalCount: number;
}

export interface LinkedPersonInspection {
  person: Person;
  matchSource: 'user_person_id' | 'phone_or_name_unlinked';
  referencedByProtectedUser: boolean;
  referencedByOtherUsers: string[];
  referencedByStudents: string[];
  referencedByFamilies: string[];
  referencedByMinistries: string[];
  referencedByEvents: string[];
  referencedByFinancialRecords: string[];
  referencedByAssets: string[];
  referencedByTasks: string[];
  isStrictlyIsolatedToDuplicate: boolean;
  safeToDeletePerson: boolean;
  decisionReason: string;
}

export interface ClassAssignmentRef {
  classId: string;
  className: string;
  stageId: string;
  stageName: string;
  inServantIds: boolean;
  inServantNames: boolean;
}

export interface AdminDocMatch {
  docId: string;
  matchReason: 'same_doc_id' | 'same_email';
  email?: string;
  name?: string;
}

export interface InspectedUserReport {
  slot: 'target_1_marcogamil217' | 'target_2_marcogamil' | 'protected_user_003857' | 'extra_match';
  slotLabel: string;
  user: RawServerUser;
  docId: string;
  explicitUidField: string | null;
  effectiveUidCandidate: string;
  uidClassification: UidFormatClassification;
  uidClassificationLabel: string;
  hasLastLogin: boolean;
  adminMatches: AdminDocMatch[];
  linkedPeople: LinkedPersonInspection[];
  assignedStages: Array<{ id: string; name: string }>;
  assignedClassesByUserField: Array<{ id: string; name: string; stageId: string }>;
  referencedInClasses: ClassAssignmentRef[];
  historicalRefs: HistoricalReferenceSummary;
  sharesDocIdWithProtected: boolean;
  sharesUidFieldWithProtected: boolean;
  sharesEmailWithProtected: boolean;
  sharesPhoneWithProtected: boolean;
  sharesPersonIdWithProtected: boolean;
  sharesWithCurrentAdminSession: boolean;
  blockingReasonsForUserDeletion: string[];
  canSafelyDeleteUserDoc: boolean;
}

export interface AuthCorrelationAnalysis {
  duplicateUsersFound: number;
  targetsShareSameDocId: boolean;
  targetsShareSameExplicitUid: boolean;
  targetsShareSameEmail: boolean;
  targetsShareSamePhone: boolean;
  targetsShareSamePersonId: boolean;
  firebaseAuthUidDocCount: number;
  manualAppDocCount: number;
  anyTargetSharesWithProtected: boolean;
  anyTargetSharesWithCurrentAdmin: boolean;
  relationshipSummaryAr: string;
  protectedComparisonAr: string;
  authDeletionPolicyNoteAr: string;
}

export interface CleanupPlanSummary {
  safeToDeleteUserDocIds: string[];
  safeToDeleteAdminDocIds: string[];
  safeToDeletePersonDocIds: string[];
  classesToRemoveServantIdsFrom: Array<{
    classId: string;
    className: string;
    servantIdsToRemove: string[];
  }>;
  keptUserDocIds: string[];
  keptPersonDocIds: string[];
  preservedHistoricalNotes: string[];
  blockedItems: Array<{ docId: string; reason: string }>;
}

export interface DuplicateServantAuditReport {
  generatedAt: string;
  currentAdminAuthUid: string;
  currentAdminAuthEmail: string;
  totalUsersScanned: number;
  protectedAccounts: InspectedUserReport[];
  duplicateTargets: InspectedUserReport[];
  extraRelatedUsers: InspectedUserReport[];
  unlinkedDuplicatePeople: LinkedPersonInspection[];
  authCorrelation: AuthCorrelationAnalysis;
  cleanupPlan: CleanupPlanSummary;
  isProtectedAccountIntact: boolean;
  reportTextAr: string;
}

export function normalizeHandle(username?: string): string {
  return (username || '').trim().replace(/^@+/, '').toLowerCase();
}

export function normalizeDigitsBasic(input?: string): string {
  if (!input) return '';
  const arabicIndic = '٠١٢٣٤٥٦٧٨٩';
  const easternArabic = '۰۱۲۳۴۵۶۷۸۹';
  let out = '';
  for (const ch of input) {
    const idxA = arabicIndic.indexOf(ch);
    const idxE = easternArabic.indexOf(ch);
    if (idxA !== -1) out += String(idxA);
    else if (idxE !== -1) out += String(idxE);
    else out += ch;
  }
  return out.replace(/\D/g, '');
}

export function normalizePhoneComparable(phone?: string): string {
  const digits = normalizeDigitsBasic(phone);
  if (!digits) return '';
  if (digits.startsWith('20') && digits.length >= 11) {
    return digits.slice(2);
  }
  if (digits.startsWith('0')) {
    return digits.slice(1);
  }
  return digits;
}

export function normalizeEmailComparable(email?: string): string {
  return (email || '').trim().toLowerCase();
}

export function normalizeNameComparable(name?: string): string {
  return (name || '')
    .trim()
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ');
}

export function classifyDocIdFormat(docId: string): {
  classification: UidFormatClassification;
  label: string;
} {
  if (!docId) {
    return { classification: 'other_doc_id', label: 'معرف فارغ غير محدد' };
  }
  if (/^(u_|usr_|user_|servant_|admin_|seed_|tmp_)/i.test(docId)) {
    return {
      classification: 'manual_app_doc_id',
      label: 'معرف مُولّد يدويًا داخل التطبيق (u_...) — ليس مفتاح Firebase Auth UID مباشرًا',
    };
  }
  if (/^[A-Za-z0-9]{20,40}$/.test(docId)) {
    return {
      classification: 'firebase_auth_uid_doc',
      label: 'صيغة Firebase Auth UID قياسية (مرتبط بمفتاح users/{uid} عند تسجيل الدخول)',
    };
  }
  return {
    classification: 'other_doc_id',
    label: 'صيغة معرف غير قياسية في Firestore',
  };
}

function isProtectedUserRecord(user: RawServerUser): boolean {
  const handle = normalizeHandle(user.username);
  const phone = normalizePhoneComparable(user.phone);
  const name = normalizeNameComparable(user.name);

  if (handle === 'user_003857') return true;
  if (phone === '1554003857' || phone.endsWith('1554003857')) return true;
  if (name.includes('ماركو جميل صبحي ونيس')) return true;
  if (user.rawDocId === 'hD1bLpWVMtSGpue8GQVUSsg6kWM2') return true;
  return false;
}

function isTarget1Record(user: RawServerUser): boolean {
  if (isProtectedUserRecord(user)) return false;
  const handle = normalizeHandle(user.username);
  const name = normalizeNameComparable(user.name);
  return handle === 'marcogamil217' || name === 'marko gamil';
}

function isTarget2Record(user: RawServerUser): boolean {
  if (isProtectedUserRecord(user) || isTarget1Record(user)) return false;
  const handle = normalizeHandle(user.username);
  const name = normalizeNameComparable(user.name);
  const phone = normalizePhoneComparable(user.phone);
  const email = normalizeEmailComparable(user.email);

  if (handle === 'marcogamil') return true;
  if (
    (name.includes('ماركو جميل') && !name.includes('صبحي') && !name.includes('ونيس')) &&
    (phone === '1207144317' || email === 'marcogamil217@gmail.com')
  ) {
    return true;
  }
  return false;
}

function isExtraRelatedDuplicate(user: RawServerUser): boolean {
  if (isProtectedUserRecord(user) || isTarget1Record(user) || isTarget2Record(user)) {
    return false;
  }
  const email = normalizeEmailComparable(user.email);
  const phone = normalizePhoneComparable(user.phone);
  return email === 'marcogamil217@gmail.com' || phone === '1207144317';
}

function inspectPersonReferences(
  person: Person,
  matchSource: LinkedPersonInspection['matchSource'],
  dataset: DuplicateAuditDataset,
  targetUserDocIds: Set<string>,
  protectedPersonIds: Set<string>
): LinkedPersonInspection {
  const referencedByProtectedUser =
    protectedPersonIds.has(person.id) ||
    dataset.users.some((u) => isProtectedUserRecord(u) && u.personId === person.id);

  const referencedByOtherUsers = dataset.users
    .filter((u) => !targetUserDocIds.has(u.rawDocId) && u.personId === person.id)
    .map((u) => `${u.name} (@${normalizeHandle(u.username)} / ${u.rawDocId})`);

  const referencedByStudents = dataset.students
    .filter((s) => s.personId === person.id)
    .map((s) => `${s.fullName} (${s.id})`);

  const referencedByFamilies = dataset.families
    .filter((f) => (f.members || []).some((m) => m.personId === person.id))
    .map((f) => `أسرة ${f.familyName} (${f.id})`);

  const referencedByMinistries = dataset.ministries
    .filter((m) => (m.memberPersonIds || []).includes(person.id))
    .map((m) => `${m.name} (${m.id})`);

  const referencedByEvents = dataset.events
    .filter((e) => (e.participantPersonIds || []).includes(person.id))
    .map((e) => `${e.title} (${e.id})`);

  const referencedByFinancialRecords = dataset.financialRecords
    .filter((r) => r.donorPersonId === person.id)
    .map((r) => `${r.description} (${r.id})`);

  const referencedByAssets = dataset.assets
    .filter((a) => a.responsiblePersonId === person.id)
    .map((a) => `${a.name} (${a.id})`);

  const referencedByTasks = dataset.tasks
    .filter((t) => t.assignedToPersonId === person.id)
    .map((t) => `${t.title} (${t.id})`);

  const totalExternalRefs =
    (referencedByProtectedUser ? 1 : 0) +
    referencedByOtherUsers.length +
    referencedByStudents.length +
    referencedByFamilies.length +
    referencedByMinistries.length +
    referencedByEvents.length +
    referencedByFinancialRecords.length +
    referencedByAssets.length +
    referencedByTasks.length;

  const isStrictlyIsolatedToDuplicate = totalExternalRefs === 0;
  const safeToDeletePerson =
    matchSource === 'user_person_id' && isStrictlyIsolatedToDuplicate;

  let decisionReason = 'ملف معزول تمامًا ولا يشير إليه الحساب الصحيح أو أي سجل آخر؛ يمكن حذفه بأمان.';
  if (referencedByProtectedUser) {
    decisionReason = 'ممنوع الحذف: هذا الملف المركزي مرتبط بالحساب الصحيح @user_003857.';
  } else if (!isStrictlyIsolatedToDuplicate) {
    decisionReason = `ممنوع الحذف: ملف الشخص مرتبط بسجلات أخرى في الكنيسة (عدد الارتباطات: ${totalExternalRefs}).`;
  } else if (matchSource === 'phone_or_name_unlinked') {
    decisionReason =
      'ملف شخص غير مربوط بحساب مستخدم عبر personId؛ يوصى بمراجعته يدويًا وعدم حذفه تلقائيًا.';
  }

  return {
    person,
    matchSource,
    referencedByProtectedUser,
    referencedByOtherUsers,
    referencedByStudents,
    referencedByFamilies,
    referencedByMinistries,
    referencedByEvents,
    referencedByFinancialRecords,
    referencedByAssets,
    referencedByTasks,
    isStrictlyIsolatedToDuplicate,
    safeToDeletePerson,
    decisionReason,
  };
}

function collectHistoricalReferences(
  userDocId: string,
  dataset: DuplicateAuditDataset
): HistoricalReferenceSummary {
  const attendanceCreatedOrEditedIds = dataset.attendanceRecords
    .filter((a) => a.recordedByServantId === userDocId || a.lastModifiedById === userDocId)
    .map((a) => a.id);

  const visitationNoteIds = dataset.visitationNotes
    .filter((v) => v.servantId === userDocId)
    .map((v) => v.id);

  const ministryResponsibleIds = dataset.ministries
    .filter((m) => (m.responsibleServantIds || []).includes(userDocId))
    .map((m) => m.id);

  const eventOrganizerIds = dataset.events
    .filter((e) => e.organizerServantId === userDocId)
    .map((e) => e.id);

  const taskAssignedOrCreatedIds = dataset.tasks
    .filter((t) => t.assignedToServantId === userDocId || t.createdBy === userDocId)
    .map((t) => t.id);

  const financialRecordedOrVerifiedIds = dataset.financialRecords
    .filter((f) => f.recordedByUserId === userDocId || f.verifiedBy === userDocId)
    .map((f) => f.id);

  const documentRecordedIds = dataset.documents
    .filter((d) => d.recordedBy === userDocId)
    .map((d) => d.id);

  const familyCreatedOrUpdatedIds = dataset.families
    .filter((f: any) => f.createdBy === userDocId || f.updatedBy === userDocId)
    .map((f) => f.id);

  const studentAssignedIds = dataset.students
    .filter((s) => s.assignedServantId === userDocId)
    .map((s) => s.id);

  const totalHistoricalCount =
    attendanceCreatedOrEditedIds.length +
    visitationNoteIds.length +
    ministryResponsibleIds.length +
    eventOrganizerIds.length +
    taskAssignedOrCreatedIds.length +
    financialRecordedOrVerifiedIds.length +
    documentRecordedIds.length +
    familyCreatedOrUpdatedIds.length +
    studentAssignedIds.length;

  return {
    attendanceCreatedOrEditedIds,
    visitationNoteIds,
    ministryResponsibleIds,
    eventOrganizerIds,
    taskAssignedOrCreatedIds,
    financialRecordedOrVerifiedIds,
    documentRecordedIds,
    familyCreatedOrUpdatedIds,
    studentAssignedIds,
    totalHistoricalCount,
  };
}

export function buildDuplicateServantAuditReport(
  dataset: DuplicateAuditDataset,
  options: {
    currentAdminAuthUid?: string;
    currentAdminAuthEmail?: string;
    generatedAt?: string;
  } = {}
): DuplicateServantAuditReport {
  const generatedAt = options.generatedAt || new Date().toISOString();
  const currentAdminAuthUid = (options.currentAdminAuthUid || '').trim();
  const currentAdminAuthEmail = normalizeEmailComparable(options.currentAdminAuthEmail);

  const protectedRawUsers = dataset.users.filter(isProtectedUserRecord);
  const target1Users = dataset.users.filter(isTarget1Record);
  const target2Users = dataset.users.filter(isTarget2Record);
  const duplicateRawUsers = [...target1Users, ...target2Users];
  const extraRawUsers = dataset.users.filter(isExtraRelatedDuplicate);

  const protectedDocIds = new Set(protectedRawUsers.map((u) => u.rawDocId));
  const protectedUidFields = new Set(
    protectedRawUsers.map((u) => (u.rawUidField || '').trim()).filter(Boolean)
  );
  const protectedEmails = new Set(
    protectedRawUsers.map((u) => normalizeEmailComparable(u.email)).filter(Boolean)
  );
  const protectedPhones = new Set(
    protectedRawUsers.map((u) => normalizePhoneComparable(u.phone)).filter(Boolean)
  );
  const protectedPersonIds = new Set(
    protectedRawUsers.map((u) => (u.personId || '').trim()).filter(Boolean)
  );

  const duplicateDocIds = new Set(duplicateRawUsers.map((u) => u.rawDocId));
  const stageById = new Map(dataset.stages.map((s) => [s.id, s]));

  const inspectOneUser = (
    user: RawServerUser,
    slot: InspectedUserReport['slot'],
    slotLabel: string
  ): InspectedUserReport => {
    const docId = user.rawDocId || user.id;
    const explicitUidField = user.rawUidField ? String(user.rawUidField).trim() : null;
    const effectiveUidCandidate = explicitUidField || docId;
    const { classification, label } = classifyDocIdFormat(docId);

    const userEmail = normalizeEmailComparable(user.email);
    const userPhone = normalizePhoneComparable(user.phone);

    const adminMatches: AdminDocMatch[] = [];
    for (const adm of dataset.admins) {
      const admDocId = adm.rawDocId || adm.id;
      if (admDocId === docId || (explicitUidField && admDocId === explicitUidField)) {
        adminMatches.push({
          docId: admDocId,
          matchReason: 'same_doc_id',
          email: adm.email,
          name: adm.name,
        });
      } else if (userEmail && normalizeEmailComparable(adm.email) === userEmail) {
        adminMatches.push({
          docId: admDocId,
          matchReason: 'same_email',
          email: adm.email,
          name: adm.name,
        });
      }
    }

    const linkedPeople: LinkedPersonInspection[] = [];
    if (user.personId) {
      const p = dataset.people.find((item) => item.id === user.personId);
      if (p) {
        linkedPeople.push(
          inspectPersonReferences(
            p,
            'user_person_id',
            dataset,
            duplicateDocIds,
            protectedPersonIds
          )
        );
      }
    }

    const assignedStages = (user.assignedStageIds || []).map((sid) => ({
      id: sid,
      name: stageById.get(sid)?.name || `مرحلة غير معروفة (${sid})`,
    }));

    const assignedClassesByUserField = (user.assignedClassIds || []).map((cid) => {
      const cls = dataset.classes.find((c) => c.id === cid);
      return {
        id: cid,
        name: cls?.name || `فصل غير معروف (${cid})`,
        stageId: cls?.stageId || '',
      };
    });

    const referencedInClasses: ClassAssignmentRef[] = dataset.classes
      .filter(
        (c) =>
          (c.servantIds || []).includes(docId) ||
          Boolean(c.servantNames && Object.prototype.hasOwnProperty.call(c.servantNames, docId))
      )
      .map((c) => ({
        classId: c.id,
        className: c.name,
        stageId: c.stageId,
        stageName: stageById.get(c.stageId)?.name || c.stageId,
        inServantIds: (c.servantIds || []).includes(docId),
        inServantNames: Boolean(
          c.servantNames && Object.prototype.hasOwnProperty.call(c.servantNames, docId)
        ),
      }));

    const historicalRefs = collectHistoricalReferences(docId, dataset);

    const sharesDocIdWithProtected = protectedDocIds.has(docId);
    const sharesUidFieldWithProtected = Boolean(
      (explicitUidField && (protectedDocIds.has(explicitUidField) || protectedUidFields.has(explicitUidField))) ||
      protectedUidFields.has(docId)
    );
    const sharesEmailWithProtected = Boolean(userEmail && protectedEmails.has(userEmail));
    const sharesPhoneWithProtected = Boolean(userPhone && protectedPhones.has(userPhone));
    const sharesPersonIdWithProtected = Boolean(user.personId && protectedPersonIds.has(user.personId));

    const sharesWithCurrentAdminSession = Boolean(
      (currentAdminAuthUid &&
        (docId === currentAdminAuthUid || explicitUidField === currentAdminAuthUid)) ||
        (currentAdminAuthEmail && userEmail === currentAdminAuthEmail) ||
        docId === 'hD1bLpWVMtSGpue8GQVUSsg6kWM2'
    );

    const blockingReasonsForUserDeletion: string[] = [];
    if (slot === 'protected_user_003857') {
      blockingReasonsForUserDeletion.push('هذا هو الحساب الصحيح المطلوب الحفاظ عليه بالكامل.');
    }
    if (sharesDocIdWithProtected || sharesUidFieldWithProtected) {
      blockingReasonsForUserDeletion.push(
        'خطر حرج: الوثيقة تشترك في Document ID أو UID مع الحساب الصحيح @user_003857.'
      );
    }
    if (sharesEmailWithProtected) {
      blockingReasonsForUserDeletion.push(
        'خطر حرج: الوثيقة تشترك في البريد الإلكتروني مع الحساب الصحيح @user_003857.'
      );
    }
    if (sharesWithCurrentAdminSession) {
      blockingReasonsForUserDeletion.push(
        'خطر حرج: هذا الحساب يطابق جلسة المشرف العام الحالية أو حساب الأدمن الأساسي.'
      );
    }

    const canSafelyDeleteUserDoc =
      (slot === 'target_1_marcogamil217' || slot === 'target_2_marcogamil') &&
      blockingReasonsForUserDeletion.length === 0;

    return {
      slot,
      slotLabel,
      user,
      docId,
      explicitUidField,
      effectiveUidCandidate,
      uidClassification: classification,
      uidClassificationLabel: label,
      hasLastLogin: Boolean(user.lastLogin),
      adminMatches,
      linkedPeople,
      assignedStages,
      assignedClassesByUserField,
      referencedInClasses,
      historicalRefs,
      sharesDocIdWithProtected,
      sharesUidFieldWithProtected,
      sharesEmailWithProtected,
      sharesPhoneWithProtected,
      sharesPersonIdWithProtected,
      sharesWithCurrentAdminSession,
      blockingReasonsForUserDeletion,
      canSafelyDeleteUserDoc,
    };
  };

  const protectedAccounts = protectedRawUsers.map((u) =>
    inspectOneUser(u, 'protected_user_003857', 'السجل الصحيح المحمي (@user_003857)')
  );
  const duplicateTargets = [
    ...target1Users.map((u) =>
      inspectOneUser(u, 'target_1_marcogamil217', 'السجل المكرر الأول (@marcogamil217)')
    ),
    ...target2Users.map((u) =>
      inspectOneUser(u, 'target_2_marcogamil', 'السجل المكرر الثاني (@marcogamil)')
    ),
  ];
  const extraRelatedUsers = extraRawUsers.map((u) =>
    inspectOneUser(u, 'extra_match', 'سجل إضافي يحمل نفس البريد أو الهاتف')
  );

  // Unlinked duplicate people (people docs with matching phone/name not linked via target.personId)
  const linkedPersonIdsAlreadySeen = new Set<string>();
  for (const r of [...protectedAccounts, ...duplicateTargets, ...extraRelatedUsers]) {
    for (const lp of r.linkedPeople) linkedPersonIdsAlreadySeen.add(lp.person.id);
  }
  const unlinkedDuplicatePeople: LinkedPersonInspection[] = dataset.people
    .filter((p) => {
      if (linkedPersonIdsAlreadySeen.has(p.id)) return false;
      const pPhone = normalizePhoneComparable(p.phone);
      const pName = normalizeNameComparable(p.fullName);
      const isProtectedName = pName.includes('ماركو جميل صبحي ونيس');
      if (isProtectedName || protectedPersonIds.has(p.id)) return false;
      return (
        pPhone === '1207144317' ||
        pName === 'marko gamil' ||
        pName === 'ا/ ماركو جميل' ||
        pName === 'ماركو جميل'
      );
    })
    .map((p) =>
      inspectPersonReferences(
        p,
        'phone_or_name_unlinked',
        dataset,
        duplicateDocIds,
        protectedPersonIds
      )
    );

  // Analyze Auth relationship between targets and protected account
  const t1 = duplicateTargets.find((d) => d.slot === 'target_1_marcogamil217');
  const t2 = duplicateTargets.find((d) => d.slot === 'target_2_marcogamil');

  const targetsShareSameDocId = Boolean(t1 && t2 && t1.docId === t2.docId);
  const targetsShareSameExplicitUid = Boolean(
    t1?.explicitUidField && t2?.explicitUidField && t1.explicitUidField === t2.explicitUidField
  );
  const targetsShareSameEmail = Boolean(
    t1 &&
      t2 &&
      normalizeEmailComparable(t1.user.email) &&
      normalizeEmailComparable(t1.user.email) === normalizeEmailComparable(t2.user.email)
  );
  const targetsShareSamePhone = Boolean(
    t1 &&
      t2 &&
      normalizePhoneComparable(t1.user.phone) &&
      normalizePhoneComparable(t1.user.phone) === normalizePhoneComparable(t2.user.phone)
  );
  const targetsShareSamePersonId = Boolean(
    t1?.user.personId && t2?.user.personId && t1.user.personId === t2.user.personId
  );

  const firebaseAuthUidDocCount = duplicateTargets.filter(
    (d) => d.uidClassification === 'firebase_auth_uid_doc'
  ).length;
  const manualAppDocCount = duplicateTargets.filter(
    (d) => d.uidClassification === 'manual_app_doc_id'
  ).length;

  const anyTargetSharesWithProtected = duplicateTargets.some(
    (d) =>
      d.sharesDocIdWithProtected ||
      d.sharesUidFieldWithProtected ||
      d.sharesEmailWithProtected ||
      d.sharesPersonIdWithProtected ||
      d.sharesPhoneWithProtected
  );
  const anyTargetSharesWithCurrentAdmin = duplicateTargets.some(
    (d) => d.sharesWithCurrentAdminSession
  );

  let relationshipSummaryAr = '';
  if (duplicateTargets.length === 0) {
    relationshipSummaryAr = 'لم يتم العثور على السجلين المكررين في مجموعة users على الخادم.';
  } else if (duplicateTargets.length === 1) {
    const only = duplicateTargets[0];
    relationshipSummaryAr =
      `تم العثور على سجل مكرر واحد فقط (${only.docId}) بتصنيف: ${only.uidClassificationLabel}.`;
  } else if (firebaseAuthUidDocCount === 1 && manualAppDocCount === 1) {
    relationshipSummaryAr =
      'السجلان المكرران في Firestore لهما Document ID مختلفان: أحدهما بصيغة Firebase Auth UID (أُنشئ عند تسجيل الدخول بـ Google/البريد)، والآخر بمعرف يدوي داخل التطبيق (u_...) لا يملك مفتاح Auth UID مستقل؛ وبما أن كلاهما يحمل نفس البريد marcogamil217@gmail.com، فهناك على الأكثر حساب دخول Auth واحد مرتبط بهذا البريد وليس حسابين منفصلين (مع ضرورة التأكد النهائي من Firebase Console > Authentication لعدم توفر listUsers بالواجهة).';
  } else if (firebaseAuthUidDocCount === 2) {
    relationshipSummaryAr =
      'كلا السجلين يحملان Document ID بصيغة Firebase Auth UID مختلفة، مما يشير إلى وجود حسابَي دخول مستقلين في Firebase Authentication (مثل تسجيل بمزودين مختلفين أو إعادة إنشاء حساب).';
  } else if (manualAppDocCount === 2) {
    relationshipSummaryAr =
      'كلا السجلين يحملان معرفات يدوية (u_...) ولا يتطابق Document ID أي منهما مع مفتاح Firebase Auth UID مباشرة.';
  } else {
    relationshipSummaryAr =
      `تم رصد ${duplicateTargets.length} سجلًا مكررًا بمعرفات مستقلة (${duplicateTargets.map((d) => d.docId).join('، ')}).`;
  }

  let protectedComparisonAr = '';
  if (protectedAccounts.length === 0) {
    protectedComparisonAr =
      'تنبيه: لم يتم العثور على السجل الصحيح @user_003857 أثناء الفحص — يوصى بالتوقف وعدم الحذف حتى التحقق من وجوده.';
  } else if (anyTargetSharesWithProtected) {
    protectedComparisonAr =
      'تحذير حرج: أحد السجلات المستهدفة يتقاطع في المعرف أو البريد أو الشخص المركزي مع @user_003857؛ تم حجب الحذف التلقائي له.';
  } else {
    const p = protectedAccounts[0];
    protectedComparisonAr =
      `مؤكد من فحص الخادم: السجل الصحيح @user_003857 (Document ID: ${p.docId}، الهاتف: ${p.user.phone || '—'}، البريد: ${p.user.email || 'بدون بريد'}، الملف المركزي: ${p.user.personId || 'بدون'}) مستقل تمامًا ولا يشترك مع أي من السجلين المكررين في UID أو Document ID أو البريد أو الهاتف أو personId.`;
  }

  const authCorrelation: AuthCorrelationAnalysis = {
    duplicateUsersFound: duplicateTargets.length,
    targetsShareSameDocId,
    targetsShareSameExplicitUid,
    targetsShareSameEmail,
    targetsShareSamePhone,
    targetsShareSamePersonId,
    firebaseAuthUidDocCount,
    manualAppDocCount,
    anyTargetSharesWithProtected,
    anyTargetSharesWithCurrentAdmin,
    relationshipSummaryAr,
    protectedComparisonAr,
    authDeletionPolicyNoteAr:
      'لا يتم حذف حساب Firebase Authentication من داخل التطبيق لالتزامه بصلاحيات المتصفح فقط؛ حذف وثائق Firestore ينهي صلاحية الحساب نهائيًا داخل المنظومة وفق firestore.rules، ويمكن حذف حساب marcogamil217@gmail.com لاحقًا يدويًا من Firebase Console > Authentication بعد التحقق أنه مستقل عن بريد وهوية @user_003857.',
  };

  // Build strict cleanup plan
  const safeToDeleteUserDocIds: string[] = [];
  const safeToDeleteAdminDocIdSet = new Set<string>();
  const safeToDeletePersonDocIdSet = new Set<string>();
  const keptPersonDocIdSet = new Set<string>();
  const classRemovalMap = new Map<string, { className: string; servantIdsToRemove: Set<string> }>();
  const preservedHistoricalNotes: string[] = [];
  const blockedItems: Array<{ docId: string; reason: string }> = [];

  for (const target of duplicateTargets) {
    if (!target.canSafelyDeleteUserDoc) {
      blockedItems.push({
        docId: target.docId,
        reason: target.blockingReasonsForUserDeletion.join(' | '),
      });
      continue;
    }

    safeToDeleteUserDocIds.push(target.docId);

    for (const adm of target.adminMatches) {
      if (
        adm.matchReason === 'same_doc_id' &&
        !protectedDocIds.has(adm.docId) &&
        adm.docId !== currentAdminAuthUid &&
        adm.docId !== 'hD1bLpWVMtSGpue8GQVUSsg6kWM2'
      ) {
        safeToDeleteAdminDocIdSet.add(adm.docId);
      } else if (adm.matchReason === 'same_email') {
        blockedItems.push({
          docId: `admins/${adm.docId}`,
          reason: `تطابق بالبريد فقط وليس بالمعرف؛ يترك للمراجعة اليدوية ولا يحذف تلقائيًا.`,
        });
      }
    }

    for (const lp of target.linkedPeople) {
      if (lp.safeToDeletePerson) {
        safeToDeletePersonDocIdSet.add(lp.person.id);
      } else {
        keptPersonDocIdSet.add(lp.person.id);
        preservedHistoricalNotes.push(`الإبقاء على ملف الشخص people/${lp.person.id} (${lp.person.fullName}): ${lp.decisionReason}`);
      }
    }

    for (const clsRef of target.referencedInClasses) {
      const existingEntry = classRemovalMap.get(clsRef.classId) || {
        className: clsRef.className,
        servantIdsToRemove: new Set<string>(),
      };
      existingEntry.servantIdsToRemove.add(target.docId);
      classRemovalMap.set(clsRef.classId, existingEntry);
    }

    if (target.historicalRefs.totalHistoricalCount > 0) {
      preservedHistoricalNotes.push(
        `الاحتفاظ بـ ${target.historicalRefs.totalHistoricalCount} سجل تاريخي مرتبط بمعرف ${target.docId} دون حذف (حضور: ${target.historicalRefs.attendanceCreatedOrEditedIds.length}، افتقاد: ${target.historicalRefs.visitationNoteIds.length}، خدمات: ${target.historicalRefs.ministryResponsibleIds.length}، فعاليات: ${target.historicalRefs.eventOrganizerIds.length}، مهام: ${target.historicalRefs.taskAssignedOrCreatedIds.length}، مالية: ${target.historicalRefs.financialRecordedOrVerifiedIds.length}، مستندات: ${target.historicalRefs.documentRecordedIds.length}، أسر: ${target.historicalRefs.familyCreatedOrUpdatedIds.length}، طلاب: ${target.historicalRefs.studentAssignedIds.length}).`
      );
    }
  }

  for (const unlinked of unlinkedDuplicatePeople) {
    keptPersonDocIdSet.add(unlinked.person.id);
    preservedHistoricalNotes.push(
      `الإبقاء على ملف الشخص غير المربوط people/${unlinked.person.id} (${unlinked.person.fullName}) للمراجعة اليدوية.`
    );
  }

  const cleanupPlan: CleanupPlanSummary = {
    safeToDeleteUserDocIds,
    safeToDeleteAdminDocIds: Array.from(safeToDeleteAdminDocIdSet),
    safeToDeletePersonDocIds: Array.from(safeToDeletePersonDocIdSet),
    classesToRemoveServantIdsFrom: Array.from(classRemovalMap.entries()).map(
      ([classId, entry]) => ({
        classId,
        className: entry.className,
        servantIdsToRemove: Array.from(entry.servantIdsToRemove),
      })
    ),
    keptUserDocIds: protectedAccounts.map((p) => p.docId),
    keptPersonDocIds: Array.from(
      new Set([
        ...Array.from(protectedPersonIds),
        ...Array.from(keptPersonDocIdSet),
      ])
    ),
    preservedHistoricalNotes,
    blockedItems,
  };

  const isProtectedAccountIntact =
    protectedAccounts.length >= 1 &&
    !cleanupPlan.safeToDeleteUserDocIds.some((id) => protectedDocIds.has(id)) &&
    !cleanupPlan.safeToDeletePersonDocIds.some((pid) => protectedPersonIds.has(pid));

  const lines: string[] = [
    `تقرير فحص تكرار الخدام — تاريخ: ${generatedAt}`,
    `إجمالي الحسابات المفحوصة في users: ${dataset.users.length}`,
    '',
    '=== 1. الحساب الصحيح المحمي (@user_003857) ===',
    ...(protectedAccounts.length === 0
      ? ['- غير موجود في users!']
      : protectedAccounts.map(
          (p) =>
            `- الاسم: ${p.user.name} | @${p.user.username} | DocID: ${p.docId} | Explicit UID: ${p.explicitUidField || 'لا يوجد (DocID هو المفتاح)'} | PersonID: ${p.user.personId || 'لا يوجد'} | المراحل: ${p.assignedStages.map((s) => s.name).join('، ') || 'لا يوجد'} | الفصول المسندة (users): ${p.assignedClassesByUserField.map((c) => c.name).join('، ') || 'لا يوجد'} | الفصول المرتبطة (classes): ${p.referencedInClasses.map((c) => c.className).join('، ') || 'لا يوجد'}`
        )),
    '',
    '=== 2. السجلان المكرران المستهدفان ===',
    ...(duplicateTargets.length === 0
      ? ['- لم يتم العثور على سجلات مطابقة.']
      : duplicateTargets.map(
          (d) =>
            `- [${d.slotLabel}] الاسم: ${d.user.name} | @${d.user.username} | DocID: ${d.docId} | Explicit UID: ${d.explicitUidField || 'لا يوجد'} | تصنيف المعرف: ${d.uidClassificationLabel} | البريد: ${d.user.email || '—'} | الهاتف: ${d.user.phone || '—'} | PersonID: ${d.user.personId || 'لا يوجد'} | admins: ${d.adminMatches.length} | مراجع تاريخية: ${d.historicalRefs.totalHistoricalCount} | آمن للحذف: ${d.canSafelyDeleteUserDoc ? 'نعم' : 'ممنوع'}`
        )),
    '',
    '=== 3. تحليل Firebase Authentication والتقاطع ===',
    `- العلاقة بين المكررين: ${authCorrelation.relationshipSummaryAr}`,
    `- المقارنة مع @user_003857: ${authCorrelation.protectedComparisonAr}`,
    `- سياسة Auth: ${authCorrelation.authDeletionPolicyNoteAr}`,
    '',
    '=== 4. خطة التنظيف المعتمدة (بدون تنفيذ تلقائي) ===',
    `- وثائق users الموصى بحذفها: ${cleanupPlan.safeToDeleteUserDocIds.join('، ') || 'لا يوجد'}`,
    `- وثائق admins الموصى بحذفها: ${cleanupPlan.safeToDeleteAdminDocIds.join('، ') || 'لا يوجد'}`,
    `- وثائق people المعزولة الموصى بحذفها: ${cleanupPlan.safeToDeletePersonDocIds.join('، ') || 'لا يوجد'}`,
    `- فصول سيتم إزالة معرف التكرار من servantIds فيها: ${cleanupPlan.classesToRemoveServantIdsFrom.map((c) => `${c.className} (${c.classId})`).join('، ') || 'لا يوجد'}`,
    `- سجلات محفوظة / ملاحظات تاريخية: ${cleanupPlan.preservedHistoricalNotes.join(' | ') || 'لا يوجد'}`,
  ];

  return {
    generatedAt,
    currentAdminAuthUid,
    currentAdminAuthEmail,
    totalUsersScanned: dataset.users.length,
    protectedAccounts,
    duplicateTargets,
    extraRelatedUsers,
    unlinkedDuplicatePeople,
    authCorrelation,
    cleanupPlan,
    isProtectedAccountIntact,
    reportTextAr: lines.join('\n'),
  };
}
