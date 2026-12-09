import test from 'node:test';
import assert from 'node:assert/strict';
import { AttendanceRecord, ClassRoom, Stage, Student, User } from '../types/church.ts';
import {
  buildEditableAttendanceRoster,
  buildMergedAttendanceEntries,
  resolveAutoClassSelection,
  resolveAutoStageFallback,
  shouldAutoSyncDuplicateEffect,
  validateAttendanceEditIntegrity,
} from './attendanceEditingLogic.ts';

const stages: Stage[] = [
  {
    id: 'stage_prim_a',
    name: 'ابتدائي أ',
    description: '',
    code: 'prim_a',
    iconName: 'BookOpen',
    meetingDay: 'الجمعة',
    meetingTime: '09:00',
    order: 1,
    isActive: true,
  },
];

const classes: ClassRoom[] = [
  {
    id: 'cls_prim_1',
    stageId: 'stage_prim_a',
    name: 'أولى ابتدائي',
    gradeLevel: 'الأول',
    servantIds: ['srv_1'],
  },
];

const adminUser: User = {
  id: 'adm_1',
  name: 'أمين الخدمة',
  username: 'admin',
  role: 'admin',
  phone: '01200000000',
  assignedStageIds: [],
  isActive: true,
  createdAt: '2026-01-01',
};

const activeAndHistoricalStudents: Student[] = [
  {
    id: 'st_active',
    fullName: 'مخدوم حالي بالفصل',
    gender: 'male',
    birthDate: '2016-01-01',
    parentName: 'الأب',
    parentPhone: '01200000001',
    address: 'كفر أسعد',
    stageId: 'stage_prim_a',
    classId: 'cls_prim_1',
    isActive: true,
    registrationDate: '2025-09-01',
    statusHistory: [],
  },
  {
    id: 'st_transferred_away',
    fullName: 'مخدوم انتقل لفصل آخر لاحقاً',
    gender: 'male',
    birthDate: '2015-05-05',
    parentName: 'الأب 2',
    parentPhone: '01200000002',
    address: 'كفر أسعد',
    stageId: 'stage_prim_a',
    classId: 'cls_prim_2_other',
    isActive: true,
    registrationDate: '2024-09-01',
    statusHistory: [],
  },
  {
    id: 'st_inactive',
    fullName: 'مخدوم أصبح غير نشط',
    gender: 'female',
    birthDate: '2015-08-12',
    parentName: 'الأب 3',
    parentPhone: '01200000003',
    address: 'كفر أسعد',
    stageId: 'stage_deleted',
    classId: 'cls_deleted',
    isActive: false,
    registrationDate: '2024-09-01',
    statusHistory: [],
  },
];

const historicalDeletedClassRecord: AttendanceRecord = {
  id: 'rec_cls_deleted_2025-11-10_sunday_school',
  date: '2025-11-10',
  meetingType: 'sunday_school',
  stageId: 'stage_deleted',
  stageName: 'مرحلة محذوفة تاريخياً',
  classId: 'cls_deleted',
  className: 'فصل محذوف تاريخياً',
  recordedByServantId: 'srv_old',
  recordedByName: 'خادم سابق',
  recordedAt: '2025-11-10T10:00:00Z',
  entries: [
    { studentId: 'st_transferred_away', status: 'present', notes: 'متميز' },
    { studentId: 'st_inactive', status: 'excused', notes: 'ظرف عائلي' },
    { studentId: 'st_removed_doc', status: 'late', notes: 'وصل متأخراً' },
  ],
};

test('A1. Opening historical attendance record for deleted stage/class does NOT redirect stage or class to active defaults', () => {
  const stageFallback = resolveAutoStageFallback({
    stages,
    selectedStageId: historicalDeletedClassRecord.stageId,
    editingRecordId: historicalDeletedClassRecord.id,
    currentUser: adminUser,
  });
  assert.equal(stageFallback, null, 'Must keep deleted historical stageId selected while editing');

  const classSelection = resolveAutoClassSelection({
    selectedStageId: historicalDeletedClassRecord.stageId,
    selectedClassId: historicalDeletedClassRecord.classId,
    editingRecordId: historicalDeletedClassRecord.id,
    classes,
    currentUser: adminUser,
  });
  assert.equal(classSelection, null, 'Must keep deleted historical classId selected while editing');

  // Outside edit mode, missing stage falls back cleanly to active stage
  const nonEditFallback = resolveAutoStageFallback({
    stages,
    selectedStageId: 'stage_deleted',
    editingRecordId: null,
    currentUser: adminUser,
  });
  assert.equal(nonEditFallback, 'stage_prim_a');
});

test('A2. Background attendanceRecords refresh does NOT clear editingRecordId or entriesMap', () => {
  const shouldSync = shouldAutoSyncDuplicateEffect({
    selectedClassId: historicalDeletedClassRecord.classId,
    meetingDate: historicalDeletedClassRecord.date,
    meetingType: historicalDeletedClassRecord.meetingType,
    editingSourceRecord: historicalDeletedClassRecord,
  });
  assert.equal(shouldSync, false, 'Loaded historical record must suppress duplicate auto-reset effect');
});

test('A3. Editable roster and save payload preserve transferred, inactive, and deleted-class historical students', () => {
  const roster = buildEditableAttendanceRoster({
    selectedStageId: historicalDeletedClassRecord.stageId,
    selectedClassId: historicalDeletedClassRecord.classId,
    students: activeAndHistoricalStudents,
    editingSourceRecord: historicalDeletedClassRecord,
  });

  const rosterIds = roster.map((r) => r.student.id);
  assert.deepEqual(rosterIds, ['st_transferred_away', 'st_inactive', 'st_removed_doc']);
  assert.equal(roster[0].isHistoricalEntry, true);
  assert.equal(roster[0].historicalTag, 'منقول لفصل آخر لاحقاً');
  assert.equal(roster[1].historicalTag, 'غير نشط حالياً (محفوظ بالكشف)');
  assert.equal(roster[2].historicalTag, 'سجل تاريخي محفوظ');

  const merged = buildMergedAttendanceEntries({
    roster,
    entriesMap: {
      st_transferred_away: { status: 'absent', notes: 'تم تحديث الحالة' },
      st_inactive: { status: 'excused', notes: 'ظرف عائلي' },
      st_removed_doc: { status: 'late', notes: 'وصل متأخراً' },
    },
    editingSourceRecord: historicalDeletedClassRecord,
  });

  assert.equal(merged.length, 3);
  assert.deepEqual(merged[0], {
    studentId: 'st_transferred_away',
    status: 'absent',
    notes: 'تم تحديث الحالة',
  });
  assert.deepEqual(merged[2], {
    studentId: 'st_removed_doc',
    status: 'late',
    notes: 'وصل متأخراً',
  });
});

test('A4. Historical attendance save guard blocks changing stageId, classId, date, or meetingType', () => {
  assert.equal(
    validateAttendanceEditIntegrity({
      editingSourceRecord: historicalDeletedClassRecord,
      targetStageId: 'stage_deleted',
      targetClassId: 'cls_deleted',
      targetDate: '2025-11-10',
      targetMeetingType: 'sunday_school',
    }).valid,
    true
  );

  const stageTamper = validateAttendanceEditIntegrity({
    editingSourceRecord: historicalDeletedClassRecord,
    targetStageId: 'stage_prim_a',
    targetClassId: 'cls_deleted',
    targetDate: '2025-11-10',
    targetMeetingType: 'sunday_school',
  });
  assert.equal(stageTamper.valid, false);

  const classTamper = validateAttendanceEditIntegrity({
    editingSourceRecord: historicalDeletedClassRecord,
    targetStageId: 'stage_deleted',
    targetClassId: 'cls_prim_1',
    targetDate: '2025-11-10',
    targetMeetingType: 'sunday_school',
  });
  assert.equal(classTamper.valid, false);

  const dateTamper = validateAttendanceEditIntegrity({
    editingSourceRecord: historicalDeletedClassRecord,
    targetStageId: 'stage_deleted',
    targetClassId: 'cls_deleted',
    targetDate: '2026-01-01',
    targetMeetingType: 'sunday_school',
  });
  assert.equal(dateTamper.valid, false);
});
