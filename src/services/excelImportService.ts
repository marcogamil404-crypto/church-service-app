import { doc, writeBatch } from 'firebase/firestore';
import { db } from './firebase.ts';
import { COLLECTIONS, sanitizeForFirestore } from './churchFirestore.ts';
import { Family, FamilyMember, Person, User } from '../types/church.ts';
import { ParsedFamily, ParsedFamilyMember } from '../utils/excelFamilyParser.ts';
import {
  checkDuplicateFamily,
  normalizeArabicText,
  normalizePhone,
} from '../utils/churchLogic.ts';
import {
  appendPreservedImportNote,
  normalizeImportedEgyptianMobile,
  sanitizeFamilyForFirestoreSave,
  sanitizePersonForFirestoreSave,
} from '../utils/dataValidationLogic.ts';
import { guardSensitiveOfflineOperation } from '../utils/offlineOutboxLogic.ts';

export interface ImportProgress {
  phase: 'preparing' | 'saving_people' | 'saving_families' | 'finalizing' | 'completed' | 'error';
  percent: number;
  currentBatch: number;
  totalBatches: number;
  savedFamilies: number;
  totalFamilies: number;
  savedPeople: number;
  totalPeople: number;
  statusMessage: string;
}

export interface ImportDataIssue {
  scope: 'person' | 'family';
  targetName: string;
  sheetName: string;
  rowNumber?: number;
  field: 'nationalId' | 'phone' | 'secondaryPhone';
  code: string;
  originalValue: string;
  message: string;
}

export interface ImportResult {
  success: boolean;
  totalApprovedFamilies: number;
  savedFamiliesCount: number;
  skippedFamiliesCount: number;
  totalApprovedMembers: number;
  savedPeopleCount: number;
  linkedExistingPeopleCount: number;
  skippedEmptySheetsCount: number;
  duplicateWarningsCount: number;
  invalidRowsCount: number;
  insideKafrFamiliesCount: number;
  outsideKafrFamiliesCount: number;
  normalizedPhonesCount: number;
  preservedInvalidPhonesCount: number;
  preservedInvalidNationalIdsCount: number;
  dataIssues: ImportDataIssue[];
  errors: string[];
  savedFamilies: Family[];
  savedPeople: Person[];
  timestamp: string;
}

export interface ExecuteImportOptions {
  familiesToImport: ParsedFamily[];
  existingFamilies: Family[];
  existingPeople: Person[];
  currentUser: User;
  onProgress?: (progress: ImportProgress) => void;
  // Batch size: 40 operations per chunk (well within Firestore 500 limit)
  peopleBatchSize?: number;
  familyBatchSize?: number;
  _injectedDb?: any;
  _injectedWriteBatch?: (db: any) => any;
  _injectedDoc?: (db: any, path: string, id: string) => any;
}

/**
 * Sanitizes an ID to guarantee it conforms strictly to Firestore rules:
 * matches '^[a-zA-Z0-9_\-]+$' and size <= 128
 */
export function sanitizeDocumentId(rawId: string): string {
  const cleaned = rawId.replace(/[^a-zA-Z0-9_\-]/g, '_').substring(0, 100);
  return cleaned || `id_${Date.now()}`;
}

export function buildFamilyDocId(
  familyNumber: string | null,
  headOfHousehold: string,
  sheetIndex: number,
  area?: string,
  importOrder?: number
): string {
  const isCare = area && (area.includes('ترعاهم') || area.includes('خارج'));
  const prefix = isCare ? 'fam_care' : 'fam_imp';
  const cleanNum = familyNumber ? familyNumber.replace(/\D/g, '') : 'na';
  const ordPart = importOrder !== undefined ? `ord${String(importOrder).padStart(4, '0')}_` : '';
  const headClean = headOfHousehold
    .trim()
    .replace(/[^a-zA-Z0-9\u0600-\u06FF]/g, '_')
    .substring(0, 20);
  return sanitizeDocumentId(`${prefix}_${ordPart}s${sheetIndex}_num${cleanNum}_${headClean}`);
}

/**
 * Builds a deterministic document ID for a Person.
 */
export function buildPersonDocId(
  nationalId: string | null | undefined,
  name: string,
  familyDocId: string,
  memberSequence: number
): string {
  if (nationalId && nationalId.trim().length === 14) {
    return sanitizeDocumentId(`per_imp_nid_${nationalId.trim()}`);
  }
  const cleanName = name
    .trim()
    .replace(/[^a-zA-Z0-9\u0600-\u06FF]/g, '_')
    .substring(0, 15);
  return sanitizeDocumentId(`per_imp_${familyDocId}_m${memberSequence}_${cleanName}`);
}

/**
 * Executes the full Excel family import into Cloud Firestore.
 * 
 * Features:
 * 1. Checks and links existing central Person records (zero duplicates).
 * 2. Creates new central Person records for members without existing records.
 * 3. Builds and saves approved Family records with their nested FamilyMember links.
 * 4. Uses safe chunked Firestore writeBatch operations.
 * 5. Provides live progress callbacks for UI responsiveness.
 * 6. Guarantees safe retryability and idempotency without creating duplicate records.
 */
export async function executeExcelFamilyImport(
  options: ExecuteImportOptions
): Promise<ImportResult> {
  const {
    familiesToImport,
    existingFamilies,
    existingPeople,
    currentUser,
    onProgress,
    peopleBatchSize = 40,
    familyBatchSize = 25,
    _injectedDb,
    _injectedWriteBatch,
    _injectedDoc,
  } = options;

  const targetDb = _injectedDb || db;
  const targetWriteBatch = _injectedWriteBatch || writeBatch;
  const targetDoc = _injectedDoc || doc;

  const result: ImportResult = {
    success: false,
    totalApprovedFamilies: 0,
    savedFamiliesCount: 0,
    skippedFamiliesCount: 0,
    totalApprovedMembers: 0,
    savedPeopleCount: 0,
    linkedExistingPeopleCount: 0,
    skippedEmptySheetsCount: familiesToImport.filter((f) => f.isEmptySheet || (f.members.length === 0)).length,
    duplicateWarningsCount: familiesToImport.reduce((acc, f) => {
      let count = f.warnings.filter((w) => w.includes('تكرار') || w.includes('تطابق')).length;
      count += f.members.reduce((mAcc, m) => mAcc + m.warnings.filter((w) => w.includes('تكرار') || w.includes('تطابق')).length, 0);
      return acc + count;
    }, 0),
    invalidRowsCount: 0,
    insideKafrFamiliesCount: 0,
    outsideKafrFamiliesCount: 0,
    normalizedPhonesCount: 0,
    preservedInvalidPhonesCount: 0,
    preservedInvalidNationalIdsCount: 0,
    dataIssues: [],
    errors: [],
    savedFamilies: [],
    savedPeople: [],
    timestamp: new Date().toISOString(),
  };

  const isOnline = typeof navigator === 'undefined' || typeof navigator.onLine !== 'boolean' ? true : navigator.onLine;
  const guard = guardSensitiveOfflineOperation('excel_import', currentUser, isOnline);
  if (!guard.allowed) {
    result.errors.push(
      guard.reason || 'يجب تسجيل الدخول بحساب مشرف عام (Admin) مع توفر اتصال بالإنترنت لاستيراد ملفات الإكسل.'
    );
    return result;
  }

  // 1. Filter only valid, non-excluded families that have members,
  // strictly preserving the sequential importOrder!
  const approvedFamilies = familiesToImport
    .filter((f) => !f.isExcluded && f.members && f.members.length > 0)
    .sort((a, b) => (a.importOrder || 0) - (b.importOrder || 0));

  result.totalApprovedFamilies = approvedFamilies.length;
  result.totalApprovedMembers = approvedFamilies.reduce((acc, f) => acc + f.members.length, 0);
  result.insideKafrFamiliesCount = approvedFamilies.filter((f) => f.category === 'inside_kafr').length;
  result.outsideKafrFamiliesCount = approvedFamilies.filter((f) => f.category === 'outside_kafr_care').length;

  if (approvedFamilies.length === 0) {
    result.errors.push('لا توجد أسر صالحة ومعتمدة للاستيراد في ورقة العمل المحددة.');
    return result;
  }

  const nowIso = new Date().toISOString().split('T')[0];

  onProgress?.({
    phase: 'preparing',
    percent: 5,
    currentBatch: 0,
    totalBatches: 1,
    savedFamilies: 0,
    totalFamilies: approvedFamilies.length,
    savedPeople: 0,
    totalPeople: result.totalApprovedMembers,
    statusMessage: 'جاري فحص وتجهيز سجلات الأفراد والأسر للربط والتخزين السحابي...',
  });

  // Track people to insert and a lookup of all available people (existing + newly created)
  const peopleToInsert: Person[] = [];
  const allPeopleMap = new Map<string, Person>();

  // Index existing people for fast duplicate detection
  existingPeople.forEach((p) => {
    allPeopleMap.set(p.id, p);
  });

  // Helper index for National ID lookup
  const personByNationalId = new Map<string, Person>();
  existingPeople.forEach((p) => {
    if (p.nationalId?.trim()) {
      personByNationalId.set(p.nationalId.trim(), p);
    }
  });

  // Helper index for Name + Phone lookup (requiring at least 7 valid phone digits)
  const personByNamePhone = new Map<string, Person>();
  existingPeople.forEach((p) => {
    if (p.phone?.trim()) {
      const cleanDigits = normalizePhone(p.phone);
      if (cleanDigits.length >= 7) {
        const key = `${normalizeArabicText(p.fullName)}_${cleanDigits}`;
        personByNamePhone.set(key, p);
      }
    }
  });

  // --- STAGE 1: Prepare People Records & Link Member References ---
  // Store mapping of member unique key to personId
  const memberPersonIdMap = new Map<string, string>();

  for (const family of approvedFamilies) {
    const isCareFamily = family.area === 'أسر ترعاهم الكنيسة' || family.sheetName.includes('ترعاهم');

    family.members.forEach((member, memberIdx) => {
      const memberKey = `s${family.sheetIndex}_m${memberIdx}_${member.name}`;

      // Check if person already matched in preview
      const matched = member.personDuplicate?.matchedPerson;
      if (matched && 'id' in matched && matched.id) {
        memberPersonIdMap.set(memberKey, matched.id);
        result.linkedExistingPeopleCount++;
        return;
      }

      // Check if matching national ID exists
      if (member.nationalId && personByNationalId.has(member.nationalId.trim())) {
        const matched = personByNationalId.get(member.nationalId.trim())!;
        memberPersonIdMap.set(memberKey, matched.id);
        result.linkedExistingPeopleCount++;
        return;
      }

      // Check if matching normalized name + phone exists (strictly requiring >= 7 valid digits)
      const lookupPhoneInput = member.phone?.trim() || member.rawPhone?.trim() || '';
      if (lookupPhoneInput) {
        const mobileNorm = normalizeImportedEgyptianMobile(lookupPhoneInput);
        const memberCleanDigits = mobileNorm.isValidMobile
          ? mobileNorm.normalized
          : normalizePhone(lookupPhoneInput);
        if (memberCleanDigits.length >= 7) {
          const namePhoneKey = `${normalizeArabicText(member.name)}_${memberCleanDigits}`;
          if (personByNamePhone.has(namePhoneKey)) {
            const matched = personByNamePhone.get(namePhoneKey)!;
            memberPersonIdMap.set(memberKey, matched.id);
            result.linkedExistingPeopleCount++;
            return;
          }
        }
      }

      // Generate a clean, compliant document ID for the new Person
      const familyDocId = buildFamilyDocId(
        family.familyNumber,
        family.headOfHousehold,
        family.sheetIndex,
        family.area,
        family.importOrder
      );
      const personId = buildPersonDocId(
        member.nationalId,
        member.name,
        familyDocId,
        member.sequence || memberIdx + 1
      );

      // Check if person was already registered with this exact deterministic ID (e.g. from a previous partial run)
      if (allPeopleMap.has(personId)) {
        memberPersonIdMap.set(memberKey, personId);
        result.linkedExistingPeopleCount++;
        return;
      }

      // Construct Person draft and sanitize phone/nationalId against firestore.rules without losing data
      const draftPerson: Person = {
        id: personId,
        fullName: member.name.trim().substring(0, 150),
        nationalId: (member.rawNationalId ?? member.nationalId)?.trim() || undefined,
        phone: (member.rawPhone ?? member.phone)?.trim() || undefined,
        dateOfBirth: member.birthDate?.trim() || undefined,
        gender: member.gender || 'male',
        address: family.address ? family.address.trim().substring(0, 250) : 'كفر أسعد',
        area: isCareFamily ? 'أسر ترعاهم الكنيسة (خارج الكفر)' : 'كفر أسعد - البلد',
        confessionFather: family.confessionFather || 'أبونا ميخائيل',
        occupation: member.occupation?.trim() || undefined,
        notes: member.notes?.trim() || (family.familyNumber ? `أسرة رقم ${family.familyNumber}` : undefined),
        createdAt: nowIso,
        createdBy: currentUser.id,
      };

      const sanitizedPersonRes = sanitizePersonForFirestoreSave(draftPerson, 'إكسل');
      const newPerson = sanitizedPersonRes.person;
      result.normalizedPhonesCount += sanitizedPersonRes.normalizedMobileCount;

      for (const issue of sanitizedPersonRes.issues) {
        if (issue.field === 'nationalId') {
          result.preservedInvalidNationalIdsCount++;
        } else {
          result.preservedInvalidPhonesCount++;
        }
        result.dataIssues.push({
          scope: 'person',
          targetName: newPerson.fullName,
          sheetName: family.sheetName,
          rowNumber: member.rowNumber,
          field: issue.field === 'nationalId' ? 'nationalId' : issue.field === 'secondaryPhone' ? 'secondaryPhone' : 'phone',
          code: issue.code,
          originalValue: issue.originalValue,
          message: issue.reason,
        });
      }

      peopleToInsert.push(newPerson);
      allPeopleMap.set(personId, newPerson);
      memberPersonIdMap.set(memberKey, personId);

      // Add to lookup maps to deduplicate siblings or spouses in the same workbook
      if (newPerson.nationalId) {
        personByNationalId.set(newPerson.nationalId, newPerson);
      }
      if (newPerson.phone) {
        const cleanDigits = normalizePhone(newPerson.phone);
        if (cleanDigits.length >= 7) {
          const namePhoneKey = `${normalizeArabicText(newPerson.fullName)}_${cleanDigits}`;
          personByNamePhone.set(namePhoneKey, newPerson);
        }
      }
    });
  }

  // --- STAGE 2: Prepare Family Documents ---
  const familiesToInsert: Family[] = [];

  for (const family of approvedFamilies) {
    const familyId = buildFamilyDocId(
      family.familyNumber,
      family.headOfHousehold,
      family.sheetIndex,
      family.area,
      family.importOrder
    );

    // Check if family already exists in database (by name/head/phone OR by deterministic ID)
    const famPhoneNorm = normalizeImportedEgyptianMobile(family.phone);
    const dupPhoneCandidate = famPhoneNorm.isValidMobile
      ? famPhoneNorm.normalized
      : family.phone !== 'غير مسجل'
        ? family.phone
        : '';
    const existingMatch = checkDuplicateFamily(
      existingFamilies,
      family.familyName,
      family.headOfHousehold,
      dupPhoneCandidate
    );
    const existingById = existingFamilies.find((f) => f.id === familyId);

    if (existingMatch || existingById) {
      result.skippedFamiliesCount++;
      continue;
    }

    const isCareFamily = family.category === 'outside_kafr_care' || (family.area && family.area.includes('ترعاهم'));

    // Build mapped family members with raw identifiers ready for shared family sanitization
    const draftMembers: FamilyMember[] = family.members.map((m, idx) => {
      const memberKey = `s${family.sheetIndex}_m${idx}_${m.name}`;
      const personId = memberPersonIdMap.get(memberKey);

      return {
        id: `mem_s${family.sheetIndex}_${idx + 1}`,
        personId: personId || undefined,
        name: m.name.trim().substring(0, 150),
        nationalId: (m.rawNationalId ?? m.nationalId)?.trim() || undefined,
        relationship: m.relationship,
        customRelationship: m.customRelationship,
        gender: m.gender || 'male',
        birthDate: m.birthDate,
        phone: (m.rawPhone ?? m.phone)?.trim() || undefined,
        occupation: m.occupation,
        confessionFather: family.confessionFather || 'أبونا ميخائيل',
        notes: m.notes,
      };
    });

    // Embed deterministic order metadata in notes to guarantee permanent stable sorting
    const sectionTag = isCareFamily ? 'أسر_ترعاهم_الكنيسة_خارج_الكفر' : 'داخل_كفر_أسعد';
    const importOrderTag = `[ترتيب_الاستيراد: ${String(family.importOrder || 0).padStart(4, '0')}] [القسم: ${sectionTag}] [ورقة: ${family.sheetIndex + 1}]`;
    const familyNotes = `${importOrderTag} ${family.notes || ''}`.trim().substring(0, 950);

    // Build Family draft and sanitize through shared helper matching validFamily & phone rules
    const draftFamily: Family = {
      id: familyId,
      familyName: family.familyName.trim().substring(0, 150),
      headOfHousehold: family.headOfHousehold.trim().substring(0, 150),
      phone: (family.phone && family.phone.trim()) || 'غير مسجل',
      address: (family.address && family.address.trim().substring(0, 250)) || 'كفر أسعد',
      area: isCareFamily ? 'أسر ترعاهم الكنيسة (خارج الكفر)' : 'كفر أسعد - البلد',
      confessionFather: family.confessionFather || 'أبونا ميخائيل',
      notes: familyNotes,
      createdAt: nowIso,
      members: draftMembers,
    };

    const sanitizedFamilyRes = sanitizeFamilyForFirestoreSave(draftFamily, 'إكسل');
    let familyRecord = sanitizedFamilyRes.family;

    // Preserve any landline/invalid head/raw family phone in Family.notes when replaced by another member's mobile or 'غير مسجل'
    if (family.rawFamilyPhone) {
      const rawFamCheck = normalizeImportedEgyptianMobile(family.rawFamilyPhone);
      if (!rawFamCheck.isEmpty && !rawFamCheck.isValidMobile) {
        const label = rawFamCheck.isLandline ? 'هاتف أسرة أرضي محفوظ' : 'هاتف أسرة غير صالح محفوظ';
        familyRecord = {
          ...familyRecord,
          notes: appendPreservedImportNote(
            familyRecord.notes,
            [`${label} (إكسل): ${rawFamCheck.original}`],
            950
          ),
        };
      }
    }

    for (const issue of sanitizedFamilyRes.issues) {
      result.dataIssues.push({
        scope: 'family',
        targetName: familyRecord.familyName,
        sheetName: family.sheetName,
        field: issue.field === 'secondaryPhone' ? 'secondaryPhone' : 'phone',
        code: issue.code,
        originalValue: issue.originalValue,
        message: issue.reason,
      });
    }

    familiesToInsert.push(familyRecord);
  }

  // --- STAGE 3: Chunked Batched Writes to Cloud Firestore ---
  // Helper to split array into chunks
  function chunkArray<T>(items: T[], size: number): T[][] {
    const chunks: T[][] = [];
    for (let i = 0; i < items.length; i += size) {
      chunks.push(items.slice(i, i + size));
    }
    return chunks;
  }

  const peopleChunks = chunkArray(peopleToInsert, peopleBatchSize);
  const familyChunks = chunkArray(familiesToInsert, familyBatchSize);
  const totalBatches = peopleChunks.length + familyChunks.length;
  let executedBatches = 0;

  // A. Save People Batches
  for (let i = 0; i < peopleChunks.length; i++) {
    const chunk = peopleChunks[i];
    const batch = targetWriteBatch(targetDb);

    for (const person of chunk) {
      const cleanPerson = sanitizeForFirestore(person);
      const personRef = targetDoc(targetDb, COLLECTIONS.PEOPLE, person.id);
      batch.set(personRef, cleanPerson, { merge: true });
    }

    try {
      await batch.commit();
      executedBatches++;
      result.savedPeopleCount += chunk.length;
      result.savedPeople.push(...chunk);

      const percent = Math.round((executedBatches / Math.max(totalBatches, 1)) * 90);
      onProgress?.({
        phase: 'saving_people',
        percent: Math.min(percent, 50),
        currentBatch: executedBatches,
        totalBatches,
        savedFamilies: 0,
        totalFamilies: approvedFamilies.length,
        savedPeople: result.savedPeopleCount,
        totalPeople: result.totalApprovedMembers,
        statusMessage: `جاري حفظ السجلات المركزية للأفراد (تم حفظ ${result.savedPeopleCount} من ${peopleToInsert.length} فرداً)...`,
      });
    } catch (err: any) {
      const errMsg = `خطأ أثناء حفظ حزمة الأفراد رقم ${i + 1}: ${err?.message || String(err)}`;
      console.error(errMsg, err);
      result.errors.push(errMsg);
      onProgress?.({
        phase: 'error',
        percent: 0,
        currentBatch: executedBatches,
        totalBatches,
        savedFamilies: result.savedFamiliesCount,
        totalFamilies: approvedFamilies.length,
        savedPeople: result.savedPeopleCount,
        totalPeople: result.totalApprovedMembers,
        statusMessage: errMsg,
      });
      return result;
    }
  }

  // B. Save Family Batches
  for (let i = 0; i < familyChunks.length; i++) {
    const chunk = familyChunks[i];
    const batch = targetWriteBatch(targetDb);

    for (const family of chunk) {
      const cleanFamily = sanitizeForFirestore(family);
      const familyRef = targetDoc(targetDb, COLLECTIONS.FAMILIES, family.id);
      batch.set(familyRef, cleanFamily, { merge: true });
    }

    try {
      await batch.commit();
      executedBatches++;
      result.savedFamiliesCount += chunk.length;
      result.savedFamilies.push(...chunk);

      const percent = Math.round((executedBatches / Math.max(totalBatches, 1)) * 95);
      onProgress?.({
        phase: 'saving_families',
        percent: Math.max(50, Math.min(percent, 95)),
        currentBatch: executedBatches,
        totalBatches,
        savedFamilies: result.savedFamiliesCount,
        totalFamilies: approvedFamilies.length,
        savedPeople: result.savedPeopleCount,
        totalPeople: result.totalApprovedMembers,
        statusMessage: `جاري حفظ واعتماد سجلات الأسر في Firestore (تم حفظ ${result.savedFamiliesCount} من ${familiesToInsert.length} أسرة)...`,
      });
    } catch (err: any) {
      const errMsg = `خطأ أثناء حفظ حزمة الأسر رقم ${i + 1}: ${err?.message || String(err)}`;
      console.error(errMsg, err);
      result.errors.push(errMsg);
      onProgress?.({
        phase: 'error',
        percent: 0,
        currentBatch: executedBatches,
        totalBatches,
        savedFamilies: result.savedFamiliesCount,
        totalFamilies: approvedFamilies.length,
        savedPeople: result.savedPeopleCount,
        totalPeople: result.totalApprovedMembers,
        statusMessage: errMsg,
      });
      return result;
    }
  }

  // Completed successfully
  result.success = result.errors.length === 0;

  onProgress?.({
    phase: 'completed',
    percent: 100,
    currentBatch: totalBatches,
    totalBatches,
    savedFamilies: result.savedFamiliesCount,
    totalFamilies: approvedFamilies.length,
    savedPeople: result.savedPeopleCount,
    totalPeople: result.totalApprovedMembers,
    statusMessage: `اكتمل استيراد ${result.savedFamiliesCount} أسرة و ${result.savedPeopleCount} فرداً بنجاح!`,
  });

  return result;
}
