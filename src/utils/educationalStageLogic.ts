/**
 * Logic and definitions for Educational Stages and Years in Church Management
 * كنيسة السيدة العذراء والملاك ميخائيل بكفر أسعد
 */

import { Person } from '../types/church.ts';
import { normalizeArabicText } from './churchLogic.ts';
import { normalizeDigits } from './excelFamilyParser.ts';

export interface EducationalStageOption {
  id: string;
  name: string;
  shortLabel: string;
  category:
    | 'nursery'
    | 'primary'
    | 'prep'
    | 'sec'
    | 'vocational'
    | 'university'
    | 'graduated'
    | 'working'
    | 'other';
  categoryLabel: string;
  ladderOrder: number; // 1 to N for student grade progression ladder (-1 if not on student ladder)
  standardAgeMin?: number;
  standardAgeMax?: number;
}

export const EDUCATIONAL_CATEGORIES: {
  id: EducationalStageOption['category'];
  label: string;
  color: string;
}[] = [
  { id: 'nursery', label: 'حضانة ورياض أطفال', color: 'bg-pink-100 text-pink-800 border-pink-200' },
  { id: 'primary', label: 'المرحلة الابتدائية', color: 'bg-amber-100 text-amber-800 border-amber-200' },
  { id: 'prep', label: 'المرحلة الإعدادية', color: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
  { id: 'sec', label: 'المرحلة الثانوية', color: 'bg-blue-100 text-blue-800 border-blue-200' },
  { id: 'vocational', label: 'التعليم الفني والدبلومات', color: 'bg-cyan-100 text-cyan-800 border-cyan-200' },
  { id: 'university', label: 'التعليم الجامعي والمعاهد', color: 'bg-indigo-100 text-indigo-800 border-indigo-200' },
  { id: 'graduated', label: 'خريجون ومؤهلات', color: 'bg-purple-100 text-purple-800 border-purple-200' },
  { id: 'working', label: 'العمل وسوق الوظائف', color: 'bg-slate-100 text-slate-800 border-slate-200' },
  { id: 'other', label: 'أخرى / غير محدد', color: 'bg-gray-100 text-gray-700 border-gray-200' },
];

/**
 * Master catalog of stages and academic years
 */
export const EDUCATIONAL_STAGES: EducationalStageOption[] = [
  // Nursery
  {
    id: 'kg_1',
    name: 'كي جي 1 (روضة أولى)',
    shortLabel: 'كي جي 1',
    category: 'nursery',
    categoryLabel: 'حضانة',
    ladderOrder: 1,
    standardAgeMin: 4,
    standardAgeMax: 5,
  },
  {
    id: 'kg_2',
    name: 'كي جي 2 (روضة ثانية)',
    shortLabel: 'كي جي 2',
    category: 'nursery',
    categoryLabel: 'حضانة',
    ladderOrder: 2,
    standardAgeMin: 5,
    standardAgeMax: 6,
  },

  // Primary
  {
    id: 'prim_1',
    name: 'الصف الأول الابتدائي',
    shortLabel: 'أولى ابتدائي',
    category: 'primary',
    categoryLabel: 'ابتدائي',
    ladderOrder: 3,
    standardAgeMin: 6,
    standardAgeMax: 7,
  },
  {
    id: 'prim_2',
    name: 'الصف الثاني الابتدائي',
    shortLabel: 'ثانية ابتدائي',
    category: 'primary',
    categoryLabel: 'ابتدائي',
    ladderOrder: 4,
    standardAgeMin: 7,
    standardAgeMax: 8,
  },
  {
    id: 'prim_3',
    name: 'الصف الثالث الابتدائي',
    shortLabel: 'ثالثة ابتدائي',
    category: 'primary',
    categoryLabel: 'ابتدائي',
    ladderOrder: 5,
    standardAgeMin: 8,
    standardAgeMax: 9,
  },
  {
    id: 'prim_4',
    name: 'الصف الرابع الابتدائي',
    shortLabel: 'رابعة ابتدائي',
    category: 'primary',
    categoryLabel: 'ابتدائي',
    ladderOrder: 6,
    standardAgeMin: 9,
    standardAgeMax: 10,
  },
  {
    id: 'prim_5',
    name: 'الصف الخامس الابتدائي',
    shortLabel: 'خامسة ابتدائي',
    category: 'primary',
    categoryLabel: 'ابتدائي',
    ladderOrder: 7,
    standardAgeMin: 10,
    standardAgeMax: 11,
  },
  {
    id: 'prim_6',
    name: 'الصف السادس الابتدائي',
    shortLabel: 'سادسة ابتدائي',
    category: 'primary',
    categoryLabel: 'ابتدائي',
    ladderOrder: 8,
    standardAgeMin: 11,
    standardAgeMax: 12,
  },

  // Preparatory
  {
    id: 'prep_1',
    name: 'الصف الأول الإعدادي',
    shortLabel: 'أولى إعدادي',
    category: 'prep',
    categoryLabel: 'إعدادي',
    ladderOrder: 9,
    standardAgeMin: 12,
    standardAgeMax: 13,
  },
  {
    id: 'prep_2',
    name: 'الصف الثاني الإعدادي',
    shortLabel: 'ثانية إعدادي',
    category: 'prep',
    categoryLabel: 'إعدادي',
    ladderOrder: 10,
    standardAgeMin: 13,
    standardAgeMax: 14,
  },
  {
    id: 'prep_3',
    name: 'الصف الثالث الإعدادي',
    shortLabel: 'ثالثة إعدادي',
    category: 'prep',
    categoryLabel: 'إعدادي',
    ladderOrder: 11,
    standardAgeMin: 14,
    standardAgeMax: 15,
  },

  // Secondary
  {
    id: 'sec_1',
    name: 'الصف الأول الثانوي',
    shortLabel: 'أولى ثانوي',
    category: 'sec',
    categoryLabel: 'ثانوي',
    ladderOrder: 12,
    standardAgeMin: 15,
    standardAgeMax: 16,
  },
  {
    id: 'sec_2',
    name: 'الصف الثاني الثانوي',
    shortLabel: 'ثانية ثانوي',
    category: 'sec',
    categoryLabel: 'ثانوي',
    ladderOrder: 13,
    standardAgeMin: 16,
    standardAgeMax: 17,
  },
  {
    id: 'sec_3',
    name: 'الصف الثالث الثانوي',
    shortLabel: 'ثالثة ثانوي',
    category: 'sec',
    categoryLabel: 'ثانوي',
    ladderOrder: 14,
    standardAgeMin: 17,
    standardAgeMax: 18,
  },

  // Vocational / Technical
  {
    id: 'voc_1',
    name: 'دبلوم فني (صنايع / تجارة / زراعة)',
    shortLabel: 'دبلوم فني',
    category: 'vocational',
    categoryLabel: 'دبلومات',
    ladderOrder: -1,
    standardAgeMin: 15,
    standardAgeMax: 18,
  },
  {
    id: 'voc_2',
    name: 'معهد فني سنتين (فوق متوسط)',
    shortLabel: 'معهد فني',
    category: 'vocational',
    categoryLabel: 'معاهد',
    ladderOrder: -1,
    standardAgeMin: 18,
    standardAgeMax: 20,
  },

  // University / College
  {
    id: 'univ_1',
    name: 'الفرقة الأولى جامعي (أولى كلية)',
    shortLabel: 'أولى جامعة',
    category: 'university',
    categoryLabel: 'جامعي',
    ladderOrder: 15,
    standardAgeMin: 18,
    standardAgeMax: 19,
  },
  {
    id: 'univ_2',
    name: 'الفرقة الثانية جامعي (ثانية كلية)',
    shortLabel: 'ثانية جامعة',
    category: 'university',
    categoryLabel: 'جامعي',
    ladderOrder: 16,
    standardAgeMin: 19,
    standardAgeMax: 20,
  },
  {
    id: 'univ_3',
    name: 'الفرقة الثالثة جامعي (ثالثة كلية)',
    shortLabel: 'ثالثة جامعة',
    category: 'university',
    categoryLabel: 'جامعي',
    ladderOrder: 17,
    standardAgeMin: 20,
    standardAgeMax: 21,
  },
  {
    id: 'univ_4',
    name: 'الفرقة الرابعة جامعي (رابعة كلية)',
    shortLabel: 'رابعة جامعة',
    category: 'university',
    categoryLabel: 'جامعي',
    ladderOrder: 18,
    standardAgeMin: 21,
    standardAgeMax: 22,
  },
  {
    id: 'univ_5',
    name: 'الفرقة الخامسة جامعي (هندسة / طب أسنان / صيدلة)',
    shortLabel: 'خامسة جامعة',
    category: 'university',
    categoryLabel: 'جامعي',
    ladderOrder: 19,
    standardAgeMin: 22,
    standardAgeMax: 23,
  },
  {
    id: 'univ_6',
    name: 'الفرقة السادسة جامعي (طب بشري)',
    shortLabel: 'سادسة طب',
    category: 'university',
    categoryLabel: 'جامعي',
    ladderOrder: 20,
    standardAgeMin: 23,
    standardAgeMax: 24,
  },
  {
    id: 'univ_post',
    name: 'دراسات عليا (ماجستير / دبلومة / دكتوراه)',
    shortLabel: 'دراسات عليا',
    category: 'university',
    categoryLabel: 'دراسات عليا',
    ladderOrder: -1,
  },

  // Graduates & Work
  {
    id: 'grad_high',
    name: 'خريج (مؤهل عالي)',
    shortLabel: 'خريج مؤهل عالي',
    category: 'graduated',
    categoryLabel: 'خريج',
    ladderOrder: -1,
  },
  {
    id: 'grad_mid',
    name: 'خريج (مؤهل فوق متوسط / دبلوم)',
    shortLabel: 'خريج دبلوم',
    category: 'graduated',
    categoryLabel: 'خريج دبلوم',
    ladderOrder: -1,
  },
  {
    id: 'work_emp',
    name: 'موظف / يعمل',
    shortLabel: 'موظف',
    category: 'working',
    categoryLabel: 'عمل',
    ladderOrder: -1,
  },
  {
    id: 'work_biz',
    name: 'أعمال حرة / قطاع خاص',
    shortLabel: 'أعمال حرة',
    category: 'working',
    categoryLabel: 'عمل',
    ladderOrder: -1,
  },
  {
    id: 'work_home',
    name: 'ربة منزل',
    shortLabel: 'ربة منزل',
    category: 'working',
    categoryLabel: 'ربة منزل',
    ladderOrder: -1,
  },
  {
    id: 'work_retired',
    name: 'بالمعاش / متقاعد',
    shortLabel: 'بالمعاش',
    category: 'working',
    categoryLabel: 'متقاعد',
    ladderOrder: -1,
  },
  {
    id: 'other_pre',
    name: 'طفل دون سن التعليم',
    shortLabel: 'دون سن التعليم',
    category: 'other',
    categoryLabel: 'أخرى',
    ladderOrder: -1,
  },
];

/**
 * Grade progression ladder sorted by ladderOrder (1 to 20)
 */
export const STUDENT_LADDER: EducationalStageOption[] = EDUCATIONAL_STAGES
  .filter((s) => s.ladderOrder > 0)
  .sort((a, b) => a.ladderOrder - b.ladderOrder);

/**
 * Fuzzy matches any Arabic stage text to one of the catalog entries
 */
export function matchStageByName(text?: string): EducationalStageOption | undefined {
  if (!text || !text.trim()) return undefined;
  const clean = normalizeArabicText(text.trim());

  // 1. Direct match on id, name, or shortLabel
  const exact = EDUCATIONAL_STAGES.find(
    (s) =>
      normalizeArabicText(s.name) === clean ||
      normalizeArabicText(s.shortLabel) === clean ||
      s.id.toLowerCase() === text.trim().toLowerCase()
  );
  if (exact) return exact;

  // 2. Keyword patterns
  if (/(كي جي 1|كيجي 1|kg1|روض[هة] اول[ىي]|حضانه 1)/.test(clean)) return EDUCATIONAL_STAGES.find((s) => s.id === 'kg_1');
  if (/(كي جي 2|كيجي 2|kg2|روض[هة] ثاني[هة]|حضانه 2)/.test(clean)) return EDUCATIONAL_STAGES.find((s) => s.id === 'kg_2');

  if (/(اول[ىي] ابتدائ[يى]|صف اول ابتدائ|1 ابتدائ)/.test(clean)) return EDUCATIONAL_STAGES.find((s) => s.id === 'prim_1');
  if (/(ثاني[هة] ابتدائ[يى]|صف ثان ابتدائ|2 ابتدائ)/.test(clean)) return EDUCATIONAL_STAGES.find((s) => s.id === 'prim_2');
  if (/(ثالث[هة] ابتدائ[يى]|صف ثالث ابتدائ|3 ابتدائ)/.test(clean)) return EDUCATIONAL_STAGES.find((s) => s.id === 'prim_3');
  if (/(رابع[هة] ابتدائ[يى]|صف رابع ابتدائ|4 ابتدائ)/.test(clean)) return EDUCATIONAL_STAGES.find((s) => s.id === 'prim_4');
  if (/(خامس[هة] ابتدائ[يى]|صف خامس ابتدائ|5 ابتدائ)/.test(clean)) return EDUCATIONAL_STAGES.find((s) => s.id === 'prim_5');
  if (/(سادس[هة] ابتدائ[يى]|صف سادس ابتدائ|6 ابتدائ)/.test(clean)) return EDUCATIONAL_STAGES.find((s) => s.id === 'prim_6');

  if (/(اول[ىي] اعداد[يى]|صف اول اعداد|1 اعداد)/.test(clean)) return EDUCATIONAL_STAGES.find((s) => s.id === 'prep_1');
  if (/(ثاني[هة] اعداد[يى]|صف ثان اعداد|2 اعداد)/.test(clean)) return EDUCATIONAL_STAGES.find((s) => s.id === 'prep_2');
  if (/(ثالث[هة] اعداد[يى]|صف ثالث اعداد|3 اعداد)/.test(clean)) return EDUCATIONAL_STAGES.find((s) => s.id === 'prep_3');

  if (/(اول[ىي] ثانو[يى]|صف اول ثانو|1 ثانو)/.test(clean)) return EDUCATIONAL_STAGES.find((s) => s.id === 'sec_1');
  if (/(ثاني[هة] ثانو[يى]|صف ثان ثانو|2 ثانو)/.test(clean)) return EDUCATIONAL_STAGES.find((s) => s.id === 'sec_2');
  if (/(ثالث[هة] ثانو[يى]|صف ثالث ثانو|3 ثانو)/.test(clean)) return EDUCATIONAL_STAGES.find((s) => s.id === 'sec_3');

  if (/(اول[ىي] جامع[هة]|اول[ىي] كلي[هة]|فرق[هة] اول[ىي] جامع|1 جامع|1 كلي)/.test(clean)) return EDUCATIONAL_STAGES.find((s) => s.id === 'univ_1');
  if (/(ثاني[هة] جامع[هة]|ثاني[هة] كلي[هة]|فرق[هة] ثاني[هة] جامع|2 جامع|2 كلي)/.test(clean)) return EDUCATIONAL_STAGES.find((s) => s.id === 'univ_2');
  if (/(ثالث[هة] جامع[هة]|ثالث[هة] كلي[هة]|فرق[هة] ثالث[هة] جامع|3 جامع|3 كلي)/.test(clean)) return EDUCATIONAL_STAGES.find((s) => s.id === 'univ_3');
  if (/(رابع[هة] جامع[هة]|رابع[هة] كلي[هة]|فرق[هة] رابع[هة] جامع|4 جامع|4 كلي)/.test(clean)) return EDUCATIONAL_STAGES.find((s) => s.id === 'univ_4');
  if (/(خامس[هة] جامع[هة]|خامس[هة] كلي[هة]|فرق[هة] خامس[هة]|5 جامع|5 كلي|هندس[هة]|صيدل[هة]|اسنان)/.test(clean)) return EDUCATIONAL_STAGES.find((s) => s.id === 'univ_5');
  if (/(سادس[هة] جامع[هة]|سادس[هة] طب|طب بشر[يى]|فرق[هة] سادس[هة]|6 طب)/.test(clean)) return EDUCATIONAL_STAGES.find((s) => s.id === 'univ_6');

  if (/(دبلوم|صنايع|تجار[هة]|زراع[هة])/.test(clean)) return EDUCATIONAL_STAGES.find((s) => s.id === 'voc_1');
  if (/(معهد|فوق متوسط)/.test(clean)) return EDUCATIONAL_STAGES.find((s) => s.id === 'voc_2');

  if (/(خريج|مؤهل عال|ليسانس|بكالوريوس)/.test(clean)) return EDUCATIONAL_STAGES.find((s) => s.id === 'grad_high');
  if (/(دبلوم متوسط|خريج دبلوم)/.test(clean)) return EDUCATIONAL_STAGES.find((s) => s.id === 'grad_mid');
  if (/(رب[هة] منزل|ست بيت)/.test(clean)) return EDUCATIONAL_STAGES.find((s) => s.id === 'work_home');
  if (/(معاش|متقاعد)/.test(clean)) return EDUCATIONAL_STAGES.find((s) => s.id === 'work_retired');
  if (/(موظف|يعمل|عامل|مدرس|طبيب|محام|محاسب)/.test(clean)) return EDUCATIONAL_STAGES.find((s) => s.id === 'work_emp');
  if (/(حر|اعمال حر[هة]|تجاره|سائق|مهن[يى]|صنايعي)/.test(clean)) return EDUCATIONAL_STAGES.find((s) => s.id === 'work_biz');

  return undefined;
}

/**
 * Calculates academic advancement by N years along the student ladder.
 * If the student advances past the 4th/5th year of university, advances to "خريج (مؤهل عالي)".
 * If the current stage is not on the student ladder (e.g. "موظف" or "ربة منزل"), returns current text unchanged.
 */
export function advanceEducationalStage(currentText: string | undefined, yearsToAdvance: number = 1): string {
  if (!currentText || !currentText.trim()) {
    return currentText || '';
  }

  const matched = matchStageByName(currentText);
  if (!matched || matched.ladderOrder <= 0) {
    // Not on student progression ladder
    return currentText;
  }

  const currentOrder = matched.ladderOrder;
  const targetOrder = currentOrder + yearsToAdvance;

  // If progressed beyond college 4th year (or 5th/6th year if originally higher)
  const maxUndergradOrder = currentOrder >= 19 ? 20 : 18;
  if (targetOrder > maxUndergradOrder) {
    return 'خريج (مؤهل عالي)';
  }

  const targetStage = STUDENT_LADDER.find((s) => s.ladderOrder === targetOrder);
  return targetStage ? targetStage.name : 'خريج (مؤهل عالي)';
}

/**
 * Extracts birth date from YYYY-MM-DD or 14-digit Egyptian National ID
 */
export function extractBirthYearAndMonth(dateOfBirth?: string, nationalId?: string): { birthYear?: number; birthMonth?: number } {
  if (dateOfBirth && /^\d{4}-\d{2}/.test(dateOfBirth)) {
    const parts = dateOfBirth.split('-');
    const y = parseInt(parts[0], 10);
    const m = parseInt(parts[1], 10);
    if (!isNaN(y) && y >= 1900 && y <= 2030) {
      return { birthYear: y, birthMonth: m };
    }
  }

  if (nationalId) {
    const cleanId = normalizeDigits(nationalId).replace(/\D/g, '');
    if (cleanId.length === 14) {
      const centuryDigit = parseInt(cleanId[0], 10);
      const yearPart = parseInt(cleanId.substring(1, 3), 10);
      const monthPart = parseInt(cleanId.substring(3, 5), 10);
      const century = centuryDigit === 2 ? 1900 : centuryDigit === 3 ? 2000 : null;
      if (century !== null) {
        return { birthYear: century + yearPart, birthMonth: monthPart };
      }
    }
  }

  return {};
}

/**
 * Calculates current age as of a reference year (defaults to current system year, ~2026)
 */
export function calculateAge(dateOfBirth?: string, nationalId?: string, referenceYear: number = 2026): number | undefined {
  const { birthYear } = extractBirthYearAndMonth(dateOfBirth, nationalId);
  if (!birthYear) return undefined;
  const age = referenceYear - birthYear;
  return age >= 0 && age <= 120 ? age : undefined;
}

export interface EducationInspectionResult {
  currentStageText: string;
  matchedOption?: EducationalStageOption;
  category: EducationalStageOption['category'];
  categoryLabel: string;
  calculatedAge?: number;
  isOutdated: boolean;
  outdatedReason?: string;
  suggestedStage?: string;
}

/**
 * Inspects a person's recorded education and evaluates whether it is outdated or missing
 */
export function inspectPersonEducation(person: Person, referenceYear: number = 2026): EducationInspectionResult {
  const currentStageText = (person.occupation || '').trim();
  const matchedOption = matchStageByName(currentStageText);
  const category: EducationalStageOption['category'] = matchedOption ? matchedOption.category : 'other';
  const categoryLabel = matchedOption ? matchedOption.categoryLabel : 'غير محدد';
  const calculatedAge = calculateAge(person.dateOfBirth, person.nationalId, referenceYear);

  let isOutdated = false;
  let outdatedReason: string | undefined = undefined;
  let suggestedStage: string | undefined = undefined;

  if (!currentStageText) {
    isOutdated = true;
    outdatedReason = 'المرحلة التعليمية / الوظيفة غير مسجلة.';
  } else if (currentStageText === 'طالب' || currentStageText === 'طالبة') {
    isOutdated = true;
    outdatedReason = 'مسجل كمسمى عام («طالب») دون تحديد السنة أو المرحلة الدراسية.';
    if (calculatedAge !== undefined) {
      const byAge = suggestStageByAge(calculatedAge);
      if (byAge) {
        suggestedStage = byAge.name;
      }
    }
  } else if (matchedOption && matchedOption.ladderOrder > 0) {
    // Student on the ladder
    if (calculatedAge !== undefined && matchedOption.standardAgeMax !== undefined) {
      const ageDiff = calculatedAge - matchedOption.standardAgeMax;
      // If the person is 3 or more years older than the standard age for this stage
      if (ageDiff >= 3) {
        isOutdated = true;
        outdatedReason = `العمر المقدر (${calculatedAge} سنة) أكبر بكثير من المرحلة المسجلة («${matchedOption.shortLabel}» - المتوقع ${matchedOption.standardAgeMin}–${matchedOption.standardAgeMax} سنة). البيانات قديمة بنحو ${ageDiff} سنوات.`;
        // Calculate advancement by age diff
        suggestedStage = advanceEducationalStage(matchedOption.name, Math.min(ageDiff, 4));
      }
    }
  }

  return {
    currentStageText,
    matchedOption,
    category,
    categoryLabel,
    calculatedAge,
    isOutdated,
    outdatedReason,
    suggestedStage,
  };
}

/**
 * Helper to suggest a stage based on approximate age (used only as recommendation when stage is totally missing)
 */
export function suggestStageByAge(age: number): EducationalStageOption | undefined {
  if (age < 4) return EDUCATIONAL_STAGES.find((s) => s.id === 'other_pre');
  if (age === 4) return EDUCATIONAL_STAGES.find((s) => s.id === 'kg_1');
  if (age === 5) return EDUCATIONAL_STAGES.find((s) => s.id === 'kg_2');
  if (age === 6) return EDUCATIONAL_STAGES.find((s) => s.id === 'prim_1');
  if (age === 7) return EDUCATIONAL_STAGES.find((s) => s.id === 'prim_2');
  if (age === 8) return EDUCATIONAL_STAGES.find((s) => s.id === 'prim_3');
  if (age === 9) return EDUCATIONAL_STAGES.find((s) => s.id === 'prim_4');
  if (age === 10) return EDUCATIONAL_STAGES.find((s) => s.id === 'prim_5');
  if (age === 11) return EDUCATIONAL_STAGES.find((s) => s.id === 'prim_6');
  if (age === 12) return EDUCATIONAL_STAGES.find((s) => s.id === 'prep_1');
  if (age === 13) return EDUCATIONAL_STAGES.find((s) => s.id === 'prep_2');
  if (age === 14) return EDUCATIONAL_STAGES.find((s) => s.id === 'prep_3');
  if (age === 15) return EDUCATIONAL_STAGES.find((s) => s.id === 'sec_1');
  if (age === 16) return EDUCATIONAL_STAGES.find((s) => s.id === 'sec_2');
  if (age === 17) return EDUCATIONAL_STAGES.find((s) => s.id === 'sec_3');
  if (age === 18) return EDUCATIONAL_STAGES.find((s) => s.id === 'univ_1');
  if (age === 19) return EDUCATIONAL_STAGES.find((s) => s.id === 'univ_2');
  if (age === 20) return EDUCATIONAL_STAGES.find((s) => s.id === 'univ_3');
  if (age === 21) return EDUCATIONAL_STAGES.find((s) => s.id === 'univ_4');
  if (age >= 22) return EDUCATIONAL_STAGES.find((s) => s.id === 'grad_high');
  return undefined;
}
