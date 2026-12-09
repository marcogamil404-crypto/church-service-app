import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildStudentDataIssuesReport,
  calculateAgeFromBirthDateString,
  calculateStudentAge,
  checkStageAgeMatch,
  DATA_ISSUES_REPORT_TITLE,
  evaluateStudentDataIssues,
  getDaysInMonth,
  getStageAgeRange,
  isLeapYear,
  NATIONAL_ID_ERROR_MSG,
  normalizeAndValidateNationalId,
  normalizeDigitsToEnglish,
  normalizeEgyptianPhone,
  PARENT_PHONE_ERROR_MSG,
  prepareStudentPayloadForSave,
  sanitizeFamilyForFirestoreSave,
  sanitizePersonForFirestoreSave,
  sanitizeStudentForBackupRestore,
  STAGE_AGE_WARNING_MSG,
  validateEgyptianPhone,
  normalizeImportedEgyptianMobile,
} from './dataValidationLogic.ts';
import { ClassRoom, Stage, Student, User } from '../types/church.ts';

const TEST_STAGES: Stage[] = [
  {
    id: 'stage_nursery',
    name: 'حضانة',
    description: 'مرحلة الحضانة',
    code: 'nursery',
    iconName: 'Baby',
    meetingDay: 'الجمعة',
    meetingTime: '09:00',
    order: 1,
    isActive: true,
  },
  {
    id: 'stage_prim_a',
    name: 'ابتدائي أ (1-3)',
    description: 'الصفوف من الأول للثالث الابتدائي',
    code: 'prim_a',
    iconName: 'Book',
    meetingDay: 'الجمعة',
    meetingTime: '10:00',
    order: 2,
    isActive: true,
  },
  {
    id: 'stage_prim_b',
    name: 'ابتدائي ب (4-6)',
    description: 'الصفوف من الرابع للسادس الابتدائي',
    code: 'prim_b',
    iconName: 'BookOpen',
    meetingDay: 'الجمعة',
    meetingTime: '10:00',
    order: 3,
    isActive: true,
  },
  {
    id: 'stage_prep',
    name: 'إعدادي',
    description: 'المرحلة الإعدادية',
    code: 'prep',
    iconName: 'Award',
    meetingDay: 'الجمعة',
    meetingTime: '12:00',
    order: 4,
    isActive: true,
  },
  {
    id: 'stage_sec',
    name: 'ثانوي',
    description: 'المرحلة الثانوية',
    code: 'sec',
    iconName: 'Compass',
    meetingDay: 'الجمعة',
    meetingTime: '14:00',
    order: 5,
    isActive: true,
  },
];

const TEST_CLASSES: ClassRoom[] = [
  { id: 'cls_prim_1', stageId: 'stage_prim_a', name: 'أولى ابتدائي', gradeLevel: '1', servantIds: [] },
  { id: 'cls_prep_1', stageId: 'stage_prep', name: 'أولى إعدادي', gradeLevel: '1', servantIds: [] },
];

test('normalizeDigitsToEnglish converts Arabic-Indic and Persian digits to ASCII English digits', () => {
  assert.equal(normalizeDigitsToEnglish('٠١٢٣٤٥٦٧٨٩'), '0123456789');
  assert.equal(normalizeDigitsToEnglish('۰۱۲۳۴۵۶۷۸۹'), '0123456789');
  assert.equal(normalizeDigitsToEnglish(' ٢٩٩٠٥١٤١٣٠٠١٥٥ '), '29905141300155');
  assert.equal(normalizeDigitsToEnglish(undefined), '');
});

test('Egyptian National ID validation handles valid 2xxx / 3xxx, leap years, Arabic digits, and empty allowed', () => {
  // Empty is allowed (marked in dataIssues, not blocking)
  const emptyRes = normalizeAndValidateNationalId('');
  assert.equal(emptyRes.isEmpty, true);
  assert.equal(emptyRes.isValid, true);
  assert.equal(emptyRes.normalized, '');

  // Valid 1990s (starts with 2)
  const valid1999 = normalizeAndValidateNationalId('29905141300155');
  assert.equal(valid1999.isValid, true);
  assert.equal(valid1999.isEmpty, false);
  assert.equal(valid1999.birthDate, '1999-05-14');

  // Valid 2000s (starts with 3) with Arabic digits
  const validArabic2015 = normalizeAndValidateNationalId('٣١٥٠٨٢٢١٣٠٠١٥٥');
  assert.equal(validArabic2015.isValid, true);
  assert.equal(validArabic2015.normalized, '31508221300155');
  assert.equal(validArabic2015.birthDate, '2015-08-22');

  // Leap year Feb 29 (2000 is leap year, 2024 is leap year)
  assert.equal(isLeapYear(2000), true);
  assert.equal(isLeapYear(1900), false);
  assert.equal(isLeapYear(2024), true);
  assert.equal(getDaysInMonth(2024, 2), 29);
  assert.equal(getDaysInMonth(2023, 2), 28);

  const leap2000 = normalizeAndValidateNationalId('30002291300123');
  assert.equal(leap2000.isValid, true);
  assert.equal(leap2000.birthDate, '2000-02-29');

  const leap2024 = normalizeAndValidateNationalId('32402291300123');
  assert.equal(leap2024.isValid, true);
  assert.equal(leap2024.birthDate, '2024-02-29');
});

test('Egyptian National ID validation rejects invalid lengths, prefixes, repeated digits, and impossible calendar dates', () => {
  const invalidCases = [
    '00000000000000',
    '11111111111111',
    '22222222222222',
    '33333333333333',
    '21111111111111',
    '31111111111111',
    '30000000000000',
    '19905141300155', // invalid century prefix 1
    '40501011300155', // invalid century prefix 4
    '30102291300123', // 2001 is not leap year
    '32302291300123', // 2023 is not leap year
    '20002291300123', // 1900 is not leap year!
    '29913011300155', // month 13
    '29900011300155', // month 00
    '29904311300155', // April 31
    '29904001300155', // day 00
    '2990514130015', // 13 digits
    '299051413001559', // 15 digits
    '2990514130015a', // letter
  ];

  for (const nid of invalidCases) {
    const res = normalizeAndValidateNationalId(nid);
    assert.equal(res.isValid, false, `Expected National ID "${nid}" to be rejected`);
    assert.equal(res.error, NATIONAL_ID_ERROR_MSG);
  }
});

test('Egyptian mobile phone validation handles valid prefixes, Arabic digits, 10->11 auto-zero, and rejections', () => {
  assert.equal(normalizeEgyptianPhone('١٠١٢٣٤٥٦٧٨'), '01012345678');
  assert.equal(normalizeEgyptianPhone('۰۱۲۹۸۷۶۵۴۳۲'), '01298765432');

  for (const valid of ['01012345678', '01112345678', '01212345678', '01512345678', '1012345678', '١٢١٢٣٤٥٦٧٨']) {
    const res = validateEgyptianPhone(valid, { required: true });
    assert.equal(res.isValid, true, `Expected phone "${valid}" to be valid`);
    assert.match(res.normalized, /^01[0125]\d{8}$/);
  }

  const rejectedRequired = [
    '',
    ' ',
    '0',
    '00',
    '010123456', // 9 digits
    '0101234567', // 10 digits starting with 0
    '010123456789', // 12 digits
    '01312345678', // invalid prefix 013
    '01412345678', // invalid prefix 014
    '02012345678', // invalid prefix 020
    '010-1234-5678', // symbols
    '0101234567a', // letter
    'غير مسجل',
  ];

  for (const bad of rejectedRequired) {
    const res = validateEgyptianPhone(bad, { required: true });
    assert.equal(res.isValid, false, `Expected phone "${bad}" to be rejected`);
    assert.equal(res.error, PARENT_PHONE_ERROR_MSG);
  }

  // Optional student phone allows empty, validates non-empty
  assert.equal(validateEgyptianPhone('', { required: false }).isValid, true);
  assert.equal(validateEgyptianPhone('01312345678', { required: false }).isValid, false);
});

test('calculateStudentAge prioritizes National ID birthdate and accurately handles calendar birthday boundary', () => {
  const fixedToday = new Date(2026, 11, 5); // 2026-12-05

  // Birthday yesterday (2010-12-04) -> 16 years old
  assert.equal(calculateAgeFromBirthDateString('2010-12-04', fixedToday), 16);
  // Birthday tomorrow (2010-12-06) -> still 15 years old
  assert.equal(calculateAgeFromBirthDateString('2010-12-06', fixedToday), 15);

  // National ID overrides inaccurate birthDate field
  const fromNid = calculateStudentAge({
    nationalId: '31505011300155', // 2015-05-01 -> 11 years old on 2026-12-05
    birthDate: '2010-01-01', // inaccurate legacy field
    today: fixedToday,
  });
  assert.equal(fromNid.age, 11);
  assert.equal(fromNid.birthDateSource, 'nationalId');
  assert.equal(fromNid.resolvedBirthDate, '2015-05-01');

  // Fallback to birthDate when National ID is empty
  const fromFallback = calculateStudentAge({
    nationalId: '',
    birthDate: '2014-03-10',
    today: fixedToday,
  });
  assert.equal(fromFallback.age, 12);
  assert.equal(fromFallback.birthDateSource, 'birthDate');
});

test('checkStageAgeMatch flags non-blocking mismatch warning and prepareStudentPayloadForSave records & clears dataIssues', () => {
  const fixedToday = new Date(2026, 11, 5); // 2026-12-05
  assert.deepEqual(getStageAgeRange('stage_prim_a', TEST_STAGES)?.min, 6);
  assert.deepEqual(getStageAgeRange('stage_prim_a', TEST_STAGES)?.max, 10);

  // 8-year-old in stage_prim_a (6..10) -> match
  const matchRes = checkStageAgeMatch({ age: 8, stageId: 'stage_prim_a', stages: TEST_STAGES });
  assert.equal(matchRes.isMismatch, false);
  assert.equal(matchRes.warning, undefined);

  // 16-year-old in stage_prim_a -> non-blocking warning
  const mismatchRes = checkStageAgeMatch({ age: 16, stageId: 'stage_prim_a', stages: TEST_STAGES });
  assert.equal(mismatchRes.isMismatch, true);
  assert.equal(mismatchRes.warning, STAGE_AGE_WARNING_MSG);

  // prepareStudentPayloadForSave does NOT throw on stage mismatch or empty nationalId
  const savedWithWarnings = prepareStudentPayloadForSave(
    {
      id: 'std_1',
      fullName: 'مخدوم تجريبي',
      gender: 'male',
      birthDate: '2010-01-01', // 16 yrs in stage_prim_a
      nationalId: '',
      phone: '',
      parentName: 'الأب',
      parentPhone: '1212345678', // 10 digits auto-fixed to 01212345678
      address: 'كفر أسعد',
      stageId: 'stage_prim_a',
      classId: 'cls_prim_1',
      isActive: true,
      registrationDate: '2026-12-05',
      statusHistory: [],
    },
    TEST_STAGES,
    { hadExistingNationalId: true, today: fixedToday }
  );

  assert.equal(savedWithWarnings.parentPhone, '01212345678');
  assert.equal(savedWithWarnings.nationalId, '');
  assert.ok(savedWithWarnings.dataIssues?.some((i) => i.code === 'missing_national_id'));
  assert.ok(savedWithWarnings.dataIssues?.some((i) => i.code === 'stage_age_mismatch'));

  // Fixing National ID and matching stage clears dataIssues completely
  const cleanSaved = prepareStudentPayloadForSave(
    {
      ...savedWithWarnings,
      nationalId: '٣١٨٠٥٠١١٣٠٠١٥٥', // 2018-05-01 -> 8 yrs old (matches stage_prim_a)
    },
    TEST_STAGES,
    { hadExistingNationalId: true, today: fixedToday }
  );
  assert.equal(cleanSaved.nationalId, '31805011300155');
  assert.deepEqual(cleanSaved.dataIssues, []);

  // Invalid non-empty National ID or invalid parentPhone throws exact Arabic error
  assert.throws(
    () =>
      prepareStudentPayloadForSave(
        { ...cleanSaved, nationalId: '22222222222222' },
        TEST_STAGES
      ),
    (err: any) => err.message === NATIONAL_ID_ERROR_MSG
  );
  assert.throws(
    () =>
      prepareStudentPayloadForSave(
        { ...cleanSaved, parentPhone: '00' },
        TEST_STAGES
      ),
    (err: any) => err.message === PARENT_PHONE_ERROR_MSG
  );
});

test('buildStudentDataIssuesReport performs read-only legacy inspection scoped by permissions without mutating records', () => {
  const fixedToday = new Date(2026, 11, 5);
  const adminUser: User = {
    id: 'adm_1',
    name: 'مشرف',
    username: 'adm',
    role: 'admin',
    phone: '01200000000',
    assignedStageIds: [],
    isActive: true,
    createdAt: '2026-01-01',
  };
  const primServant: User = {
    id: 'srv_prim',
    name: 'خادم ابتدائي',
    username: 'srv',
    role: 'servant',
    permissionScope: 'classes_only',
    phone: '01200000001',
    assignedStageIds: ['stage_prim_a'],
    assignedClassIds: ['cls_prim_1'],
    isActive: true,
    createdAt: '2026-01-01',
  };

  // Legacy students with NO stored dataIssues field
  const legacyInvalidPhoneStudent: Student = {
    id: 'std_legacy_bad_phone',
    fullName: 'أبانوب مجدي',
    gender: 'male',
    birthDate: '2018-04-01',
    nationalId: '31804011300155',
    phone: '',
    parentName: 'مجدي',
    parentPhone: '00', // legacy invalid phone
    address: 'كفر أسعد',
    stageId: 'stage_prim_a',
    classId: 'cls_prim_1',
    isActive: true,
    registrationDate: '2024-01-01',
    statusHistory: [],
  };
  const legacyPrepMissingNidStudent: Student = {
    id: 'std_legacy_prep',
    fullName: 'مارينا عادل',
    gender: 'female',
    birthDate: '2013-02-01', // 13 yrs -> matches prep (12-16)
    phone: '',
    parentName: 'عادل',
    parentPhone: '01012345678',
    address: 'كفر أسعد',
    stageId: 'stage_prep',
    classId: 'cls_prep_1',
    isActive: true,
    registrationDate: '2024-01-01',
    statusHistory: [],
  };
  const cleanStudent: Student = {
    id: 'std_clean',
    fullName: 'كيرلس هاني',
    gender: 'male',
    birthDate: '2018-06-01',
    nationalId: '31806011300155',
    phone: '',
    parentName: 'هاني',
    parentPhone: '01212345678',
    address: 'كفر أسعد',
    stageId: 'stage_prim_a',
    classId: 'cls_prim_1',
    isActive: true,
    registrationDate: '2024-01-01',
    statusHistory: [],
  };

  const allStudents = [legacyInvalidPhoneStudent, legacyPrepMissingNidStudent, cleanStudent];
  const adminReport = buildStudentDataIssuesReport(allStudents, TEST_STAGES, TEST_CLASSES, adminUser, fixedToday);

  assert.equal(adminReport.title, DATA_ISSUES_REPORT_TITLE);
  assert.equal(adminReport.totalStudentsWithIssues, 2);
  assert.equal(adminReport.invalidCount, 1);
  assert.equal(adminReport.missingCount, 1);
  // Zero mutation of input legacy student objects
  assert.equal(legacyInvalidPhoneStudent.dataIssues, undefined);
  assert.equal(legacyPrepMissingNidStudent.dataIssues, undefined);

  // Servant sees ONLY students in their permitted class (not std_legacy_prep)
  const servantReport = buildStudentDataIssuesReport(allStudents, TEST_STAGES, TEST_CLASSES, primServant, fixedToday);
  assert.equal(servantReport.totalStudentsWithIssues, 1);
  assert.equal(servantReport.rows[0].student.id, 'std_legacy_bad_phone');
  assert.ok(evaluateStudentDataIssues(cleanStudent, TEST_STAGES, fixedToday).length === 0);
});

test('transferStudent + evaluateStudentDataIssues updates stage_age_mismatch across transfers and preserves legacy statusHistory', async () => {
  const { transferStudent } = await import('./churchLogic.ts');
  const fixedToday = new Date(2026, 11, 5);

  const cleanPrimStudent: Student = {
    id: 'std_tr_clean',
    fullName: 'مارك سمير',
    gender: 'male',
    birthDate: '2018-05-01', // 8 yrs -> matches stage_prim_a (6-10)
    nationalId: '31805011300155',
    phone: '',
    parentName: 'سمير',
    parentPhone: '01012345678',
    address: 'كفر أسعد',
    stageId: 'stage_prim_a',
    classId: 'cls_prim_1',
    isActive: true,
    registrationDate: '2025-01-01',
    statusHistory: [
      {
        id: 'tr_initial',
        date: '2025-09-01',
        fromStageId: 'stage_nursery',
        fromClassId: 'cls_kg2',
        toStageId: 'stage_prim_a',
        toClassId: 'cls_prim_1',
        reason: 'ترقية',
        transferredByServantName: 'خادم الحضانة',
      },
    ],
    dataIssues: [],
  };

  // Transfer to prep (12-16) -> 8 yrs mismatches stage_prep
  const movedToPrep = transferStudent(cleanPrimStudent, 'stage_prep', 'cls_prep_1', 'المشرف العام', 'نقل تجريبي');
  const movedToPrepIssues = evaluateStudentDataIssues(movedToPrep, TEST_STAGES, fixedToday);
  assert.equal(movedToPrep.statusHistory.length, 2);
  assert.equal(movedToPrep.statusHistory[0].id, 'tr_initial');
  assert.ok(
    movedToPrepIssues.some((i) => i.code === 'stage_age_mismatch' && i.message === STAGE_AGE_WARNING_MSG)
  );

  // Move back to matching stage_prim_a -> clears stage_age_mismatch warning
  const movedBack = transferStudent(
    { ...movedToPrep, dataIssues: movedToPrepIssues },
    'stage_prim_a',
    'cls_prim_1',
    'المشرف العام',
    'إعادة للمرحلة المناسبة'
  );
  const movedBackIssues = evaluateStudentDataIssues(movedBack, TEST_STAGES, fixedToday);
  assert.deepEqual(movedBackIssues, []);
  assert.equal(movedBack.statusHistory.length, 3);
});

test('normalizeImportedEgyptianMobile normalizes international/Excel mobiles and rejects landlines without faking numbers', () => {
  // Valid international & dropped-leading-zero formats
  for (const [raw, expected] of [
    ['01012345678', '01012345678'],
    ['01112345678', '01112345678'],
    ['01212345678', '01212345678'],
    ['01512345678', '01512345678'],
    ['+201012345678', '01012345678'],
    ['00201112345678', '01112345678'],
    ['201212345678', '01212345678'],
    ['1012345678', '01012345678'],
    ['١٥١٢٣٤٥٦٧٨', '01512345678'],
    ['+20 10-1234-5678', '01012345678'],
  ]) {
    const res = normalizeImportedEgyptianMobile(raw);
    assert.equal(res.isValidMobile, true, `Expected ${raw} to normalize to valid mobile`);
    assert.equal(res.normalized, expected);
    assert.equal(res.isLandline, false);
  }

  // Landlines: strictly rejected as mobile, marked isLandline=true
  for (const landline of ['0502345678', '0223456789', '034234567', '2345678', '+20502345678']) {
    const res = normalizeImportedEgyptianMobile(landline);
    assert.equal(res.isValidMobile, false, `Landline ${landline} must not be treated as mobile`);
    assert.equal(res.isLandline, true, `Expected ${landline} to be detected as landline`);
    assert.equal(res.normalized, '');
  }

  // Empty / non-registered
  assert.equal(normalizeImportedEgyptianMobile('').isEmpty, true);
  assert.equal(normalizeImportedEgyptianMobile('غير مسجل').isEmpty, true);
  assert.equal(normalizeImportedEgyptianMobile('لا يوجد').isEmpty, true);

  // Invalid gibberish
  const bad = normalizeImportedEgyptianMobile('01312345678');
  assert.equal(bad.isValidMobile, false);
  assert.equal(bad.isLandline, false);
  assert.equal(bad.reason, 'invalid');
});

test('sanitizePersonForFirestoreSave & sanitizeFamilyForFirestoreSave preserve landlines/invalid NIDs in notes without data loss', () => {
  const personRes = sanitizePersonForFirestoreSave(
    {
      id: 'per_1',
      fullName: 'جرجس بولس',
      phone: '0502345678',
      secondaryPhone: '+201212345678',
      nationalId: '22222222222222',
      notes: 'بيانات قديمة',
      createdAt: '2026-12-05',
    },
    'إكسل'
  );

  assert.equal(personRes.person.phone, undefined);
  assert.equal(personRes.person.secondaryPhone, '01212345678');
  assert.equal(personRes.person.nationalId, undefined);
  assert.ok(personRes.person.notes?.includes('بيانات قديمة'));
  assert.ok(personRes.person.notes?.includes('0502345678'));
  assert.ok(personRes.person.notes?.includes('22222222222222'));
  assert.equal(personRes.issues.length, 2);

  // Family with landline primary phone + valid mobile on second member
  const mixedFam = sanitizeFamilyForFirestoreSave<{
    id: string;
    familyName: string;
    headOfHousehold: string;
    phone: string;
    address: string;
    createdAt: string;
    notes?: string;
    members: Array<{
      id: string;
      name: string;
      relationship: string;
      phone?: string;
      nationalId?: string;
      notes?: string;
    }>;
  }>(
    {
      id: 'fam_mixed',
      familyName: 'أسرة 10',
      headOfHousehold: 'الأب بولس',
      phone: '0502345678',
      address: 'كفر أسعد',
      createdAt: '2026-12-05',
      notes: '[ترتيب_الاستيراد: 0010]',
      members: [
        { id: 'm1', name: 'الأب بولس', relationship: 'father', phone: '0502345678', nationalId: '11111111111111' },
        { id: 'm2', name: 'الابن بيتر', relationship: 'son', phone: '1012345678', nationalId: '31505011300155' },
      ],
    },
    'إكسل'
  );
  assert.equal(mixedFam.family.phone, '01012345678');
  assert.ok(mixedFam.family.notes?.includes('[ترتيب_الاستيراد: 0010]'));
  assert.ok(mixedFam.family.notes?.includes('0502345678'));
  assert.equal(mixedFam.family.members![0].phone, undefined);
  assert.ok(mixedFam.family.members![0].notes?.includes('0502345678'));
  assert.ok(mixedFam.family.members![0].notes?.includes('11111111111111'));
  assert.equal(mixedFam.family.members![1].phone, '01012345678');
  assert.equal(mixedFam.family.members![1].nationalId, '31505011300155');

  // Family with ZERO valid mobiles -> 'غير مسجل' + preserves landline in notes
  const zeroMobileFam = sanitizeFamilyForFirestoreSave<{
    id: string;
    familyName: string;
    headOfHousehold: string;
    phone: string;
    address: string;
    createdAt: string;
    notes?: string;
    members: Array<{
      id: string;
      name: string;
      relationship: string;
      phone?: string;
      nationalId?: string;
      notes?: string;
    }>;
  }>(
    {
      id: 'fam_landline_only',
      familyName: 'أسرة أرضي فقط',
      headOfHousehold: 'الأب جرجس',
      phone: '0223456789',
      address: 'كفر أسعد',
      createdAt: '2026-12-05',
      members: [{ id: 'm1', name: 'الأب جرجس', relationship: 'father', phone: '0223456789' }],
    },
    'إكسل'
  );
  assert.equal(zeroMobileFam.family.phone, 'غير مسجل');
  assert.ok(zeroMobileFam.family.notes?.includes('0223456789'));
});


