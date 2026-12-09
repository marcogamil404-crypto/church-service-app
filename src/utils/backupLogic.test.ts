import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_BACKUP_COLLECTION_KEYS,
  buildFullBackupArtifact,
  buildNonOverwritingBackupFilename,
  executeNonDestructiveBackupRestore,
  formatBackupByteSize,
  type FullBackupDataset,
} from './backupLogic.ts';
import { Family, Person, Stage, Student } from '../types/church.ts';

test('ALL_BACKUP_COLLECTION_KEYS covers all 15 Firestore collections including admins', () => {
  assert.equal(ALL_BACKUP_COLLECTION_KEYS.length, 15);
  assert.equal(ALL_BACKUP_COLLECTION_KEYS.includes('admins'), true);
  assert.equal(ALL_BACKUP_COLLECTION_KEYS.includes('families'), true);
  assert.equal(ALL_BACKUP_COLLECTION_KEYS.includes('people'), true);
  assert.equal(ALL_BACKUP_COLLECTION_KEYS.includes('financialRecords'), true);
});

test('buildFullBackupArtifact preserves all 15 collections, calculates counts and bytes, and generates unique filenames', () => {
  const emptyDataset: FullBackupDataset = {
    users: [{ id: 'u1' }],
    admins: [{ id: 'a1', email: 'marcogamil404@gmail.com' }],
    stages: [{ id: 'st1' }],
    classes: [{ id: 'cl1' }],
    students: [{ id: 'sd1' }, { id: 'sd2' }],
    attendanceRecords: [{ id: 'att1' }],
    visitationNotes: [{ id: 'v1' }],
    families: [{ id: 'fam1', notes: '[ترتيب_الاستيراد: 0001]' }],
    people: [{ id: 'p1' }],
    ministries: [{ id: 'm1' }],
    events: [{ id: 'e1' }],
    financialRecords: [{ id: 'f1' }],
    assets: [{ id: 'as1' }],
    documents: [{ id: 'doc1' }],
    tasks: [{ id: 't1' }],
  };

  const art1 = buildFullBackupArtifact(emptyDataset, {
    exportDate: '2026-11-19T10:00:00.100Z',
    projectId: 'speedy-tooling-v2w8r',
  });
  const art2 = buildFullBackupArtifact(emptyDataset, {
    exportDate: '2026-11-19T10:00:01.200Z',
    projectId: 'speedy-tooling-v2w8r',
  });

  assert.equal(art1.totalDocuments, 16);
  assert.equal(art1.counts.admins, 1);
  assert.equal(art1.counts.students, 2);
  assert.ok(art1.byteSize > 100);
  assert.notEqual(art1.filename, art2.filename, 'Sequential backups must never share a filename');
  assert.ok(art1.jsonString.includes('[ترتيب_الاستيراد: 0001]'));
});

test('buildNonOverwritingBackupFilename produces Windows/Linux safe unique names and formats sizes cleanly', () => {
  const f = buildNonOverwritingBackupFilename('kafrasad_migration_rollback', '2026-11-19T12:34:56.789Z');
  assert.equal(f.includes(':'), false);
  assert.ok(f.startsWith('kafrasad_migration_rollback_2026-11-19T12-34-56-789Z'));
  assert.equal(formatBackupByteSize(512), '512 B');
  assert.equal(formatBackupByteSize(2048), '2.0 KB');
});

test('executeNonDestructiveBackupRestore sanitizes missing/new legacy records, never modifies existing records, preserves invalid fields in notes, and reports failures accurately', async () => {
  const existingStages: Stage[] = [
    {
      id: 'stage_prim_a',
      name: 'ابتدائي أ (1-3)',
      description: 'الصفوف 1-3',
      code: 'prim_a',
      iconName: 'Book',
      meetingDay: 'الجمعة',
      meetingTime: '10:00',
      order: 2,
      isActive: true,
    },
  ];

  const savedPeople: Person[] = [];
  const savedFamilies: Family[] = [];
  const savedStudents: Student[] = [];
  let failPersonId = 'per_write_fail';

  const backupPayload = {
    version: '3.0',
    stages: [
      // Existing stage -> MUST be skipped and never overwritten
      { id: 'stage_prim_a', name: 'تعديل مرفوض' },
    ],
    people: [
      // Existing person -> skipped
      { id: 'per_existing', fullName: 'موجود مسبقاً', createdAt: '2026-01-01' },
      // New person with landline + invalid NID -> normalized/cleaned & preserved in notes
      {
        id: 'per_legacy_landline',
        fullName: 'جرجس عياد',
        phone: '0502345678',
        secondaryPhone: '+201012345678',
        nationalId: '22222222222222',
        createdAt: '2026-01-01',
      },
      // New person simulating a Firestore write failure -> isolated via try/catch
      {
        id: 'per_write_fail',
        fullName: 'شخص فشل حفظه',
        phone: '01099999999',
        createdAt: '2026-01-01',
      },
    ],
    families: [
      // Family with landline phone and NO member valid mobile -> 'غير مسجل' + preserved in notes
      {
        id: 'fam_landline_only',
        familyName: 'أسرة 90',
        headOfHousehold: 'الأب متى',
        phone: '0223456789',
        address: 'كفر أسعد',
        createdAt: '2026-01-01',
        members: [{ id: 'm1', name: 'الأب متى', relationship: 'father', phone: '0223456789' }],
      },
      // Family with landline head + valid +20 member mobile
      {
        id: 'fam_mixed',
        familyName: 'أسرة 91',
        headOfHousehold: 'الأب يوسف',
        phone: '0502345678',
        address: 'كفر أسعد',
        createdAt: '2026-01-01',
        members: [
          { id: 'm1', name: 'الأب يوسف', relationship: 'father', phone: '0502345678' },
          { id: 'm2', name: 'الابن فادي', relationship: 'son', phone: '+201212345678' },
        ],
      },
    ],
    students: [
      // Student with valid +20 parentPhone, invalid optional phone, invalid NID -> restored cleanly with dataIssues & notes!
      {
        id: 'std_sanitizable',
        fullName: 'مينا سمير',
        gender: 'male',
        birthDate: '2018-05-01',
        nationalId: '33333333333333',
        phone: '0501112222',
        parentName: 'سمير',
        parentPhone: '+201012345678',
        address: 'كفر أسعد',
        stageId: 'stage_prim_a',
        classId: 'cls_prim_1',
        isActive: true,
        registrationDate: '2026-01-01',
        statusHistory: [],
      },
      // Student with landline parentPhone -> MUST NOT save and MUST NOT invent fake phone!
      {
        id: 'std_bad_parent_phone',
        fullName: 'كيرلس مرقس',
        gender: 'male',
        birthDate: '2018-05-01',
        nationalId: '31805011300155',
        phone: '',
        parentName: 'مرقس',
        parentPhone: '0509998888',
        address: 'كفر أسعد',
        stageId: 'stage_prim_a',
        classId: 'cls_prim_1',
        isActive: true,
        registrationDate: '2026-01-01',
        statusHistory: [],
      },
    ],
  };

  const result = await executeNonDestructiveBackupRestore({
    parsed: backupPayload,
    existingIds: {
      stages: new Set(['stage_prim_a']),
      classes: new Set(),
      students: new Set(),
      families: new Set(),
      people: new Set(['per_existing']),
      attendanceRecords: new Set(),
      tasks: new Set(),
      documents: new Set(),
      assets: new Set(),
    },
    existingStages,
    today: new Date(2026, 11, 5),
    writers: {
      saveStage: async () => {
        throw new Error('Existing stage must never be saved');
      },
      saveClass: async () => {},
      saveStudent: async (s) => {
        savedStudents.push(s);
      },
      saveFamily: async (f) => {
        savedFamilies.push(f);
      },
      savePerson: async (p) => {
        if (p.id === failPersonId) {
          throw new Error('Firestore permission denied simulated');
        }
        savedPeople.push(p);
      },
      saveAttendance: async () => {},
      saveTask: async () => {},
      saveDocument: async () => {},
      saveAsset: async () => {},
    },
  });

  // Assert failure reporting accuracy: 2 failed (1 write error + 1 unrecoverable student parentPhone)
  assert.equal(result.success, false, 'Restore with any failed records must never report success: true');
  assert.equal(result.partialSuccess, true);
  assert.equal(result.skippedCount, 2, 'Existing stage + existing person skipped');
  assert.equal(result.restoredCount, 4, '1 person + 2 families + 1 student restored');
  assert.equal(result.failedCount, 2);
  assert.ok(result.invalidDataCount >= 4);
  assert.equal(result.unrestoredDetails.length, 2);
  assert.ok(result.unrestoredDetails.some((d) => d.docId === 'per_write_fail' && d.reason.includes('simulated')));
  assert.ok(result.unrestoredDetails.some((d) => d.docId === 'std_bad_parent_phone' && d.field === 'parentPhone'));

  // Saved person
  assert.equal(savedPeople.length, 1);
  assert.equal(savedPeople[0].phone, undefined);
  assert.equal(savedPeople[0].secondaryPhone, '01012345678');
  assert.equal(savedPeople[0].nationalId, undefined);
  assert.ok(savedPeople[0].notes?.includes('0502345678'));
  assert.ok(savedPeople[0].notes?.includes('22222222222222'));

  // Saved families
  const f90 = savedFamilies.find((f) => f.id === 'fam_landline_only')!;
  const f91 = savedFamilies.find((f) => f.id === 'fam_mixed')!;
  assert.equal(f90.phone, 'غير مسجل');
  assert.ok(f90.notes?.includes('0223456789'));
  assert.equal(f91.phone, '01212345678');
  assert.ok(f91.notes?.includes('0502345678'));

  // Saved student
  assert.equal(savedStudents.length, 1);
  assert.equal(savedStudents[0].id, 'std_sanitizable');
  assert.equal(savedStudents[0].parentPhone, '01012345678');
  assert.equal(savedStudents[0].phone, '');
  assert.equal(savedStudents[0].nationalId, undefined);
  assert.ok(savedStudents[0].notes?.includes('0501112222'));
  assert.ok(savedStudents[0].notes?.includes('33333333333333'));
  assert.ok(savedStudents[0].dataIssues?.some((i) => i.code === 'invalid_national_id'));
  assert.ok(savedStudents[0].dataIssues?.some((i) => i.code === 'invalid_student_phone'));

  // Verify clean 100% success when there are 0 failures
  const cleanRes = await executeNonDestructiveBackupRestore({
    parsed: {
      people: [{ id: 'p_ok', fullName: 'ملاك سعيد', phone: '1012345678', createdAt: '2026-01-01' }],
    },
    existingIds: {
      stages: new Set(),
      classes: new Set(),
      students: new Set(),
      families: new Set(),
      people: new Set(),
      attendanceRecords: new Set(),
      tasks: new Set(),
      documents: new Set(),
      assets: new Set(),
    },
    existingStages,
    writers: {
      saveStage: async () => {},
      saveClass: async () => {},
      saveStudent: async () => {},
      saveFamily: async () => {},
      savePerson: async () => {},
      saveAttendance: async () => {},
      saveTask: async () => {},
      saveDocument: async () => {},
      saveAsset: async () => {},
    },
  });
  assert.equal(cleanRes.success, true);
  assert.equal(cleanRes.failedCount, 0);
  assert.equal(cleanRes.restoredCount, 1);
  assert.equal(cleanRes.normalizedPhonesCount, 1);
});

