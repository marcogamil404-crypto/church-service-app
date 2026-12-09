/**
 * Pure business logic and calculation helpers for church attendance and administration
 */

import {
  AttendanceEntry,
  AttendanceRecord,
  ClassRoom,
  Family,
  FamilyMember,
  FamilyRelationship,
  MeetingType,
  Person,
  Stage,
  Student,
  TransferRecord,
  User,
  FinancialRecord,
  ChurchTask,
  ChurchEvent,
  Ministry,
  ServiceGroup,
  VisitationFollowUp,
} from '../types/church.ts';

export type { ServiceGroup };


export interface AttendanceStats {
  total: number;
  present: number;
  absent: number;
  excused: number;
  late: number;
  attendancePercentage: number;
}

/**
 * Calculates statistics from a list of attendance entries
 */
export function calculateAttendanceStats(entries: AttendanceEntry[]): AttendanceStats {
  if (!entries || entries.length === 0) {
    return {
      total: 0,
      present: 0,
      absent: 0,
      excused: 0,
      late: 0,
      attendancePercentage: 0,
    };
  }

  let present = 0;
  let absent = 0;
  let excused = 0;
  let late = 0;

  for (const entry of entries) {
    switch (entry.status) {
      case 'present':
        present++;
        break;
      case 'absent':
        absent++;
        break;
      case 'excused':
        excused++;
        break;
      case 'late':
        late++;
        break;
    }
  }

  const total = entries.length;
  // Present + late count as attending for percentage
  const attendedCount = present + late;
  const attendancePercentage = total > 0 ? Math.round((attendedCount / total) * 100) : 0;

  return {
    total,
    present,
    absent,
    excused,
    late,
    attendancePercentage,
  };
}

/**
 * Checks if an attendance record already exists for the given class, date, and meeting type
 */
export function checkDuplicateAttendance(
  records: AttendanceRecord[],
  classId: string,
  date: string,
  meetingType: MeetingType,
  currentRecordId?: string
): AttendanceRecord | undefined {
  return records.find(
    (record) =>
      record.classId === classId &&
      record.date === date &&
      record.meetingType === meetingType &&
      record.id !== currentRecordId
  );
}

/**
 * Generates a deterministic, Firestore-rule-compliant document ID for attendance sheets
 * matching '^[a-zA-Z0-9_-]+$' (max 128 chars) so retries or offline/online concurrent saves
 * target the exact same sheet and prevent duplicate attendance sheets.
 */
export function buildAttendanceRecordId(
  classId: string,
  date: string,
  meetingType: MeetingType | string
): string {
  const cleanPart = (val: string, maxLen: number) =>
    (val || 'na')
      .trim()
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .slice(0, maxLen) || 'na';

  const cPart = cleanPart(classId, 50);
  const dPart = cleanPart(date, 20);
  const mPart = cleanPart(String(meetingType), 30);
  return `rec_${cPart}_${dPart}_${mPart}`.slice(0, 128);
}

/**
 * Checks if a user has permission to manage a given stage or class.
 * CRITICAL RULE:
 * - Only servants with explicit `permissionScope === 'stage_wide'` gain stage-wide class access.
 * - An empty `assignedClassIds` array NEVER grants fallback permissions to all classes in a stage.
 */
export function canUserManage(
  user: User | null,
  stageId: string,
  classId?: string
): boolean {
  if (!user || !user.isActive) return false;
  if (user.role === 'admin') return true;

  const hasAssignedClasses =
    Array.isArray(user.assignedClassIds) && user.assignedClassIds.length > 0;
  const hasAssignedStages =
    Array.isArray(user.assignedStageIds) && user.assignedStageIds.length > 0;
  const isExplicitStageWide = user.permissionScope === 'stage_wide';

  // stage_wide permission ONLY applies to the explicitly assigned stages (matching Firestore rules)
  if (isExplicitStageWide) {
    return hasAssignedStages && Boolean(stageId) && user.assignedStageIds.includes(stageId);
  }

  // classes_only (or legacy undefined scope) ONLY grants access to explicitly assigned classes
  if (!classId) {
    return false;
  }
  return hasAssignedClasses && user.assignedClassIds!.includes(classId);
}

/**
 * Stage to Service Group mapping
 */
export const STAGE_TO_SERVICE_GROUP: Record<string, ServiceGroup> = {
  stage_nursery: 'nursery',
  stage_prim_a: 'primary_a',
  stage_prim_b: 'primary_b',
  stage_prep: 'prep',
  stage_sec: 'sec',
  stage_youth: 'youth',
};

export const SERVICE_GROUP_NAMES: Record<ServiceGroup, string> = {
  nursery: 'حضانة (الملاك الصغير)',
  primary_a: 'ابتدائي أ (الصفوف 1-3)',
  primary_b: 'ابتدائي ب (الصفوف 4-6)',
  prep: 'إعدادي (مارجرجس)',
  sec: 'ثانوي (القديس أثناسيوس)',
  youth: 'جامعة وشباب (الأنبا أنطونيوس)',
  general: 'خدمة عامة',
  primary: 'ابتدائي (عام)',
};

/**
 * Resolves the broader service group for a given stage ID
 */
export function getServiceGroupForStage(stageId?: string): ServiceGroup {
  if (!stageId) return 'general';
  if (STAGE_TO_SERVICE_GROUP[stageId]) {
    return STAGE_TO_SERVICE_GROUP[stageId];
  }
  const s = stageId.toLowerCase();
  if (s.includes('prim_a') || s.includes('primary_a')) return 'primary_a';
  if (s.includes('prim_b') || s.includes('primary_b')) return 'primary_b';
  if (s.includes('prep')) return 'prep';
  if (s.includes('sec')) return 'sec';
  if (s.includes('nur')) return 'nursery';
  if (s.includes('youth') || s.includes('univ')) return 'youth';
  return 'general';
}

/**
 * Resolves all broader service groups that a servant belongs to,
 * based on their assigned stages and classes.
 */
export function getServantServiceGroups(
  user: User | null,
  classes?: ClassRoom[]
): ServiceGroup[] {
  if (!user || !user.isActive) return [];
  if (user.role === 'admin') {
    return ['nursery', 'primary_a', 'primary_b', 'prep', 'sec', 'youth', 'general'];
  }

  const groups = new Set<ServiceGroup>();

  // 1. From assignedServiceGroups explicitly stored on user
  for (const g of user.assignedServiceGroups || []) {
    if (g === 'primary') {
      if (user.assignedStageIds?.includes('stage_prim_a')) groups.add('primary_a');
      if (user.assignedStageIds?.includes('stage_prim_b')) groups.add('primary_b');
      if (!user.assignedStageIds || user.assignedStageIds.length === 0) {
        groups.add('primary_a');
        groups.add('primary_b');
      }
    } else {
      groups.add(g);
    }
  }

  // 2. From assigned stages
  for (const stId of user.assignedStageIds || []) {
    groups.add(getServiceGroupForStage(stId));
  }

  // 3. From assigned classes (find stage of each class)
  if (classes && user.assignedClassIds) {
    for (const cId of user.assignedClassIds) {
      const cls = classes.find((c) => c.id === cId);
      if (cls) {
        groups.add(getServiceGroupForStage(cls.stageId));
      }
    }
  }

  return Array.from(groups);
}

export const CANONICAL_SERVICE_GROUPS: ServiceGroup[] = [
  'nursery',
  'primary_a',
  'primary_b',
  'prep',
  'sec',
  'youth',
  'general',
];

export function normalizeServiceGroups(
  groups?: Array<ServiceGroup | string>,
  assignedStageIds?: string[]
): ServiceGroup[] {
  const result = new Set<ServiceGroup>();
  for (const g of groups || []) {
    if (g === 'primary') {
      if (assignedStageIds?.includes('stage_prim_a')) result.add('primary_a');
      if (assignedStageIds?.includes('stage_prim_b')) result.add('primary_b');
      if (!assignedStageIds || assignedStageIds.length === 0) {
        result.add('primary_a');
        result.add('primary_b');
      }
    } else if (CANONICAL_SERVICE_GROUPS.includes(g as ServiceGroup)) {
      result.add(g as ServiceGroup);
    }
  }
  return CANONICAL_SERVICE_GROUPS.filter((g) => result.has(g));
}

/**
 * Purely derives a family's service groups from linked students (without reading stored family.serviceGroups).
 * Used by non-destructive migration & scope derivation.
 */
export function deriveFamilyServiceGroupsFromLinks(
  family: Family,
  students: Student[]
): ServiceGroup[] {
  const groups = new Set<ServiceGroup>();

  for (const member of family.members || []) {
    if (member.studentId) {
      const st = students.find((s) => s.id === member.studentId);
      if (st) groups.add(getServiceGroupForStage(st.stageId));
    }
    if (member.personId) {
      const st = students.find((s) => s.personId === member.personId);
      if (st) groups.add(getServiceGroupForStage(st.stageId));
    }
  }

  for (const st of students) {
    const parentPhoneMatch =
      st.parentPhone &&
      normalizePhone(st.parentPhone).length >= 7 &&
      (normalizePhone(family.phone) === normalizePhone(st.parentPhone) ||
        normalizePhone(family.secondaryPhone) === normalizePhone(st.parentPhone) ||
        (family.members || []).some((m) => normalizePhone(m.phone) === normalizePhone(st.parentPhone)));
    const parentNameMatch =
      st.parentName &&
      family.headOfHousehold &&
      (family.headOfHousehold.includes(st.parentName) ||
        st.parentName.includes(family.headOfHousehold));
    if (parentPhoneMatch || parentNameMatch) {
      groups.add(getServiceGroupForStage(st.stageId));
    }
  }

  return normalizeServiceGroups(Array.from(groups));
}

/**
 * Resolves the service group(s) associated with a family based on its stored serviceGroups
 * and linked students.
 */
export function getFamilyServiceGroups(
  family: Family,
  students: Student[]
): ServiceGroup[] {
  const combined = new Set<ServiceGroup>(normalizeServiceGroups(family.serviceGroups));
  for (const g of deriveFamilyServiceGroupsFromLinks(family, students)) {
    combined.add(g);
  }
  return normalizeServiceGroups(Array.from(combined));
}

/**
 * Resolves the service group(s) associated with a person based on stored serviceGroups,
 * linked student record, or linked family records.
 */
export function getPersonServiceGroups(
  person: Person,
  students: Student[],
  families: Family[]
): ServiceGroup[] {
  const groups = new Set<ServiceGroup>(normalizeServiceGroups(person.serviceGroups));

  for (const st of students) {
    if (
      st.personId === person.id ||
      (st.fullName && person.fullName && st.fullName.trim() === person.fullName.trim())
    ) {
      groups.add(getServiceGroupForStage(st.stageId));
    }
  }

  for (const fam of families) {
    const hasPerson = (fam.members || []).some(
      (m) =>
        m.personId === person.id ||
        (m.name && person.fullName && m.name.trim() === person.fullName.trim())
    );
    if (hasPerson) {
      for (const fg of getFamilyServiceGroups(fam, students)) {
        groups.add(fg);
      }
    }
  }

  return normalizeServiceGroups(Array.from(groups));
}

/**
 * Checks if a user is permitted to view a given family.
 * - Admin sees all.
 * - Servants see families that have at least one child/member in their permitted service groups.
 */
export function canUserViewFamily(
  user: User | null,
  family: Family,
  students: Student[],
  classes?: ClassRoom[]
): boolean {
  if (!user || !user.isActive) return false;
  if (user.role === 'admin') return true;

  const servantGroups = getServantServiceGroups(user, classes);
  const familyGroups = getFamilyServiceGroups(family, students);

  return familyGroups.some((g) => servantGroups.includes(g));
}

/**
 * Checks if a user is permitted to view a given person.
 * - Admin sees all.
 * - Servants see people linked to students or families in their permitted service groups.
 */
export function canUserViewPerson(
  user: User | null,
  person: Person,
  students: Student[],
  families: Family[],
  classes?: ClassRoom[]
): boolean {
  if (!user || !user.isActive) return false;
  if (user.role === 'admin') return true;

  const servantGroups = getServantServiceGroups(user, classes);
  const personGroups = getPersonServiceGroups(person, students, families);

  return personGroups.some((g) => servantGroups.includes(g));
}

/**
 * Checks if a user is permitted to view a given student (whole service group viewing).
 */
export function canUserViewStudent(
  user: User | null,
  student: Student,
  classes?: ClassRoom[]
): boolean {
  if (!user || !user.isActive) return false;
  if (user.role === 'admin') return true;

  const servantGroups = getServantServiceGroups(user, classes);
  const studentGroup = getServiceGroupForStage(student.stageId);

  return servantGroups.includes(studentGroup);
}

/**
 * Checks if a servant can view / access pastoral notes for a given service group
 */
export function canServantAccessPastoralGroup(
  user: User | null,
  targetServiceGroup: ServiceGroup,
  servantServiceGroups: ServiceGroup[]
): boolean {
  if (!user || !user.isActive) return false;
  if (user.role === 'admin') return true;
  return servantServiceGroups.includes(targetServiceGroup);
}

/**
 * Filters pastoral visitation notes based on service group authorization:
 * - Admin sees all notes.
 * - Servants see notes belonging to students in their permitted service groups (e.g. Primary A, Primary B, Prep, Sec).
 * - Servants always see their own created notes (including legacy notes without serviceGroup!).
 * - Unverified notes (unknown student or missing group) are withheld from non-admins unless authored by them.
 */
export function filterPermittedVisitationNotes(
  notes: VisitationFollowUp[],
  currentUser: User | null,
  students: Student[],
  classes?: ClassRoom[]
): VisitationFollowUp[] {
  if (!currentUser || !currentUser.isActive) return [];
  if (currentUser.role === 'admin') return notes;

  const servantGroups = getServantServiceGroups(currentUser, classes);

  return notes.filter((note) => {
    // 1. Direct ownership: author can always view their own note (even legacy notes without serviceGroup!)
    if (note.servantId === currentUser.id) return true;

    // 2. Resolve serviceGroup: either explicitly stored, or via student/stage lookup
    let serviceGroup = note.serviceGroup;
    if (!serviceGroup || serviceGroup === 'primary') {
      const student = students.find((s) => s.id === note.studentId);
      if (student) {
        serviceGroup = getServiceGroupForStage(student.stageId);
      } else if (note.stageId) {
        serviceGroup = getServiceGroupForStage(note.stageId);
      }
    }

    // 3. If service group cannot be verified, do NOT expose to non-admins by default
    if (!serviceGroup || serviceGroup === 'general') {
      return false;
    }

    // 4. Must match servant's permitted broader service groups
    return servantGroups.includes(serviceGroup);
  });
}

/**
 * Validates whether a user is authorized to transfer a student from source to destination.
 * Requires management rights on BOTH the source class and destination class (or admin).
 */
export function canUserTransferStudent(
  user: User | null,
  fromStageId: string,
  fromClassId: string,
  toStageId: string,
  toClassId: string
): { allowed: boolean; reason?: string } {
  if (!user || !user.isActive) {
    return { allowed: false, reason: 'المستخدم غير نشط أو غير مسجل' };
  }
  if (user.role === 'admin') {
    return { allowed: true };
  }

  // Must have management rights over source class/stage
  const canManageSource = canUserManage(user, fromStageId, fromClassId);
  if (!canManageSource) {
    return {
      allowed: false,
      reason: 'ليس لديك صلاحية نقل المخدوم من فصله الحالي (خارج نطاق إشرافك)',
    };
  }

  // Must have management rights over target class/stage
  const canManageTarget = canUserManage(user, toStageId, toClassId);
  if (!canManageTarget) {
    return {
      allowed: false,
      reason: 'ليس لديك صلاحية على الفصل المنقول إليه المخدوم (يلزم تدخل المشرف العام أو خادم الفصل المستهدف)',
    };
  }

  return { allowed: true };
}

/**
 * Transfers a student to a new stage/class while logging the transfer record in history
 */
export function transferStudent(
  student: Student,
  toStageId: string,
  toClassId: string,
  transferredByServantName: string,
  reason?: string
): Student {
  const transferEntry: TransferRecord = {
    id: `tr_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    date: new Date().toISOString().split('T')[0],
    fromStageId: student.stageId,
    fromClassId: student.classId,
    toStageId,
    toClassId,
    reason: reason || 'ترقية سنوية / نقل فصلي',
    transferredByServantName,
  };

  return {
    ...student,
    stageId: toStageId,
    classId: toClassId,
    statusHistory: [...(student.statusHistory || []), transferEntry],
  };
}

/**
 * Calculates student attendance metrics across all existing records
 */
export function calculateStudentAttendanceMetrics(
  studentId: string,
  records: AttendanceRecord[]
): {
  totalMeetings: number;
  attendedMeetings: number;
  attendancePercentage: number;
  consecutiveAbsences: number;
  recentRecords: { date: string; meetingType: MeetingType; status: string }[];
} {
  // Sort records descending by date
  const sortedRecords = [...records].sort(
    (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
  );

  let totalMeetings = 0;
  let attendedMeetings = 0;
  let consecutiveAbsences = 0;
  let streakBroken = false;
  const recentRecords: { date: string; meetingType: MeetingType; status: string }[] = [];

  for (const record of sortedRecords) {
    const entry = record.entries.find((e) => e.studentId === studentId);
    if (!entry) continue;

    totalMeetings++;
    const isAttended = entry.status === 'present' || entry.status === 'late';
    if (isAttended) {
      attendedMeetings++;
    }

    if (!streakBroken) {
      if (entry.status === 'absent') {
        consecutiveAbsences++;
      } else {
        streakBroken = true;
      }
    }

    recentRecords.push({
      date: record.date,
      meetingType: record.meetingType,
      status: entry.status,
    });
  }

  const attendancePercentage =
    totalMeetings > 0 ? Math.round((attendedMeetings / totalMeetings) * 100) : 0;

  return {
    totalMeetings,
    attendedMeetings,
    attendancePercentage,
    consecutiveAbsences,
    recentRecords: recentRecords.slice(0, 10), // Last 10 records
  };
}

/**
 * Identifies students who need visitation (e.g. 2 or more consecutive absences)
 */
export function findStudentsNeedingVisitation(
  students: Student[],
  records: AttendanceRecord[],
  threshold = 2
): { student: Student; consecutiveAbsences: number }[] {
  return students
    .filter((s) => s.isActive)
    .map((student) => {
      const metrics = calculateStudentAttendanceMetrics(student.id, records);
      return {
        student,
        consecutiveAbsences: metrics.consecutiveAbsences,
      };
    })
    .filter((item) => item.consecutiveAbsences >= threshold)
    .sort((a, b) => b.consecutiveAbsences - a.consecutiveAbsences);
}

/**
 * Calculates age in years from birthDate string (YYYY-MM-DD)
 */
export function getAgeFromBirthDate(birthDate: string): number {
  if (!birthDate) return 0;
  const birth = new Date(birthDate);
  if (isNaN(birth.getTime())) return 0;
  const now = new Date();
  let age = now.getFullYear() - birth.getFullYear();
  const m = now.getMonth() - birth.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < birth.getDate())) {
    age--;
  }
  return Math.max(0, age);
}

/**
 * Returns formatted Arabic label for meeting types
 */
export function getMeetingTypeArabicLabel(type: MeetingType): string {
  switch (type) {
    case 'sunday_school':
      return 'مدارس الأحد';
    case 'liturgy':
      return 'القداس الإلهي';
    case 'bible_study':
      return 'درس الكتاب المقدس';
    case 'prayer_meeting':
      return 'اجتماع الصلاة';
    case 'tasbeha':
      return 'التسبحة الكيهكية / الأسبوعية';
    case 'activity':
      return 'نشاط / يوم روحي';
    default:
      return type;
  }
}

/**
 * Ensures an attendance record sheet cannot contain duplicate entries for the same student
 */
export function deduplicateAttendanceEntries(entries: AttendanceEntry[]): AttendanceEntry[] {
  const seen = new Set<string>();
  const result: AttendanceEntry[] = [];
  for (const entry of entries) {
    if (!seen.has(entry.studentId)) {
      seen.add(entry.studentId);
      result.push(entry);
    }
  }
  return result;
}

/**
 * Arabic labels for family member relationships
 */
export const FAMILY_RELATIONSHIP_LABELS: Record<FamilyRelationship, string> = {
  father: 'أب',
  mother: 'أم',
  son: 'ابن',
  daughter: 'ابنة',
  grandfather: 'جد',
  grandmother: 'جدة',
  brother: 'أخ',
  sister: 'أخت',
  uncle: 'عم / خال',
  aunt: 'عمة / خالة',
  other: 'صلة أخرى',
};

/**
 * Returns formatted Arabic label for a family relationship
 */
export function getFamilyRelationshipArabicLabel(
  relationship: FamilyRelationship,
  customRelationship?: string
): string {
  if (relationship === 'other' && customRelationship?.trim()) {
    return customRelationship.trim();
  }
  return FAMILY_RELATIONSHIP_LABELS[relationship] || relationship;
}

/**
 * Checks if a family record already exists by matching familyName + headOfHousehold or valid phone
 * (Never treats different families as duplicates merely because of a common family name or address,
 * and ignores empty or placeholder phone numbers)
 */
export function checkDuplicateFamily(
  families: Family[],
  familyName: string,
  headOfHousehold: string,
  phone: string,
  excludeFamilyId?: string
): Family | undefined {
  const norm = (s: string) => (s || '').trim().toLowerCase();
  const cleanPhone = phone ? phone.replace(/\D/g, '') : '';
  const hasValidPhone = cleanPhone.length >= 7;

  return families.find((f) => {
    if (f.id === excludeFamilyId) return false;
    const fPhone = f.phone ? f.phone.replace(/\D/g, '') : '';
    // Exact match on familyName + headOfHousehold
    const nameMatch =
      norm(f.familyName) === norm(familyName) &&
      norm(f.headOfHousehold) === norm(headOfHousehold);
    // OR match on valid non-empty phone (>= 7 digits)
    const phoneMatch = hasValidPhone && fPhone.length >= 7 && fPhone === cleanPhone;
    return nameMatch || phoneMatch;
  });
}

/**
 * Sorts families according to the strict Excel order:
 * 1. FIRST: Families living inside Kafr Asaad (الأسر داخل الكفر)
 * 2. SECOND: Families supported by the church outside Kafr Asaad (الأسر التي ترعاها الكنيسة وخارج الكفر)
 * 
 * Within each category:
 * - Preserves the exact original worksheet / import order
 * - Uses [ترتيب_الاستيراد: XXXX] metadata from notes or _ordXXXX_ from ID
 * - Does NOT sort alphabetically or randomly
 */
export function sortFamiliesInExcelOrder(families: Family[]): Family[] {
  return [...families].sort((a, b) => {
    // Determine category: 0 for inside_kafr, 1 for outside_kafr_care
    const isCareA =
      (a.area && (a.area.includes('ترعاهم') || a.area.includes('خارج'))) ||
      (a.notes && (a.notes.includes('ترعاهم') || a.notes.includes('خارج_الكفر'))) ||
      a.id.startsWith('fam_care');

    const isCareB =
      (b.area && (b.area.includes('ترعاهم') || b.area.includes('خارج'))) ||
      (b.notes && (b.notes.includes('ترعاهم') || b.notes.includes('خارج_الكفر'))) ||
      b.id.startsWith('fam_care');

    const catPriorityA = isCareA ? 1 : 0;
    const catPriorityB = isCareB ? 1 : 0;

    if (catPriorityA !== catPriorityB) {
      return catPriorityA - catPriorityB;
    }

    // Within same category, extract import order metadata from notes
    const extractOrder = (fam: Family): number => {
      // 1. Look for [ترتيب_الاستيراد: 0021] or [order: 0021]
      const orderMatch =
        fam.notes?.match(/\[(?:ترتيب_الاستيراد|ترتيب|order|importOrder):\s*(\d+)\]/i) ||
        fam.id?.match(/_ord(\d+)_/i);
      if (orderMatch && orderMatch[1]) {
        return parseInt(orderMatch[1], 10);
      }

      // 2. Look for sheet index _s(\d+)_ in ID
      const sheetMatch = fam.id?.match(/_s(\d+)_/i);
      if (sheetMatch && sheetMatch[1]) {
        return parseInt(sheetMatch[1], 10);
      }

      // 3. Look for family number in familyName: أسرة رقم (\d+)
      const numMatch = fam.familyName?.match(/(?:أسرة|اسرة)\s*رقم\s*(\d+)/);
      if (numMatch && numMatch[1]) {
        return parseInt(numMatch[1], 10);
      }

      return 999999;
    };

    const orderA = extractOrder(a);
    const orderB = extractOrder(b);

    if (orderA !== orderB) {
      return orderA - orderB;
    }

    // Stable tie-breaker
    const timeDiff = (a.createdAt || '').localeCompare(b.createdAt || '');
    if (timeDiff !== 0) return timeDiff;
    return a.id.localeCompare(b.id);
  });
}

/**
 * Sorts people safely on the client without relying on Firestore `orderBy('createdAt')`,
 * ensuring legacy documents missing `createdAt` remain visible to Admin.
 */
export function sortPeopleLocally(people: Person[]): Person[] {
  return [...people].sort((a, b) => {
    const timeDiff = (a.createdAt || '').localeCompare(b.createdAt || '');
    if (timeDiff !== 0) return timeDiff;
    const nameDiff = (a.fullName || '').localeCompare(b.fullName || '', 'ar');
    if (nameDiff !== 0) return nameDiff;
    return (a.id || '').localeCompare(b.id || '');
  });
}

/**
 * Calculates summary statistics for family management
 */
export function calculateFamilyStats(families: Family[]): {
  totalFamilies: number;
  totalMembers: number;
  membersWithBirthDate: number;
  areasCount: number;
} {
  let totalMembers = 0;
  let membersWithBirthDate = 0;
  const areas = new Set<string>();

  for (const f of families) {
    if (f.area?.trim()) {
      areas.add(f.area.trim());
    }
    const mems = f.members || [];
    totalMembers += mems.length;
    for (const m of mems) {
      if (m.birthDate?.trim()) {
        membersWithBirthDate++;
      }
    }
  }

  return {
    totalFamilies: families.length,
    totalMembers,
    membersWithBirthDate,
    areasCount: areas.size,
  };
}

/**
 * Normalizes Arabic text for flexible, typo-tolerant search
 * Unifies Alef variations (أ, إ, آ, ٱ -> ا), Taa Marbouta (ة -> ه), Yaa (ى -> ي), Hamzas, and strips Tashkeel.
 */
export function normalizeArabicText(text?: any): string {
  if (text === null || text === undefined) return '';
  const str = typeof text === 'string' ? text : String(text);
  return str
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '') // remove Arabic diacritics / tashkeel
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ئ/g, 'ء')
    .replace(/ؤ/g, 'ء')
    .replace(/\s+/g, ' ');
}

/**
 * Normalizes phone numbers (removes country codes, spaces, dashes)
 */
export function normalizePhone(phone?: any): string {
  if (phone === null || phone === undefined) return '';
  const str = typeof phone === 'string' ? phone : String(phone);
  let cleaned = str.replace(/\D/g, '');
  if (cleaned.startsWith('0020') && cleaned.length === 14) {
    cleaned = '0' + cleaned.substring(4);
  } else if (cleaned.startsWith('20') && cleaned.length === 12) {
    cleaned = '0' + cleaned.substring(2); // e.g. 2010... -> 010...
  }
  return cleaned;
}

/**
 * Searches the central people collection by name, phone, or national ID
 */
export function searchPeopleList(
  people: Person[],
  query: { name?: string; phone?: string; nationalId?: string }
): Person[] {
  if (!Array.isArray(people)) return [];

  const normName = normalizeArabicText(query?.name);
  const normPhone = normalizePhone(query?.phone);
  const normNatId = (query?.nationalId || '').toString().trim();

  if (!normName && !normPhone && !normNatId) {
    return people;
  }

  return people.filter((person) => {
    if (!person) return false;

    // 1. National ID exact or prefix match
    if (normNatId) {
      if (person.nationalId && String(person.nationalId).includes(normNatId)) {
        return true;
      }
    }

    // 2. Phone match
    if (normPhone) {
      const pPhone = normalizePhone(person.phone);
      const pSecPhone = normalizePhone(person.secondaryPhone);
      if ((pPhone && pPhone.includes(normPhone)) || (pSecPhone && pSecPhone.includes(normPhone))) {
        return true;
      }
    }

    // 3. Name match (Arabic normalized substring match)
    if (normName) {
      const pName = normalizeArabicText(person.fullName);
      if (pName.includes(normName)) {
        return true;
      }
      // Check individual words
      const queryWords = normName.split(' ').filter(Boolean);
      if (queryWords.length > 0 && queryWords.every((word) => pName.includes(word))) {
        return true;
      }
    }

    return false;
  });
}

/**
 * Checks for duplicate person candidates before creation
 */
export function checkDuplicatePerson(
  people: Person[],
  candidate: { fullName: string; nationalId?: string; phone?: string; excludeId?: string }
): { isDuplicate: boolean; matchedPerson?: Person; reason?: string } {
  if (!Array.isArray(people) || !candidate?.fullName) {
    return { isDuplicate: false };
  }

  const normName = normalizeArabicText(candidate.fullName);
  const normPhone = normalizePhone(candidate.phone);
  const normNatId = (candidate.nationalId || '').toString().trim();

  for (const person of people) {
    if (!person || person.id === candidate.excludeId) continue;

    // Strong duplicate: exact National ID match
    if (normNatId && person.nationalId && String(person.nationalId).trim() === normNatId) {
      return {
        isDuplicate: true,
        matchedPerson: person,
        reason: `يوجد شخص مسجل بالفعل بنفس الرقم القومي (${person.fullName}).`,
      };
    }

    // Secondary duplicate: exact normalized Name + same Phone number
    if (normName && normPhone) {
      const pName = normalizeArabicText(person.fullName);
      const pPhone = normalizePhone(person.phone);
      if (pName === normName && pPhone === normPhone) {
        return {
          isDuplicate: true,
          matchedPerson: person,
          reason: `يوجد شخص مسجل بالفعل بنفس الاسم ورقم الهاتف («${person.fullName}»).`,
        };
      }
    }
  }

  return { isDuplicate: false };
}

export interface PersonAssignments {
  student?: {
    student: Student;
    stageName: string;
    className: string;
  };
  servant?: {
    user: User;
    roleLabel: string;
    assignedStages: string[];
  };
  familyMemberships: Array<{
    family: Family;
    member: FamilyMember;
    relationshipLabel: string;
  }>;
}

/**
 * Resolves all active service roles and family memberships for a person
 */
export function getPersonAssignments(
  personId: string,
  students: Student[] = [],
  users: User[] = [],
  families: Family[] = [],
  stages: Stage[] = [],
  classes: ClassRoom[] = []
): PersonAssignments {
  const result: PersonAssignments = {
    familyMemberships: [],
  };

  if (!personId) {
    return result;
  }

  const safeStudents = Array.isArray(students) ? students : [];
  const safeUsers = Array.isArray(users) ? users : [];
  const safeFamilies = Array.isArray(families) ? families : [];
  const safeStages = Array.isArray(stages) ? stages : [];
  const safeClasses = Array.isArray(classes) ? classes : [];

  // 1. Sunday School Student
  const student = safeStudents.find((s) => s?.personId === personId);
  if (student) {
    const stage = safeStages.find((st) => st?.id === student.stageId);
    const cls = safeClasses.find((c) => c?.id === student.classId);
    result.student = {
      student,
      stageName: stage?.name || 'مرحلة غير محددة',
      className: cls?.name || 'فصل غير محدد',
    };
  }

  // 2. Servant / User
  const servant = safeUsers.find((u) => u?.personId === personId);
  if (servant) {
    const stageNames = (servant.assignedStageIds || [])
      .map((id) => safeStages.find((st) => st?.id === id)?.name)
      .filter((n): n is string => Boolean(n));
    result.servant = {
      user: servant,
      roleLabel: servant.role === 'admin' ? 'مشرف عام / أمين خدمة' : 'خادم معتمد',
      assignedStages: stageNames,
    };
  }

  // 3. Family Memberships
  for (const fam of safeFamilies) {
    if (!fam) continue;
    for (const mem of fam.members || []) {
      if (mem?.personId === personId) {
        result.familyMemberships.push({
          family: fam,
          member: mem,
          relationshipLabel: getFamilyRelationshipArabicLabel(
            mem.relationship,
            mem.customRelationship
          ),
        });
      }
    }
  }

  return result;
}

export interface FinancialSummary {
  totalIncome: number;
  totalExpense: number;
  netBalance: number;
  categoryTotals: Record<string, number>;
}

/**
 * Calculates financial summary (total income, total expense, net balance, category breakdown)
 */
export function calculateFinancialSummary(records: FinancialRecord[] = []): FinancialSummary {
  const safeRecords = Array.isArray(records) ? records : [];
  let totalIncome = 0;
  let totalExpense = 0;
  const categoryTotals: Record<string, number> = {};

  for (const rec of safeRecords) {
    if (!rec || typeof rec.amount !== 'number' || isNaN(rec.amount)) continue;
    const amount = Number(rec.amount) || 0;

    if (rec.type === 'income') {
      totalIncome += amount;
    } else if (rec.type === 'expense') {
      totalExpense += amount;
    }

    const cat = rec.category || 'other';
    categoryTotals[cat] = (categoryTotals[cat] || 0) + amount;
  }

  // Round to 2 decimal places safely
  totalIncome = Math.round(totalIncome * 100) / 100;
  totalExpense = Math.round(totalExpense * 100) / 100;
  const netBalance = Math.round((totalIncome - totalExpense) * 100) / 100;

  return {
    totalIncome,
    totalExpense,
    netBalance,
    categoryTotals,
  };
}

/**
 * Filters tasks by status, priority, or assigned servant ID
 */
export function filterChurchTasks(
  tasks: ChurchTask[] = [],
  options?: { status?: string; priority?: string; assigneeId?: string }
): ChurchTask[] {
  const safeTasks = Array.isArray(tasks) ? tasks : [];
  if (!options) return safeTasks;

  return safeTasks.filter((task) => {
    if (!task) return false;
    if (options.status && options.status !== 'all' && task.status !== options.status) {
      return false;
    }
    if (options.priority && options.priority !== 'all' && task.priority !== options.priority) {
      return false;
    }
    if (options.assigneeId && task.assignedToServantId !== options.assigneeId) {
      return false;
    }
    return true;
  });
}

/**
 * Calculates event registration capacity metrics
 */
export function calculateEventMetrics(event?: Partial<ChurchEvent>): {
  registeredCount: number;
  capacity: number;
  remainingSeats: number;
  isFull: boolean;
} {
  const participants = Array.isArray(event?.participantPersonIds) ? event!.participantPersonIds! : [];
  const registeredCount = participants.length;
  const capacity = typeof event?.maxParticipants === 'number' && event.maxParticipants > 0 ? event.maxParticipants : 0;
  const remainingSeats = capacity > 0 ? Math.max(0, capacity - registeredCount) : Infinity;
  const isFull = capacity > 0 && registeredCount >= capacity;

  return {
    registeredCount,
    capacity,
    remainingSeats,
    isFull,
  };
}

/**
 * Calculates unique people enrolled across multiple church ministries
 */
export function countUniqueMinistryParticipants(ministries: Ministry[] = []): {
  totalEnrollments: number;
  uniquePeopleCount: number;
  uniquePersonIds: string[];
} {
  const safeMinistries = Array.isArray(ministries) ? ministries : [];
  let totalEnrollments = 0;
  const personIdsSet = new Set<string>();

  for (const min of safeMinistries) {
    if (!min) continue;
    for (const pId of min.memberPersonIds || []) {
      if (pId) {
        totalEnrollments++;
        personIdsSet.add(pId);
      }
    }
  }

  return {
    totalEnrollments,
    uniquePeopleCount: personIdsSet.size,
    uniquePersonIds: Array.from(personIdsSet),
  };
}


