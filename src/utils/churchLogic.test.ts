import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateAttendanceStats,
  checkDuplicateAttendance,
  canUserManage,
  transferStudent,
  calculateStudentAttendanceMetrics,
  findStudentsNeedingVisitation,
  getAgeFromBirthDate,
  deduplicateAttendanceEntries,
} from './churchLogic.ts';
import { AttendanceRecord, Student, User } from '../types/church.ts';

test('calculateAttendanceStats accurately totals present, absent, late and percentage', () => {
  const entries = [
    { studentId: '1', status: 'present' as const },
    { studentId: '2', status: 'present' as const },
    { studentId: '3', status: 'late' as const },
    { studentId: '4', status: 'absent' as const },
    { studentId: '5', status: 'excused' as const },
  ];

  const stats = calculateAttendanceStats(entries);
  assert.equal(stats.total, 5);
  assert.equal(stats.present, 2);
  assert.equal(stats.late, 1);
  assert.equal(stats.absent, 1);
  assert.equal(stats.excused, 1);
  // (2 present + 1 late) / 5 = 60%
  assert.equal(stats.attendancePercentage, 60);
});

test('checkDuplicateAttendance detects existing meeting sheet on same date and class', () => {
  const records: AttendanceRecord[] = [
    {
      id: 'rec_1',
      date: '2026-10-18',
      meetingType: 'sunday_school',
      stageId: 'stage_prep',
      classId: 'class_prep_1',
      recordedByServantId: 'u1',
      recordedByName: 'مينا نبيل',
      recordedAt: '2026-10-18T10:00:00Z',
      entries: [],
    },
  ];

  // Exactly matching record
  const match = checkDuplicateAttendance(records, 'class_prep_1', '2026-10-18', 'sunday_school');
  assert.ok(match);
  assert.equal(match.id, 'rec_1');

  // Different meeting type on same date
  const noMatchDifferentType = checkDuplicateAttendance(records, 'class_prep_1', '2026-10-18', 'liturgy');
  assert.equal(noMatchDifferentType, undefined);

  // When editing existing record, currentRecordId is ignored
  const ignoreSelf = checkDuplicateAttendance(records, 'class_prep_1', '2026-10-18', 'sunday_school', 'rec_1');
  assert.equal(ignoreSelf, undefined);
});

test('canUserManage enforces admin and servant assignment scopes', () => {
  const adminUser: User = {
    id: 'u_admin',
    name: 'أمين الخدمة',
    username: 'admin',
    role: 'admin',
    phone: '01200000000',
    assignedStageIds: [],
    isActive: true,
    createdAt: '2026-01-01',
  };

  const servantUser: User = {
    id: 'u_servant',
    name: 'خادم إعدادي',
    username: 'servant1',
    role: 'servant',
    phone: '01211111111',
    assignedStageIds: ['stage_prep'],
    assignedClassIds: ['class_prep_1'],
    isActive: true,
    createdAt: '2026-01-01',
  };

  const inactiveServant: User = {
    ...servantUser,
    isActive: false,
  };

  // Admin can manage everything
  assert.equal(canUserManage(adminUser, 'stage_primary', 'class_prim_1'), true);
  assert.equal(canUserManage(adminUser, 'any_stage'), true);

  // Servant can manage only assigned stage
  assert.equal(canUserManage(servantUser, 'stage_prep', 'class_prep_1'), true);
  assert.equal(canUserManage(servantUser, 'stage_secondary'), false);

  // Inactive user cannot manage anything
  assert.equal(canUserManage(inactiveServant, 'stage_prep'), false);
});

test('transferStudent updates stage/class and logs history without losing past data', () => {
  const student: Student = {
    id: 'std_1',
    fullName: 'كيرلس هاني وجيه',
    gender: 'male',
    birthDate: '2012-05-15',
    parentName: 'هاني وجيه',
    parentPhone: '01222222222',
    address: 'كفر أسعد',
    stageId: 'stage_primary_b',
    classId: 'class_prim_6',
    isActive: true,
    registrationDate: '2022-09-01',
    statusHistory: [],
  };

  const transferred = transferStudent(
    student,
    'stage_prep',
    'class_prep_1',
    'أمين الخدمة مينا',
    'الانتقال للمرحلة الإعدادية'
  );

  assert.equal(transferred.stageId, 'stage_prep');
  assert.equal(transferred.classId, 'class_prep_1');
  assert.equal(transferred.statusHistory.length, 1);
  assert.equal(transferred.statusHistory[0].fromStageId, 'stage_primary_b');
  assert.equal(transferred.statusHistory[0].toStageId, 'stage_prep');
  assert.equal(transferred.statusHistory[0].transferredByServantName, 'أمين الخدمة مينا');
});

test('calculateStudentAttendanceMetrics and visitation alert logic works correctly', () => {
  const records: AttendanceRecord[] = [
    {
      id: 'r3',
      date: '2026-10-18',
      meetingType: 'sunday_school',
      stageId: 'stage_prep',
      classId: 'class_prep_1',
      recordedByServantId: 'u1',
      recordedByName: 'بيشوي',
      recordedAt: '2026-10-18',
      entries: [{ studentId: 's1', status: 'absent' }],
    },
    {
      id: 'r2',
      date: '2026-10-11',
      meetingType: 'sunday_school',
      stageId: 'stage_prep',
      classId: 'class_prep_1',
      recordedByServantId: 'u1',
      recordedByName: 'بيشوي',
      recordedAt: '2026-10-11',
      entries: [{ studentId: 's1', status: 'absent' }],
    },
    {
      id: 'r1',
      date: '2026-10-04',
      meetingType: 'sunday_school',
      stageId: 'stage_prep',
      classId: 'class_prep_1',
      recordedByServantId: 'u1',
      recordedByName: 'بيشوي',
      recordedAt: '2026-10-04',
      entries: [{ studentId: 's1', status: 'present' }],
    },
  ];

  const metrics = calculateStudentAttendanceMetrics('s1', records);
  assert.equal(metrics.totalMeetings, 3);
  assert.equal(metrics.attendedMeetings, 1);
  assert.equal(metrics.consecutiveAbsences, 2); // r3 and r2 are absent, r1 is present

  const students: Student[] = [
    {
      id: 's1',
      fullName: 'مارك عاطف',
      gender: 'male',
      birthDate: '2012-01-01',
      parentName: 'عاطف',
      parentPhone: '01200000000',
      address: 'كفر أسعد',
      stageId: 'stage_prep',
      classId: 'class_prep_1',
      isActive: true,
      registrationDate: '2025-01-01',
      statusHistory: [],
    },
  ];

  const needVisitation = findStudentsNeedingVisitation(students, records, 2);
  assert.equal(needVisitation.length, 1);
  assert.equal(needVisitation[0].student.fullName, 'مارك عاطف');
  assert.equal(needVisitation[0].consecutiveAbsences, 2);
});

test('deduplicateAttendanceEntries removes duplicate entries for the same studentId in the same meeting', () => {
  const entriesWithDuplicates = [
    { studentId: 'std_1', status: 'present' as const, notes: 'الأولى' },
    { studentId: 'std_2', status: 'absent' as const },
    { studentId: 'std_1', status: 'late' as const, notes: 'مكررة' },
  ];

  const clean = deduplicateAttendanceEntries(entriesWithDuplicates);
  assert.equal(clean.length, 2);
  assert.equal(clean[0].studentId, 'std_1');
  assert.equal(clean[0].status, 'present');
  assert.equal(clean[1].studentId, 'std_2');
});

test('canUserManage verifies assignedClassIds even if stage is not fully assigned', () => {
  const servantWithClassOnly: User = {
    id: 'u_class_servant',
    name: 'خادم فصل معين',
    username: 'cservant',
    role: 'servant',
    phone: '01233333333',
    assignedStageIds: [],
    assignedClassIds: ['class_prim_5'],
    isActive: true,
    createdAt: '2026-01-01',
  };

  // Has access to assigned class
  assert.equal(canUserManage(servantWithClassOnly, 'stage_primary', 'class_prim_5'), true);
  // Denied access to other class in same stage
  assert.equal(canUserManage(servantWithClassOnly, 'stage_primary', 'class_prim_6'), false);
});

test('normalizeArabicText and normalizePhone handle Arabic text, numbers, and null values safely', async () => {
  const { normalizeArabicText, normalizePhone, getAgeFromBirthDate } = await import('./churchLogic.ts');

  // Normalization
  assert.equal(normalizeArabicText('إِيلَارِيَا مَرْقُس'), 'ايلاريا مرقس');
  assert.equal(normalizeArabicText('كيرلّس مِيخَائِيل'), 'كيرلس ميخاءيل');
  assert.equal(normalizeArabicText('فاطمة'), 'فاطمه');
  assert.equal(normalizeArabicText(undefined), '');
  assert.equal(normalizeArabicText(null), '');
  assert.equal(normalizeArabicText(12345 as any), '12345');

  // Phone normalization
  assert.equal(normalizePhone('+201234567890'), '01234567890');
  assert.equal(normalizePhone('010-1234-5678'), '01012345678');
  assert.equal(normalizePhone(undefined), '');
  assert.equal(normalizePhone(1012345678 as any), '1012345678');

  // Age calculation safety
  assert.equal(getAgeFromBirthDate(''), 0);
  assert.equal(getAgeFromBirthDate('invalid-date'), 0);
  assert.ok(getAgeFromBirthDate('2010-01-01') >= 14);
});

test('searchPeopleList and checkDuplicatePerson accurately search and detect duplicates', async () => {
  const { searchPeopleList, checkDuplicatePerson } = await import('./churchLogic.ts');
  const people = [
    {
      id: 'p1',
      fullName: 'أبانوب رفعت عزيز',
      nationalId: '29901011234567',
      phone: '01223344556',
      createdAt: '2026-01-01',
    },
    {
      id: 'p2',
      fullName: 'مريم هاني سلامة',
      nationalId: '30501011234567',
      phone: '01099887766',
      createdAt: '2026-01-01',
    },
  ];

  // Search by normalized name
  const resName = searchPeopleList(people, { name: 'ابانوب' });
  assert.equal(resName.length, 1);
  assert.equal(resName[0].id, 'p1');

  // Search by phone
  const resPhone = searchPeopleList(people, { phone: '0109988' });
  assert.equal(resPhone.length, 1);
  assert.equal(resPhone[0].id, 'p2');

  // Search by national ID
  const resNat = searchPeopleList(people, { nationalId: '2990101' });
  assert.equal(resNat.length, 1);
  assert.equal(resNat[0].id, 'p1');

  // Search with empty or undefined people array
  assert.equal(searchPeopleList(undefined as any, { name: 'test' }).length, 0);

  // Duplicate checks
  const dupNat = checkDuplicatePerson(people, {
    fullName: 'شخص آخر',
    nationalId: '29901011234567',
  });
  assert.equal(dupNat.isDuplicate, true);

  const dupNamePhone = checkDuplicatePerson(people, {
    fullName: 'مريم هاني سلامه',
    phone: '01099887766',
  });
  assert.equal(dupNamePhone.isDuplicate, true);

  const noDup = checkDuplicatePerson(people, {
    fullName: 'يوحنا نبيل',
    phone: '01122334455',
  });
  assert.equal(noDup.isDuplicate, false);
});

test('getPersonAssignments resolves roles and memberships without throwing on missing collections', async () => {
  const { getPersonAssignments } = await import('./churchLogic.ts');

  // Safe against undefined collections
  const emptyRes = getPersonAssignments('p1', undefined as any, undefined as any, undefined as any, undefined as any, undefined as any);
  assert.equal(emptyRes.familyMemberships.length, 0);
  assert.equal(emptyRes.student, undefined);
  assert.equal(emptyRes.servant, undefined);

  // Resolves actual student and family
  const mockStudent = {
    id: 's1',
    personId: 'p1',
    fullName: 'أبانوب رفعت',
    stageId: 'stg1',
    classId: 'cls1',
    gender: 'male' as const,
    birthDate: '2012-01-01',
    parentName: 'رفعت',
    parentPhone: '012',
    address: 'كفر أسعد',
    isActive: true,
    registrationDate: '2026-01-01',
    statusHistory: [],
  };
  const mockStage = {
    id: 'stg1',
    name: 'مرحلة ابتدائي',
    description: '',
    code: 'PRI',
    iconName: '',
    meetingDay: '',
    meetingTime: '',
    order: 1,
    isActive: true,
  };
  const mockClass = {
    id: 'cls1',
    stageId: 'stg1',
    name: 'فصل خامسة',
    gradeLevel: '5',
    servantIds: [],
  };
  const mockFamily = {
    id: 'f1',
    familyName: 'عائلة عزيز',
    headOfHousehold: 'عزيز رفعت',
    phone: '012',
    address: 'كفر أسعد',
    createdAt: '2026-01-01',
    members: [
      {
        id: 'm1',
        personId: 'p1',
        name: 'أبانوب رفعت',
        relationship: 'son' as const,
        gender: 'male' as const,
      },
    ],
  };

  const assigned = getPersonAssignments('p1', [mockStudent], [], [mockFamily], [mockStage], [mockClass]);
  assert.ok(assigned.student);
  assert.equal(assigned.student.stageName, 'مرحلة ابتدائي');
  assert.equal(assigned.student.className, 'فصل خامسة');
  assert.equal(assigned.familyMemberships.length, 1);
  assert.equal(assigned.familyMemberships[0].family.familyName, 'عائلة عزيز');
});

test('calculateFinancialSummary correctly totals income, expenses and net balance', async () => {
  const { calculateFinancialSummary } = await import('./churchLogic.ts');

  const records = [
    {
      id: 'fin_1',
      description: 'تبرعات قداس الأحد',
      type: 'income' as const,
      category: 'donations' as const,
      amount: 1500,
      date: '2026-10-25',
      paymentMethod: 'cash' as const,
      recordedByUserId: 'u1',
      recordedByName: 'ماركو جميل',
      verified: true,
      createdAt: '2026-10-25T10:00:00Z',
    },
    {
      id: 'fin_2',
      description: 'شراء شموع وبخور للهيكل',
      type: 'expense' as const,
      category: 'altar_needs' as const,
      amount: 350.5,
      date: '2026-10-25',
      paymentMethod: 'cash' as const,
      recordedByUserId: 'u1',
      recordedByName: 'ماركو جميل',
      verified: true,
      createdAt: '2026-10-25T11:00:00Z',
    },
    {
      id: 'fin_3',
      description: 'صيانة أجهزة الصوتيات',
      type: 'expense' as const,
      category: 'maintenance' as const,
      amount: 200,
      date: '2026-10-26',
      paymentMethod: 'cash' as const,
      recordedByUserId: 'u1',
      recordedByName: 'ماركو جميل',
      verified: false,
      createdAt: '2026-10-26T10:00:00Z',
    },
  ];

  const summary = calculateFinancialSummary(records);
  assert.equal(summary.totalIncome, 1500);
  assert.equal(summary.totalExpense, 550.5);
  assert.equal(summary.netBalance, 949.5);
  assert.equal(summary.categoryTotals.donations, 1500);
  assert.equal(summary.categoryTotals.altar_needs, 350.5);
  assert.equal(summary.categoryTotals.maintenance, 200);


  // Empty or invalid handling
  const emptySummary = calculateFinancialSummary([]);
  assert.equal(emptySummary.totalIncome, 0);
  assert.equal(emptySummary.totalExpense, 0);
  assert.equal(emptySummary.netBalance, 0);
});

test('filterChurchTasks correctly filters by status, priority, and assignee', async () => {
  const { filterChurchTasks } = await import('./churchLogic.ts');

  const tasks = [
    {
      id: 't1',
      title: 'تجهيز هدايا عيد القيامة',
      priority: 'high' as const,
      status: 'pending' as const,
      assignedToServantId: 'u_mina',
      assignedToName: 'مينا',
      category: 'event' as const,
      dueDate: '2026-11-01',
      createdAt: '2026-10-20',
      createdBy: 'u_admin',
    },
    {
      id: 't2',
      title: 'مراجعة دفاتر الحضور لمدارس الأحد',
      priority: 'medium' as const,
      status: 'completed' as const,
      assignedToServantId: 'u_mina',
      assignedToName: 'مينا',
      category: 'administrative' as const,
      dueDate: '2026-10-22',
      createdAt: '2026-10-15',
      createdBy: 'u_admin',
    },
    {
      id: 't3',
      title: 'صيانة مكيفات الكنيسة الكبرى',
      priority: 'urgent' as const,
      status: 'in_progress' as const,
      assignedToServantId: 'u_george',
      assignedToName: 'جورج',
      category: 'maintenance' as const,
      dueDate: '2026-10-30',
      createdAt: '2026-10-24',
      createdBy: 'u_admin',
    },
  ];

  // Filter by status 'pending'
  const pendingTasks = filterChurchTasks(tasks, { status: 'pending' });
  assert.equal(pendingTasks.length, 1);
  assert.equal(pendingTasks[0].id, 't1');

  // Filter by assignee
  const minaTasks = filterChurchTasks(tasks, { assigneeId: 'u_mina' });
  assert.equal(minaTasks.length, 2);

  // Filter by priority 'urgent'
  const urgentTasks = filterChurchTasks(tasks, { priority: 'urgent' });
  assert.equal(urgentTasks.length, 1);
  assert.equal(urgentTasks[0].id, 't3');
});

test('calculateEventMetrics correctly evaluates capacity and full status', async () => {
  const { calculateEventMetrics } = await import('./churchLogic.ts');

  const eventWithCapacity = {
    id: 'ev1',
    title: 'مؤتمر الشباب السنوي لدير مارجرجس بالخطاطبة',
    eventType: 'trip' as const,
    date: '2026-11-15',
    startTime: '07:00',
    location: 'دير مارجرجس بالخطاطبة',
    maxParticipants: 50,
    participantPersonIds: ['p1', 'p2'],
    status: 'upcoming' as const,
    createdAt: '2026-10-20',
  };

  const metrics = calculateEventMetrics(eventWithCapacity);
  assert.equal(metrics.registeredCount, 2);
  assert.equal(metrics.capacity, 50);
  assert.equal(metrics.remainingSeats, 48);
  assert.equal(metrics.isFull, false);

  const fullEvent = {
    ...eventWithCapacity,
    maxParticipants: 2,
  };
  const fullMetrics = calculateEventMetrics(fullEvent);
  assert.equal(fullMetrics.remainingSeats, 0);
  assert.equal(fullMetrics.isFull, true);
});

test('countUniqueMinistryParticipants accurately deduplicates people across multiple service groups', async () => {
  const { countUniqueMinistryParticipants } = await import('./churchLogic.ts');

  const ministries = [
    {
      id: 'min_choir',
      name: 'خورس الشمامسة والألحان',
      description: 'تعليم وتدريب الألحان والطقوس القبطية',
      category: 'choir' as const,
      responsibleServantIds: ['u_fadi'],
      isActive: true,
      memberPersonIds: ['person_mark', 'person_fadi'],
      createdAt: '2026-01-01',
    },
    {
      id: 'min_scouts',
      name: 'فريق الكشافة والمرشدات',
      description: 'أنشطة كشفية وروحية وتنمية مهارات الشباب',
      category: 'scouts' as const,
      responsibleServantIds: ['u_mark'],
      isActive: true,
      memberPersonIds: ['person_mark', 'person_irene'], // person_mark is enrolled in both
      createdAt: '2026-01-01',
    },
  ];

  const result = countUniqueMinistryParticipants(ministries);
  assert.equal(result.totalEnrollments, 4);
  assert.equal(result.uniquePeopleCount, 3); // person_mark, person_fadi, person_irene
  assert.deepEqual(result.uniquePersonIds.sort(), ['person_fadi', 'person_irene', 'person_mark'].sort());
});

test('Admin local sorting retains legacy families and people missing createdAt while preserving [ترتيب_الاستيراد] order', async () => {
  const { sortFamiliesInExcelOrder, sortPeopleLocally } = await import('./churchLogic.ts');

  const mixedFamilies: any[] = [
    {
      id: 'fam_untagged_no_date',
      familyName: 'أسرة قديمة بدون تاريخ',
      headOfHousehold: 'مينا القديم',
      phone: '01200000001',
      address: 'كفر أسعد',
      members: [],
      // createdAt intentionally missing!
    },
    {
      id: 'fam_ord_2',
      familyName: 'أسرة 2',
      headOfHousehold: 'جرجس',
      phone: '01200000002',
      address: 'كفر أسعد',
      notes: '[ترتيب_الاستيراد: 0002]',
      members: [],
    },
    {
      id: 'fam_ord_1',
      familyName: 'أسرة 1',
      headOfHousehold: 'مرقس',
      phone: '01200000003',
      address: 'كفر أسعد',
      notes: '[ترتيب_الاستيراد: 0001]',
      createdAt: '2026-01-01',
      members: [],
    },
    {
      id: 'fam_care_outside',
      familyName: 'أسرة خارج الكفر',
      headOfHousehold: 'بولا',
      phone: '01200000004',
      address: 'خارج الكفر',
      area: 'أسر ترعاهم الكنيسة خارج الكفر',
      notes: '[ترتيب_الاستيراد: 0001]',
      members: [],
    },
  ];

  const sortedFamilies = sortFamiliesInExcelOrder(mixedFamilies);
  assert.equal(sortedFamilies.length, 4, 'Zero families should be dropped even when createdAt is missing');
  assert.deepEqual(
    sortedFamilies.map((f) => f.id),
    ['fam_ord_1', 'fam_ord_2', 'fam_untagged_no_date', 'fam_care_outside']
  );

  const mixedPeople: any[] = [
    { id: 'p_dated', fullName: 'باسم عادل', createdAt: '2026-03-01' },
    { id: 'p_legacy_b', fullName: 'يوسف مينا' }, // missing createdAt
    { id: 'p_legacy_a', fullName: 'أبانوب مجدي' }, // missing createdAt
  ];

  const sortedPeople = sortPeopleLocally(mixedPeople);
  assert.equal(sortedPeople.length, 3, 'Zero people should be dropped even when createdAt is missing');
  assert.equal(sortedPeople[2].id, 'p_dated');
  assert.ok(sortedPeople.some((p) => p.id === 'p_legacy_a'));
  assert.ok(sortedPeople.some((p) => p.id === 'p_legacy_b'));
});
