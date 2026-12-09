/**
 * Shared Pure Validation, Age Calculation, Stage Comparison & Data Issues Reporting Logic
 * كنيسة السيدة العذراء والملاك ميخائيل بكفر أسعد
 *
 * Pure TypeScript module (zero React / Firebase imports) usable across:
 * - React UI forms
 * - ChurchContext save & Outbox flows
 * - Node unit tests (`node:test`)
 */

import {
  ClassRoom,
  DataIssueCategory,
  DataIssueField,
  DataIssueRecord,
  Stage,
  Student,
  User,
} from '../types/church.ts';
import { canUserViewStudent, normalizeArabicText } from './churchLogic.ts';

export const NATIONAL_ID_ERROR_MSG =
  'الرقم القومي لازم يكون 14 رقم وفيه تاريخ ميلاد صحيح';

export const PARENT_PHONE_ERROR_MSG =
  'رقم التليفون لازم 11 رقم ويبدأ بـ 010 أو 011 أو 012 أو 015';

export const STAGE_AGE_WARNING_MSG = 'العمر مش مناسب للمرحلة';

export const DATA_ISSUES_REPORT_TITLE = 'بيانات ناقصة أو غير صحيحة';

export interface NationalIdValidationResult {
  isEmpty: boolean;
  isValid: boolean;
  normalized: string;
  birthDate?: string; // YYYY-MM-DD
  error?: string;
}

export interface EgyptianPhoneValidationResult {
  isEmpty: boolean;
  isValid: boolean;
  normalized: string;
  error?: string;
}

export interface StageAgeRange {
  min: number;
  max: number;
  label: string;
}

export interface StageAgeCheckResult {
  isMismatch: boolean;
  age: number | null;
  stageRange: StageAgeRange | null;
  warning?: string;
}

export interface StudentDataIssueReportRow {
  student: Student;
  stageName: string;
  className: string;
  age: number | null;
  issues: DataIssueRecord[];
  hasMissing: boolean;
  hasInvalid: boolean;
  hasWarning: boolean;
  primaryCategory: DataIssueCategory;
}

export interface StudentDataIssuesReport {
  title: string;
  rows: StudentDataIssueReportRow[];
  totalStudentsWithIssues: number;
  missingCount: number;
  invalidCount: number;
  warningCount: number;
}

const ARABIC_INDIC_MAP: Record<string, string> = {
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
  '۰': '0',
  '۱': '1',
  '۲': '2',
  '۳': '3',
  '۴': '4',
  '۵': '5',
  '۶': '6',
  '۷': '7',
  '۸': '8',
  '۹': '9',
};

/**
 * Converts Arabic-Indic (٠-٩) and Eastern Arabic/Persian (۰-۹) digits to English ASCII digits (0-9).
 */
export function normalizeDigitsToEnglish(input: unknown): string {
  if (input === null || input === undefined) return '';
  return String(input)
    .replace(/[٠-٩۰-۹]/g, (ch) => ARABIC_INDIC_MAP[ch] ?? ch)
    .trim();
}

/**
 * Checks whether a Gregorian year is a leap year.
 */
export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/**
 * Returns the exact number of days in a Gregorian calendar month (1-12).
 */
export function getDaysInMonth(year: number, month: number): number {
  if (month < 1 || month > 12) return 0;
  switch (month) {
    case 2:
      return isLeapYear(year) ? 29 : 28;
    case 4:
    case 6:
    case 9:
    case 11:
      return 30;
    default:
      return 31;
  }
}

/**
 * Validates an Egyptian National ID (14 digits):
 * - Empty value IS allowed (treated as missing data in dataIssues, not a blocking error)
 * - Auto-converts Arabic/Persian digits to English digits
 * - Must be exact 14 digits
 * - Must start with 2 (1900s) or 3 (2000s)
 * - Rejects repeated identical digits (e.g. 00000000000000, 22222222222222, 21111111111111, 31111111111111)
 * - Digits 2..7 (YYMMDD) must form a valid calendar date including leap-year Feb checks
 */
export function normalizeAndValidateNationalId(input: unknown): NationalIdValidationResult {
  const normalized = normalizeDigitsToEnglish(input).replace(/\s+/g, '');

  if (!normalized) {
    return {
      isEmpty: true,
      isValid: true,
      normalized: '',
    };
  }

  if (!/^\d{14}$/.test(normalized)) {
    return {
      isEmpty: false,
      isValid: false,
      normalized,
      error: NATIONAL_ID_ERROR_MSG,
    };
  }

  const centuryDigit = normalized[0];
  if (centuryDigit !== '2' && centuryDigit !== '3') {
    return {
      isEmpty: false,
      isValid: false,
      normalized,
      error: NATIONAL_ID_ERROR_MSG,
    };
  }

  // Reject uniform digits (00000000000000, 22222222222222, 33333333333333, etc.)
  // and repeated trailing digit after century prefix (e.g. 21111111111111, 30000000000000)
  if (/^(\d)\1{13}$/.test(normalized) || /^[23](\d)\1{12}$/.test(normalized)) {
    return {
      isEmpty: false,
      isValid: false,
      normalized,
      error: NATIONAL_ID_ERROR_MSG,
    };
  }

  const yy = Number(normalized.slice(1, 3));
  const month = Number(normalized.slice(3, 5));
  const day = Number(normalized.slice(5, 7));

  const year = (centuryDigit === '2' ? 1900 : 2000) + yy;
  const maxDay = getDaysInMonth(year, month);

  if (month < 1 || month > 12 || day < 1 || day > maxDay) {
    return {
      isEmpty: false,
      isValid: false,
      normalized,
      error: NATIONAL_ID_ERROR_MSG,
    };
  }

  const birthDate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

  return {
    isEmpty: false,
    isValid: true,
    normalized,
    birthDate,
  };
}

/**
 * Normalizes an Egyptian mobile phone number:
 * - Converts Arabic/Persian digits to English ASCII digits
 * - Strips internal whitespace
 * - If input is 10 valid digits missing leading zero (`^1[0125]\d{8}$`), prepends `0` -> 11 digits
 * - Leaves non-digit symbols untouched so validation explicitly rejects them
 */
export function normalizeEgyptianPhone(input: unknown): string {
  const cleaned = normalizeDigitsToEnglish(input).replace(/\s+/g, '');
  if (!cleaned) return '';
  if (/^1[0125]\d{8}$/.test(cleaned)) {
    return `0${cleaned}`;
  }
  return cleaned;
}

/**
 * Validates an Egyptian mobile phone number:
 * - Must match `^01[0125]\d{8}$` (11 digits starting with 010, 011, 012, 015)
 * - Auto-prepends leading `0` when 10 digits start with `10`, `11`, `12`, `15`
 * - Rejects empty (when required), 0, 00, <10 digits, >11 digits, symbols, letters, or prefixes like 013/014
 */
export function validateEgyptianPhone(
  input: unknown,
  options: { required?: boolean } = {}
): EgyptianPhoneValidationResult {
  const { required = true } = options;
  const normalized = normalizeEgyptianPhone(input);

  if (!normalized) {
    return {
      isEmpty: true,
      isValid: !required,
      normalized: '',
      ...(required ? { error: PARENT_PHONE_ERROR_MSG } : {}),
    };
  }

  if (!/^01[0125]\d{8}$/.test(normalized)) {
    return {
      isEmpty: false,
      isValid: false,
      normalized,
      error: PARENT_PHONE_ERROR_MSG,
    };
  }

  return {
    isEmpty: false,
    isValid: true,
    normalized,
  };
}

/**
 * Calculates calendar-accurate age in years from a YYYY-MM-DD birth date string.
 * Returns null if missing, malformed, impossible calendar date, or in the future relative to `today`.
 */
export function calculateAgeFromBirthDateString(
  birthDate?: string | null,
  today: Date = new Date()
): number | null {
  if (!birthDate || typeof birthDate !== 'string') return null;
  const trimmed = normalizeDigitsToEnglish(birthDate);
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(trimmed);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  const maxDay = getDaysInMonth(year, month);
  if (year < 1900 || month < 1 || month > 12 || day < 1 || day > maxDay) {
    return null;
  }

  const todayYear = today.getFullYear();
  const todayMonth = today.getMonth() + 1;
  const todayDay = today.getDate();

  if (
    year > todayYear ||
    (year === todayYear && month > todayMonth) ||
    (year === todayYear && month === todayMonth && day > todayDay)
  ) {
    return null;
  }

  let age = todayYear - year;
  if (todayMonth < month || (todayMonth === month && todayDay < day)) {
    age -= 1;
  }

  return Math.max(0, age);
}

/**
 * Computes the student's age automatically:
 * 1. Priority 1: Extract birthdate from valid National ID (if present and valid)
 * 2. Fallback: Use explicit `birthDate` (YYYY-MM-DD)
 */
export function calculateStudentAge(params: {
  nationalId?: string | null;
  birthDate?: string | null;
  today?: Date;
}): {
  age: number | null;
  birthDateSource: 'nationalId' | 'birthDate' | null;
  resolvedBirthDate: string | null;
} {
  const { nationalId, birthDate, today = new Date() } = params;

  const nidRes = normalizeAndValidateNationalId(nationalId);
  if (!nidRes.isEmpty && nidRes.isValid && nidRes.birthDate) {
    const nidAge = calculateAgeFromBirthDateString(nidRes.birthDate, today);
    if (nidAge !== null) {
      return {
        age: nidAge,
        birthDateSource: 'nationalId',
        resolvedBirthDate: nidRes.birthDate,
      };
    }
  }

  const fallbackAge = calculateAgeFromBirthDateString(birthDate, today);
  if (fallbackAge !== null) {
    return {
      age: fallbackAge,
      birthDateSource: 'birthDate',
      resolvedBirthDate: normalizeDigitsToEnglish(birthDate),
    };
  }

  return {
    age: null,
    birthDateSource: null,
    resolvedBirthDate: null,
  };
}

/**
 * Resolves expected age bounds for a church stage.
 */
export function getStageAgeRange(stageId?: string, stages?: Stage[]): StageAgeRange | null {
  if (!stageId) return null;

  switch (stageId) {
    case 'stage_nursery':
      return { min: 3, max: 6, label: '3–6 سنوات' };
    case 'stage_prim_a':
      return { min: 6, max: 10, label: '6–10 سنوات' };
    case 'stage_prim_b':
      return { min: 9, max: 13, label: '9–13 سنة' };
    case 'stage_prep':
      return { min: 12, max: 16, label: '12–16 سنة' };
    case 'stage_sec':
      return { min: 15, max: 19, label: '15–19 سنة' };
    case 'stage_youth':
      return { min: 18, max: 35, label: '18–35 سنة' };
  }

  const stageObj = stages?.find((s) => s.id === stageId);
  const rawName = normalizeArabicText(`${stageId} ${stageObj?.code || ''} ${stageObj?.name || ''}`);

  if (/(حضان|نيرسر|nurser|kg)/.test(rawName)) {
    return { min: 3, max: 6, label: '3–6 سنوات' };
  }
  if (/(ابتدائي ا|prim_a|primary_a|1-3|اولى.*ثالث|الصفوف 1)/.test(rawName)) {
    return { min: 6, max: 10, label: '6–10 سنوات' };
  }
  if (/(ابتدائي ب|prim_b|primary_b|4-6|رابع.*سادس|الصفوف 4)/.test(rawName)) {
    return { min: 9, max: 13, label: '9–13 سنة' };
  }
  if (/(ابتدائي|prim)/.test(rawName)) {
    return { min: 6, max: 13, label: '6–13 سنة' };
  }
  if (/(اعداد|prep)/.test(rawName)) {
    return { min: 12, max: 16, label: '12–16 سنة' };
  }
  if (/(ثانو|sec)/.test(rawName)) {
    return { min: 15, max: 19, label: '15–19 سنة' };
  }
  if (/(جامع|شباب|youth|univ)/.test(rawName)) {
    return { min: 18, max: 35, label: '18–35 سنة' };
  }

  return null;
}

/**
 * Checks whether a student's calculated age matches their assigned stage's expected range.
 * Returns a non-blocking warning (`"العمر مش مناسب للمرحلة"`) when outside the range.
 */
export function checkStageAgeMatch(params: {
  age: number | null;
  stageId?: string;
  stages?: Stage[];
}): StageAgeCheckResult {
  const { age, stageId, stages } = params;
  const stageRange = getStageAgeRange(stageId, stages);

  if (age === null || !stageRange) {
    return { isMismatch: false, age, stageRange };
  }

  const isMismatch = age < stageRange.min || age > stageRange.max;
  return {
    isMismatch,
    age,
    stageRange,
    ...(isMismatch ? { warning: STAGE_AGE_WARNING_MSG } : {}),
  };
}

/**
 * Evaluates a student record's data quality issues cleanly (pure, read-only, no DB writes).
 */
export function evaluateStudentDataIssues(
  student: Partial<Student>,
  stages?: Stage[],
  today: Date = new Date()
): DataIssueRecord[] {
  const issues: DataIssueRecord[] = [];

  // 1. National ID
  const nidRes = normalizeAndValidateNationalId(student.nationalId);
  if (nidRes.isEmpty) {
    issues.push({
      field: 'nationalId',
      code: 'missing_national_id',
      category: 'missing',
      message: 'الرقم القومي غير مسجل',
    });
  } else if (!nidRes.isValid) {
    issues.push({
      field: 'nationalId',
      code: 'invalid_national_id',
      category: 'invalid',
      message: NATIONAL_ID_ERROR_MSG,
    });
  }

  // 2. Parent Phone
  const parentPhoneRes = validateEgyptianPhone(student.parentPhone, { required: true });
  if (parentPhoneRes.isEmpty) {
    issues.push({
      field: 'parentPhone',
      code: 'missing_parent_phone',
      category: 'missing',
      message: 'رقم هاتف ولي الأمر غير مسجل',
    });
  } else if (!parentPhoneRes.isValid) {
    issues.push({
      field: 'parentPhone',
      code: 'invalid_parent_phone',
      category: 'invalid',
      message: PARENT_PHONE_ERROR_MSG,
    });
  }

  // 3. Optional Student Phone (if provided)
  const studentPhoneRes = validateEgyptianPhone(student.phone, { required: false });
  if (!studentPhoneRes.isEmpty && !studentPhoneRes.isValid) {
    issues.push({
      field: 'phone',
      code: 'invalid_student_phone',
      category: 'invalid',
      message: PARENT_PHONE_ERROR_MSG,
    });
  }

  // 4. Birth Date / Age
  const ageInfo = calculateStudentAge({
    nationalId: student.nationalId,
    birthDate: student.birthDate,
    today,
  });
  if (ageInfo.age === null) {
    issues.push({
      field: 'birthDate',
      code: 'missing_birth_date',
      category: 'missing',
      message: 'تاريخ الميلاد غير مسجل أو غير صالح',
    });
  }

  // 5. Stage vs Age comparison (non-blocking warning)
  const stageCheck = checkStageAgeMatch({
    age: ageInfo.age,
    stageId: student.stageId,
    stages,
  });
  if (stageCheck.isMismatch) {
    issues.push({
      field: 'stageAge',
      code: 'stage_age_mismatch',
      category: 'warning',
      message: STAGE_AGE_WARNING_MSG,
    });
  }

  return issues;
}

/**
 * Validates, normalizes, and stamps `dataIssues` on a Student object prior to saving/queuing.
 * - Normalizes Arabic digits in nationalId, parentPhone, and optional phone
 * - Auto-prepends leading `0` for 10-digit Egyptian mobile numbers
 * - Allows empty nationalId (records it in `dataIssues`)
 * - Throws exact Arabic error message on invalid non-empty nationalId or missing/invalid parentPhone or invalid non-empty phone
 * - Does NOT block on stage age mismatch (`warning` recorded in `dataIssues`)
 */
export function prepareStudentPayloadForSave(
  student: Student,
  stages?: Stage[],
  options: { hadExistingNationalId?: boolean; today?: Date } = {}
): Student {
  const { hadExistingNationalId = false, today = new Date() } = options;

  const nidRes = normalizeAndValidateNationalId(student.nationalId);
  if (!nidRes.isEmpty && !nidRes.isValid) {
    throw new Error(NATIONAL_ID_ERROR_MSG);
  }

  const parentPhoneRes = validateEgyptianPhone(student.parentPhone, { required: true });
  if (!parentPhoneRes.isValid) {
    throw new Error(PARENT_PHONE_ERROR_MSG);
  }

  const studentPhoneRes = validateEgyptianPhone(student.phone, { required: false });
  if (!studentPhoneRes.isValid) {
    throw new Error(PARENT_PHONE_ERROR_MSG);
  }

  const normalizedStudent: Student = {
    ...student,
    nationalId: nidRes.isEmpty ? (hadExistingNationalId ? '' : undefined) : nidRes.normalized,
    parentPhone: parentPhoneRes.normalized,
    phone: studentPhoneRes.normalized,
  };

  if (normalizedStudent.nationalId === undefined) {
    delete normalizedStudent.nationalId;
  }

  const dataIssues = evaluateStudentDataIssues(normalizedStudent, stages, today);
  return {
    ...normalizedStudent,
    dataIssues,
  };
}

export function getDataIssueFieldArabicLabel(field: DataIssueField): string {
  switch (field) {
    case 'nationalId':
      return 'الرقم القومي';
    case 'parentPhone':
      return 'هاتف ولي الأمر';
    case 'phone':
      return 'هاتف المخدوم';
    case 'birthDate':
      return 'تاريخ الميلاد';
    case 'stageAge':
      return 'العمر والمرحلة';
    default:
      return field;
  }
}

export function getDataIssueCategoryArabicLabel(category: DataIssueCategory): string {
  switch (category) {
    case 'missing':
      return 'ناقصة';
    case 'invalid':
      return 'غير صحيحة';
    case 'warning':
      return 'تنبيه عمر';
    default:
      return category;
  }
}

/**
 * Generates the read-only "بيانات ناقصة أو غير صحيحة" report across all permitted students,
 * inspecting BOTH stored records and legacy records without `dataIssues` (zero DB writes).
 */
export function buildStudentDataIssuesReport(
  students: Student[],
  stages: Stage[],
  classes: ClassRoom[],
  currentUser: User | null,
  today: Date = new Date()
): StudentDataIssuesReport {
  const safeStudents = Array.isArray(students) ? students : [];
  const safeStages = Array.isArray(stages) ? stages : [];
  const safeClasses = Array.isArray(classes) ? classes : [];

  const stageMap = new Map(safeStages.map((s) => [s.id, s]));
  const classMap = new Map(safeClasses.map((c) => [c.id, c]));

  const rows: StudentDataIssueReportRow[] = [];
  let missingCount = 0;
  let invalidCount = 0;
  let warningCount = 0;

  for (const student of safeStudents) {
    if (!canUserViewStudent(currentUser, student, safeClasses)) continue;

    // Live inspection guarantees legacy records (without stored dataIssues) are accurately flagged
    // and avoids showing stale stored issues once data is fixed, with ZERO database writes.
    const issues = evaluateStudentDataIssues(student, safeStages, today);
    if (issues.length === 0) continue;

    const hasMissing = issues.some((i) => i.category === 'missing');
    const hasInvalid = issues.some((i) => i.category === 'invalid');
    const hasWarning = issues.some((i) => i.category === 'warning');

    if (hasMissing) missingCount++;
    if (hasInvalid) invalidCount++;
    if (hasWarning) warningCount++;

    const primaryCategory: DataIssueCategory = hasInvalid
      ? 'invalid'
      : hasMissing
      ? 'missing'
      : 'warning';

    const stageObj = stageMap.get(student.stageId);
    const classObj = classMap.get(student.classId);
    const { age } = calculateStudentAge({
      nationalId: student.nationalId,
      birthDate: student.birthDate,
      today,
    });

    rows.push({
      student,
      stageName: stageObj?.name || 'مرحلة غير محددة',
      className: classObj?.name || 'فصل غير محدد',
      age,
      issues,
      hasMissing,
      hasInvalid,
      hasWarning,
      primaryCategory,
    });
  }

  // Sort: invalid first, then missing, then age warnings; tie-break alphabetically
  const priorityWeight: Record<DataIssueCategory, number> = {
    invalid: 0,
    missing: 1,
    warning: 2,
  };
  rows.sort((a, b) => {
    const diff = priorityWeight[a.primaryCategory] - priorityWeight[b.primaryCategory];
    if (diff !== 0) return diff;
    return (a.student.fullName || '').localeCompare(b.student.fullName || '', 'ar');
  });

  return {
    title: DATA_ISSUES_REPORT_TITLE,
    rows,
    totalStudentsWithIssues: rows.length,
    missingCount,
    invalidCount,
    warningCount,
  };
}

export interface ImportedPhoneNormalizationResult {
  original: string;
  isEmpty: boolean;
  isValidMobile: boolean;
  normalized: string;
  isLandline: boolean;
  reason?: 'empty' | 'not_registered' | 'landline' | 'invalid';
}

export interface PreservedFieldIssue {
  field: 'nationalId' | 'phone' | 'secondaryPhone' | 'parentPhone';
  code: string;
  originalValue: string;
  reason: string;
}

/**
 * Normalizes an Egyptian mobile phone number imported from Excel or legacy backups:
 * - Converts Arabic-Indic / Persian digits to ASCII English digits
 * - Strips whitespace and common formatting punctuation (-, ., (), /)
 * - Normalizes +20 / 0020 / 20 international Egyptian mobile prefixes
 * - Adds leading 0 when Excel dropped it from a 10-digit mobile (10/11/12/15 + 8 digits)
 * - Explicitly rejects landlines (02, 03, 050, 7-digit local, etc.) and invalid mobile numbers
 */
export function normalizeImportedEgyptianMobile(
  input: unknown
): ImportedPhoneNormalizationResult {
  const original = input === null || input === undefined ? '' : String(input).trim();
  if (!original) {
    return {
      original: '',
      isEmpty: true,
      isValidMobile: false,
      normalized: '',
      isLandline: false,
      reason: 'empty',
    };
  }

  const normalizedText = normalizeArabicText(original);
  if (
    original === 'غير مسجل' ||
    normalizedText === 'غير مسجل' ||
    normalizedText === 'لا يوجد'
  ) {
    return {
      original,
      isEmpty: true,
      isValidMobile: false,
      normalized: '',
      isLandline: false,
      reason: 'not_registered',
    };
  }

  const ascii = normalizeDigitsToEnglish(original);
  const stripped = ascii.replace(/[\s\-().\/\u200E\u200F\u202A-\u202E\uFEFF]/g, '');

  if (!stripped || stripped === '+') {
    return {
      original,
      isEmpty: false,
      isValidMobile: false,
      normalized: '',
      isLandline: false,
      reason: 'invalid',
    };
  }

  if (!/^\+?\d+$/.test(stripped)) {
    return {
      original,
      isEmpty: false,
      isValidMobile: false,
      normalized: '',
      isLandline: false,
      reason: 'invalid',
    };
  }

  const digits = stripped.startsWith('+') ? stripped.slice(1) : stripped;
  let candidate = '';

  if (stripped.startsWith('+20')) {
    const rest = stripped.slice(3);
    if (/^1[0125]\d{8}$/.test(rest)) {
      candidate = `0${rest}`;
    } else if (/^01[0125]\d{8}$/.test(rest)) {
      candidate = rest;
    }
  } else if (digits.startsWith('0020')) {
    const rest = digits.slice(4);
    if (/^1[0125]\d{8}$/.test(rest)) {
      candidate = `0${rest}`;
    } else if (/^01[0125]\d{8}$/.test(rest)) {
      candidate = rest;
    }
  } else if (/^201[0125]\d{8}$/.test(digits)) {
    candidate = `0${digits.slice(2)}`;
  } else if (/^1[0125]\d{8}$/.test(digits)) {
    candidate = `0${digits}`;
  } else if (/^01[0125]\d{8}$/.test(digits)) {
    candidate = digits;
  }

  if (/^01[0125]\d{8}$/.test(candidate)) {
    return {
      original,
      isEmpty: false,
      isValidMobile: true,
      normalized: candidate,
      isLandline: false,
    };
  }

  // Detect Egyptian landline formats (governorate code 02..09 or 7-digit local 2..9xxxxxx)
  let localDigits = digits;
  if (stripped.startsWith('+20')) {
    localDigits = stripped.slice(3);
  } else if (digits.startsWith('0020')) {
    localDigits = digits.slice(4);
  } else if (/^200?[2-9]\d{7,8}$/.test(digits)) {
    localDigits = digits.slice(2);
  }

  const isLandline =
    /^0[2-9]\d{7,8}$/.test(localDigits) ||
    /^[2-9]\d{7,8}$/.test(localDigits) ||
    /^[2-9]\d{6}$/.test(localDigits);

  return {
    original,
    isEmpty: false,
    isValidMobile: false,
    normalized: '',
    isLandline,
    reason: isLandline ? 'landline' : 'invalid',
  };
}

/**
 * Idempotently appends preserved raw import/restore values into `notes` within Firestore length bounds.
 */
export function appendPreservedImportNote(
  existingNotes: string | undefined,
  entries: string[],
  maxLength = 950
): string | undefined {
  const cleanEntries = entries.map((e) => e.trim()).filter(Boolean);
  let combined = (existingNotes || '').trim();
  if (cleanEntries.length === 0) {
    return combined || undefined;
  }

  const toAppend: string[] = [];
  for (const entry of cleanEntries) {
    if (!combined.includes(entry)) {
      toAppend.push(entry);
    }
  }

  if (toAppend.length === 0) {
    return combined || undefined;
  }

  const suffix = toAppend.join(' | ');
  if (!combined) {
    return suffix.substring(0, maxLength);
  }

  const joined = `${combined} | ${suffix}`;
  if (joined.length <= maxLength) {
    return joined;
  }

  // Preserve suffix completely while keeping the beginning of existingNotes (e.g. [ترتيب_الاستيراد: ...])
  const availablePrefix = Math.max(0, maxLength - suffix.length - 5);
  if (availablePrefix > 20) {
    return `${combined.substring(0, availablePrefix).trim()}… | ${suffix}`;
  }
  return suffix.substring(0, maxLength);
}

export interface SanitizedPersonResult<T extends { fullName: string; nationalId?: string; phone?: string; secondaryPhone?: string; notes?: string }> {
  person: T;
  issues: PreservedFieldIssue[];
  wasSanitized: boolean;
  normalizedMobileCount: number;
  normalizedNationalId: boolean;
}

export function sanitizePersonForFirestoreSave<
  T extends { fullName: string; nationalId?: string; phone?: string; secondaryPhone?: string; notes?: string }
>(
  rawPerson: T,
  sourceLabel = 'استيراد'
): SanitizedPersonResult<T> {
  const person: T = { ...rawPerson };
  const issues: PreservedFieldIssue[] = [];
  const preservedNotes: string[] = [];
  let normalizedMobileCount = 0;
  let normalizedNationalId = false;

  // 1. National ID
  const rawNid = person.nationalId !== undefined && person.nationalId !== null ? String(person.nationalId).trim() : '';
  if (!rawNid) {
    delete person.nationalId;
  } else {
    const nidRes = normalizeAndValidateNationalId(rawNid);
    if (nidRes.isValid && !nidRes.isEmpty) {
      if (nidRes.normalized !== rawNid) {
        normalizedNationalId = true;
      }
      person.nationalId = nidRes.normalized;
    } else {
      delete person.nationalId;
      preservedNotes.push(`رقم قومي غير صالح محفوظ (${sourceLabel}): ${rawNid}`);
      issues.push({
        field: 'nationalId',
        code: 'invalid_national_id',
        originalValue: rawNid,
        reason: NATIONAL_ID_ERROR_MSG,
      });
    }
  }

  // 2. Primary Phone
  const rawPhone = person.phone !== undefined && person.phone !== null ? String(person.phone).trim() : '';
  if (!rawPhone) {
    delete person.phone;
  } else {
    const phoneRes = normalizeImportedEgyptianMobile(rawPhone);
    if (phoneRes.isEmpty) {
      delete person.phone;
    } else if (phoneRes.isValidMobile) {
      if (phoneRes.normalized !== rawPhone) {
        normalizedMobileCount++;
      }
      person.phone = phoneRes.normalized;
    } else {
      delete person.phone;
      const label = phoneRes.isLandline ? 'هاتف أرضي محفوظ' : 'هاتف غير صالح محفوظ';
      preservedNotes.push(`${label} (${sourceLabel}): ${phoneRes.original}`);
      issues.push({
        field: 'phone',
        code: phoneRes.isLandline ? 'landline_phone_preserved' : 'invalid_phone_preserved',
        originalValue: phoneRes.original,
        reason: phoneRes.isLandline
          ? 'رقم هاتف أرضي (تم حفظه في الملاحظات لحماية حقل المحمول)'
          : PARENT_PHONE_ERROR_MSG,
      });
    }
  }

  // 3. Secondary Phone
  const rawSecPhone =
    person.secondaryPhone !== undefined && person.secondaryPhone !== null
      ? String(person.secondaryPhone).trim()
      : '';
  if (!rawSecPhone) {
    delete person.secondaryPhone;
  } else {
    const secRes = normalizeImportedEgyptianMobile(rawSecPhone);
    if (secRes.isEmpty) {
      delete person.secondaryPhone;
    } else if (secRes.isValidMobile) {
      if (secRes.normalized !== rawSecPhone) {
        normalizedMobileCount++;
      }
      person.secondaryPhone = secRes.normalized;
    } else {
      delete person.secondaryPhone;
      const label = secRes.isLandline ? 'هاتف إضافي أرضي محفوظ' : 'هاتف إضافي غير صالح محفوظ';
      preservedNotes.push(`${label} (${sourceLabel}): ${secRes.original}`);
      issues.push({
        field: 'secondaryPhone',
        code: secRes.isLandline ? 'landline_phone_preserved' : 'invalid_phone_preserved',
        originalValue: secRes.original,
        reason: secRes.isLandline
          ? 'رقم هاتف إضافي أرضي (تم حفظه في الملاحظات)'
          : PARENT_PHONE_ERROR_MSG,
      });
    }
  }

  if (preservedNotes.length > 0) {
    person.notes = appendPreservedImportNote(person.notes, preservedNotes, 950);
  }

  return {
    person,
    issues,
    wasSanitized: issues.length > 0,
    normalizedMobileCount,
    normalizedNationalId,
  };
}

export interface SanitizedFamilyResult<
  T extends {
    phone: string;
    secondaryPhone?: string;
    notes?: string;
    members?: Array<{
      name: string;
      phone?: string;
      nationalId?: string;
      notes?: string;
      relationship?: string;
    }>;
  }
> {
  family: T;
  issues: PreservedFieldIssue[];
  memberIssues: Array<PreservedFieldIssue & { memberName: string }>;
  wasSanitized: boolean;
  normalizedMobileCount: number;
}

export function sanitizeFamilyForFirestoreSave<
  T extends {
    phone: string;
    secondaryPhone?: string;
    notes?: string;
    members?: Array<{
      name: string;
      phone?: string;
      nationalId?: string;
      notes?: string;
      relationship?: string;
    }>;
  }
>(
  rawFamily: T,
  sourceLabel = 'استيراد'
): SanitizedFamilyResult<T> {
  const familyNotesPreserved: string[] = [];
  const issues: PreservedFieldIssue[] = [];
  const memberIssues: Array<PreservedFieldIssue & { memberName: string }> = [];
  let normalizedMobileCount = 0;

  // Sanitize members (copying safely) and collect valid mobile candidates
  let headMobileCandidate = '';
  let fallbackMobileCandidate = '';

  const nextMembers = Array.isArray(rawFamily.members)
    ? rawFamily.members.map((m, idx) => {
        const nextM = { ...m };
        const memberNotes: string[] = [];

        // Member National ID
        const rawMemberNid =
          nextM.nationalId !== undefined && nextM.nationalId !== null
            ? String(nextM.nationalId).trim()
            : '';
        if (!rawMemberNid) {
          delete nextM.nationalId;
        } else {
          const nidRes = normalizeAndValidateNationalId(rawMemberNid);
          if (nidRes.isValid && !nidRes.isEmpty) {
            nextM.nationalId = nidRes.normalized;
          } else {
            delete nextM.nationalId;
            memberNotes.push(`رقم قومي غير صالح محفوظ (${sourceLabel}): ${rawMemberNid}`);
            memberIssues.push({
              memberName: nextM.name || `فرد #${idx + 1}`,
              field: 'nationalId',
              code: 'invalid_national_id',
              originalValue: rawMemberNid,
              reason: NATIONAL_ID_ERROR_MSG,
            });
          }
        }

        // Member Phone
        const rawMemberPhone =
          nextM.phone !== undefined && nextM.phone !== null ? String(nextM.phone).trim() : '';
        if (!rawMemberPhone) {
          delete nextM.phone;
        } else {
          const phoneRes = normalizeImportedEgyptianMobile(rawMemberPhone);
          if (phoneRes.isEmpty) {
            delete nextM.phone;
          } else if (phoneRes.isValidMobile) {
            if (phoneRes.normalized !== rawMemberPhone) {
              normalizedMobileCount++;
            }
            nextM.phone = phoneRes.normalized;
            if ((nextM.relationship === 'father' || idx === 0) && !headMobileCandidate) {
              headMobileCandidate = phoneRes.normalized;
            }
            if (!fallbackMobileCandidate) {
              fallbackMobileCandidate = phoneRes.normalized;
            }
          } else {
            delete nextM.phone;
            const label = phoneRes.isLandline ? 'هاتف أرضي محفوظ' : 'هاتف غير صالح محفوظ';
            memberNotes.push(`${label} (${sourceLabel}): ${phoneRes.original}`);
            memberIssues.push({
              memberName: nextM.name || `فرد #${idx + 1}`,
              field: 'phone',
              code: phoneRes.isLandline ? 'landline_phone_preserved' : 'invalid_phone_preserved',
              originalValue: phoneRes.original,
              reason: phoneRes.isLandline
                ? 'رقم هاتف أرضي (تم حفظه في الملاحظات لحماية حقل المحمول)'
                : PARENT_PHONE_ERROR_MSG,
            });
          }
        }

        if (memberNotes.length > 0) {
          nextM.notes = appendPreservedImportNote(nextM.notes, memberNotes, 950);
        }

        return nextM;
      })
    : [];

  // Sanitize primary family phone
  const rawFamilyPhone =
    rawFamily.phone !== undefined && rawFamily.phone !== null ? String(rawFamily.phone).trim() : '';
  const familyPhoneCheck = normalizeImportedEgyptianMobile(rawFamilyPhone);
  let resolvedFamilyPhone = 'غير مسجل';

  if (familyPhoneCheck.isValidMobile) {
    if (familyPhoneCheck.normalized !== rawFamilyPhone) {
      normalizedMobileCount++;
    }
    resolvedFamilyPhone = familyPhoneCheck.normalized;
  } else {
    if (headMobileCandidate) {
      resolvedFamilyPhone = headMobileCandidate;
    } else if (fallbackMobileCandidate) {
      resolvedFamilyPhone = fallbackMobileCandidate;
    } else {
      resolvedFamilyPhone = 'غير مسجل';
    }

    if (!familyPhoneCheck.isEmpty) {
      const label = familyPhoneCheck.isLandline ? 'هاتف أسرة أرضي محفوظ' : 'هاتف أسرة غير صالح محفوظ';
      familyNotesPreserved.push(`${label} (${sourceLabel}): ${familyPhoneCheck.original}`);
      issues.push({
        field: 'phone',
        code: familyPhoneCheck.isLandline ? 'landline_phone_preserved' : 'invalid_phone_preserved',
        originalValue: familyPhoneCheck.original,
        reason: familyPhoneCheck.isLandline
          ? 'رقم هاتف الأسرة أرضي (تم حفظه بالملاحظات واستبداله بموبايل عضو صالح أو «غير مسجل»)'
          : PARENT_PHONE_ERROR_MSG,
      });
    }
  }

  // Sanitize secondary family phone
  const rawSecPhone =
    rawFamily.secondaryPhone !== undefined && rawFamily.secondaryPhone !== null
      ? String(rawFamily.secondaryPhone).trim()
      : '';
  let resolvedSecondaryPhone: string | undefined = undefined;
  if (rawSecPhone) {
    const secRes = normalizeImportedEgyptianMobile(rawSecPhone);
    if (secRes.isValidMobile) {
      if (secRes.normalized !== rawSecPhone) {
        normalizedMobileCount++;
      }
      resolvedSecondaryPhone = secRes.normalized;
    } else if (!secRes.isEmpty) {
      const label = secRes.isLandline ? 'هاتف إضافي أرضي محفوظ' : 'هاتف إضافي غير صالح محفوظ';
      familyNotesPreserved.push(`${label} (${sourceLabel}): ${secRes.original}`);
      issues.push({
        field: 'secondaryPhone',
        code: secRes.isLandline ? 'landline_phone_preserved' : 'invalid_phone_preserved',
        originalValue: secRes.original,
        reason: secRes.isLandline
          ? 'رقم هاتف إضافي أرضي (تم حفظه في الملاحظات)'
          : PARENT_PHONE_ERROR_MSG,
      });
    }
  }

  const nextNotes = appendPreservedImportNote(rawFamily.notes, familyNotesPreserved, 950);

  const family: T = {
    ...rawFamily,
    phone: resolvedFamilyPhone,
    secondaryPhone: resolvedSecondaryPhone,
    notes: nextNotes,
    members: nextMembers,
  };
  if (family.secondaryPhone === undefined) {
    delete family.secondaryPhone;
  }
  if (family.notes === undefined) {
    delete family.notes;
  }

  return {
    family,
    issues,
    memberIssues,
    wasSanitized: issues.length > 0 || memberIssues.length > 0,
    normalizedMobileCount,
  };
}

export interface SanitizedStudentRestoreResult {
  canSave: boolean;
  student: Student;
  issues: PreservedFieldIssue[];
  wasSanitized: boolean;
  normalizedMobileCount: number;
  blockingReason?: string;
}

export function sanitizeStudentForBackupRestore(
  rawStudent: Student,
  stages?: Stage[],
  sourceLabel = 'استرجاع نسخة احتياطية',
  today: Date = new Date()
): SanitizedStudentRestoreResult {
  const student: Student = {
    ...rawStudent,
    statusHistory: Array.isArray(rawStudent.statusHistory) ? [...rawStudent.statusHistory] : [],
  };
  const issues: PreservedFieldIssue[] = [];
  const preservedNotes: string[] = [];
  let normalizedMobileCount = 0;

  // 1. parentPhone (REQUIRED valid Egyptian mobile in /students create rule)
  const rawParentPhone =
    student.parentPhone !== undefined && student.parentPhone !== null
      ? String(student.parentPhone).trim()
      : '';
  const parentPhoneRes = normalizeImportedEgyptianMobile(rawParentPhone);
  let blockingReason: string | undefined;

  if (parentPhoneRes.isValidMobile) {
    if (parentPhoneRes.normalized !== rawParentPhone) {
      normalizedMobileCount++;
    }
    student.parentPhone = parentPhoneRes.normalized;
  } else {
    const label = parentPhoneRes.isEmpty
      ? 'رقم هاتف ولي الأمر غير مسجل'
      : parentPhoneRes.isLandline
        ? `رقم هاتف ولي الأمر أرضي («${parentPhoneRes.original}»)`
        : `رقم هاتف ولي الأمر غير صالح («${parentPhoneRes.original}»)`;
    blockingReason = `${label} — قواعد حماية /students تتطلب رقم موبايل مصري صحيح عند إنشاء مخدوم جديد ولا يتم استبداله برقم وهمي.`;
    issues.push({
      field: 'parentPhone',
      code: parentPhoneRes.isEmpty
        ? 'missing_parent_phone'
        : parentPhoneRes.isLandline
          ? 'landline_phone_preserved'
          : 'invalid_parent_phone',
      originalValue: rawParentPhone,
      reason: blockingReason,
    });
  }

  // 2. nationalId (optional in /students create rule, strict when non-empty)
  const rawNid =
    student.nationalId !== undefined && student.nationalId !== null
      ? String(student.nationalId).trim()
      : '';
  let preservedInvalidNid = false;
  if (!rawNid) {
    delete student.nationalId;
  } else {
    const nidRes = normalizeAndValidateNationalId(rawNid);
    if (nidRes.isValid && !nidRes.isEmpty) {
      student.nationalId = nidRes.normalized;
    } else {
      preservedInvalidNid = true;
      delete student.nationalId;
      preservedNotes.push(`رقم قومي غير صالح محفوظ (${sourceLabel}): ${rawNid}`);
      issues.push({
        field: 'nationalId',
        code: 'invalid_national_id',
        originalValue: rawNid,
        reason: NATIONAL_ID_ERROR_MSG,
      });
    }
  }

  // 3. optional student phone
  const rawStudentPhone =
    student.phone !== undefined && student.phone !== null ? String(student.phone).trim() : '';
  let preservedInvalidStudentPhone = false;
  if (!rawStudentPhone) {
    student.phone = '';
  } else {
    const phoneRes = normalizeImportedEgyptianMobile(rawStudentPhone);
    if (phoneRes.isEmpty) {
      student.phone = '';
    } else if (phoneRes.isValidMobile) {
      if (phoneRes.normalized !== rawStudentPhone) {
        normalizedMobileCount++;
      }
      student.phone = phoneRes.normalized;
    } else {
      preservedInvalidStudentPhone = true;
      student.phone = '';
      const label = phoneRes.isLandline ? 'هاتف المخدوم أرضي محفوظ' : 'هاتف المخدوم غير صالح محفوظ';
      preservedNotes.push(`${label} (${sourceLabel}): ${phoneRes.original}`);
      issues.push({
        field: 'phone',
        code: phoneRes.isLandline ? 'landline_phone_preserved' : 'invalid_student_phone',
        originalValue: phoneRes.original,
        reason: phoneRes.isLandline ? 'هاتف المخدوم أرضي (محفوظ بالملاحظات)' : PARENT_PHONE_ERROR_MSG,
      });
    }
  }

  if (preservedNotes.length > 0) {
    student.notes = appendPreservedImportNote(student.notes, preservedNotes, 950) || '';
  }

  // Compute dataIssues accurately reflecting both missing & preserved-invalid fields
  const computedIssues = evaluateStudentDataIssues(student, stages, today);
  const mergedIssues: DataIssueRecord[] = computedIssues.filter((issue) => {
    if (preservedInvalidNid && issue.field === 'nationalId') return false;
    return true;
  });

  if (preservedInvalidNid) {
    mergedIssues.unshift({
      field: 'nationalId',
      code: 'invalid_national_id',
      category: 'invalid',
      message: `الرقم القومي الأصلي غير صالح (${rawNid}) وتم حفظه في الملاحظات`,
    });
  }
  if (preservedInvalidStudentPhone) {
    mergedIssues.push({
      field: 'phone',
      code: 'invalid_student_phone',
      category: 'invalid',
      message: `رقم هاتف المخدوم الأصلي غير صالح (${rawStudentPhone}) وتم حفظه في الملاحظات`,
    });
  }

  student.dataIssues = mergedIssues;

  return {
    canSave: !blockingReason,
    student,
    issues,
    wasSanitized: issues.length > 0,
    normalizedMobileCount,
    ...(blockingReason ? { blockingReason } : {}),
  };
}

