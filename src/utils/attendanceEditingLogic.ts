/**
 * Pure, testable helpers for loading, preserving, and validating edits to
 * active or historical (including archived/deleted stage or class) attendance sheets.
 */

import {
  AttendanceEntry,
  AttendanceRecord,
  AttendanceStatus,
  ClassRoom,
  MeetingType,
  Stage,
  Student,
  User,
} from '../types/church.ts';

export interface EditableAttendanceRosterItem {
  student: Student;
  isHistoricalEntry: boolean;
  historicalTag?: string;
}

/**
 * Prevents auto-selecting the first active stage while editing an opened historical record.
 */
export function resolveAutoStageFallback(params: {
  stages: Stage[];
  selectedStageId: string;
  editingRecordId: string | null;
  currentUser: User | null;
}): string | null {
  const { stages, selectedStageId, editingRecordId, currentUser } = params;
  if (editingRecordId) return null;
  if (stages.length === 0) return null;
  const currentStageExists = stages.some((stage) => stage.id === selectedStageId);
  if (currentStageExists) return null;

  const assignedStageId = currentUser?.assignedStageIds?.find((id) =>
    stages.some((stage) => stage.id === id)
  );
  return assignedStageId || stages[0].id;
}

/**
 * Prevents auto-resetting selectedClassId when opening or editing a historical record,
 * and avoids unnecessary jumps if the selected class already belongs to the selected stage.
 */
export function resolveAutoClassSelection(params: {
  selectedStageId: string;
  selectedClassId: string;
  editingRecordId: string | null;
  classes: ClassRoom[];
  currentUser: User | null;
}): string | null {
  const { selectedStageId, selectedClassId, editingRecordId, classes, currentUser } = params;
  if (editingRecordId || !selectedStageId) return null;

  const stageClasses = classes.filter(
    (c) => String(c.stageId).trim() === String(selectedStageId).trim()
  );
  if (stageClasses.length === 0) {
    return selectedClassId === '' ? null : '';
  }

  if (stageClasses.some((c) => c.id === selectedClassId)) {
    return null;
  }

  const assignedClass = stageClasses.find((c) =>
    currentUser?.assignedClassIds?.includes(c.id)
  );
  return assignedClass ? assignedClass.id : stageClasses[0].id;
}

/**
 * Avoids wiping editingRecordId / entriesMap during background refreshes of attendanceRecords
 * when the user already has that exact record loaded for editing.
 */
export function shouldAutoSyncDuplicateEffect(params: {
  selectedClassId: string;
  meetingDate: string;
  meetingType: MeetingType;
  editingSourceRecord: AttendanceRecord | null;
}): boolean {
  const { selectedClassId, meetingDate, meetingType, editingSourceRecord } = params;
  if (!selectedClassId || !meetingDate) return false;
  if (
    editingSourceRecord &&
    editingSourceRecord.classId === selectedClassId &&
    editingSourceRecord.date === meetingDate &&
    editingSourceRecord.meetingType === meetingType
  ) {
    return false;
  }
  return true;
}

/**
 * Builds the displayed roster for an attendance sheet while preserving EVERY student
 * recorded inside a loaded historical sheet — even if that student transferred to another
 * class/stage, became inactive, or had their original class/stage deleted.
 */
export function buildEditableAttendanceRoster(params: {
  selectedStageId: string;
  selectedClassId: string;
  students: Student[];
  editingSourceRecord: AttendanceRecord | null;
}): EditableAttendanceRosterItem[] {
  const { selectedStageId, selectedClassId, students, editingSourceRecord } = params;

  const activeClassStudents = students.filter(
    (s) => s.stageId === selectedStageId && s.classId === selectedClassId && s.isActive
  );

  const items: EditableAttendanceRosterItem[] = activeClassStudents.map((student) => ({
    student,
    isHistoricalEntry: false,
  }));
  const seenIds = new Set(activeClassStudents.map((s) => s.id));

  const isEditingMatchingRecord =
    Boolean(editingSourceRecord) &&
    editingSourceRecord!.stageId === selectedStageId &&
    editingSourceRecord!.classId === selectedClassId;

  if (isEditingMatchingRecord && editingSourceRecord) {
    const allStudentsMap = new Map(students.map((s) => [s.id, s]));
    for (const entry of editingSourceRecord.entries || []) {
      if (!entry?.studentId || seenIds.has(entry.studentId)) continue;
      seenIds.add(entry.studentId);

      const knownStudent = allStudentsMap.get(entry.studentId);
      if (knownStudent) {
        const tag = !knownStudent.isActive
          ? 'غير نشط حالياً (محفوظ بالكشف)'
          : knownStudent.classId !== selectedClassId || knownStudent.stageId !== selectedStageId
          ? 'منقول لفصل آخر لاحقاً'
          : 'مخدوم مسجل بالكشف';
        items.push({
          student: knownStudent,
          isHistoricalEntry: true,
          historicalTag: tag,
        });
      } else {
        items.push({
          student: {
            id: entry.studentId,
            fullName: `مخدوم مسجل بالكشف (${entry.studentId})`,
            gender: 'male',
            birthDate: '',
            parentName: '',
            parentPhone: 'غير مسجل',
            address: '',
            stageId: editingSourceRecord.stageId,
            classId: editingSourceRecord.classId,
            isActive: false,
            registrationDate: editingSourceRecord.date || '',
            statusHistory: [],
          },
          isHistoricalEntry: true,
          historicalTag: 'سجل تاريخي محفوظ',
        });
      }
    }
  }

  return items;
}

/**
 * Collects the saveable deduplicated AttendanceEntry list from the UI entriesMap +
 * any historical entries on editingSourceRecord so no historical student is ever dropped.
 */
export function buildMergedAttendanceEntries(params: {
  roster: EditableAttendanceRosterItem[];
  entriesMap: Record<string, { status: AttendanceStatus; notes: string }>;
  editingSourceRecord: AttendanceRecord | null;
}): AttendanceEntry[] {
  const { roster, entriesMap, editingSourceRecord } = params;
  const seen = new Set<string>();
  const result: AttendanceEntry[] = [];

  for (const item of roster) {
    const sid = item.student.id;
    if (seen.has(sid)) continue;
    seen.add(sid);
    const mapped = entriesMap[sid];
    const fallbackEntry = editingSourceRecord?.entries?.find((e) => e.studentId === sid);
    result.push({
      studentId: sid,
      status: mapped?.status || fallbackEntry?.status || 'absent',
      notes: mapped?.notes ?? fallbackEntry?.notes ?? '',
    });
  }

  if (editingSourceRecord) {
    for (const orig of editingSourceRecord.entries || []) {
      if (!orig?.studentId || seen.has(orig.studentId)) continue;
      seen.add(orig.studentId);
      const mapped = entriesMap[orig.studentId];
      result.push({
        studentId: orig.studentId,
        status: mapped?.status || orig.status,
        notes: mapped?.notes ?? orig.notes ?? '',
      });
    }
  }

  return result;
}

/**
 * Ensures editing an existing AttendanceRecord can NEVER silently rewrite its
 * canonical stageId, classId, date, or meetingType.
 */
export function validateAttendanceEditIntegrity(params: {
  editingSourceRecord: AttendanceRecord | null;
  targetStageId: string;
  targetClassId: string;
  targetDate: string;
  targetMeetingType: MeetingType;
}): { valid: true } | { valid: false; reason: string } {
  const {
    editingSourceRecord,
    targetStageId,
    targetClassId,
    targetDate,
    targetMeetingType,
  } = params;

  if (!editingSourceRecord) {
    return { valid: true };
  }

  if (
    editingSourceRecord.stageId !== targetStageId ||
    editingSourceRecord.classId !== targetClassId ||
    editingSourceRecord.date !== targetDate ||
    editingSourceRecord.meetingType !== targetMeetingType
  ) {
    return {
      valid: false,
      reason:
        'لا يمكن تعديل أو ربط كشف حضور تاريخي محفوظ بمرحلة أو فصل أو تاريخ أو نوع اجتماع مختلف.',
    };
  }

  return { valid: true };
}
