import React, { useState, useEffect } from 'react';
import { useChurch } from '../context/ChurchContext.tsx';
import {
  AttendanceEntry,
  AttendanceRecord,
  AttendanceStatus,
  MeetingType,
} from '../types/church.ts';
import {
  buildAttendanceRecordId,
  checkDuplicateAttendance,
  canUserManage,
  getMeetingTypeArabicLabel,
} from '../utils/churchLogic.ts';
import {
  buildEditableAttendanceRoster,
  buildMergedAttendanceEntries,
  resolveAutoClassSelection,
  resolveAutoStageFallback,
  shouldAutoSyncDuplicateEffect,
  validateAttendanceEditIntegrity,
} from '../utils/attendanceEditingLogic.ts';
import {
  Calendar,
  CheckCircle,
  XCircle,
  Clock,
  HelpCircle,
  Save,
  AlertTriangle,
  History,
  CheckCheck,
  RotateCcw,
  UserCheck,
  Edit3,
  Trash2,
  Printer,
  ChevronRight,
  Info,
  CalendarCheck,
  Search,
} from 'lucide-react';
import { ConfirmDeleteModal } from '../components/ConfirmDeleteModal.tsx';
import { checkSimpleEntityDeleteSafety, DeleteCheckResult } from '../utils/deleteSafetyLogic.ts';

/**
 * دالة مخصصة لاحتساب إحصائيات الحضور والغياب لكشف الحضور وفق القواعد المحددة:
 * - «حاضر»: تُحسب حاضرًا واحدًا.
 * - «غائب»: تُحسب غائبًا واحدًا.
 * - «بعذر»: تُحسب غائبًا واحدًا ضمن إجمالي الغياب مع الاحتفاظ بالحالة الأصلية «بعذر» في السجل.
 * - «متأخر»: تُحسب حاضرًا واحدًا ضمن إجمالي الحضور مع الاحتفاظ بالحالة الأصلية «متأخر» في السجل.
 * - إجمالي الحاضر + إجمالي الغائب = إجمالي الطلاب دائماً.
 * - نسبة الحضور = (عدد present + عدد late) ÷ إجمالي الطلاب × 100.
 */
interface AttendanceSheetMetrics {
  total: number;
  present: number;
  absent: number;
  rawPresent: number;
  rawAbsent: number;
  late: number;
  excused: number;
  attendancePercentage: number;
  commitmentLevel: string;
}

const computeAttendanceSheetMetrics = (entries: AttendanceEntry[]): AttendanceSheetMetrics => {
  if (!entries || entries.length === 0) {
    return {
      total: 0,
      present: 0,
      absent: 0,
      rawPresent: 0,
      rawAbsent: 0,
      late: 0,
      excused: 0,
      attendancePercentage: 0,
      commitmentLevel: 'لا توجد بيانات',
    };
  }

  let rawPresent = 0;
  let rawAbsent = 0;
  let excused = 0;
  let late = 0;

  for (const entry of entries) {
    switch (entry.status) {
      case 'present':
        rawPresent++;
        break;
      case 'absent':
        rawAbsent++;
        break;
      case 'excused':
        excused++;
        break;
      case 'late':
        late++;
        break;
      default:
        rawAbsent++;
        break;
    }
  }

  const total = entries.length;
  // حاضر + متأخر = إجمالي الحضور
  const present = rawPresent + late;
  // غائب + بعذر = إجمالي الغياب
  const absent = rawAbsent + excused;

  // نسبة الحضور = (عدد present + عدد late) ÷ إجمالي الطلاب × 100
  const attendancePercentage =
    total > 0 ? Math.round(((rawPresent + late) / total) * 100) : 0;

  // مستوى المواظبة للفصل بناءً على نسبة الحضور
  let commitmentLevel = 'يحتاج متابعة';
  if (attendancePercentage >= 90) {
    commitmentLevel = 'ممتاز';
  } else if (attendancePercentage >= 75) {
    commitmentLevel = 'جيد جداً';
  } else if (attendancePercentage >= 60) {
    commitmentLevel = 'جيد';
  } else if (attendancePercentage > 0) {
    commitmentLevel = 'يحتاج متابعة';
  } else {
    commitmentLevel = 'غياب كامل';
  }

  return {
    total,
    present,
    absent,
    rawPresent,
    rawAbsent,
    late,
    excused,
    attendancePercentage,
    commitmentLevel,
  };
};

export const AttendanceManager: React.FC = () => {
  const {
    currentUser,
    stages,
    classes,
    students,
    attendanceRecords,
    saveAttendanceRecord,
    deleteAttendanceRecord,
    isOnline,
    deviceMode,
  } = useChurch();
  const isSharedOffline = !isOnline && deviceMode === 'shared';
  // Count distinct attendance weeks (Thursday through Wednesday)
  const attendanceWeeks = new Set(
    attendanceRecords
      .filter((record) => record.date)
      .map((record) => {
        const date = new Date(`${record.date.slice(0, 10)}T12:00:00`);
        const day = date.getDay();
        const daysSinceThursday = (day + 3) % 7;
        date.setDate(date.getDate() - daysSinceThursday);
        return date.toISOString().slice(0, 10);
      })
  ).size;
  // Selection states
  const [selectedStageId, setSelectedStageId] = useState<string>('');
  const [selectedClassId, setSelectedClassId] = useState<string>('');
  const [meetingType, setMeetingType] = useState<MeetingType>('sunday_school');
  const [meetingDate, setMeetingDate] = useState<string>(
    new Date().toISOString().split('T')[0]
  );
  const [meetingNotes, setMeetingNotes] = useState<string>('');

  // Active entries map: { [studentId]: { status: AttendanceStatus, notes: string } }
  const [entriesMap, setEntriesMap] = useState<
    Record<string, { status: AttendanceStatus; notes: string }>
  >({});

  // Editing existing record state
  const [editingRecordId, setEditingRecordId] = useState<string | null>(null);
  const [editingSourceRecord, setEditingSourceRecord] = useState<AttendanceRecord | null>(null);
  const [activeTabMode, setActiveTabMode] = useState<'record' | 'history'>('record');

  // Status feedback message
  const [alertMessage, setAlertMessage] = useState<{
    type: 'success' | 'error' | 'warning' | 'info';
    text: string;
  } | null>(null);

  // Student search within sheet
  const [searchQuery, setSearchQuery] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<{
    record: AttendanceRecord;
    safety: DeleteCheckResult;
  } | null>(null);

  // Auto-select initial stage & class based on user permissions (disabled while editing a loaded historical sheet)
  useEffect(() => {
    const nextStageId = resolveAutoStageFallback({
      stages,
      selectedStageId,
      editingRecordId,
      currentUser,
    });
    if (nextStageId !== null) {
      setSelectedStageId(nextStageId);
    }
  }, [stages, currentUser, selectedStageId, editingRecordId]);

  // When stage changes, adjust class selection (disabled while editing a loaded historical sheet)
  useEffect(() => {
    const nextClassId = resolveAutoClassSelection({
      selectedStageId,
      selectedClassId,
      editingRecordId,
      classes,
      currentUser,
    });
    if (nextClassId !== null) {
      setSelectedClassId(nextClassId);
    }
  }, [selectedStageId, selectedClassId, classes, currentUser, editingRecordId]);

  // Roster merges current active class students + any historical/transferred/inactive students recorded in editingSourceRecord
  const editableRoster = buildEditableAttendanceRoster({
    selectedStageId,
    selectedClassId,
    students,
    editingSourceRecord,
  });

  // Filtered by search
  const displayedRoster = editableRoster.filter((item) =>
    item.student.fullName.toLowerCase().includes(searchQuery.trim().toLowerCase())
  );

  // When class or date changes, check if there's already an existing record (never overwrite an explicitly opened historical sheet)
  useEffect(() => {
    if (
      !shouldAutoSyncDuplicateEffect({
        selectedClassId,
        meetingDate,
        meetingType,
        editingSourceRecord,
      })
    ) {
      return;
    }

    const activeRoster = buildEditableAttendanceRoster({
      selectedStageId,
      selectedClassId,
      students,
      editingSourceRecord: null,
    });

    const existing = checkDuplicateAttendance(
      attendanceRecords,
      selectedClassId,
      meetingDate,
      meetingType
    );

    if (existing) {
      setEditingRecordId(existing.id);
      setEditingSourceRecord(existing);
      setMeetingNotes(existing.notes || '');
      const map: Record<string, { status: AttendanceStatus; notes: string }> = {};
      existing.entries.forEach((entry) => {
        map[entry.studentId] = {
          status: entry.status,
          notes: entry.notes || '',
        };
      });
      activeRoster.forEach(({ student }) => {
        if (!map[student.id]) {
          map[student.id] = { status: 'absent', notes: '' };
        }
      });
      setEntriesMap(map);
      setAlertMessage({
        type: 'info',
        text: `يوجد كشف محفوظ مسبقاً لهذا التاريخ والفصل (سجّله ${existing.recordedByName}). تم تحميل الكشف للتعديل المباشر.`,
      });
    } else {
      setEditingRecordId(null);
      setEditingSourceRecord(null);
      setMeetingNotes('');
      const defaultMap: Record<string, { status: AttendanceStatus; notes: string }> = {};
      activeRoster.forEach(({ student }) => {
        defaultMap[student.id] = { status: 'present', notes: '' };
      });
      setEntriesMap(defaultMap);
      setAlertMessage(null);
    }
  }, [selectedStageId, selectedClassId, meetingDate, meetingType, attendanceRecords, editingSourceRecord]);

  // Set single student status
  const handleSetStatus = (studentId: string, status: AttendanceStatus) => {
    setEntriesMap((prev) => ({
      ...prev,
      [studentId]: {
        status,
        notes: prev[studentId]?.notes || '',
      },
    }));
  };

  // Set student notes
  const handleSetNote = (studentId: string, notes: string) => {
    setEntriesMap((prev) => ({
      ...prev,
      [studentId]: {
        status: prev[studentId]?.status || 'present',
        notes,
      },
    }));
  };

  // Bulk actions
  const handleMarkAll = (status: AttendanceStatus) => {
    const updated: Record<string, { status: AttendanceStatus; notes: string }> = { ...entriesMap };
    editableRoster.forEach(({ student }) => {
      updated[student.id] = {
        status,
        notes: entriesMap[student.id]?.notes || '',
      };
    });
    setEntriesMap(updated);
  };

  // Calculate live stats while keeping all historical/transferred/inactive students in the sheet
  const currentEntriesList: AttendanceEntry[] = buildMergedAttendanceEntries({
    roster: editableRoster,
    entriesMap,
    editingSourceRecord,
  });

  const liveStats = computeAttendanceSheetMetrics(currentEntriesList);

  const [isSaving, setIsSaving] = useState(false);

  // Check permission
  const hasPermission = canUserManage(currentUser, selectedStageId, selectedClassId);

  const handleExitHistoricalEdit = () => {
    setEditingRecordId(null);
    setEditingSourceRecord(null);
    setAlertMessage(null);
    const assignedStageId =
      currentUser?.assignedStageIds?.find((id) => stages.some((s) => s.id === id)) ||
      stages[0]?.id ||
      '';
    setSelectedStageId(assignedStageId);
    const stageClasses = classes.filter((c) => c.stageId === assignedStageId);
    const assignedCls = stageClasses.find((c) => currentUser?.assignedClassIds?.includes(c.id));
    setSelectedClassId(assignedCls?.id || stageClasses[0]?.id || '');
    setMeetingDate(new Date().toISOString().split('T')[0]);
    setMeetingType('sunday_school');
    setMeetingNotes('');
  };

  // Save handler
  const handleSaveSheet = async () => {
    if (!hasPermission) {
      setAlertMessage({
        type: 'error',
        text: 'عفواً، ليس لديك صلاحية حفظ أو تعديل كشف الحضور لهذا الفصل. يرجى مراجعة أمين الخدمة.',
      });
      return;
    }

    const integrityCheck = validateAttendanceEditIntegrity({
      editingSourceRecord,
      targetStageId: selectedStageId,
      targetClassId: selectedClassId,
      targetDate: meetingDate,
      targetMeetingType: meetingType,
    });
    if (!integrityCheck.valid) {
      setAlertMessage({
        type: 'error',
        text: integrityCheck.reason,
      });
      return;
    }

    if (currentEntriesList.length === 0) {
      setAlertMessage({
        type: 'warning',
        text: 'لا يوجد مخدومين مسجلين في هذا الفصل حتى الآن. يرجى إضافة مخدومين أولاً من سجل المخدومين.',
      });
      return;
    }

    setIsSaving(true);
    setAlertMessage(null);

    const resolvedStageObj = stages.find((s) => s.id === selectedStageId);
    const resolvedClassObj = classes.find((c) => c.id === selectedClassId);

    const recordToSave: AttendanceRecord = {
      id: editingRecordId || buildAttendanceRecordId(selectedClassId, meetingDate, meetingType),
      date: meetingDate,
      meetingType,
      stageId: selectedStageId,
      stageName: editingSourceRecord?.stageName || resolvedStageObj?.name,
      classId: selectedClassId,
      className: editingSourceRecord?.className || resolvedClassObj?.name,
      recordedByServantId: editingSourceRecord?.recordedByServantId || currentUser?.id || 'unknown',
      recordedByName: editingSourceRecord?.recordedByName || currentUser?.name || 'الخادم المسؤول',
      recordedAt: editingSourceRecord?.recordedAt || new Date().toISOString(),
      notes: meetingNotes,
      entries: currentEntriesList,
    };

    try {
      const res = await saveAttendanceRecord(recordToSave);
      if (res.success) {
        setAlertMessage({ type: 'success', text: res.message });
        setEditingRecordId(recordToSave.id);
        setEditingSourceRecord(recordToSave);
      } else {
        setAlertMessage({ type: 'error', text: res.message });
      }
    } catch (err: any) {
      setAlertMessage({
        type: 'error',
        text: `حدث خطأ أثناء الحفظ: ${err?.message || 'تحقق من الاتصال'}`,
      });
    } finally {
      setIsSaving(false);
    }
  };

  // Load specific record from history without allowing stage/class auto-fallback to overwrite it
  const handleLoadRecordForEdit = (record: AttendanceRecord) => {
    setEditingSourceRecord(record);
    setEditingRecordId(record.id);
    setSelectedStageId(record.stageId);
    setSelectedClassId(record.classId);
    setMeetingType(record.meetingType);
    setMeetingDate(record.date);
    setMeetingNotes(record.notes || '');

    const map: Record<string, { status: AttendanceStatus; notes: string }> = {};
    record.entries.forEach((e) => {
      map[e.studentId] = { status: e.status, notes: e.notes || '' };
    });
    const currentRoster = buildEditableAttendanceRoster({
      selectedStageId: record.stageId,
      selectedClassId: record.classId,
      students,
      editingSourceRecord: record,
    });
    currentRoster.forEach(({ student }) => {
      if (!map[student.id]) {
        map[student.id] = { status: 'absent', notes: '' };
      }
    });
    setEntriesMap(map);
    setActiveTabMode('record');
    const isArchivedRef =
      !stages.some((s) => s.id === record.stageId) ||
      !classes.some((c) => c.id === record.classId);
    setAlertMessage({
      type: 'info',
      text: isArchivedRef
        ? `تم فتح كشف تاريخي محفوظ (${record.date} — ${record.className || 'فصل سابق'}) مع الإبقاء على بياناته وأسمائه التاريخية دون تغيير.`
        : `تم فتح كشف ${record.date} للتعديل.`,
    });
  };

  const selectedStage = stages.find((s) => s.id === selectedStageId);
  const selectedClass = classes.find((c) => c.id === selectedClassId);
  const isArchivedMissingStageOrClass = Boolean(
    editingSourceRecord && (!selectedStage || !selectedClass)
  );

  return (
    <div className="space-y-6 pb-12">
      {/* Header & Tabs */}
      <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm text-right">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 flex items-center gap-2.5">
              <CalendarCheck className="w-6 h-6 text-amber-600" />
              منظومة تسجيل الحضور والغياب الإلكتروني
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 mt-1">
              تسجيل حضور فصول مدارس الأحد والقداسات وحفظ الكشوف مع الحساب التلقائي للنسب المئوية
            </p>
          </div>

          <div className="flex items-center gap-2 self-stretch sm:self-auto">
            <button
              onClick={() => setActiveTabMode('record')}
              className={`flex-1 sm:flex-none px-4 py-2 rounded-xl text-xs font-bold transition-all ${
                activeTabMode === 'record'
                  ? 'bg-amber-600 text-white shadow-sm'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              تسجيل كشف اليوم
            </button>
            <button
              onClick={() => setActiveTabMode('history')}
              className={`flex-1 sm:flex-none px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 ${
                activeTabMode === 'history'
                  ? 'bg-amber-600 text-white shadow-sm'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <History className="w-4 h-4" />
              <span>أرشيف الكشوف السابقة ({attendanceWeeks})</span>
            </button>
          </div>
        </div>

        {/* Global Feedback Banner */}
        {alertMessage && (
          <div
            className={`mt-4 p-3.5 rounded-xl text-xs font-semibold flex items-center space-x-2 space-x-reverse ${
              alertMessage.type === 'success'
                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                : alertMessage.type === 'error'
                ? 'bg-red-50 text-red-800 border border-red-200'
                : alertMessage.type === 'warning'
                ? 'bg-amber-50 text-amber-800 border border-amber-200'
                : 'bg-sky-50 text-sky-800 border border-sky-200'
            }`}
          >
            {alertMessage.type === 'success' && <CheckCircle className="w-4 h-4 shrink-0 text-emerald-600" />}
            {alertMessage.type === 'error' && <XCircle className="w-4 h-4 shrink-0 text-red-600" />}
            {alertMessage.type === 'warning' && <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />}
            {alertMessage.type === 'info' && <Info className="w-4 h-4 shrink-0 text-sky-600" />}
            <span>{alertMessage.text}</span>
          </div>
        )}
      </div>

      {activeTabMode === 'record' ? (
        <>
          {/* Controls: Stage, Class, Date, Meeting Type */}
          <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm text-right space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
              <h2 className="text-sm font-bold text-slate-800">
                تحديد بيانات الاجتماع والفصل:
              </h2>
              {editingSourceRecord && (
                <button
                  type="button"
                  onClick={handleExitHistoricalEdit}
                  className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold flex items-center gap-1.5 transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>العودة لتسجيل كشف جديد</span>
                </button>
              )}
            </div>

            {editingSourceRecord && (
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 flex items-center gap-2">
                <Info className="w-4 h-4 text-sky-600 shrink-0" />
                <span>
                  {isArchivedMissingStageOrClass
                    ? 'هذا كشف تاريخي لمرحلة أو فصل لم يعد موجوداً حالياً؛ تم تثبيت هويته التاريخية وأسماء المخدومين المسجلين به حفاظاً على سلامة الأرشيف.'
                    : 'أنت في وضع تعديل كشف محفوظ؛ تم تثبيت المرحلة والفصل والتاريخ ونوع الاجتماع منعاً لدمجه مع فصل آخر.'}
                </span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 sm:gap-4">
             
{/* Stage Select */}
<div className="lg:col-span-3">
  <label className="block text-xs font-bold text-slate-700 mb-1">
    المرحلة
  </label>
  <select
    value={selectedStageId}
    disabled={Boolean(editingSourceRecord)}
    onChange={(e) => setSelectedStageId(e.target.value)}
    className="w-full p-2.5 rounded-xl border border-slate-300 text-xs sm:text-sm bg-white disabled:bg-slate-100 disabled:text-slate-600 focus:ring-2 focus:ring-amber-500 outline-none"
  >
    {!selectedStage && selectedStageId && (
      <option value={selectedStageId}>
        {editingSourceRecord?.stageName || 'مرحلة سابقة (محذوفة)'}
      </option>
    )}
    {stages.map((stage) => (
      <option key={stage.id} value={stage.id}>
        {stage.name}
      </option>
    ))}
  </select>
</div>

{/* Class Select */}
<div className="lg:col-span-4">
  <label className="block text-xs font-bold text-slate-700 mb-1">
    الفصل
  </label>
  <select
    value={selectedClassId}
    disabled={Boolean(editingSourceRecord)}
    onChange={(e) => setSelectedClassId(e.target.value)}
    className="w-full p-2.5 rounded-xl border border-slate-300 text-xs sm:text-sm bg-white disabled:bg-slate-100 disabled:text-slate-600 focus:ring-2 focus:ring-amber-500 outline-none"
  >
    {!selectedClass && selectedClassId && (
      <option value={selectedClassId}>
        {editingSourceRecord?.className || 'فصل سابق (محذوف)'}
      </option>
    )}
    {classes
      .filter(
        (c) =>
          String(c.stageId).trim() === String(selectedStageId).trim()
      )
      .map((cls) => {
        const canManageCls = canUserManage(currentUser, cls.stageId, cls.id);
        return (
          <option key={cls.id} value={cls.id}>
            {cls.name} ({cls.gradeLevel}){currentUser?.role !== 'admin' ? (canManageCls ? ' ✓ (فصلك المسند)' : ' (اطلاع فقط)') : ''}
          </option>
        );
      })}
  </select>
</div>

              {/* Meeting Type Select */}
              <div className="lg:col-span-3">
                <label className="block text-xs font-bold text-slate-700 mb-1">نوع الاجتماع</label>
                <select
                  value={meetingType}
                  disabled={Boolean(editingSourceRecord)}
                  onChange={(e) => setMeetingType(e.target.value as MeetingType)}
                  className="w-full p-2.5 rounded-xl border border-slate-300 text-xs sm:text-sm bg-white disabled:bg-slate-100 disabled:text-slate-600 focus:ring-2 focus:ring-amber-500 outline-none"
                >
                  <option value="sunday_school">مدارس الأحد الأسبوعية</option>
                  <option value="liturgy">القداس الإلهي</option>
                  <option value="bible_study">درس الكتاب المقدس</option>
                  <option value="prayer_meeting">اجتماع الصلاة</option>
                  <option value="tasbeha">التسبحة الكيهكية / الأسبوعية</option>
                  <option value="activity">نشاط / يوم روحي</option>
                </select>
              </div>

              {/* Date */}
              <div className="lg:col-span-2">
                <label className="block text-xs font-bold text-slate-700 mb-1">تاريخ الاجتماع</label>
                <input
                  type="date"
                  value={meetingDate}
                  disabled={Boolean(editingSourceRecord)}
                  onChange={(e) => setMeetingDate(e.target.value)}
                  className="w-full p-2.5 rounded-xl border border-slate-300 text-xs sm:text-sm bg-white disabled:bg-slate-100 disabled:text-slate-600 focus:ring-2 focus:ring-amber-500 outline-none"
                />
              </div>
            </div>

            {/* Optional Lesson Title / Meeting Notes */}
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                موضوع الدرس / ملاحظات الاجتماع (اختياري)
              </label>
              <input
                type="text"
                value={meetingNotes}
                onChange={(e) => setMeetingNotes(e.target.value)}
                placeholder="مثال: درس عن المحبة والتسامح - حفظ مزمور 23"
                className="w-full p-2.5 rounded-xl border border-slate-200 text-xs bg-slate-50 focus:bg-white focus:ring-2 focus:ring-amber-500 outline-none"
              />
            </div>
          </div>

          {/* Read-Only Notice for Unassigned Classes */}
          {!hasPermission && (
            <div className="p-3.5 bg-amber-50 border border-amber-200 text-amber-900 rounded-xl text-xs font-semibold flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>
                {isArchivedMissingStageOrClass
                  ? 'هذا الكشف يتبع مرحلة أو فصلاً سابقاً محذوفاً؛ العرض الحالي للقراءة فقط لحسابات الخدام بينما يظل التعديل متاحاً للمشرف العام.'
                  : 'تنبيه: أنت في وضع القراءة والاطلاع لهذا الفصل. تسجيل وتعديل كشوف الحضور مخصص فقط لخادم الفصل المسند.'}
              </span>
            </div>
          )}

          {/* Real-time Summary Metrics Banner */}
          <div className="bg-gradient-to-r from-slate-900 to-slate-800 rounded-2xl p-5 text-white border border-amber-600/30 shadow-md">
            <div className="flex flex-col lg:flex-row items-center justify-between gap-4">
              <div className="text-right w-full lg:w-auto">
                <span className="text-[11px] text-amber-400 font-bold uppercase tracking-wider block">
                  ملخص الحضور المباشر لهذا الكشف
                </span>
                <div className="flex flex-wrap items-center gap-2.5 mt-1">
                  <span className="text-base sm:text-lg font-bold text-amber-100">
                    {selectedClass?.name || editingSourceRecord?.className || 'الفصل المختار'}
                  </span>
                  <span
                    dir="ltr"
                    className="inline-flex items-center text-xs font-mono font-medium px-2.5 py-0.5 rounded-lg bg-slate-800 text-amber-300 border border-slate-700 whitespace-nowrap shadow-inner"
                  >
                    {meetingDate}
                  </span>
                </div>
              </div>

              {/* Stats badges */}
              <div className="grid grid-cols-4 gap-2 sm:gap-4 w-full lg:w-auto text-center">
                <div className="bg-slate-800/80 rounded-xl p-2.5 border border-slate-700">
                  <div className="text-xs text-slate-400 font-medium">الإجمالي</div>
                  <div className="text-xl font-bold text-white">{liveStats.total}</div>
                </div>

                <div className="bg-emerald-950/60 rounded-xl p-2.5 border border-emerald-500/40">
                  <div className="text-xs text-emerald-300 font-medium">حاضر</div>
                  <div className="text-xl font-bold text-emerald-400">{liveStats.present}</div>
                  {liveStats.late > 0 && (
                    <div className="text-[10px] text-emerald-300/80 font-normal">
                      (منهم {liveStats.late} متأخر)
                    </div>
                  )}
                </div>

                <div className="bg-rose-950/60 rounded-xl p-2.5 border border-rose-500/40">
                  <div className="text-xs text-rose-300 font-medium">غائب</div>
                  <div className="text-xl font-bold text-rose-400">{liveStats.absent}</div>
                  {liveStats.excused > 0 && (
                    <div className="text-[10px] text-rose-300/80 font-normal">
                      (منهم {liveStats.excused} بعذر)
                    </div>
                  )}
                </div>

                <div className="bg-amber-950/60 rounded-xl p-2.5 border border-amber-500/40">
                  <div className="text-xs text-amber-300 font-medium">نسبة الحضور</div>
                  <div className="text-xl font-bold text-amber-300">
                    {liveStats.attendancePercentage}%
                  </div>
                </div>
              </div>

              {/* Save Button */}
              <button
                type="button"
                onClick={handleSaveSheet}
                disabled={isSaving || !hasPermission || isSharedOffline}
                title={
                  isSharedOffline
                    ? 'حفظ الحضور بدون إنترنت غير مسموح في وضع الجهاز المشترك'
                    : !hasPermission
                    ? 'ليس لديك صلاحية تسجيل كشف الحضور لهذا الفصل (مخصص لخادم الفصل فقط)'
                    : undefined
                }
                className="w-full lg:w-auto px-6 py-3 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 disabled:opacity-50 disabled:cursor-not-allowed text-slate-950 font-bold text-sm shadow-lg flex items-center justify-center gap-2 transition-all transform active:scale-95"
              >
                <Save className="w-4 h-4" />
                <span>
                  {isSaving
                    ? 'جاري الحفظ...'
                    : isSharedOffline
                    ? 'الحفظ متاح عند الاتصال فقط (جهاز مشترك)'
                    : !hasPermission
                    ? 'وضع القراءة والاطلاع فقط'
                    : !isOnline
                    ? editingRecordId
                      ? 'حفظ التعديلات محلياً (مزامنة لاحقة)'
                      : 'حفظ الكشف محلياً (مزامنة لاحقة)'
                    : editingRecordId
                    ? 'تحديث وحفظ التعديلات'
                    : 'حفظ كشف الحضور'}
                </span>
              </button>
            </div>

            {/* Attendance Percentage Progress Bar */}
            <div className="mt-4 pt-3 border-t border-slate-700/60">
              <div className="flex items-center justify-between text-xs text-slate-300 mb-1">
                <span className="flex items-center gap-1.5">
                  <span>مستوى المواظبة للفصل في هذا الاجتماع:</span>
                  <span className="font-bold text-amber-300">
                    ({liveStats.commitmentLevel})
                  </span>
                </span>
                <span className="font-bold text-amber-400">{liveStats.attendancePercentage}%</span>
              </div>
              <div className="w-full h-2.5 bg-slate-700 rounded-full overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-amber-500 to-emerald-500 transition-all duration-300"
                  style={{ width: `${liveStats.attendancePercentage}%` }}
                />
              </div>
            </div>
          </div>

          {/* Quick Bulk Actions & Search Toolbar */}
          <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-sm flex flex-col sm:flex-row items-center justify-between gap-3 text-right">
            <div className="flex items-center gap-2 w-full sm:w-auto">
              <span className="text-xs font-bold text-slate-700 whitespace-nowrap">
                إجراءات سريعة:
              </span>
              <button
                type="button"
                onClick={() => handleMarkAll('present')}
                className="px-3 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-bold border border-emerald-200 transition-colors flex items-center gap-1"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                الكل حاضر
              </button>
              <button
                type="button"
                onClick={() => handleMarkAll('absent')}
                className="px-3 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-800 text-xs font-bold border border-rose-200 transition-colors flex items-center gap-1"
              >
                <XCircle className="w-3.5 h-3.5" />
                الكل غائب
              </button>
            </div>

            {/* Search within class */}
            <div className="relative w-full sm:w-64">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="بحث عن مخدوم في هذا الفصل..."
                className="w-full pl-3 pr-8 py-1.5 rounded-lg border border-slate-200 text-xs bg-slate-50 focus:bg-white focus:ring-2 focus:ring-amber-500 outline-none"
              />
              <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-2.5" />
            </div>
          </div>

          {/* Students Roster Grid / Table */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden text-right">
            {editableRoster.length === 0 ? (
              <div className="p-12 text-center text-slate-500 space-y-3">
                <Info className="w-10 h-10 mx-auto text-slate-300" />
                <p className="text-sm font-semibold text-slate-700">
                  لا يوجد مخدومين مسجلين في {selectedClass?.name || editingSourceRecord?.className || 'هذا الفصل'} حالياً
                </p>
                <p className="text-xs text-slate-500">
                  يمكنك الذهاب إلى قسم "سجل المخدومين" لإضافة مخدومين أو نقلهم إلى هذا الفصل.
                </p>
              </div>
            ) : displayedRoster.length === 0 ? (
              <div className="p-8 text-center text-slate-500 text-xs">
                لا توجد نتائج تطابق بحث "{searchQuery}"
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {displayedRoster.map(({ student, isHistoricalEntry, historicalTag }, idx) => {
                  const entry = entriesMap[student.id] || { status: 'absent', notes: '' };
                  const currentStatus = entry.status;

                  return (
                    <div
                      key={student.id}
                      className={`p-4 transition-colors flex flex-col md:flex-row items-start md:items-center justify-between gap-4 ${
                        currentStatus === 'absent'
                          ? 'bg-rose-50/20'
                          : currentStatus === 'late'
                          ? 'bg-sky-50/20'
                          : currentStatus === 'excused'
                          ? 'bg-amber-50/20'
                          : 'hover:bg-slate-50/80'
                      }`}
                    >
                      {/* Student info */}
                      <div className="flex items-center space-x-3 space-x-reverse min-w-[240px]">
                        <span className="w-6 text-xs text-slate-400 font-bold">{idx + 1}</span>
                        <div
                          className={`w-10 h-10 rounded-full flex items-center justify-center font-bold text-sm shrink-0 ${
                            student.gender === 'female'
                              ? 'bg-pink-100 text-pink-700'
                              : 'bg-blue-100 text-blue-700'
                          }`}
                        >
                          {student.fullName.charAt(0)}
                        </div>
                        <div>
                          <div className="font-bold text-sm text-slate-900 flex flex-wrap items-center gap-1.5">
                            <span>{student.fullName}</span>
                            {isHistoricalEntry && historicalTag && (
                              <span className="text-[10px] px-2 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200 font-medium">
                                {historicalTag}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500 flex items-center gap-2 mt-0.5">
                            {student.phone ? (
                              <span>هاتف: {student.phone}</span>
                            ) : (
                              <span>ولي الأمر: {student.parentPhone}</span>
                            )}
                            {student.confessionFather && (
                              <span className="text-slate-400">| {student.confessionFather}</span>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Status Selector Buttons */}
                      <div className="flex items-center gap-1.5 self-stretch sm:self-auto justify-end">
                        <button
                          type="button"
                          onClick={() => handleSetStatus(student.id, 'present')}
                          className={`px-3 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1 ${
                            currentStatus === 'present'
                              ? 'bg-emerald-600 text-white shadow-sm ring-2 ring-emerald-500/40'
                              : 'bg-slate-100 text-slate-600 hover:bg-emerald-50 hover:text-emerald-700'
                          }`}
                        >
                          <CheckCircle className="w-3.5 h-3.5" />
                          حاضر
                        </button>

                        <button
                          type="button"
                          onClick={() => handleSetStatus(student.id, 'absent')}
                          className={`px-3 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1 ${
                            currentStatus === 'absent'
                              ? 'bg-rose-600 text-white shadow-sm ring-2 ring-rose-500/40'
                              : 'bg-slate-100 text-slate-600 hover:bg-rose-50 hover:text-rose-700'
                          }`}
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          غائب
                        </button>

                        <button
                          type="button"
                          onClick={() => handleSetStatus(student.id, 'excused')}
                          className={`px-3 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1 ${
                            currentStatus === 'excused'
                              ? 'bg-amber-500 text-white shadow-sm ring-2 ring-amber-400/40'
                              : 'bg-slate-100 text-slate-600 hover:bg-amber-50 hover:text-amber-700'
                          }`}
                        >
                          <HelpCircle className="w-3.5 h-3.5" />
                          بعذر
                        </button>

                        <button
                          type="button"
                          onClick={() => handleSetStatus(student.id, 'late')}
                          className={`px-3 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1 ${
                            currentStatus === 'late'
                              ? 'bg-sky-600 text-white shadow-sm ring-2 ring-sky-500/40'
                              : 'bg-slate-100 text-slate-600 hover:bg-sky-50 hover:text-sky-700'
                          }`}
                        >
                          <Clock className="w-3.5 h-3.5" />
                          متأخر
                        </button>
                      </div>

                      {/* Note input for this student */}
                      <div className="w-full md:w-56 shrink-0">
                        <input
                          type="text"
                          value={entry.notes || ''}
                          onChange={(e) => handleSetNote(student.id, e.target.value)}
                          placeholder="ملاحظة (سبب الغياب / التميز)..."
                          className="w-full px-3 py-1.5 rounded-lg border border-slate-200 text-xs bg-white focus:ring-1 focus:ring-amber-500 outline-none text-right placeholder:text-slate-400"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      ) : (
        /* Attendance History Archive Tab */
        <div className="space-y-4">
          <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm text-right flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                أرشيف كشوف الحضور والغياب المحفوظة
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                يمكنك مراجعة أي كشف سابق، تعديل الحضور به، أو طباعته
              </p>
            </div>
            <button
              onClick={() => window.print()}
              className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold flex items-center gap-1.5 transition-colors"
            >
              <Printer className="w-4 h-4" />
              طباعة التقرير
            </button>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden text-right">
            {attendanceRecords.length === 0 ? (
              <div className="p-12 text-center text-slate-500 text-sm">
                لم يتم تسجيل أي كشوف حضور حتى الآن.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-right border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold">
                      <th className="p-3.5">التاريخ</th>
                      <th className="p-3.5">المرحلة والفصل</th>
                      <th className="p-3.5">نوع الاجتماع</th>
                      <th className="p-3.5">سجل بواسطة</th>
                      <th className="p-3.5">نسبة الحضور</th>
                      <th className="p-3.5">آخر تعديل</th>
                      <th className="p-3.5 text-center">إجراءات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {attendanceRecords.map((record) => {
                      const stageObj = stages.find((s) => s.id === record.stageId);
                      const classObj = classes.find((c) => c.id === record.classId);
                      const stats = computeAttendanceSheetMetrics(record.entries);

                      return (
                        <tr key={record.id} className="hover:bg-slate-50/80 transition-colors">
                          <td className="p-3.5 font-bold text-slate-900 whitespace-nowrap">
                            {record.date}
                          </td>
                          <td className="p-3.5">
                            <div className="font-semibold text-slate-800 flex items-center gap-1.5">
                              <span>{classObj?.name || record.className || 'فصل غير محدد'}</span>
                              {!classObj && record.className && (
                                <span className="text-[9px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 border border-slate-200">
                                  فصل سابق
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-slate-500">
                              {stageObj?.name || record.stageName || 'مرحلة'}
                            </div>
                          </td>
                          <td className="p-3.5">
                            <span className="inline-block px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 font-semibold border border-amber-200">
                              {getMeetingTypeArabicLabel(record.meetingType)}
                            </span>
                          </td>
                          <td className="p-3.5 text-slate-700 font-medium">
                            {record.recordedByName}
                          </td>
                          <td className="p-3.5">
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-slate-900">
                                {stats.attendancePercentage}%
                              </span>
                              <span className="text-[11px] text-slate-500">
                                ({stats.present} من {stats.total})
                              </span>
                            </div>
                          </td>
                          <td className="p-3.5 text-slate-500 text-[11px]">
                            {record.lastModifiedBy ? (
                              <span>
                                عدّله: {record.lastModifiedBy}
                              </span>
                            ) : (
                              <span>-</span>
                            )}
                          </td>
                          <td className="p-3.5 text-center">
                            <div className="flex items-center justify-center gap-1.5">
                              <button
                                onClick={() => handleLoadRecordForEdit(record)}
                                title="تعديل هذا الكشف"
                                className="p-1.5 rounded-lg bg-amber-50 text-amber-700 hover:bg-amber-100 font-semibold text-xs flex items-center gap-1"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                                <span>تعديل</span>
                              </button>
                              {currentUser?.role === 'admin' && (
                                <button
                                  type="button"
                                  disabled={!isOnline}
                                  onClick={() => {
                                    const className = classObj?.name || record.className || 'فصل غير محدد';
                                    const safety = checkSimpleEntityDeleteSafety({
                                      entityTypeLabel: 'كشف الحضور والغياب',
                                      targetName: `${className} — ${record.date} (${getMeetingTypeArabicLabel(record.meetingType)})`,
                                      warnings: [
                                        `يحتوي هذا الكشف على حضور ${record.entries.length} مخدوم؛ حذفه سيزيل هذا اليوم من نسب المواظبة والإحصائيات.`,
                                      ],
                                    });
                                    setDeleteTarget({ record, safety });
                                  }}
                                  title={!isOnline ? 'حذف الكشف يتطلب اتصالاً بالإنترنت' : 'حذف الكشف'}
                                  className="p-1.5 rounded-lg bg-red-50 text-red-600 hover:bg-red-100 disabled:opacity-40 disabled:cursor-not-allowed"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Confirm Delete Attendance Record Modal */}
      <ConfirmDeleteModal
        isOpen={Boolean(deleteTarget)}
        safety={deleteTarget?.safety || null}
        isOnline={isOnline}
        onClose={() => setDeleteTarget(null)}
        onConfirmDelete={async () => {
          if (!deleteTarget) return;
          await deleteAttendanceRecord(deleteTarget.record.id);
          setAlertMessage({
            type: 'success',
            text: `تم حذف كشف الحضور (${deleteTarget.record.date}) من قاعدة البيانات بنجاح.`,
          });
        }}
      />
    </div>
  );
};
