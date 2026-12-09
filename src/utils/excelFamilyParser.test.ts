import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import {
  normalizeDigits,
  cleanArabicLabelText,
  extractFamilyNumber,
  extractFamilyNumberFromRow,
  extractFamilyNumberFromSheetName,
  isSpecialChurchCareSheet,
  parseExcelDate,
  inspectNationalId,
  mapArabicRelationship,
  detectHeaderMapping,
  findHeaderRow,
  parseExcelWorkbook,
} from './excelFamilyParser.ts';
import { Family, Person } from '../types/church.ts';
import { sortFamiliesInExcelOrder } from './churchLogic.ts';

test('normalizeDigits converts Arabic-Indic digits to ASCII standard', () => {
  assert.equal(normalizeDigits('٠١٢٣٤٥٦٧٨٩'), '0123456789');
  assert.equal(normalizeDigits('رقم ٢١'), 'رقم 21');
  assert.equal(normalizeDigits('01223334444'), '01223334444');
  assert.equal(normalizeDigits(null), '');
});

test('extractFamilyNumber accurately parses family number from various Arabic header formats', () => {
  assert.equal(extractFamilyNumber('رقم الأسرة :- 21'), '21');
  assert.equal(extractFamilyNumber('رقم الاسرة: ٢١'), '21');
  assert.equal(extractFamilyNumber('أسرة رقم 105'), '105');
  assert.equal(extractFamilyNumber('رقم الأسرة: ٧'), '7');
  assert.equal(extractFamilyNumber('42'), '42');
  assert.equal(extractFamilyNumber('(21)'), '21');
  assert.equal(extractFamilyNumber('[35]'), '35');
  assert.equal(extractFamilyNumber('ورقة بيضاء'), null);
});

test('extractFamilyNumber NEVER defaults missing family number to 1', () => {
  assert.equal(extractFamilyNumber(''), null);
  assert.equal(extractFamilyNumber('كشف العائلات'), null);
  assert.equal(extractFamilyNumber('Sheet1'), null);
  assert.notEqual(extractFamilyNumber('Sheet1'), '1');
});

test('parseExcelDate parses serial numbers, DD/MM/YYYY, and YYYY-MM-DD correctly', () => {
  // Serial number (e.g. 42000 is 2014-12-28)
  const serialRes = parseExcelDate(42000);
  assert.match(serialRes.formatted || '', /^2014-12-/);

  // Standard strings
  assert.equal(parseExcelDate('2015-05-20').formatted, '2015-05-20');
  assert.equal(parseExcelDate('15/06/2012').formatted, '2012-06-15');
  assert.equal(parseExcelDate('١٥/٠٦/٢٠١٢').formatted, '2012-06-15');
});

test('inspectNationalId extracts century, birthdate, and gender correctly from 14-digit ID', () => {
  // Male born on 1990-08-15 (Century 2, YY 90, MM 08, DD 15, gender digit 5 (odd))
  const maleNatId = '29008151234157';
  const maleRes = inspectNationalId(maleNatId);
  assert.equal(maleRes.isValid, true);
  assert.equal(maleRes.birthDate, '1990-08-15');
  assert.equal(maleRes.gender, 'male');

  // Female born on 2005-03-22 (Century 3, YY 05, MM 03, DD 22, gender digit 8 (even))
  const femaleNatId = '30503221234289';
  const femaleRes = inspectNationalId(femaleNatId);
  assert.equal(femaleRes.isValid, true);
  assert.equal(femaleRes.birthDate, '2005-03-22');
  assert.equal(femaleRes.gender, 'female');

  // Invalid length
  const shortId = '2900815';
  const shortRes = inspectNationalId(shortId);
  assert.equal(shortRes.isValid, false);
  assert.ok(shortRes.warning?.includes('14'));
});

test('mapArabicRelationship accurately matches common Arabic terms and preserves other', () => {
  assert.equal(mapArabicRelationship('أب').relationship, 'father');
  assert.equal(mapArabicRelationship('والد').relationship, 'father');
  assert.equal(mapArabicRelationship('رب الأسرة').relationship, 'father');
  assert.equal(mapArabicRelationship('أم').relationship, 'mother');
  assert.equal(mapArabicRelationship('زوجة').relationship, 'mother');
  assert.equal(mapArabicRelationship('ابن').relationship, 'son');
  assert.equal(mapArabicRelationship('ابنة').relationship, 'daughter');
  assert.equal(mapArabicRelationship('بنت').relationship, 'daughter');
  assert.equal(mapArabicRelationship('جد').relationship, 'grandfather');
  assert.equal(mapArabicRelationship('جدة').relationship, 'grandmother');

  const otherRel = mapArabicRelationship('حفيد بالمعمودية');
  assert.equal(otherRel.relationship, 'other');
  assert.equal(otherRel.customRelationship, 'حفيد بالمعمودية');
});

test('detectHeaderMapping and findHeaderRow identify the 8 standard columns', () => {
  const row2 = ['م', 'الاسم', 'الرقم القومي', 'تاريخ الميلاد', 'درجة القرابة', 'العمل / الدراسة', 'رقم الهاتف', 'ملاحظات'];
  const mapping = detectHeaderMapping(row2);
  assert.equal(mapping.sequence, 0);
  assert.equal(mapping.name, 1);
  assert.equal(mapping.nationalId, 2);
  assert.equal(mapping.birthDate, 3);
  assert.equal(mapping.relationship, 4);
  assert.equal(mapping.occupation, 5);
  assert.equal(mapping.phone, 6);
  assert.equal(mapping.notes, 7);

  const rows = [
    ['كنيسة السيدة العذراء بكفر أسعد'],
    ['رقم الأسرة :- 21'],
    row2,
  ];
  const headerInfo = findHeaderRow(rows);
  assert.ok(headerInfo !== null);
  assert.equal(headerInfo.headerRowIndex, 2);
});

test('parseExcelWorkbook ignores empty template rows and NEVER assumes every family has 9 members', () => {
  const wb = XLSX.utils.book_new();

  // A 9-row template sheet where only 2 rows are filled, and 7 rows are blank template cells
  const sheetData = [
    ['رقم الأسرة :- 55'],
    ['م', 'الاسم', 'الرقم القومي', 'تاريخ الميلاد', 'درجة القرابة', 'العمل / الدراسة', 'رقم الهاتف', 'ملاحظات'],
    [1, 'مينا نعيم رزق', '28001011300155', '1980-01-01', 'أب', 'محاسب', '01220000001', ''],
    [2, 'سيلفيا سمير فهمي', '28505051300266', '1985-05-05', 'أم', 'صيدلانية', '01220000002', ''],
    // 7 blank template rows with just empty strings or sequence numbers
    [3, '', '', '', '', '', '', ''],
    [4, '', '', '', '', '', '', ''],
    [5, '', '', '', '', '', '', ''],
    [6, '', '', '', '', '', '', ''],
    [7, '', '', '', '', '', '', ''],
    [8, '', '', '', '', '', '', ''],
    [9, '', '', '', '', '', '', ''],
  ];

  const ws = XLSX.utils.aoa_to_sheet(sheetData);
  XLSX.utils.book_append_sheet(wb, ws, 'أسرة 55');

  const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  const result = parseExcelWorkbook(buf, 'template_test.xlsx');

  assert.equal(result.totalParsedFamilies, 1);
  const fam = result.families[0];
  assert.equal(fam.familyNumber, '55');
  // CRITICAL: Exactly 2 members, NOT 9!
  assert.equal(fam.members.length, 2);
  assert.equal(fam.members[0].name, 'مينا نعيم رزق');
  assert.equal(fam.members[1].name, 'سيلفيا سمير فهمي');
});

test('parseExcelWorkbook parses multiple worksheets into structured families and detects duplicates', () => {
  const wb = XLSX.utils.book_new();

  // Sheet 1: Family 21
  const sheet1Data = [
    ['رقم الأسرة :- 21', '', '', '', '', '', '', ''],
    ['م', 'الاسم', 'الرقم القومي', 'تاريخ الميلاد', 'درجة القرابة', 'العمل / الدراسة', 'رقم الهاتف', 'ملاحظات'],
    [1, 'جميل فهيم عطية', '27005121300155', '1970-05-12', 'أب', 'موظف بالمعاش', '01223334444', 'شماس'],
    [2, 'مريم جرجس صليب', '27509141300266', '1975-09-14', 'أم', 'ربة منزل', '01223334445', ''],
    [3, 'ماركو جميل فهيم', '30201011300177', '2002-01-01', 'ابن', 'طالب جامعي', '01223334446', 'خادم ابتدائي'],
  ];
  const ws1 = XLSX.utils.aoa_to_sheet(sheet1Data);
  XLSX.utils.book_append_sheet(wb, ws1, 'أسرة 21');

  // Sheet 2: Family without number in row 1, but named 'أسرة 22'
  const sheet2Data = [
    ['كشف عائلات كفر أسعد'],
    ['م', 'الاسم', 'الرقم القومي', 'تاريخ الميلاد', 'درجة القرابة', 'العمل / الدراسة', 'رقم الهاتف', 'ملاحظات'],
    [1, 'مينا يوسف حبيب', '28511201300199', '1985-11-20', 'أب', 'مهندس', '01001112222', ''],
    [2, 'سارة كامل بطرس', '29007151300288', '1990-07-15', 'أم', 'معلمة', '01001112223', ''],
  ];
  const ws2 = XLSX.utils.aoa_to_sheet(sheet2Data);
  XLSX.utils.book_append_sheet(wb, ws2, 'أسرة 22');

  const wbBuf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });

  const existingFamilies: Family[] = [
    {
      id: 'fam_existing_21',
      familyName: 'عائلة جميل فهيم',
      headOfHousehold: 'جميل فهيم عطية',
      phone: '01223334444',
      address: 'كفر أسعد',
      createdAt: '2026-01-01',
      notes: 'رقم الأسرة بالدفتر: 21',
      members: [],
    },
  ];

  const existingPeople: Person[] = [
    {
      id: 'person_marco',
      fullName: 'ماركو جميل فهيم',
      nationalId: '30201011300177',
      phone: '01223334446',
      createdAt: '2026-01-01',
    },
  ];

  const result = parseExcelWorkbook(wbBuf, 'church_families.xlsx', existingFamilies, existingPeople);

  assert.equal(result.totalSheets, 2);
  assert.equal(result.totalParsedFamilies, 2);
  assert.equal(result.totalMembers, 5);

  // Check Sheet 1
  const fam1 = result.families[0];
  assert.equal(fam1.familyNumber, '21');
  assert.equal(fam1.headOfHousehold, 'جميل فهيم عطية');
  assert.equal(fam1.members.length, 3);
  assert.ok(fam1.familyDuplicate !== undefined, 'Sheet 1 should be flagged as duplicate of existing family');

  // Check marco duplicate person
  const marcoMember = fam1.members[2];
  assert.ok(marcoMember.personDuplicate !== undefined, 'Marco should be flagged as matching existing person');
  assert.equal(marcoMember.gender, 'male');
  assert.equal(marcoMember.relationship, 'son');

  // Check Sheet 2
  const fam2 = result.families[1];
  assert.equal(fam2.familyNumber, '22');
  assert.equal(fam2.headOfHousehold, 'مينا يوسف حبيب');
  assert.equal(fam2.members.length, 2);
  assert.equal(fam2.familyDuplicate, undefined, 'Sheet 2 has no duplicate');
});

test('extractFamilyNumberFromRow accurately extracts family numbers and NEVER falls for standalone numbers in cell A1', () => {
  // Case A: Exact user case: cell A1 has "رقم الأسرة :- 21"
  assert.equal(extractFamilyNumberFromRow(['رقم الأسرة :- 21']), '21');

  // Case B: Cell A1 has sequence "1", Cell B1 has "رقم الأسرة :- 21" (Root cause of "Family No. 1" bug)
  assert.equal(extractFamilyNumberFromRow([1, 'رقم الأسرة :- 21']), '21');
  assert.equal(extractFamilyNumberFromRow(['1', 'رقم الأسرة :- 21']), '21');
  assert.notEqual(extractFamilyNumberFromRow([1, 'رقم الأسرة :- 21']), '1');

  // Case C: Label and number split across adjacent cells: ['رقم الأسرة :-', 21]
  assert.equal(extractFamilyNumberFromRow(['رقم الأسرة :-', 21]), '21');
  assert.equal(extractFamilyNumberFromRow(['رقم الأسرة', ':', 21]), '21');
  assert.equal(extractFamilyNumberFromRow(['', 1, 'رقم الأسرة :-', '35']), '35');

  // Case D: Arabic numerals and tatweel
  assert.equal(extractFamilyNumberFromRow(['رقم الأسرة :ـ ٢١']), '21');
  assert.equal(extractFamilyNumberFromRow(['رقم الأسرة – 105']), '105');
  assert.equal(extractFamilyNumberFromRow(['أسرة رقم 7']), '7');

  // Case E: Row with no family label (should return null, NEVER pick up standalone numbers)
  assert.equal(extractFamilyNumberFromRow(['كشف العائلات']), null);
  assert.equal(extractFamilyNumberFromRow([1, 2, 3]), null);
  assert.equal(extractFamilyNumberFromRow(['', '']), null);
});

test('extractFamilyNumberFromSheetName extracts valid family numbers and rejects default Excel sheet names', () => {
  // Valid explicit family names
  assert.equal(extractFamilyNumberFromSheetName('أسرة 21'), '21');
  assert.equal(extractFamilyNumberFromSheetName('أسرة رقم 21'), '21');
  assert.equal(extractFamilyNumberFromSheetName('الأسرة 42'), '42');
  assert.equal(extractFamilyNumberFromSheetName('21'), '21');
  assert.equal(extractFamilyNumberFromSheetName('٢١'), '21');
  assert.equal(extractFamilyNumberFromSheetName('(21)'), '21');
  assert.equal(extractFamilyNumberFromSheetName('[35]'), '35');

  // Default Excel generated sheet names MUST return null (never use sheet index as family number!)
  assert.equal(extractFamilyNumberFromSheetName('Sheet1'), null);
  assert.equal(extractFamilyNumberFromSheetName('Sheet 1'), null);
  assert.equal(extractFamilyNumberFromSheetName('Sheet2'), null);
  assert.equal(extractFamilyNumberFromSheetName('ورقة1'), null);
  assert.equal(extractFamilyNumberFromSheetName('ورقة 1'), null);
  assert.equal(extractFamilyNumberFromSheetName('ورقة2'), null);

  // Special church care sheet MUST return null
  assert.equal(extractFamilyNumberFromSheetName('أسر ترعاهم الكنيسة'), null);
  assert.equal(extractFamilyNumberFromSheetName('اسر ترعاهم الكنيسه'), null);
});

test('parseExcelWorkbook regression: handles realistic Arabic workbook with Family 21, Arabic digits, missing numbers, empty sheets, and special care sheet', () => {
  const wb = XLSX.utils.book_new();

  // Sheet 1: Family 21 with cell 0 having sequence "1" and cell 1 having "رقم الأسرة :- 21"
  // This directly verifies the user's reported bug is resolved!
  const sheet1Data = [
    [1, 'رقم الأسرة :- 21', '', '', '', '', '', ''],
    ['م', 'الاسم', 'الرقم القومي', 'تاريخ الميلاد', 'درجة القرابة', 'العمل / الدراسة', 'رقم الهاتف', 'ملاحظات'],
    [1, 'جرجس يوسف غالي', '27001011300111', '1970-01-01', 'أب', 'تاجر', '01221111111', ''],
    [2, 'هناء لمعي بشاي', '27502021300222', '1975-02-02', 'أم', 'ربة منزل', '01222222222', ''],
  ];
  const ws1 = XLSX.utils.aoa_to_sheet(sheet1Data);
  XLSX.utils.book_append_sheet(wb, ws1, 'ورقة 1');

  // Sheet 2: Family 42 with Arabic numerals in row 0
  const sheet2Data = [
    ['رقم الأسرة :ـ ٤٢'],
    ['م', 'الاسم', 'الرقم القومي', 'تاريخ الميلاد', 'درجة القرابة', 'العمل / الدراسة', 'رقم الهاتف', 'ملاحظات'],
    [1, 'بيشوي عاطف رزق', '28003031300333', '1980-03-03', 'أب', 'مهندس', '01003333333', ''],
  ];
  const ws2 = XLSX.utils.aoa_to_sheet(sheet2Data);
  XLSX.utils.book_append_sheet(wb, ws2, 'ورقة 2');

  // Sheet 3: Family 88 with label and number in separate cells: ['رقم الأسرة :-', 88]
  const sheet3Data = [
    ['رقم الأسرة :-', 88],
    ['م', 'الاسم', 'الرقم القومي', 'تاريخ الميلاد', 'درجة القرابة', 'العمل / الدراسة', 'رقم الهاتف', 'ملاحظات'],
    [1, 'عماد نبيل سامي', '28504041300444', '1985-04-04', 'أب', 'طبيب', '01114444444', ''],
  ];
  const ws3 = XLSX.utils.aoa_to_sheet(sheet3Data);
  XLSX.utils.book_append_sheet(wb, ws3, 'ورقة 3');

  // Sheet 4: Family number found in sheet name ('أسرة 99') because row 0 has no label
  const sheet4Data = [
    ['كشف العائلات بكفر أسعد'],
    ['م', 'الاسم', 'الرقم القومي', 'تاريخ الميلاد', 'درجة القرابة', 'العمل / الدراسة', 'رقم الهاتف', 'ملاحظات'],
    [1, 'فادي صبحي حنا', '29005051300555', '1990-05-05', 'أب', 'محاسب', '01225555555', ''],
  ];
  const ws4 = XLSX.utils.aoa_to_sheet(sheet4Data);
  XLSX.utils.book_append_sheet(wb, ws4, 'أسرة 99');

  // Sheet 5: Missing family number: row 0 has no label and sheet name is default 'Sheet5'
  // MUST NOT invent a number, MUST remain null, MUST add warning!
  const sheet5Data = [
    ['بيان أسر كنسية بدون رقم دفتر'],
    ['م', 'الاسم', 'الرقم القومي', 'تاريخ الميلاد', 'درجة القرابة', 'العمل / الدراسة', 'رقم الهاتف', 'ملاحظات'],
    [1, 'موريس شفيق كامل', '26506061300666', '1965-06-06', 'أب', 'معلم', '01006666666', ''],
  ];
  const ws5 = XLSX.utils.aoa_to_sheet(sheet5Data);
  XLSX.utils.book_append_sheet(wb, ws5, 'Sheet5');

  // Sheet 6: Completely empty worksheet
  // MUST have 0 members, MUST be excluded automatically!
  const sheet6Data: any[][] = [];
  const ws6 = XLSX.utils.aoa_to_sheet(sheet6Data);
  XLSX.utils.book_append_sheet(wb, ws6, 'ورقة فارغة');

  // Sheet 7: The special worksheet named 'أسر ترعاهم الكنيسة'
  // MUST NOT be imported as an ordinary family with zero members, MUST be auto-excluded!
  const sheet7Data = [
    ['كشف بأسماء الأسر التي ترعاهم الكنيسة اجتماعياً'],
    ['م', 'الاسم', 'الرقم القومي', 'تاريخ الميلاد', 'درجة القرابة', 'العمل / الدراسة', 'رقم الهاتف', 'ملاحظات'],
    // No regular members or empty template
  ];
  const ws7 = XLSX.utils.aoa_to_sheet(sheet7Data);
  XLSX.utils.book_append_sheet(wb, ws7, 'أسر ترعاهم الكنيسة');

  const wbBuf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  const result = parseExcelWorkbook(wbBuf, 'church_master_test.xlsx');

  // Total sheets = 6 parsed (sheet 6 is completely empty and skipped by rows check or parsed with 0 members)
  // Let's verify each sheet:
  const fam1 = result.families.find((f) => f.sheetName === 'ورقة 1');
  assert.ok(fam1);
  // CRITICAL: Family 21 MUST NOT be '1'!
  assert.equal(fam1.familyNumber, '21', 'Sheet 1 must extract 21, never 1');
  assert.equal(fam1.members.length, 2);

  const fam2 = result.families.find((f) => f.sheetName === 'ورقة 2');
  assert.ok(fam2);
  assert.equal(fam2.familyNumber, '42', 'Sheet 2 must extract 42 from Arabic digits');
  assert.equal(fam2.members.length, 1);

  const fam3 = result.families.find((f) => f.sheetName === 'ورقة 3');
  assert.ok(fam3);
  assert.equal(fam3.familyNumber, '88', 'Sheet 3 must extract 88 from adjacent cells');
  assert.equal(fam3.members.length, 1);

  const fam4 = result.families.find((f) => f.sheetName === 'أسرة 99');
  assert.ok(fam4);
  assert.equal(fam4.familyNumber, '99', 'Sheet 4 must extract 99 from worksheet name');
  assert.equal(fam4.members.length, 1);

  const fam5 = result.families.find((f) => f.sheetName === 'Sheet5');
  assert.ok(fam5);
  // Missing family number MUST be null, NEVER invented or defaulted to 1!
  assert.equal(fam5.familyNumber, null, 'Sheet 5 must have null familyNumber');
  assert.notEqual(fam5.familyNumber, '1', 'Sheet 5 must NEVER default to 1');
  assert.ok(
    fam5.warnings.some((w) => w.includes('لم يتم العثور على رقم الأسرة')),
    'Sheet 5 must contain a warning about missing family number'
  );

  const famSpecial = result.families.find((f) => f.sheetName === 'أسر ترعاهم الكنيسة');
  assert.ok(famSpecial);
  // Special church care sheet MUST be excluded!
  assert.equal(famSpecial.isExcluded, true, 'Special care sheet must be automatically excluded');
  assert.ok(
    famSpecial.warnings.some((w) => w.includes('أسر ترعاهم الكنيسة')),
    'Special care sheet must include an explicit exclusion explanation warning'
  );
});

// ==========================================
// FOCUSED TESTS FOR USER REQUIREMENTS (TASKS 1-5)
// ==========================================

test('1. Preserves exact original worksheet order during parse and import', () => {
  const wb = XLSX.utils.book_new();
  const sheets = ['ورقة 1', 'ورقة 2', 'ورقة 3', 'ورقة 4'];
  sheets.forEach((sName, idx) => {
    const ws = XLSX.utils.aoa_to_sheet([
      [`رقم الأسرة :- ${idx + 1}`],
      ['م', 'الاسم', 'الرقم القومي', 'تاريخ الميلاد', 'درجة القرابة', 'العمل / الدراسة', 'رقم الهاتف', 'ملاحظات'],
      [1, `عضو ${idx + 1}`, `2800101130000${idx + 1}`, '1980-01-01', 'أب', 'مهندس', '01221111111', ''],
    ]);
    XLSX.utils.book_append_sheet(wb, ws, sName);
  });

  const res = parseExcelWorkbook(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }), 'order_test.xlsx');
  assert.equal(res.families.length, 4);
  assert.equal(res.families[0].sheetName, 'ورقة 1');
  assert.equal(res.families[1].sheetName, 'ورقة 2');
  assert.equal(res.families[2].sheetName, 'ورقة 3');
  assert.equal(res.families[3].sheetName, 'ورقة 4');
  assert.equal(res.families[0].importOrder, 1);
  assert.equal(res.families[1].importOrder, 2);
  assert.equal(res.families[2].importOrder, 3);
  assert.equal(res.families[3].importOrder, 4);
});

test('2. Preserves exact original row order within each worksheet', () => {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([
    ['رقم الأسرة :- 10'],
    ['م', 'الاسم', 'الرقم القومي', 'تاريخ الميلاد', 'درجة القرابة', 'العمل / الدراسة', 'رقم الهاتف', 'ملاحظات'],
    [1, 'الأب يوحنا', '27001011300001', '1970-01-01', 'أب', 'محاسب', '01220000001', ''],
    [2, 'الأم مريم', '27502021300002', '1975-02-02', 'أم', 'معلمة', '01220000002', ''],
    [3, 'الابن بيتر', '30203031300003', '2002-03-03', 'ابن', 'طالب', '01220000003', ''],
    [4, 'الابنة مارينا', '30504041300004', '2005-04-04', 'ابنة', 'طالبة', '01220000004', ''],
  ]);
  XLSX.utils.book_append_sheet(wb, ws, 'أسرة 10');

  const res = parseExcelWorkbook(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }), 'row_order_test.xlsx');
  const fam = res.families[0];
  assert.equal(fam.members.length, 4);
  assert.equal(fam.members[0].name, 'الأب يوحنا');
  assert.equal(fam.members[1].name, 'الأم مريم');
  assert.equal(fam.members[2].name, 'الابن بيتر');
  assert.equal(fam.members[3].name, 'الابنة مارينا');
});

test('3. Orders inside-Kafr families before outside-Kafr church-care families', () => {
  const wb = XLSX.utils.book_new();

  // Inside Kafr sheets
  const ws1 = XLSX.utils.aoa_to_sheet([
    ['رقم الأسرة :- 1'],
    ['م', 'الاسم', 'الرقم القومي', 'تاريخ الميلاد', 'درجة القرابة', 'العمل / الدراسة', 'رقم الهاتف', 'ملاحظات'],
    [1, 'عائلة كفر أسعد 1', '28001011300011', '1980-01-01', 'أب', 'تاجر', '01221111111', ''],
  ]);
  XLSX.utils.book_append_sheet(wb, ws1, 'كفر أسعد 1');

  // Divider sheet (heading for care section)
  const wsDivider = XLSX.utils.aoa_to_sheet([
    ['كشف الأسر التي ترعاهم الكنيسة وخارج الكفر'],
    ['م', 'الاسم', 'الرقم القومي', 'تاريخ الميلاد', 'درجة القرابة', 'العمل / الدراسة', 'رقم الهاتف', 'ملاحظات'],
  ]);
  XLSX.utils.book_append_sheet(wb, wsDivider, 'أسر ترعاهم الكنيسة');

  // Care sheets outside Kafr
  const wsCare1 = XLSX.utils.aoa_to_sheet([
    ['رقم الأسرة :- 1'],
    ['م', 'الاسم', 'الرقم القومي', 'تاريخ الميلاد', 'درجة القرابة', 'العمل / الدراسة', 'رقم الهاتف', 'ملاحظات'],
    [1, 'عائلة رعاية 1', '28501011300022', '1985-01-01', 'أب', 'عامل', '01222222222', ''],
  ]);
  XLSX.utils.book_append_sheet(wb, wsCare1, 'رعاية 1');

  const res = parseExcelWorkbook(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }), 'category_test.xlsx');
  const validFams = res.families.filter((f) => !f.isExcluded);
  assert.equal(validFams.length, 2);
  assert.equal(validFams[0].category, 'inside_kafr');
  assert.equal(validFams[0].categoryLabel, 'داخل كفر أسعد');
  assert.equal(validFams[0].importOrder, 1);

  assert.equal(validFams[1].category, 'outside_kafr_care');
  assert.equal(validFams[1].categoryLabel, 'أسر ترعاهم الكنيسة (خارج الكفر)');
  assert.equal(validFams[1].importOrder, 2, 'Care family sequence must continue after inside-Kafr sequence');
});

test('4. Ignores empty sheets without consuming family numbers or creating numbering gaps', () => {
  const wb = XLSX.utils.book_new();

  // Valid Sheet 1
  const ws1 = XLSX.utils.aoa_to_sheet([
    ['رقم الأسرة :- 1'],
    ['م', 'الاسم', 'الرقم القومي', 'تاريخ الميلاد', 'درجة القرابة', 'العمل / الدراسة', 'رقم الهاتف', 'ملاحظات'],
    [1, 'ميشيل نجيب', '27001011300033', '1970-01-01', 'أب', 'محاسب', '01223333333', ''],
  ]);
  XLSX.utils.book_append_sheet(wb, ws1, 'ورقة 1');

  // Completely Empty Sheet 2
  const wsEmpty = XLSX.utils.aoa_to_sheet([]);
  XLSX.utils.book_append_sheet(wb, wsEmpty, 'ورقة فارغة');

  // Sheet 3 containing only headers and 0 members
  const wsHeadersOnly = XLSX.utils.aoa_to_sheet([
    ['رقم الأسرة :- 999'],
    ['م', 'الاسم', 'الرقم القومي', 'تاريخ الميلاد', 'درجة القرابة', 'العمل / الدراسة', 'رقم الهاتف', 'ملاحظات'],
  ]);
  XLSX.utils.book_append_sheet(wb, wsHeadersOnly, 'ورقة بدون أفراد');

  // Valid Sheet 4
  const ws2 = XLSX.utils.aoa_to_sheet([
    ['رقم الأسرة :- 2'],
    ['م', 'الاسم', 'الرقم القومي', 'تاريخ الميلاد', 'درجة القرابة', 'العمل / الدراسة', 'رقم الهاتف', 'ملاحظات'],
    [1, 'نادر عزمي', '27501011300044', '1975-01-01', 'أب', 'طبيب', '01224444444', ''],
  ]);
  XLSX.utils.book_append_sheet(wb, ws2, 'ورقة 4');

  const res = parseExcelWorkbook(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }), 'empty_test.xlsx');
  assert.equal(res.emptySheetsCount, 2);

  const validFams = res.families.filter((f) => !f.isExcluded);
  assert.equal(validFams.length, 2);
  assert.equal(validFams[0].importOrder, 1);
  assert.equal(validFams[1].importOrder, 2, 'Numbering must be sequential without gaps from empty sheets');
});

test('5. Ignores blank rows between family members safely', () => {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([
    ['رقم الأسرة :- 5'],
    ['م', 'الاسم', 'الرقم القومي', 'تاريخ الميلاد', 'درجة القرابة', 'العمل / الدراسة', 'رقم الهاتف', 'ملاحظات'],
    [1, 'الأب شريف', '27001011300055', '1970-01-01', 'أب', 'مهندس', '01225555555', ''],
    ['', '', '', '', '', '', '', ''], // Completely blank row
    [null, null, null, null, null, null, null, null], // Null blank row
    [2, 'الابن أبانوب', '30202021300056', '2002-02-02', 'ابن', 'طالب', '01225555556', ''],
  ]);
  XLSX.utils.book_append_sheet(wb, ws, 'ورقة 5');

  const res = parseExcelWorkbook(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }), 'blank_rows_test.xlsx');
  assert.equal(res.families[0].members.length, 2);
  assert.equal(res.families[0].members[0].name, 'الأب شريف');
  assert.equal(res.families[0].members[1].name, 'الابن أبانوب');
});

test('6. Supports all National ID column names, normalizes Arabic digits, and reports warnings with row number', () => {
  // Test column names
  const testHeaders = [
    ['م', 'الاسم', 'الرقم القومي', 'تاريخ الميلاد', 'درجة القرابة', 'العمل / الدراسة', 'رقم الهاتف', 'ملاحظات'],
    ['م', 'الاسم', 'الرقم القومى', 'تاريخ الميلاد', 'درجة القرابة', 'العمل / الدراسة', 'رقم الهاتف', 'ملاحظات'],
    ['م', 'الاسم', 'الرقم الوطني', 'تاريخ الميلاد', 'درجة القرابة', 'العمل / الدراسة', 'رقم الهاتف', 'ملاحظات'],
    ['No', 'Name', 'National ID', 'BirthDate', 'Relation', 'Job', 'Phone', 'Notes'],
    ['No', 'Name', 'nationalId', 'BirthDate', 'Relation', 'Job', 'Phone', 'Notes'],
  ];

  testHeaders.forEach((headers) => {
    const mapping = detectHeaderMapping(headers);
    assert.equal(mapping.nationalId, 2, `Header variant failed: ${headers[2]}`);
  });

  // Test row warnings with row numbers for missing and invalid national IDs
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([
    ['رقم الأسرة :- 7'],
    ['م', 'الاسم', 'الرقم القومي', 'تاريخ الميلاد', 'درجة القرابة', 'العمل / الدراسة', 'رقم الهاتف', 'ملاحظات'],
    [1, 'فرد صحيح الرقم', '٢٨٥٠١٠١١٣٠٠٠٧٧', '1985-01-01', 'أب', 'معلم', '01227777777', ''], // Arabic digits normalized
    [2, 'فرد رقم ناقص', '2850101', '1985-01-01', 'أم', 'معلمة', '01227777778', ''], // 7 digits instead of 14
    [3, 'فرد بدون رقم قومي', '', '1985-01-01', 'ابن', 'طالب', '01227777779', ''], // Missing national ID
  ]);
  XLSX.utils.book_append_sheet(wb, ws, 'ورقة 7');

  const res = parseExcelWorkbook(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }), 'nid_test.xlsx');
  const members = res.families[0].members;

  // Member 1: normalized Arabic digits to ASCII 14 digits
  assert.equal(members[0].nationalId, '28501011300077');
  assert.equal(members[0].warnings.filter((w) => w.includes('الرقم القومي')).length, 0);

  // Member 2: invalid length (row 4)
  assert.equal(members[1].nationalId, '2850101');
  assert.ok(members[1].warnings.some((w) => w.includes('14 رقماً') && w.includes('صف 4')));

  // Member 3: missing national ID (row 5)
  assert.ok(members[2].warnings.some((w) => w.includes('غير مسجل') && w.includes('صف 5')));
});

test('7. Detects exact and possible duplicates within the uploaded workbook', () => {
  const wb = XLSX.utils.book_new();

  // Sheet 1 has Person A with National ID 29001011300099
  const ws1 = XLSX.utils.aoa_to_sheet([
    ['رقم الأسرة :- 1'],
    ['م', 'الاسم', 'الرقم القومي', 'تاريخ الميلاد', 'درجة القرابة', 'العمل / الدراسة', 'رقم الهاتف', 'ملاحظات'],
    [1, 'ممدوح كمال', '29001011300099', '1990-01-01', 'أب', 'مهندس', '01229999991', ''],
  ]);
  XLSX.utils.book_append_sheet(wb, ws1, 'ورقة 1');

  // Sheet 2 repeats Person A's National ID in Sheet 2 row 3
  const ws2 = XLSX.utils.aoa_to_sheet([
    ['رقم الأسرة :- 2'],
    ['م', 'الاسم', 'الرقم القومي', 'تاريخ الميلاد', 'درجة القرابة', 'العمل / الدراسة', 'رقم الهاتف', 'ملاحظات'],
    [1, 'ممدوح كمال مكرر', '29001011300099', '1990-01-01', 'أب', 'مهندس', '01229999991', ''],
  ]);
  XLSX.utils.book_append_sheet(wb, ws2, 'ورقة 2');

  const res = parseExcelWorkbook(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }), 'dup_wb_test.xlsx');
  const dupMember = res.families[1].members[0];
  assert.ok(dupMember.personDuplicate);
  assert.equal(dupMember.personDuplicate?.isExact, true);
  assert.equal(dupMember.personDuplicate?.source, 'within_workbook');
  assert.equal(dupMember.personDuplicate?.worksheetName, 'ورقة 1');
  assert.equal(dupMember.personDuplicate?.rowNumber, 3);
  assert.ok(dupMember.warnings.some((w) => w.includes('تكرار مؤكد داخل الملف') && w.includes('ورقة «ورقة 1»')));
});

test('8. Detects exact and possible duplicates against existing Firestore records', () => {
  const existingPeople: Person[] = [
    {
      id: 'per_exist_1',
      fullName: 'وجيه صليب ميخائيل',
      nationalId: '27001011300088',
      phone: '01228888888',
      createdAt: '2026-01-01',
    },
  ];

  const existingFamilies: Family[] = [
    {
      id: 'fam_exist_1',
      familyName: 'أسرة رقم 50 - وجيه صليب ميخائيل',
      headOfHousehold: 'وجيه صليب ميخائيل',
      phone: '01228888888',
      address: 'كفر أسعد',
      createdAt: '2026-01-01',
      members: [],
    },
  ];

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([
    ['رقم الأسرة :- 50'],
    ['م', 'الاسم', 'الرقم القومي', 'تاريخ الميلاد', 'درجة القرابة', 'العمل / الدراسة', 'رقم الهاتف', 'ملاحظات'],
    [1, 'وجيه صليب ميخائيل', '27001011300088', '1970-01-01', 'أب', 'تاجر', '01228888888', ''],
  ]);
  XLSX.utils.book_append_sheet(wb, ws, 'ورقة 50');

  const res = parseExcelWorkbook(
    XLSX.write(wb, { type: 'array', bookType: 'xlsx' }),
    'db_dup_test.xlsx',
    existingFamilies,
    existingPeople
  );

  const fam = res.families[0];
  assert.ok(fam.familyDuplicate);
  assert.equal(fam.familyDuplicate?.source, 'existing_db');

  const mem = fam.members[0];
  assert.ok(mem.personDuplicate);
  assert.equal(mem.personDuplicate?.isExact, true);
  assert.equal(mem.personDuplicate?.source, 'existing_db');
  assert.ok(mem.warnings.some((w) => w.includes('تكرار مؤكد بقاعدة البيانات')));
});

test('9. Maintains strict order after refresh: Inside Kafr first, then Outside Kafr care families, each in worksheet order', () => {
  const testFamilies: Family[] = [
    {
      id: 'fam_care_ord0002_s107_num2',
      familyName: 'أسرة رقم 2 - رعاية بولس',
      headOfHousehold: 'بولس فهيم',
      phone: '01221111112',
      address: 'خارج الكفر',
      area: 'أسر ترعاهم الكنيسة (خارج الكفر)',
      notes: '[ترتيب_الاستيراد: 0002] [القسم: أسر_ترعاهم_الكنيسة_خارج_الكفر] [ورقة: 108]',
      createdAt: '2026-11-08',
      members: [],
    },
    {
      id: 'fam_imp_ord0002_s1_num22',
      familyName: 'أسرة رقم 22 - عاطف نعيم',
      headOfHousehold: 'عاطف نعيم',
      phone: '01221111122',
      address: 'كفر أسعد',
      area: 'كفر أسعد - البلد',
      notes: '[ترتيب_الاستيراد: 0002] [القسم: داخل_كفر_أسعد] [ورقة: 2]',
      createdAt: '2026-11-08',
      members: [],
    },
    {
      id: 'fam_imp_ord0001_s0_num21',
      familyName: 'أسرة رقم 21 - حنا بطرس',
      headOfHousehold: 'حنا بطرس',
      phone: '01221111121',
      address: 'كفر أسعد',
      area: 'كفر أسعد - البلد',
      notes: '[ترتيب_الاستيراد: 0001] [القسم: داخل_كفر_أسعد] [ورقة: 1]',
      createdAt: '2026-11-08',
      members: [],
    },
    {
      id: 'fam_care_ord0001_s106_num1',
      familyName: 'أسرة رقم 1 - رعاية بطرس',
      headOfHousehold: 'بطرس لمعي',
      phone: '01221111111',
      address: 'خارج الكفر',
      area: 'أسر ترعاهم الكنيسة (خارج الكفر)',
      notes: '[ترتيب_الاستيراد: 0001] [القسم: أسر_ترعاهم_الكنيسة_خارج_الكفر] [ورقة: 107]',
      createdAt: '2026-11-08',
      members: [],
    },
  ];

  // Shuffle families randomly (simulating random Firestore snapshot order)
  const shuffled = [...testFamilies].reverse();
  const sorted = sortFamiliesInExcelOrder(shuffled);

  // 1. Inside Kafr family 21 (Order 1) MUST come first
  assert.equal(sorted[0].id, 'fam_imp_ord0001_s0_num21');
  assert.equal(sorted[0].area, 'كفر أسعد - البلد');

  // 2. Inside Kafr family 22 (Order 2) MUST come second
  assert.equal(sorted[1].id, 'fam_imp_ord0002_s1_num22');
  assert.equal(sorted[1].area, 'كفر أسعد - البلد');

  // 3. Outside Kafr Care family 1 (Order 1) MUST come third
  assert.equal(sorted[2].id, 'fam_care_ord0001_s106_num1');
  assert.equal(sorted[2].area, 'أسر ترعاهم الكنيسة (خارج الكفر)');

  // 4. Outside Kafr Care family 2 (Order 2) MUST come fourth
  assert.equal(sorted[3].id, 'fam_care_ord0002_s107_num2');
  assert.equal(sorted[3].area, 'أسر ترعاهم الكنيسة (خارج الكفر)');
});

test('10. Normalizes valid international/10-digit Egyptian mobiles, preserves landlines/invalid NIDs without skipping families, and falls back family phone cleanly', () => {
  const wb = XLSX.utils.book_new();

  // Sheet 1: Head has landline 0502345678 & repeated NID; son has +20 mobile; wife has 10-digit Excel mobile
  const ws1 = XLSX.utils.aoa_to_sheet([
    ['رقم الأسرة :- 60'],
    ['م', 'الاسم', 'الرقم القومي', 'تاريخ الميلاد', 'درجة القرابة', 'العمل / الدراسة', 'رقم الهاتف', 'ملاحظات'],
    [1, 'الأب نبيل', '22222222222222', '1970-01-01', 'أب', 'تاجر', '0502345678', ''],
    [2, 'الأم سوسن', '', '1975-02-02', 'أم', 'ربة منزل', '1112345678', ''],
    [3, 'الابن كيرلس', '٣٠٥٠٣٢٢١٣٠٠١٥٥', '', 'ابن', 'طالب', '+201012345678', ''],
  ]);
  XLSX.utils.book_append_sheet(wb, ws1, 'أسرة 60');

  // Sheet 2: Zero valid mobiles (only landline + 'غير مسجل'), must fall back family phone to 'غير مسجل'
  const ws2 = XLSX.utils.aoa_to_sheet([
    ['رقم الأسرة :- 61'],
    ['م', 'الاسم', 'الرقم القومي', 'تاريخ الميلاد', 'درجة القرابة', 'العمل / الدراسة', 'رقم الهاتف', 'ملاحظات'],
    [1, 'الأب شنودة', '', '1965-05-05', 'أب', 'بالمعاش', '0223456789', ''],
    [2, 'الأم هدى', '', '1968-06-06', 'أم', 'ربة منزل', 'غير مسجل', ''],
  ]);
  XLSX.utils.book_append_sheet(wb, ws2, 'أسرة 61');

  const res = parseExcelWorkbook(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }), 'phones_compat.xlsx');
  assert.equal(res.totalParsedFamilies, 2);

  const fam1 = res.families[0];
  assert.equal(fam1.isExcluded, false);
  assert.equal(fam1.members.length, 3);
  assert.equal(fam1.members[0].phone, undefined);
  assert.equal(fam1.members[0].rawPhone, '0502345678');
  assert.equal(fam1.members[1].phone, '01112345678');
  assert.equal(fam1.members[2].phone, '01012345678');
  assert.equal(fam1.members[2].nationalId, '30503221300155');
  assert.equal(fam1.phone, '01112345678', 'Family phone must fall back from landline head to first valid member mobile');
  assert.equal(fam1.rawFamilyPhone, '0502345678');

  const fam2 = res.families[1];
  assert.equal(fam2.isExcluded, false);
  assert.equal(fam2.members.length, 2);
  assert.equal(fam2.phone, 'غير مسجل');
  assert.equal(fam2.rawFamilyPhone, '0223456789');
  assert.ok(fam2.warnings.some((w) => w.includes('غير مسجل') && w.includes('0223456789')));
});


