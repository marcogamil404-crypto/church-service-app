/**
 * Unit & Integration Tests for Educational Stage Review & Update Feature
 * كنيسة السيدة العذراء والملاك ميخائيل بكفر أسعد
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EDUCATIONAL_STAGES,
  matchStageByName,
  advanceEducationalStage,
  calculateAge,
  inspectPersonEducation,
  suggestStageByAge,
} from './educationalStageLogic.ts';
import {
  updatePersonEducationalStage,
  bulkUpdatePeopleEducationalStages,
  ensureAdminUser,
} from '../services/educationalStageService.ts';
import { Person, Family, User } from '../types/church.ts';

// ==========================================
// 1. STAGE MATCHING & CATALOG TESTS
// ==========================================

test('1. matchStageByName correctly matches various Arabic inputs to standard stages', () => {
  // Primary
  const p1 = matchStageByName('أولى ابتدائي');
  assert.ok(p1);
  assert.equal(p1.id, 'prim_1');
  assert.equal(p1.category, 'primary');

  const p6 = matchStageByName('الصف السادس الابتدائي');
  assert.ok(p6);
  assert.equal(p6.id, 'prim_6');

  // Preparatory
  const prep2 = matchStageByName('ثانية إعدادي');
  assert.ok(prep2);
  assert.equal(prep2.id, 'prep_2');
  assert.equal(prep2.category, 'prep');

  // Secondary
  const sec2 = matchStageByName('ثانية ثانوي');
  assert.ok(sec2);
  assert.equal(sec2.id, 'sec_2');
  assert.equal(sec2.category, 'sec');

  // University
  const u2 = matchStageByName('ثانية كلية');
  assert.ok(u2);
  assert.equal(u2.id, 'univ_2');
  assert.equal(u2.category, 'university');

  const u4 = matchStageByName('رابعة جامعة');
  assert.ok(u4);
  assert.equal(u4.id, 'univ_4');

  // Vocational & Graduated
  const voc = matchStageByName('دبلوم صنايع');
  assert.ok(voc);
  assert.equal(voc.id, 'voc_1');

  const grad = matchStageByName('خريج مؤهل عالي');
  assert.ok(grad);
  assert.equal(grad.id, 'grad_high');

  const home = matchStageByName('ربة منزل');
  assert.ok(home);
  assert.equal(home.id, 'work_home');
});

// ==========================================
// 2. ADVANCEMENT LADDER TESTS
// ==========================================

test('2. advanceEducationalStage advances student years along the ladder accurately', () => {
  // 1 year progression
  assert.equal(advanceEducationalStage('أولى ابتدائي', 1), 'الصف الثاني الابتدائي');
  assert.equal(advanceEducationalStage('ثانية ابتدائي', 1), 'الصف الثالث الابتدائي');
  assert.equal(advanceEducationalStage('سادسة ابتدائي', 1), 'الصف الأول الإعدادي');
  assert.equal(advanceEducationalStage('ثالثة إعدادي', 1), 'الصف الأول الثانوي');
  assert.equal(advanceEducationalStage('ثالثة ثانوي', 1), 'الفرقة الأولى جامعي (أولى كلية)');

  // 3-year progression (user's exact problem statement: 2nd Sec -> 2nd University!)
  const sec2Plus3 = advanceEducationalStage('ثانية ثانوي', 3);
  assert.equal(sec2Plus3, 'الفرقة الثانية جامعي (ثانية كلية)', '2nd sec + 3 years must be 2nd university');

  // 4-year progression: 2nd Sec -> 3rd University
  const sec2Plus4 = advanceEducationalStage('ثانية ثانوي', 4);
  assert.equal(sec2Plus4, 'الفرقة الثالثة جامعي (ثالثة كلية)');

  // Progressing past university 4th year results in Graduated
  const univ4Plus1 = advanceEducationalStage('رابعة كلية', 1);
  assert.equal(univ4Plus1, 'خريج (مؤهل عالي)');

  const univ4Plus3 = advanceEducationalStage('رابعة كلية', 3);
  assert.equal(univ4Plus3, 'خريج (مؤهل عالي)');

  // Non-students (e.g. employee, housewife) are preserved unchanged
  assert.equal(advanceEducationalStage('موظف', 1), 'موظف');
  assert.equal(advanceEducationalStage('ربة منزل', 3), 'ربة منزل');
  assert.equal(advanceEducationalStage('مهندس حر', 2), 'مهندس حر');
});

// ==========================================
// 3. OUTDATE DETECTION & AGE TESTS
// ==========================================

test('3. inspectPersonEducation detects outdated stages and missing data without guessing blindly', () => {
  // Person 1: born in 2005 (age 21 in 2026), but recorded as "أولى إعدادي" (standard age 12-13)
  const p1: Person = {
    id: 'p1',
    fullName: 'مينا كمال عزيز',
    nationalId: '30504151300123',
    occupation: 'أولى إعدادي',
    createdAt: '2022-01-01T00:00:00.000Z',
  };
  const res1 = inspectPersonEducation(p1, 2026);
  assert.equal(res1.isOutdated, true, 'Should be flagged as outdated (21 yrs old vs 1st prep)');
  assert.ok(res1.outdatedReason?.includes('أكبر بكثير من المرحلة المسجلة'));

  // Person 2: born in 2018 (age 8 in 2026), recorded as "ثانية ابتدائي" (standard age 7-8)
  const p2: Person = {
    id: 'p2',
    fullName: 'مارينا سامي فوزي',
    dateOfBirth: '2018-05-10',
    occupation: 'الصف الثاني الابتدائي',
    createdAt: '2026-01-01T00:00:00.000Z',
  };
  const res2 = inspectPersonEducation(p2, 2026);
  assert.equal(res2.isOutdated, false, 'Normal age for 2nd primary should NOT be flagged');

  // Person 3: generic "طالب" without stage
  const p3: Person = {
    id: 'p3',
    fullName: 'كيرلس مجدي نبيل',
    occupation: 'طالب',
    createdAt: '2026-01-01T00:00:00.000Z',
  };
  const res3 = inspectPersonEducation(p3, 2026);
  assert.equal(res3.isOutdated, true, 'Generic student should be flagged as requiring specific stage');

  // Person 4: missing occupation
  const p4: Person = {
    id: 'p4',
    fullName: 'سارة هاني رفيق',
    createdAt: '2026-01-01T00:00:00.000Z',
  };
  const res4 = inspectPersonEducation(p4, 2026);
  assert.equal(res4.isOutdated, true, 'Empty occupation should be flagged as missing');
});

// ==========================================
// 4. INDIVIDUAL UPDATE & SECURITY TESTS
// ==========================================

test('4. updatePersonEducationalStage saves to correct document and preserves all other fields', async () => {
  const adminUser: User = {
    id: 'u_admin',
    name: 'المشرف العام',
    username: 'admin',
    role: 'admin',
    phone: '01220000000',
    assignedStageIds: [],
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  };

  const existingPerson: Person = {
    id: 'person_peter_1',
    fullName: 'بيتر جورج فهمي',
    nationalId: '30206151300999',
    phone: '01221111111',
    dateOfBirth: '2002-06-15',
    gender: 'male',
    address: 'كفر أسعد - شارع الكنيسة',
    area: 'كفر أسعد',
    confessionFather: 'أبونا ميخائيل',
    occupation: 'ثانية ثانوي', // Outdated!
    notes: 'ملاحظة شخصية هامة',
    createdAt: '2023-01-01T10:00:00.000Z',
    createdBy: 'u_init',
  };

  const existingFamily: Family = {
    id: 'fam_george_1',
    familyName: 'عائلة جورج فهمي',
    headOfHousehold: 'جورج فهمي',
    phone: '01221111111',
    address: 'كفر أسعد',
    createdAt: '2023-01-01T10:00:00.000Z',
    members: [
      {
        id: 'm1',
        personId: 'person_peter_1',
        name: 'بيتر جورج فهمي',
        nationalId: '30206151300999',
        relationship: 'son',
        gender: 'male',
        occupation: 'ثانية ثانوي',
      },
    ],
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

  const result = await updatePersonEducationalStage(
    'person_peter_1',
    'الفرقة الثانية جامعي (ثانية كلية)',
    existingPerson,
    [existingFamily],
    adminUser,
    {
      _injectedDb: mockDb,
      _injectedWriteBatch: mockWriteBatch as any,
      _injectedDoc: mockDoc as any,
    }
  );

  assert.equal(result.success, true);
  assert.equal(result.person.occupation, 'الفرقة الثانية جامعي (ثانية كلية)');
  // CRITICAL: All other personal fields must be preserved!
  assert.equal(result.person.id, 'person_peter_1');
  assert.equal(result.person.fullName, 'بيتر جورج فهمي');
  assert.equal(result.person.nationalId, '30206151300999');
  assert.equal(result.person.phone, '01221111111');
  assert.equal(result.person.address, 'كفر أسعد - شارع الكنيسة');
  assert.equal(result.person.notes, 'ملاحظة شخصية هامة');
  assert.equal(result.person.createdAt, '2023-01-01T10:00:00.000Z');
  assert.equal(result.person.updatedBy, 'u_admin');

  // Verify family member row was synchronized
  assert.equal(result.affectedFamilies.length, 1);
  assert.equal(result.affectedFamilies[0].members[0].occupation, 'الفرقة الثانية جامعي (ثانية كلية)');
});

// ==========================================
// 5. SECURITY: UNAUTHORIZED ACCESS BLOCKED
// ==========================================

test('5. Non-admin users are strictly blocked from updating educational stages', async () => {
  const servantUser: User = {
    id: 'u_servant',
    name: 'خادم عادي',
    username: 'servant1',
    role: 'servant', // Not admin!
    phone: '01220000000',
    assignedStageIds: [],
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  };

  const person: Person = {
    id: 'p_test',
    fullName: 'يوسف رمسيس',
    occupation: 'أولى إعدادي',
    createdAt: '2026-01-01T00:00:00.000Z',
  };

  await assert.rejects(
    async () => {
      await updatePersonEducationalStage('p_test', 'ثانية إعدادي', person, [], servantUser);
    },
    (err: any) => {
      assert.ok(err.message.includes('غير مصرح لغير المشرف العام'));
      return true;
    }
  );

  await assert.rejects(
    async () => {
      await bulkUpdatePeopleEducationalStages([{ personId: 'p_test', newStage: 'ثانية إعدادي' }], [person], [], servantUser);
    },
    (err: any) => {
      assert.ok(err.message.includes('غير مصرح لغير المشرف العام'));
      return true;
    }
  );
});

// ==========================================
// 6. BULK UPDATE & MULTI-PERSON TESTS
// ==========================================

test('6. bulkUpdatePeopleEducationalStages updates only selected people, skips unchanged, and synchronizes families', async () => {
  const adminUser: User = {
    id: 'u_admin',
    name: 'المشرف',
    username: 'admin',
    role: 'admin',
    phone: '01220000000',
    assignedStageIds: [],
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  };

  const people: Person[] = [
    {
      id: 'p_101',
      fullName: 'توماس ميلاد صبحي',
      occupation: 'ثالثة إعدادي',
      createdAt: '2023-01-01T00:00:00.000Z',
    },
    {
      id: 'p_102',
      fullName: 'مريم عادل رزق',
      occupation: 'أولى ثانوي',
      createdAt: '2023-01-01T00:00:00.000Z',
    },
    {
      id: 'p_103',
      fullName: 'جورج فادي لطيف',
      occupation: 'خريج (مؤهل عالي)', // Already up-to-date
      createdAt: '2023-01-01T00:00:00.000Z',
    },
  ];

  const families: Family[] = [
    {
      id: 'fam_1',
      familyName: 'عائلة ميلاد صبحي',
      headOfHousehold: 'ميلاد صبحي',
      phone: '01221111111',
      address: 'كفر أسعد',
      createdAt: '2023-01-01T00:00:00.000Z',
      members: [
        {
          id: 'mem_1',
          personId: 'p_101',
          name: 'توماس ميلاد صبحي',
          relationship: 'son',
          gender: 'male',
          occupation: 'ثالثة إعدادي',
        },
      ],
    },
  ];

  const writtenDocs: { path: string; id: string; data: any }[] = [];
  const mockDb = {} as any;
  const mockWriteBatch = () => ({
    set: (docRef: any, data: any) => {
      writtenDocs.push({ path: docRef.path, id: docRef.id, data });
    },
    commit: async () => {},
  });
  const mockDoc = (_db: any, path: string, id: string) => ({ path, id });

  // Bulk update items: promote p_101 by 3 years to 3rd Sec, p_102 by 3 years to 1st Univ, p_103 unchanged
  const updates = [
    { personId: 'p_101', newStage: 'الصف الثالث الثانوي' },
    { personId: 'p_102', newStage: 'الفرقة الأولى جامعي (أولى كلية)' },
    { personId: 'p_103', newStage: 'خريج (مؤهل عالي)' }, // unchanged -> will be skipped
  ];

  const res = await bulkUpdatePeopleEducationalStages(
    updates,
    people,
    families,
    adminUser,
    {
      _injectedDb: mockDb,
      _injectedWriteBatch: mockWriteBatch as any,
      _injectedDoc: mockDoc as any,
    }
  );

  assert.equal(res.success, true);
  assert.equal(res.updatedCount, 2, '2 people should be updated');
  assert.equal(res.skippedCount, 1, '1 unchanged person should be skipped');
  assert.equal(res.updatedPeople.length, 2);

  const updatedP101 = res.updatedPeople.find((p) => p.id === 'p_101');
  assert.ok(updatedP101);
  assert.equal(updatedP101.occupation, 'الصف الثالث الثانوي');

  const updatedP102 = res.updatedPeople.find((p) => p.id === 'p_102');
  assert.ok(updatedP102);
  assert.equal(updatedP102.occupation, 'الفرقة الأولى جامعي (أولى كلية)');

  // Verify family sync
  const fam1Doc = writtenDocs.find((d) => d.id === 'fam_1');
  assert.ok(fam1Doc);
  assert.equal(fam1Doc.data.members[0].occupation, 'الصف الثالث الثانوي');
});
