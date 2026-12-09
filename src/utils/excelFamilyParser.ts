import * as XLSX from 'xlsx';
import { Family, FamilyMember, FamilyRelationship, Person } from '../types/church.ts';
import {
  checkDuplicateFamily,
  normalizeArabicText,
  normalizePhone,
} from './churchLogic.ts';
import {
  normalizeAndValidateNationalId,
  normalizeImportedEgyptianMobile,
} from './dataValidationLogic.ts';

/**
 * Standard normalized representation of an Excel family member row
 */
export interface ParsedFamilyMember {
  rowNumber: number;
  sequence?: number;
  name: string;
  nationalId?: string;
  rawNationalId?: string;
  birthDate?: string;
  relationship: FamilyRelationship;
  customRelationship?: string;
  rawRelationship: string;
  gender: 'male' | 'female';
  phone?: string;
  rawPhone?: string;
  occupation?: string;
  notes?: string;
  warnings: string[];
  personDuplicate?: {
    matchedPerson: Person | ParsedFamilyMember;
    reason: string;
    isExact: boolean; // exact (National ID) vs possible (Name + Phone)
    source: 'existing_db' | 'within_workbook';
    worksheetName?: string;
    rowNumber?: number;
  };
}

/**
 * Standard normalized representation of an Excel worksheet family
 */
export interface ParsedFamily {
  sheetIndex: number;
  sheetName: string;
  category: 'inside_kafr' | 'outside_kafr_care';
  categoryLabel: string;
  importOrder: number; // 1-based sequential position among valid families
  familyNumber: string | null;
  familyName: string;
  headOfHousehold: string;
  phone: string;
  rawFamilyPhone?: string;
  address: string;
  area: string;
  confessionFather: string;
  notes: string;
  members: ParsedFamilyMember[];
  warnings: string[];
  familyDuplicate?: {
    matchedFamily: Family | ParsedFamily;
    reason: string;
    isExact: boolean;
    source: 'existing_db' | 'within_workbook';
    worksheetName?: string;
  };
  isExcluded: boolean;
  isEmptySheet?: boolean;
}

export interface ExcelImportSummary {
  fileName: string;
  totalSheets: number;
  totalParsedFamilies: number;
  totalMembers: number;
  duplicateFamiliesCount: number;
  duplicatePeopleCount: number;
  warningsCount: number;
  emptySheetsCount: number;
  invalidRowsCount: number;
  insideKafrFamiliesCount: number;
  outsideKafrFamiliesCount: number;
  families: ParsedFamily[];
}

/**
 * Normalizes Arabic-Indic digits (٠-٩) to standard ASCII digits (0-9)
 */
export function normalizeDigits(input: unknown): string {
  if (input === null || input === undefined) return '';
  const str = String(input).trim();
  const arabicDigits = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
  return str.replace(/[٠-٩]/g, (d) => String(arabicDigits.indexOf(d)));
}

/**
 * Normalizes text specifically for Arabic family label and number extraction:
 * - Converts Arabic-Indic digits (٠-٩) to ASCII standard (0-9)
 * - Strips Arabic tatweel / kashida (\u0640)
 * - Normalizes Unicode whitespace (non-breaking, zero-width, tabs)
 * - Normalizes various dashes (–, —, −, ‒) to standard hyphen (-)
 * - Normalizes colons and punctuation
 */
export function cleanArabicLabelText(input: unknown): string {
  if (input === null || input === undefined) return '';
  let str = String(input);
  str = normalizeDigits(str);
  // Remove tatweel/kashida
  str = str.replace(/[\u0640]/g, '');
  // Normalize Unicode spaces
  str = str.replace(/[\u00A0\u2000-\u200B\uFEFF]/g, ' ');
  // Normalize dashes
  str = str.replace(/[\u2010-\u2015\u2212]/g, '-');
  return str.trim();
}

/**
 * Regex matching Arabic family labels followed by a number
 */
export const FAMILY_LABEL_REGEX =
  /(?:رقم\s*ال[اأ]سر[هة]|رقم\s*العائل[هة]|كود\s*ال[اأ]سر[هة]|ال[اأ]سر[هة]\s*رقم|العائل[هة]\s*رقم|أسرة\s*رقم|اسرة\s*رقم|عائلة\s*رقم|عائله\s*رقم|ال[اأ]سر[هة]|أسرة|اسرة|عائل[هة]|عائله)[\s:\-=#._]*([0-9]+)/i;

/**
 * Checks if a string contains just an Arabic family label without the number
 * e.g. "رقم الأسرة :-" or "رقم الأسرة" or "رقم الاسرة:"
 */
export const FAMILY_LABEL_ONLY_REGEX =
  /^(?:رقم\s*ال[اأ]سر[هة]|رقم\s*العائل[هة]|كود\s*ال[اأ]سر[هة]|ال[اأ]سر[هة]\s*رقم|العائل[هة]\s*رقم|أسرة\s*رقم|اسرة\s*رقم|ال[اأ]سر[هة]|أسرة|اسرة)[\s:\-=#._]*$/i;

/**
 * Checks if a sheet name corresponds to the special Church Care / Social Services sheet
 * which must not be imported as a regular family.
 */
export function isSpecialChurchCareSheet(sheetName: string): boolean {
  if (!sheetName) return false;
  const clean = cleanArabicLabelText(sheetName);
  const norm = normalizeArabicText(clean);
  return (
    norm.includes('ترعاهم الكنيس') ||
    norm.includes('اسر ترعاهم') ||
    norm.includes('اخوه الرب') ||
    norm.includes('خدمه اخوه') ||
    norm.includes('رعاي')
  );
}

/**
 * Safely extracts the family number from a row (usually row 0 or rows before the table header).
 *
 * Rules:
 * 1. Checks each cell for an explicit label and number (e.g. "رقم الأسرة :- 21").
 * 2. Checks adjacent cells if the label is in one cell and the number is in the next cell
 *    (e.g. cell A: "رقم الأسرة :-", cell B: 21).
 * 3. Checks the combined row text for the family label pattern.
 * 4. NEVER extracts a standalone number (like "1" in column A) unless preceded by an explicit family label!
 */
export function extractFamilyNumberFromRow(row: any[]): string | null {
  if (!Array.isArray(row) || row.length === 0) return null;

  // Pass 1: Check individual cells for explicit label + number
  for (let i = 0; i < row.length; i++) {
    const rawCell = row[i];
    if (rawCell === null || rawCell === undefined) continue;
    const cleanCell = cleanArabicLabelText(rawCell);
    if (!cleanCell) continue;

    const match = cleanCell.match(FAMILY_LABEL_REGEX);
    if (match && match[1]) {
      return match[1];
    }
  }

  // Pass 2: Check adjacent cells (e.g. Cell i has "رقم الأسرة :-" and Cell i+1 has "21")
  for (let i = 0; i < row.length; i++) {
    const rawCell = row[i];
    if (rawCell === null || rawCell === undefined) continue;
    const cleanCell = cleanArabicLabelText(rawCell);
    if (!cleanCell) continue;

    if (FAMILY_LABEL_ONLY_REGEX.test(cleanCell) || /(?:رقم\s*ال[اأ]سر[هة]|أسرة|اسرة)/i.test(cleanCell)) {
      // Look at subsequent non-empty cells in this row
      for (let j = i + 1; j < Math.min(row.length, i + 4); j++) {
        const nextRaw = row[j];
        if (nextRaw === null || nextRaw === undefined) continue;
        const nextClean = cleanArabicLabelText(nextRaw);
        if (!nextClean) continue;

        // If next cell is just punctuation like ':-' or ':', skip to next
        if (/^[:\-=#._]+$/.test(nextClean)) {
          continue;
        }

        // Check if next cell has digits
        const numMatch = nextClean.match(/^([0-9]+)$/) || nextClean.match(FAMILY_LABEL_REGEX);
        if (numMatch && numMatch[1]) {
          return numMatch[1];
        }
        // If next cell has digits with punctuation e.g. ":- 21"
        const punctNumMatch = nextClean.match(/^[:\-=#._]*([0-9]+)/);
        if (punctNumMatch && punctNumMatch[1]) {
          return punctNumMatch[1];
        }

        // If next cell is another text label, stop searching
        break;
      }
    }
  }

  // Pass 3: Check joined row text (handles multi-cell merged text)
  const nonBlankCells = row
    .map((c) => cleanArabicLabelText(c))
    .filter(Boolean);

  if (nonBlankCells.length > 0) {
    const joinedRow = nonBlankCells.join(' ');
    const rowMatch = joinedRow.match(FAMILY_LABEL_REGEX);
    if (rowMatch && rowMatch[1]) {
      return rowMatch[1];
    }
  }

  return null;
}

/**
 * Extracts a family number from the worksheet name as a fallback.
 *
 * Rules:
 * - Special sheets (like "أسر ترعاهم الكنيسة") return null.
 * - Default Excel sheet names (like "Sheet1", "Sheet 1", "ورقة1", "ورقة 1") return null (never use sheet index!).
 * - Explicit family names like "أسرة 21", "أسرة رقم 21", "الأسرة 21" return "21".
 * - Standalone numbers like "21", "(21)", "[21]" return "21".
 * - Otherwise returns null.
 */
export function extractFamilyNumberFromSheetName(sheetName: string): string | null {
  if (!sheetName) return null;
  const clean = cleanArabicLabelText(sheetName);
  if (!clean) return null;

  // Never extract from special church care sheets
  if (isSpecialChurchCareSheet(clean)) {
    return null;
  }

  // Never extract from default Excel generated sheet names (Sheet1, Sheet 2, ورقة 1, ورقة1, etc.)
  if (/^(sheet|ورق[هة])\s*[0-9]*$/i.test(clean)) {
    return null;
  }

  // 1. Explicit pattern: e.g. "أسرة 21", "أسرة رقم 21", "الأسرة 21", "عائلة 21"
  const explicitMatch = clean.match(FAMILY_LABEL_REGEX);
  if (explicitMatch && explicitMatch[1]) {
    return explicitMatch[1];
  }

  // 2. Pure standalone number: e.g. "21"
  if (/^[0-9]+$/.test(clean)) {
    return clean;
  }

  // 3. Parenthesized / Bracketed number: e.g. "(21)" or "[21]"
  const bracketMatch = clean.match(/^[\(\[\{]\s*([0-9]+)\s*[\)\]\}]$/);
  if (bracketMatch && bracketMatch[1]) {
    return bracketMatch[1];
  }

  return null;
}

/**
 * Extracts the family number from a single string or cell.
 * Used for direct checks and backward compatibility.
 * Never defaults missing family numbers to 1.
 */
export function extractFamilyNumber(rawText: unknown): string | null {
  if (rawText === null || rawText === undefined) return null;
  const clean = cleanArabicLabelText(rawText);
  if (!clean) return null;

  // Never extract from default Excel generated sheet names
  if (/^(sheet|ورق[هة])\s*[0-9]*$/i.test(clean)) {
    return null;
  }

  // 1. Explicit pattern
  const explicitMatch = clean.match(FAMILY_LABEL_REGEX);
  if (explicitMatch && explicitMatch[1]) {
    return explicitMatch[1];
  }

  // 2. Exact standalone number pattern
  if (/^[0-9]+$/.test(clean)) {
    return clean;
  }

  // 3. Parenthesized number pattern
  const bracketMatch = clean.match(/^[\(\[\{]\s*([0-9]+)\s*[\)\]\}]$/);
  if (bracketMatch && bracketMatch[1]) {
    return bracketMatch[1];
  }

  return null;
}

/**
 * Parses and formats dates from Excel (supporting serial numbers, DD/MM/YYYY, YYYY-MM-DD, etc.)
 */
export function parseExcelDate(rawDate: unknown): { formatted?: string; warning?: string } {
  if (rawDate === null || rawDate === undefined || String(rawDate).trim() === '') {
    return {};
  }

  // Handle Excel Serial Number (e.g., 42000 or numeric strings)
  const num = typeof rawDate === 'number' ? rawDate : Number(rawDate);
  if (!isNaN(num) && num > 1000 && num < 100000) {
    try {
      const utcMillis = Math.round((num - 25569) * 86400 * 1000);
      const d = new Date(utcMillis);
      if (!isNaN(d.getTime())) {
        const y = d.getUTCFullYear();
        const m = String(d.getUTCMonth() + 1).padStart(2, '0');
        const day = String(d.getUTCDate()).padStart(2, '0');
        return { formatted: `${y}-${m}-${day}` };
      }
    } catch {
      // Fall through to string parser
    }
  }

  const str = normalizeDigits(rawDate).replace(/[.\\]/g, '/').replace(/\s+/g, '').trim();

  // YYYY-MM-DD or YYYY/MM/DD
  const ymdMatch = str.match(/^([12][0-9]{3})[-/](0?[1-9]|1[0-2])[-/](0?[1-9]|[12][0-9]|3[01])$/);
  if (ymdMatch) {
    const y = ymdMatch[1];
    const m = ymdMatch[2].padStart(2, '0');
    const d = ymdMatch[3].padStart(2, '0');
    return { formatted: `${y}-${m}-${d}` };
  }

  // DD/MM/YYYY or DD-MM-YYYY
  const dmyMatch = str.match(/^(0?[1-9]|[12][0-9]|3[01])[-/](0?[1-9]|1[0-2])[-/]([12][0-9]{3})$/);
  if (dmyMatch) {
    const d = dmyMatch[1].padStart(2, '0');
    const m = dmyMatch[2].padStart(2, '0');
    const y = dmyMatch[3];
    return { formatted: `${y}-${m}-${d}` };
  }

  // If text doesn't conform to standard date, keep string or flag warning
  return { formatted: str, warning: `تاريخ ميلاد غير قياسي: "${str}"` };
}

/**
 * Extracts birth date and gender from 14-digit Egyptian National ID if available
 */
export function inspectNationalId(nationalId: string): {
  isValid: boolean;
  birthDate?: string;
  gender?: 'male' | 'female';
  warning?: string;
} {
  const clean = normalizeDigits(nationalId).replace(/\D/g, '');
  if (!clean) return { isValid: true };

  if (clean.length !== 14) {
    return {
      isValid: false,
      warning: `الرقم القومي غير مطابق (يتكون من ${clean.length} أرقام والمطلوب 14 رقماً)`,
    };
  }

  const sharedCheck = normalizeAndValidateNationalId(clean);
  if (!sharedCheck.isValid) {
    return {
      isValid: false,
      warning: sharedCheck.error || 'الرقم القومي غير صحيح',
    };
  }

  // Digit 13 (index 12) is the gender indicator (odd: male, even: female)
  const genderDigit = parseInt(clean[12], 10);
  const gender: 'male' | 'female' = genderDigit % 2 === 1 ? 'male' : 'female';

  return {
    isValid: true,
    birthDate: sharedCheck.birthDate,
    gender,
  };
}

/**
 * Maps Arabic relationship strings to standard FamilyRelationship
 */
export function mapArabicRelationship(rawRel: unknown): {
  relationship: FamilyRelationship;
  customRelationship?: string;
  inferredGender?: 'male' | 'female';
} {
  const norm = normalizeArabicText(String(rawRel || '')).trim();

  if (!norm) {
    return { relationship: 'other', customRelationship: 'غير محدد' };
  }

  const words = norm.split(/[\s/\\-]+/).filter(Boolean);

  // Father / Husband / Head of Household
  if (
    words.includes('اب') ||
    words.includes('والد') ||
    words.includes('زوج') ||
    norm.includes('رب الاسر') ||
    norm.includes('رب عائل')
  ) {
    return { relationship: 'father', inferredGender: 'male' };
  }

  // Mother / Wife
  if (
    words.includes('ام') ||
    words.includes('والده') ||
    words.includes('والدة') ||
    words.includes('زوجه') ||
    words.includes('زوجة')
  ) {
    return { relationship: 'mother', inferredGender: 'female' };
  }

  // Son
  if (
    words.includes('ابن') ||
    words.includes('ولد') ||
    words.includes('نجل')
  ) {
    return { relationship: 'son', inferredGender: 'male' };
  }

  // Daughter
  if (
    words.includes('ابنه') ||
    words.includes('ابنة') ||
    words.includes('بنت') ||
    words.includes('كريمه') ||
    words.includes('كريمة')
  ) {
    return { relationship: 'daughter', inferredGender: 'female' };
  }

  // Grandfather
  if (words.includes('جد')) {
    return { relationship: 'grandfather', inferredGender: 'male' };
  }

  // Grandmother
  if (words.includes('جده') || words.includes('جدة')) {
    return { relationship: 'grandmother', inferredGender: 'female' };
  }

  // Brother
  if (words.includes('اخ') || words.includes('شقيق')) {
    return { relationship: 'brother', inferredGender: 'male' };
  }

  // Sister
  if (words.includes('اخت') || words.includes('شقيقه') || words.includes('شقيقة')) {
    return { relationship: 'sister', inferredGender: 'female' };
  }

  // Uncle
  if (words.includes('عم') || words.includes('خال')) {
    return { relationship: 'uncle', inferredGender: 'male' };
  }

  // Aunt
  if (
    words.includes('عمه') ||
    words.includes('عمة') ||
    words.includes('خاله') ||
    words.includes('خالة')
  ) {
    return { relationship: 'aunt', inferredGender: 'female' };
  }

  return {
    relationship: 'other',
    customRelationship: String(rawRel).trim(),
  };
}

/**
 * Detects column index mapping from a header row, allowing minor spelling differences
 */
export function detectHeaderMapping(rowHeaders: any[]): Record<string, number> {
  const map: Record<string, number> = {};
  if (!Array.isArray(rowHeaders)) return map;

  rowHeaders.forEach((val, idx) => {
    if (val === null || val === undefined) return;
    const str = normalizeArabicText(String(val)).trim();
    if (!str) return;

    if (/^(م|م\.|مسلسل|ت|رقم|الرقم|كود)$/.test(str)) {
      map.sequence = idx;
    } else if (/(اسم|الاسم|اسم الفرد|الاسم بالكامل|اسم المخدوم|اسم الشخص)/.test(str)) {
      map.name = idx;
    } else if (
      /(رقم قومي|رقم قومى|الرقم القومي|الرقم القومى|رقم وطني|الرقم الوطني|قومي|قومى|بطاق[هة]|national\s*id|nationalid)/i.test(
        String(val).trim()
      ) ||
      /(رقم قومي|رقم قومى|الرقم القومي|الرقم القومى|رقم وطني|الرقم الوطني|قومي|قومى|بطاق[هة])/.test(str)
    ) {
      map.nationalId = idx;
    } else if (/(ميلاد|تاريخ الميلاد|تاريخ ميلاد|تاريخ)/.test(str)) {
      map.birthDate = idx;
    } else if (/(قراب[هة]|صل[هة]|درج[هة] القراب[هة]|صل[هة] القراب[هة])/.test(str)) {
      map.relationship = idx;
    } else if (/(عمل|دراس[هة]|وظيف[هة]|مستوي|مهن[هة]|مؤهل|العمل \/ الدراس[هة]|العمل\/الدراس[هة])/.test(str)) {
      map.occupation = idx;
    } else if (/(هاتف|موبايل|تليفون|محمول|فون|تلفون)/.test(str)) {
      map.phone = idx;
    } else if (/(ملاحظ|ملاحظات|ملاحظه|تعليق|بيان)/.test(str)) {
      map.notes = idx;
    }
  });

  return map;
}

/**
 * Finds the actual header row index dynamically within the first few rows
 */
export function findHeaderRow(rows: any[][]): {
  headerRowIndex: number;
  headerMap: Record<string, number>;
} | null {
  for (let r = 0; r < Math.min(rows.length, 6); r++) {
    const row = rows[r];
    if (!Array.isArray(row) || row.length === 0) continue;
    const map = detectHeaderMapping(row);
    // Row is considered header if it identifies 'name' or ('nationalId' and 'relationship')
    if (map.name !== undefined || (map.nationalId !== undefined && map.relationship !== undefined)) {
      return { headerRowIndex: r, headerMap: map };
    }
  }

  // Fallback: If no headers matched by text, check row 1 (second row) positionally if it has columns
  if (rows.length >= 2 && rows[1] && rows[1].length >= 3) {
    const fallbackMap: Record<string, number> = {
      sequence: 0,
      name: 1,
      nationalId: 2,
      birthDate: 3,
      relationship: 4,
      occupation: 5,
      phone: 6,
      notes: 7,
    };
    return { headerRowIndex: 1, headerMap: fallbackMap };
  }

  return null;
}

/**
 * Parses an entire Excel workbook buffer into structured families and members
 */
export function parseExcelWorkbook(
  arrayBuffer: ArrayBuffer,
  fileName: string,
  existingFamilies: Family[] = [],
  existingPeople: Person[] = []
): ExcelImportSummary {
  const workbook = XLSX.read(arrayBuffer, { type: 'array', cellDates: false });
  const sheetNames = workbook.SheetNames || [];

  const parsedFamilies: ParsedFamily[] = [];
  let totalMembersCount = 0;
  let duplicateFamiliesCount = 0;
  let duplicatePeopleCount = 0;
  let totalWarningsCount = 0;
  let emptySheetsCount = 0;
  let invalidRowsCount = 0;

  // Active section tracking across workbook:
  // Starts with 'inside_kafr', transitions to 'outside_kafr_care' upon encountering care divider sheet
  let activeCategory: 'inside_kafr' | 'outside_kafr_care' = 'inside_kafr';
  let insideKafrSeq = 0;
  let outsideKafrSeq = 0;

  // Lookup maps for existing database records
  const existingPersonByNationalId = new Map<string, Person>();
  existingPeople.forEach((p) => {
    if (p.nationalId && p.nationalId.trim().length === 14) {
      existingPersonByNationalId.set(p.nationalId.trim(), p);
    }
  });

  const existingPersonByNamePhone = new Map<string, Person>();
  existingPeople.forEach((p) => {
    if (p.phone && p.fullName) {
      const cleanPhone = normalizePhone(p.phone);
      if (cleanPhone.length >= 7) {
        existingPersonByNamePhone.set(`${normalizeArabicText(p.fullName)}_${cleanPhone}`, p);
      }
    }
  });

  // Lookup maps for detecting duplicates within the uploaded workbook itself
  const workbookPeopleByNationalId = new Map<
    string,
    { member: ParsedFamilyMember; sheetName: string; rowNumber: number }
  >();
  const workbookPeopleByNamePhone = new Map<
    string,
    { member: ParsedFamilyMember; sheetName: string; rowNumber: number }
  >();
  const workbookFamiliesByHeadPhone = new Map<
    string,
    { family: ParsedFamily; sheetName: string }
  >();

  sheetNames.forEach((sheetName, sheetIndex) => {
    const worksheet = workbook.Sheets[sheetName];
    if (!worksheet) {
      emptySheetsCount++;
      return;
    }

    // Convert worksheet to raw array of rows
    const rows: any[][] = XLSX.utils.sheet_to_json(worksheet, {
      header: 1,
      defval: '',
      blankrows: false,
    });

    // Check if sheet starts the Church Care (Outside Kafr) section
    const isExplicitCareSheet = isSpecialChurchCareSheet(sheetName);
    if (isExplicitCareSheet) {
      activeCategory = 'outside_kafr_care';
    }

    const currentSheetCategory = activeCategory;
    const categoryLabel =
      currentSheetCategory === 'inside_kafr'
        ? 'داخل كفر أسعد'
        : 'أسر ترعاهم الكنيسة (خارج الكفر)';

    // Handle completely empty sheet
    if (!rows || rows.length === 0) {
      emptySheetsCount++;
      parsedFamilies.push({
        sheetIndex,
        sheetName,
        category: currentSheetCategory,
        categoryLabel,
        importOrder: 0,
        familyNumber: null,
        familyName: `ورقة فارغة (${sheetName})`,
        headOfHousehold: 'لا توجد بيانات',
        phone: 'غير مسجل',
        address: 'كفر أسعد',
        area: currentSheetCategory === 'inside_kafr' ? 'كفر أسعد - البلد' : 'أسر ترعاهم الكنيسة (خارج الكفر)',
        confessionFather: 'أبونا ميخائيل',
        notes: `ورقة عمل فارغة (${sheetName})`,
        members: [],
        warnings: ['ورقة العمل فارغة تماماً ولا تحتوي على أية صفوف أو بيانات (تم استبعادها تلقائياً).'],
        isExcluded: true,
        isEmptySheet: true,
      });
      return;
    }

    // --- 1. Find Header Row Dynamically ---
    const headerInfo = findHeaderRow(rows);
    const headerRowIndex = headerInfo ? headerInfo.headerRowIndex : 1;
    const headerMap = headerInfo ? headerInfo.headerMap : {
      sequence: 0,
      name: 1,
      nationalId: 2,
      birthDate: 3,
      relationship: 4,
      occupation: 5,
      phone: 6,
      notes: 7,
    };

    // Check if any row before header also indicates care section
    for (let r = 0; r < headerRowIndex; r++) {
      const row = rows[r] || [];
      const joined = row.map((c) => String(c || '')).join(' ');
      if (isSpecialChurchCareSheet(joined)) {
        activeCategory = 'outside_kafr_care';
      }
    }

    // --- 2. Extract Family Number from Rows Prior to Header ---
    let familyNumber: string | null = null;
    for (let r = 0; r < headerRowIndex; r++) {
      const row = rows[r] || [];
      const extracted = extractFamilyNumberFromRow(row);
      if (extracted) {
        familyNumber = extracted;
        break;
      }
    }

    // Fallback: check worksheet name for valid family number (ignoring default Sheet1/ورقة1)
    if (!familyNumber) {
      familyNumber = extractFamilyNumberFromSheetName(sheetName);
    }

    // --- 3. Parse Valid Members from Rows After Header ---
    const members: ParsedFamilyMember[] = [];
    const familyWarnings: string[] = [];

    for (let r = headerRowIndex + 1; r < rows.length; r++) {
      const row = rows[r];
      if (!row || !Array.isArray(row)) continue;

      // Skip completely empty rows
      const isAllBlank = row.every(
        (c) => c === null || c === undefined || String(c).trim() === ''
      );
      if (isAllBlank) continue;

      // Extract raw name
      const rawName = headerMap.name !== undefined ? row[headerMap.name] : '';
      const name = String(rawName || '').trim();

      // Check if this row is a repeated header row (e.g. ['م', 'الاسم', ...])
      const normName = normalizeArabicText(name);
      if (['م', 'الاسم', 'اسم', 'مسلسل', 'الرقم القومي', 'تاريخ الميلاد', 'درجة القرابة'].includes(normName)) {
        continue;
      }

      // Check personal identifiers in this row
      const rawNatId = headerMap.nationalId !== undefined ? row[headerMap.nationalId] : '';
      const rawNatIdStr =
        rawNatId !== null && rawNatId !== undefined ? String(rawNatId).trim() : '';
      const nationalId = normalizeDigits(rawNatId).replace(/\D/g, '') || undefined;
      const rawNationalId = rawNatIdStr || undefined;
      const rawPhoneCell = headerMap.phone !== undefined ? row[headerMap.phone] : '';
      const rawPhoneStr =
        rawPhoneCell !== null && rawPhoneCell !== undefined ? String(rawPhoneCell).trim() : '';
      const phoneClean = normalizeDigits(rawPhoneCell).replace(/[^\d+]/g, '');

      // CRITICAL: Ignore empty template rows (e.g. 9-row template grids with no member data)
      if (!name && !nationalId && !phoneClean) {
        const hasSomeOtherText = row.some((c) => c !== null && c !== undefined && String(c).trim() !== '');
        if (hasSomeOtherText) {
          invalidRowsCount++;
        }
        continue;
      }

      const rowWarnings: string[] = [];

      if (!name) {
        rowWarnings.push(`اسم الفرد غير مسجل في الصف رقم ${r + 1}.`);
      }

      // Sequence
      const rawSeq = headerMap.sequence !== undefined ? row[headerMap.sequence] : '';
      const seqStr = normalizeDigits(rawSeq);
      const sequence = seqStr ? parseInt(seqStr, 10) : undefined;

      // National ID Validation & Warning Reporting (non-blocking)
      let natIdInfo: {
        isValid: boolean;
        birthDate?: string;
        gender?: 'male' | 'female';
        warning?: string;
      } = { isValid: true };

      if (!nationalId && !rawNatIdStr) {
        rowWarnings.push(`الرقم القومي غير مسجل لهذا الفرد (صف ${r + 1}).`);
      } else {
        natIdInfo = inspectNationalId(nationalId || rawNatIdStr);
        if (!natIdInfo.isValid && natIdInfo.warning) {
          rowWarnings.push(`${natIdInfo.warning} — سيتم حفظ القيمة الأصلية في الملاحظات (صف ${r + 1}).`);
        }
      }

      // Birth Date
      const rawBirthDate = headerMap.birthDate !== undefined ? row[headerMap.birthDate] : '';
      const dateRes = parseExcelDate(rawBirthDate);
      let birthDate = dateRes.formatted;
      if (dateRes.warning) {
        rowWarnings.push(`${dateRes.warning} (صف ${r + 1}).`);
      }
      // If birthDate was missing but valid National ID has it, deduce it safely
      if (!birthDate && natIdInfo.isValid && natIdInfo.birthDate) {
        birthDate = natIdInfo.birthDate;
      }

      // Relationship
      const rawRel = headerMap.relationship !== undefined ? row[headerMap.relationship] : '';
      const relInfo = mapArabicRelationship(rawRel);

      // Gender (from relationship or National ID, default male)
      let gender: 'male' | 'female' = 'male';
      if (relInfo.inferredGender) {
        gender = relInfo.inferredGender;
      } else if (natIdInfo.isValid && natIdInfo.gender) {
        gender = natIdInfo.gender;
      }

      // Phone: Normalize valid Egyptian mobiles; keep landline/invalid out of mobile field and preserve raw value
      let phone: string | undefined = undefined;
      let rawPhone: string | undefined = undefined;
      let phoneDupDigits = '';
      const phoneCheck = normalizeImportedEgyptianMobile(rawPhoneStr || phoneClean);

      if (!phoneCheck.isEmpty) {
        if (phoneCheck.isValidMobile) {
          phone = phoneCheck.normalized;
          phoneDupDigits = phoneCheck.normalized;
        } else {
          rawPhone = phoneCheck.original;
          phoneDupDigits = phoneClean;
          if (phoneCheck.isLandline) {
            rowWarnings.push(
              `رقم الهاتف أرضي («${phoneCheck.original}») — سيتم حفظه في الملاحظات دون اعتباره رقماً للموبايل (صف ${r + 1}).`
            );
          } else {
            rowWarnings.push(
              `رقم الهاتف غير صالح («${phoneCheck.original}») — سيتم حفظه في الملاحظات لحماية حقل الموبايل (صف ${r + 1}).`
            );
          }
        }
      }

      // Occupation / Study
      const rawOcc = headerMap.occupation !== undefined ? row[headerMap.occupation] : '';
      const occupation = String(rawOcc || '').trim() || undefined;

      // Notes
      const rawNotes = headerMap.notes !== undefined ? row[headerMap.notes] : '';
      const notes = String(rawNotes || '').trim() || undefined;

      // --- DUPLICATE DETECTION FOR PERSON ---
      let personDuplicate: ParsedFamilyMember['personDuplicate'] = undefined;

      // A. Check within workbook first (Exact National ID)
      if (nationalId && nationalId.length === 14 && workbookPeopleByNationalId.has(nationalId)) {
        const prev = workbookPeopleByNationalId.get(nationalId)!;
        personDuplicate = {
          matchedPerson: prev.member as any,
          reason: `تكرار مؤكد داخل الملف: نفس الرقم القومي مسجل في ورقة «${prev.sheetName}» (صف ${prev.rowNumber}).`,
          isExact: true,
          source: 'within_workbook',
          worksheetName: prev.sheetName,
          rowNumber: prev.rowNumber,
        };
        rowWarnings.push(
          `[تكرار مؤكد داخل الملف] الرقم القومي (${nationalId}) مسجل مسبقاً في ورقة «${prev.sheetName}» (صف ${prev.rowNumber}) للفرد «${prev.member.name}».`
        );
        duplicatePeopleCount++;
      }
      // B. Check against existing Firestore database (Exact National ID)
      else if (nationalId && nationalId.length === 14 && existingPersonByNationalId.has(nationalId)) {
        const matched = existingPersonByNationalId.get(nationalId)!;
        personDuplicate = {
          matchedPerson: matched,
          reason: `تكرار مؤكد في قاعدة البيانات: الرقم القومي (${nationalId}) مسجل مسبقاً للشخص «${matched.fullName}».`,
          isExact: true,
          source: 'existing_db',
        };
        rowWarnings.push(
          `[تكرار مؤكد بقاعدة البيانات] الرقم القومي (${nationalId}) مسجل مسبقاً للشخص «${matched.fullName}» (صف ${r + 1}).`
        );
        duplicatePeopleCount++;
      }
      // C. Possible duplicate by Normalized Full Name + Phone (>= 7 digits)
      else if (name && phoneDupDigits && phoneDupDigits.length >= 7) {
        const namePhoneKey = `${normalizeArabicText(name)}_${phoneDupDigits}`;
        if (workbookPeopleByNamePhone.has(namePhoneKey)) {
          const prev = workbookPeopleByNamePhone.get(namePhoneKey)!;
          personDuplicate = {
            matchedPerson: prev.member as any,
            reason: `تطابق محتمل داخل الملف: الاسم ورقم الهاتف يتطابقان مع «${prev.member.name}» في ورقة «${prev.sheetName}» (صف ${prev.rowNumber}).`,
            isExact: false,
            source: 'within_workbook',
            worksheetName: prev.sheetName,
            rowNumber: prev.rowNumber,
          };
          rowWarnings.push(
            `[تطابق محتمل داخل الملف] الاسم ورقم الهاتف مسجلان في ورقة «${prev.sheetName}» (صف ${prev.rowNumber}).`
          );
          duplicatePeopleCount++;
        } else if (existingPersonByNamePhone.has(namePhoneKey)) {
          const matched = existingPersonByNamePhone.get(namePhoneKey)!;
          personDuplicate = {
            matchedPerson: matched,
            reason: `تطابق محتمل بقاعدة البيانات: الاسم ورقم الهاتف يتطابقان مع «${matched.fullName}».`,
            isExact: false,
            source: 'existing_db',
          };
          rowWarnings.push(
            `[تطابق محتمل بقاعدة البيانات] الاسم ورقم الهاتف يتطابقان مع «${matched.fullName}» (صف ${r + 1}).`
          );
          duplicatePeopleCount++;
        }
      }

      if (rowWarnings.length > 0) {
        totalWarningsCount += rowWarnings.length;
      }

      const parsedMember: ParsedFamilyMember = {
        rowNumber: r + 1,
        sequence,
        name: name || `فرد بدون اسم (صف ${r + 1})`,
        nationalId,
        ...(rawNationalId ? { rawNationalId } : {}),
        birthDate,
        relationship: relInfo.relationship,
        customRelationship: relInfo.customRelationship,
        rawRelationship: String(rawRel).trim(),
        gender,
        phone,
        ...(rawPhone ? { rawPhone } : {}),
        occupation,
        notes,
        warnings: rowWarnings,
        personDuplicate,
      };

      // Add to workbook lookup maps
      if (nationalId && nationalId.length === 14) {
        workbookPeopleByNationalId.set(nationalId, {
          member: parsedMember,
          sheetName,
          rowNumber: r + 1,
        });
      }
      if (name && phoneDupDigits && phoneDupDigits.length >= 7) {
        workbookPeopleByNamePhone.set(`${normalizeArabicText(name)}_${phoneDupDigits}`, {
          member: parsedMember,
          sheetName,
          rowNumber: r + 1,
        });
      }

      members.push(parsedMember);
    }

    const isCareSheet = currentSheetCategory === 'outside_kafr_care';
    const isSpecialHeadingSheet = isExplicitCareSheet && members.length === 0;
    const isEmpty = members.length === 0;
    let isExcluded = false;
    let isEmptySheet = false;

    if (isSpecialHeadingSheet) {
      isExcluded = true;
      isEmptySheet = true;
      emptySheetsCount++;
      familyWarnings.push('ورقة عنوان رئيسية («أسر ترعاهم الكنيسة») تم استبعادها تلقائياً من الاستيراد.');
    } else if (isEmpty) {
      isExcluded = true;
      isEmptySheet = true;
      emptySheetsCount++;
      familyWarnings.push('ورقة العمل لا تحتوي على أفراد أو بيانات صالحة (تم استبعادها تلقائياً).');
    }

    // Numbering logic:
    if (!isExcluded && members.length > 0 && !familyNumber) {
      familyWarnings.push('لم يتم العثور على رقم الأسرة في بيانات ورقة العمل أو عنوانها.');
    }

    // Only valid sheets receive a sequential import order
    let importOrder = 0;
    if (!isExcluded && members.length > 0) {
      if (currentSheetCategory === 'inside_kafr') {
        insideKafrSeq++;
        importOrder = insideKafrSeq;
      } else {
        outsideKafrSeq++;
        const continuousNumber = insideKafrSeq + outsideKafrSeq;
        importOrder = continuousNumber;
      }
    }

    // Determine Head of Household:
    const fatherMember = members.find((m) => m.relationship === 'father');
    const headMember = fatherMember || members[0];
    const headOfHousehold = headMember?.name || `رب الأسرة (ورقة ${sheetName})`;

    // Determine Family Phone: only valid Egyptian mobile from head first, then any member, else 'غير مسجل'
    const familyPhone =
      headMember?.phone || members.find((m) => m.phone)?.phone || 'غير مسجل';
    const rawFamilyPhone =
      headMember?.rawPhone || members.find((m) => m.rawPhone)?.rawPhone || undefined;
    if (!isExcluded && members.length > 0 && rawFamilyPhone && familyPhone === 'غير مسجل') {
      familyWarnings.push(
        `لا يوجد رقم موبايل مصري صحيح بالأسرة — سيتم استخدام «غير مسجل» مع حفظ الرقم الأصلي («${rawFamilyPhone}») في الملاحظات.`
      );
    }

    // Formulate Family Name
    const familyName = familyNumber
      ? `أسرة رقم ${familyNumber} - ${headOfHousehold}`
      : `عائلة ${headOfHousehold} (${sheetName})`;

    // Family notes: Record the original family sheet number and import position
    const familyNotes = isCareSheet
      ? `[قسم: أسر ترعاهم الكنيسة وخارج الكفر] ${familyNumber ? `رقم الأسرة: ${familyNumber}` : ''} (ورقة العمل: ${sheetName})`
      : `[قسم: داخل كفر أسعد] ${familyNumber ? `رقم الأسرة: ${familyNumber}` : ''} (ورقة العمل: ${sheetName})`;

    const familyArea = isCareSheet ? 'أسر ترعاهم الكنيسة (خارج الكفر)' : 'كفر أسعد - البلد';

    // --- DUPLICATE DETECTION FOR FAMILY ---
    let familyDuplicate: ParsedFamily['familyDuplicate'] = undefined;

    // Check within workbook first
    const familyKey = `${normalizeArabicText(headOfHousehold)}_${normalizePhone(familyPhone)}`;
    if (familyPhone !== 'غير مسجل' && normalizePhone(familyPhone).length >= 7 && workbookFamiliesByHeadPhone.has(familyKey)) {
      const prev = workbookFamiliesByHeadPhone.get(familyKey)!;
      familyDuplicate = {
        matchedFamily: prev.family as any,
        reason: `تكرار أسرة داخل الملف: رب الأسرة ورقم الهاتف مسجلان في ورقة «${prev.sheetName}».`,
        isExact: true,
        source: 'within_workbook',
        worksheetName: prev.sheetName,
      };
      familyWarnings.push(`[تكرار داخل الملف] عائلة رب الأسرة «${headOfHousehold}» مسجلة مسبقاً في ورقة «${prev.sheetName}».`);
      duplicateFamiliesCount++;
    } else {
      // Check against existing database
      const dupFam = checkDuplicateFamily(
        existingFamilies,
        familyName,
        headOfHousehold,
        familyPhone !== 'غير مسجل' ? familyPhone : ''
      );

      if (dupFam) {
        familyDuplicate = {
          matchedFamily: dupFam,
          reason: `تطابق بقاعدة البيانات في اسم العائلة أو رب الأسرة أو الهاتف مع: «${dupFam.familyName}»`,
          isExact: false,
          source: 'existing_db',
        };
        familyWarnings.push(`[تطابق بقاعدة البيانات] توجد أسرة مسجلة بنفس البيانات: «${dupFam.familyName}».`);
        duplicateFamiliesCount++;
      }
    }

    if (familyWarnings.length > 0) {
      totalWarningsCount += familyWarnings.length;
    }
    totalMembersCount += members.length;

    const parsedFamily: ParsedFamily = {
      sheetIndex,
      sheetName,
      category: currentSheetCategory,
      categoryLabel,
      importOrder,
      familyNumber,
      familyName,
      headOfHousehold,
      phone: familyPhone,
      ...(rawFamilyPhone ? { rawFamilyPhone } : {}),
      address: 'كفر أسعد',
      area: familyArea,
      confessionFather: 'أبونا ميخائيل',
      notes: familyNotes,
      members,
      warnings: familyWarnings,
      familyDuplicate,
      isExcluded,
      isEmptySheet,
    };

    if (!isExcluded && familyPhone !== 'غير مسجل' && normalizePhone(familyPhone).length >= 7) {
      workbookFamiliesByHeadPhone.set(familyKey, { family: parsedFamily, sheetName });
    }

    parsedFamilies.push(parsedFamily);
  });

  return {
    fileName,
    totalSheets: sheetNames.length,
    totalParsedFamilies: parsedFamilies.length,
    totalMembers: totalMembersCount,
    duplicateFamiliesCount,
    duplicatePeopleCount,
    warningsCount: totalWarningsCount,
    emptySheetsCount,
    invalidRowsCount,
    insideKafrFamiliesCount: insideKafrSeq,
    outsideKafrFamiliesCount: outsideKafrSeq,
    families: parsedFamilies,
  };
}
