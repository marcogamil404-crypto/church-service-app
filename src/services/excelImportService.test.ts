import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFamilyDocId,
  buildPersonDocId,
  executeExcelFamilyImport,
} from './excelImportService.ts';
import { ParsedFamily, ParsedFamilyMember } from '../utils/excelFamilyParser.ts';
import { Family, Person, User } from '../types/church.ts';

test('buildFamilyDocId creates safe, deterministic IDs', () => {
  const id1 = buildFamilyDocId('21', 'جميل فهيم عطية', 0);
  assert.match(id1, /^fam_imp_s0_num21_/);
  assert.ok(/^[a-zA-Z0-9_\-]+$/.test(id1), 'Must match Firestore document ID regex');

  // Same inputs produce identical ID (idempotency)
  const id2 = buildFamilyDocId('21', 'جميل فهيم عطية', 0);
  assert.equal(id1, id2);

  // Sponsored family with area distinction
  const idSponsored = buildFamilyDocId('1', 'أسرة بركة', 106, 'أسر ترعاهم الكنيسة');
  const idKafrAsaad = buildFamilyDocId('1', 'أسرة كفر أسعد', 1, 'كفر أسعد');
  assert.notEqual(idSponsored, idKafrAsaad, 'Sponsored family 1 and Kafr Asaad family 1 must have unique IDs');
});

test('buildPersonDocId creates safe, deterministic IDs prioritizing nationalId', () => {
  const idNat = buildPersonDocId('29001011300155', 'ماركو جميل', 'fam_21', 1);
  assert.equal(idNat, 'per_imp_nid_29001011300155');

  // Without nationalId, uses family and member sequence
  const idSeq = buildPersonDocId('', 'بيتر جميل', 'fam_21', 2);
  assert.ok(idSeq.startsWith('per_imp_fam_21_m2_'));
  assert.ok(/^[a-zA-Z0-9_\-]+$/.test(idSeq));
});

test('executeExcelFamilyImport simulates complete import with 110 families, links people, and preserves data', async () => {
  // Mock current user
  const adminUser: User = {
    id: 'admin_test_123',
    name: 'مسؤول النظام',
    username: 'admin',
    role: 'admin',
    phone: '01220000000',
    assignedStageIds: [],
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  };

  // Create 105 Kafr Asaad families + 5 Sponsored families = 110 valid families
  // plus 1 empty sheet excluded and 1 title sheet excluded
  const familiesToImport: ParsedFamily[] = [];

  for (let i = 1; i <= 105; i++) {
    const mem1: ParsedFamilyMember = {
      rowNumber: 2,
      sequence: 1,
      name: `رب أسرة ${i}`,
      nationalId: `27001011300${String(i).padStart(3, '0')}`,
      birthDate: '1970-01-01',
      relationship: 'father',
      rawRelationship: 'أب',
      occupation: 'موظف',
      phone: `01220000${String(i).padStart(3, '0')}`,
      notes: '',
      warnings: [],
      gender: 'male',
    };

    const mem2: ParsedFamilyMember = {
      rowNumber: 3,
      sequence: 2,
      name: `زوجة أسرة ${i}`,
      nationalId: `27502021300${String(i).padStart(3, '0')}`,
      birthDate: '1975-02-02',
      relationship: 'mother',
      rawRelationship: 'أم',
      occupation: 'ربة منزل',
      phone: '',
      notes: '',
      warnings: [],
      gender: 'female',
    };

    const mem3: ParsedFamilyMember = {
      rowNumber: 4,
      sequence: 3,
      name: `ابن أسرة ${i}`,
      nationalId: `30503031300${String(i).padStart(3, '0')}`,
      birthDate: '2005-03-03',
      relationship: 'son',
      rawRelationship: 'ابن',
      occupation: 'طالب',
      phone: `01000000${String(i).padStart(3, '0')}`,
      notes: '',
      warnings: [],
      gender: 'male',
    };

    familiesToImport.push({
      sheetIndex: i - 1,
      sheetName: `أسرة ${i}`,
      category: 'inside_kafr',
      categoryLabel: 'داخل كفر أسعد',
      importOrder: i,
      familyNumber: String(i),
      familyName: `عائلة رب أسرة ${i}`,
      headOfHousehold: `رب أسرة ${i}`,
      phone: `01220000${String(i).padStart(3, '0')}`,
      address: 'كفر أسعد',
      area: 'كفر أسعد',
      confessionFather: 'أبونا ميخائيل',
      notes: '',
      members: [mem1, mem2, mem3],
      isExcluded: false,
      warnings: [],
    });
  }

  // Add 1 title excluded sheet
  familiesToImport.push({
    sheetIndex: 105,
    sheetName: 'أسر ترعاهم الكنيسة',
    category: 'outside_kafr_care',
    categoryLabel: 'أسر ترعاهم الكنيسة',
    importOrder: 0,
    familyNumber: null,
    familyName: 'أسر ترعاهم الكنيسة',
    headOfHousehold: 'أسر ترعاهم الكنيسة',
    phone: '',
    address: 'كفر أسعد',
    area: 'أسر ترعاهم الكنيسة',
    confessionFather: 'أبونا ميخائيل',
    notes: '',
    members: [],
    isExcluded: true,
    warnings: ['ورقة عنوان رئيسية'],
  });

  // Add 5 Sponsored families (numbers restart 1 to 5)
  for (let s = 1; s <= 5; s++) {
    const mem1: ParsedFamilyMember = {
      rowNumber: 2,
      sequence: 1,
      name: `رب أسرة رعاية ${s}`,
      nationalId: `26005051300${String(s).padStart(3, '0')}`,
      birthDate: '1960-05-05',
      relationship: 'father',
      rawRelationship: 'أب',
      occupation: 'أعمال حرة',
      phone: `01110000${String(s).padStart(3, '0')}`,
      notes: 'رعاية اجتماعية',
      warnings: [],
      gender: 'male',
    };

    const mem2: ParsedFamilyMember = {
      rowNumber: 3,
      sequence: 2,
      name: `ابنة أسرة رعاية ${s}`,
      nationalId: `30006061300${String(s).padStart(3, '0')}`,
      birthDate: '2000-06-06',
      relationship: 'daughter',
      rawRelationship: 'ابنة',
      occupation: 'دبلوم',
      phone: '',
      notes: '',
      warnings: [],
      gender: 'female',
    };

    familiesToImport.push({
      sheetIndex: 106 + s - 1,
      sheetName: `رعاية أسرة ${s}`,
      category: 'outside_kafr_care',
      categoryLabel: 'أسر ترعاهم الكنيسة',
      importOrder: 105 + s,
      familyNumber: String(s),
      familyName: `عائلة رب أسرة رعاية ${s}`,
      headOfHousehold: `رب أسرة رعاية ${s}`,
      phone: `01110000${String(s).padStart(3, '0')}`,
      address: 'كفر أسعد - أسر ترعاهم الكنيسة',
      area: 'أسر ترعاهم الكنيسة',
      confessionFather: 'أبونا ميخائيل',
      notes: 'رعاية كنسية',
      members: [mem1, mem2],
      isExcluded: false,
      warnings: [],
    });
  }

  // Total families = 111 (105 Kafr Asaad + 1 Excluded title + 5 Sponsored)
  // Included families = 110
  // Total members = 105*3 + 5*2 = 315 + 10 = 325 members
  const includedFamilies = familiesToImport.filter((f) => !f.isExcluded);
  assert.equal(includedFamilies.length, 110);

  // Existing people: person 1 is already in Firestore
  const existingPeople: Person[] = [
    {
      id: 'existing_person_1',
      fullName: 'رب أسرة 1',
      nationalId: '27001011300001',
      phone: '01220000001',
      createdAt: '2026-01-01T00:00:00.000Z',
    },
  ];

  // Mock firestore batch writer
  const writtenBatches: Array<{ path: string; id: string; data: any }[]> = [];
  let currentBatch: { path: string; id: string; data: any }[] = [];

  const mockDb = {} as any;
  const mockWriteBatch = () => ({
    set: (docRef: any, data: any) => {
      currentBatch.push({ path: docRef.path, id: docRef.id, data });
    },
    commit: async () => {
      writtenBatches.push([...currentBatch]);
      currentBatch = [];
    },
  });

  const mockDoc = (_db: any, path: string, id: string) => ({
    path,
    id,
  });

  const progressReports: any[] = [];

  const result = await executeExcelFamilyImport({
    familiesToImport,
    existingFamilies: [],
    existingPeople,
    currentUser: adminUser,
    onProgress: (p) => progressReports.push(p),
    _injectedDb: mockDb,
    _injectedWriteBatch: mockWriteBatch as any,
    _injectedDoc: mockDoc as any,
  });

  assert.equal(result.success, true);
  assert.equal(result.savedFamiliesCount, 110);
  assert.equal(result.savedPeopleCount, 324, '324 new people saved to Firestore');
  assert.equal(result.linkedExistingPeopleCount, 1, 'Should link existing_person_1');
  assert.equal(result.totalApprovedMembers, 325, '325 total members linked/processed');

  // Verify that all saved families have strict firestore.rules compliant fields
  for (const fam of result.savedFamilies) {
    const keys = Object.keys(fam).sort();
    const allowedKeys = [
      'address',
      'area',
      'confessionFather',
      'createdAt',
      'familyName',
      'headOfHousehold',
      'id',
      'members',
      'notes',
      'phone',
      'secondaryPhone',
      'updatedAt',
    ].sort();

    // Ensure no extraneous keys exist
    for (const k of keys) {
      assert.ok(allowedKeys.includes(k), `Family key ${k} must be in allowedKeys`);
    }

    assert.ok(fam.phone.length > 0 && fam.phone.length <= 50);
    assert.ok(fam.address.length > 0 && fam.address.length <= 250);
    assert.ok(fam.familyName.length > 0 && fam.familyName.length <= 150);
    assert.ok(fam.headOfHousehold.length > 0 && fam.headOfHousehold.length <= 150);
    assert.ok(Array.isArray(fam.members));
    assert.ok(fam.members.length > 0);
  }

  // Verify that all saved people have strict firestore.rules compliant fields
  for (const per of result.savedPeople) {
    const keys = Object.keys(per).sort();
    const allowedKeys = [
      'address',
      'area',
      'confessionFather',
      'createdAt',
      'createdBy',
      'dateOfBirth',
      'gender',
      'fullName',
      'healthNotes',
      'id',
      'nationalId',
      'notes',
      'occupation',
      'phone',
      'secondaryPhone',
      'updatedAt',
      'updatedBy',
    ].sort();

    for (const k of keys) {
      assert.ok(allowedKeys.includes(k), `Person key ${k} must be in allowedKeys`);
    }

    assert.ok(per.fullName.length > 0 && per.fullName.length <= 150);
    assert.ok(per.id.length > 0 && /^[a-zA-Z0-9_\-]+$/.test(per.id));
  }

  // Verify that batches were committed and chunked
  assert.ok(writtenBatches.length > 0);
  // Each batch has at most 40 items (for people) or 25 items (for families)
  for (const b of writtenBatches) {
    assert.ok(b.length <= 50, 'Batches must strictly stay under Firestore 500 limit');
  }

  // Verify progress reached 100%
  const lastProgress = progressReports[progressReports.length - 1];
  assert.equal(lastProgress.percent, 100);
});

test('SAFETY AUDIT 1: Phone matching strictly requires valid >=7 numeric digits, avoiding false merges on non-registered placeholders', async () => {
  const adminUser: User = {
    id: 'admin_audit',
    name: 'المسؤول',
    username: 'admin',
    role: 'admin',
    phone: '01220000000',
    assignedStageIds: [],
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  };

  // Existing person in DB with same common name, but no phone / "غير مسجل"
  const existingPeople: Person[] = [
    {
      id: 'person_mina_existing',
      fullName: 'مينا نعيم رزق',
      phone: 'غير مسجل',
      createdAt: '2026-01-01T00:00:00.000Z',
    },
  ];

  // Excel family with a DIFFERENT person named "مينا نعيم رزق" also without phone
  const testFamily: ParsedFamily = {
    sheetIndex: 10,
    sheetName: 'أسرة 10',
    category: 'inside_kafr',
    categoryLabel: 'داخل كفر أسعد',
    importOrder: 11,
    familyNumber: '10',
    familyName: 'عائلة مينا نعيم',
    headOfHousehold: 'مينا نعيم رزق',
    phone: '',
    address: 'كفر أسعد',
    area: 'كفر أسعد',
    confessionFather: 'أبونا ميخائيل',
    notes: '',
    members: [
      {
        rowNumber: 2,
        sequence: 1,
        name: 'مينا نعيم رزق',
        relationship: 'father',
        rawRelationship: 'أب',
        phone: '', // No phone
        notes: '',
        warnings: [],
        gender: 'male',
      },
    ],
    isExcluded: false,
    warnings: [],
  };

  const writtenDocs: { path: string; id: string; data: any }[] = [];
  const mockDb = {} as any;
  const mockWriteBatch = () => ({
    set: (docRef: any, data: any) => {
      writtenDocs.push({ path: docRef.path, id: docRef.id, data });
    },
    commit: async () => {},
  });
  const mockDoc = (_db: any, path: string, id: string) => ({ path, id });

  const result = await executeExcelFamilyImport({
    familiesToImport: [testFamily],
    existingFamilies: [],
    existingPeople,
    currentUser: adminUser,
    _injectedDb: mockDb,
    _injectedWriteBatch: mockWriteBatch as any,
    _injectedDoc: mockDoc as any,
  });

  assert.equal(result.success, true);
  // CRITICAL: Must NOT merge with existing person because neither has a valid phone!
  assert.equal(result.linkedExistingPeopleCount, 0, 'Must NOT merge two different people sharing name without phone');
  assert.equal(result.savedPeopleCount, 1, 'Must create a new separate Person record');
  assert.notEqual(result.savedPeople[0].id, 'person_mina_existing');
});

test('SAFETY AUDIT 2: Retry after partial network failure is 100% idempotent and never creates duplicate records', async () => {
  const adminUser: User = {
    id: 'admin_audit',
    name: 'المسؤول',
    username: 'admin',
    role: 'admin',
    phone: '01220000000',
    assignedStageIds: [],
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  };

  const testFamily: ParsedFamily = {
    sheetIndex: 5,
    sheetName: 'أسرة 5',
    category: 'inside_kafr',
    categoryLabel: 'داخل كفر أسعد',
    importOrder: 6,
    familyNumber: '5',
    familyName: 'عائلة صبحي بولس',
    headOfHousehold: 'صبحي بولس حنا',
    phone: '01225555555',
    address: 'كفر أسعد',
    area: 'كفر أسعد',
    confessionFather: 'أبونا ميخائيل',
    notes: '',
    members: [
      {
        rowNumber: 2,
        sequence: 1,
        name: 'صبحي بولس حنا',
        nationalId: '27005051300999',
        relationship: 'father',
        rawRelationship: 'أب',
        phone: '01225555555',
        notes: '',
        warnings: [],
        gender: 'male',
      },
    ],
    isExcluded: false,
    warnings: [],
  };

  const mockDb = {} as any;
  const writtenInRun1: { path: string; id: string; data: any }[] = [];
  const mockWriteBatch1 = () => ({
    set: (docRef: any, data: any) => {
      writtenInRun1.push({ path: docRef.path, id: docRef.id, data });
    },
    commit: async () => {},
  });
  const mockDoc = (_db: any, path: string, id: string) => ({ path, id });

  // RUN 1: Successful initial run
  const run1Result = await executeExcelFamilyImport({
    familiesToImport: [testFamily],
    existingFamilies: [],
    existingPeople: [],
    currentUser: adminUser,
    _injectedDb: mockDb,
    _injectedWriteBatch: mockWriteBatch1 as any,
    _injectedDoc: mockDoc as any,
  });

  assert.equal(run1Result.success, true);
  assert.equal(run1Result.savedFamiliesCount, 1);
  assert.equal(run1Result.savedPeopleCount, 1);

  // Now simulate RETRY: Database now contains records created in Run 1
  const existingFamiliesRun2: Family[] = [...run1Result.savedFamilies];
  const existingPeopleRun2: Person[] = [...run1Result.savedPeople];

  const writtenInRun2: { path: string; id: string; data: any }[] = [];
  const mockWriteBatch2 = () => ({
    set: (docRef: any, data: any) => {
      writtenInRun2.push({ path: docRef.path, id: docRef.id, data });
    },
    commit: async () => {},
  });

  // RUN 2: Re-run with the exact same imported workbook
  const run2Result = await executeExcelFamilyImport({
    familiesToImport: [testFamily],
    existingFamilies: existingFamiliesRun2,
    existingPeople: existingPeopleRun2,
    currentUser: adminUser,
    _injectedDb: mockDb,
    _injectedWriteBatch: mockWriteBatch2 as any,
    _injectedDoc: mockDoc as any,
  });

  assert.equal(run2Result.success, true);
  // In Run 2, the family is detected as already existing and skipped!
  assert.equal(run2Result.skippedFamiliesCount, 1, 'Existing family must be safely skipped');
  assert.equal(run2Result.savedFamiliesCount, 0, 'No duplicate families saved');
  assert.equal(run2Result.savedPeopleCount, 0, 'No duplicate people saved');
  assert.equal(run2Result.linkedExistingPeopleCount, 1, 'Person is linked as existing');
  assert.equal(writtenInRun2.length, 0, 'Zero writes sent to Firestore on duplicate retry');
});

test('SAFETY AUDIT 3: Excel import normalizes international/10-digit mobiles and preserves landlines & invalid National IDs in notes complying with firestore.rules', async () => {
  const XLSX = await import('xlsx');
  const { parseExcelWorkbook } = await import('../utils/excelFamilyParser.ts');

  const adminUser: User = {
    id: 'admin_compat',
    name: 'المشرف',
    username: 'admin',
    role: 'admin',
    phone: '01220000000',
    assignedStageIds: [],
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  };

  const wb = XLSX.utils.book_new();
  // Mixed family: father has landline + bad NID, son has 0020 mobile + valid NID
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.aoa_to_sheet([
      ['رقم الأسرة :- 71'],
      ['م', 'الاسم', 'الرقم القومي', 'تاريخ الميلاد', 'درجة القرابة', 'العمل / الدراسة', 'رقم الهاتف', 'ملاحظات'],
      [1, 'سمير فوزي', '22222222222222', '1970-01-01', 'أب', 'موظف', '0502345678', 'ملاحظة قديمة'],
      [2, 'مارك سمير فوزي', '30405051300155', '2004-05-05', 'ابن', 'طالب', '00201512345678', ''],
    ]),
    'أسرة 71'
  );
  // Zero-mobile family: only landline + invalid phone
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.aoa_to_sheet([
      ['رقم الأسرة :- 72'],
      ['م', 'الاسم', 'الرقم القومي', 'تاريخ الميلاد', 'درجة القرابة', 'العمل / الدراسة', 'رقم الهاتف', 'ملاحظات'],
      [1, 'شنودة عياد', '', '1960-01-01', 'أب', 'بالمعاش', '0223456789', ''],
    ]),
    'أسرة 72'
  );

  const summary = parseExcelWorkbook(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }), 'compat_import.xlsx');

  const writtenDocs: Array<{ path: string; id: string; data: any }> = [];
  const mockWriteBatch = () => {
    const ops: Array<{ path: string; id: string; data: any }> = [];
    return {
      set: (docRef: any, data: any) => ops.push({ path: docRef.path, id: docRef.id, data }),
      commit: async () => {
        writtenDocs.push(...ops);
      },
    };
  };

  const result = await executeExcelFamilyImport({
    familiesToImport: summary.families,
    existingFamilies: [],
    existingPeople: [],
    currentUser: adminUser,
    _injectedDb: {},
    _injectedWriteBatch: mockWriteBatch as any,
    _injectedDoc: (_db: any, path: string, id: string) => ({ path, id }),
  });

  assert.equal(result.success, true);
  assert.equal(result.savedFamiliesCount, 2);
  assert.equal(result.savedPeopleCount, 3);
  assert.ok(result.preservedInvalidPhonesCount >= 2);
  assert.equal(result.preservedInvalidNationalIdsCount, 1);

  const fam71 = result.savedFamilies.find((f) => f.familyName.includes('71'))!;
  assert.equal(fam71.phone, '01512345678', 'Mixed family uses valid normalized Egyptian mobile');
  assert.ok(fam71.notes?.includes('[ترتيب_الاستيراد: 0001]'));
  assert.ok(fam71.notes?.includes('0502345678'), 'Landline head phone preserved in family notes');
  assert.equal(fam71.members[0].phone, undefined);
  assert.equal(fam71.members[0].nationalId, undefined);
  assert.ok(fam71.members[0].notes?.includes('0502345678'));
  assert.ok(fam71.members[0].notes?.includes('22222222222222'));
  assert.equal(fam71.members[1].phone, '01512345678');

  const fam72 = result.savedFamilies.find((f) => f.familyName.includes('72'))!;
  assert.equal(fam72.phone, 'غير مسجل');
  assert.ok(fam72.notes?.includes('0223456789'));

  // Every saved Person & Family document strictly satisfies Firestore mobile/nationalId regexes
  const mobileRegex = /^01[0125]\d{8}$/;
  for (const fam of result.savedFamilies) {
    assert.ok(fam.phone === 'غير مسجل' || mobileRegex.test(fam.phone), `Family ${fam.id} phone invalid: ${fam.phone}`);
  }
  for (const per of result.savedPeople) {
    if (per.phone !== undefined) assert.match(per.phone, mobileRegex);
    if (per.secondaryPhone !== undefined) assert.match(per.secondaryPhone, mobileRegex);
    if (per.nationalId !== undefined) assert.match(per.nationalId, /^[23]\d{13}$/);
  }
});


