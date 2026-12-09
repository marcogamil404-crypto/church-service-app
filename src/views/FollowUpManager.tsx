import React, { useState } from 'react';
import { useChurch } from '../context/ChurchContext.tsx';
import { Student, VisitationFollowUp } from '../types/church.ts';
import {
  findStudentsNeedingVisitation,
  filterPermittedVisitationNotes,
  getServiceGroupForStage,
  getServantServiceGroups,
  SERVICE_GROUP_NAMES,
} from '../utils/churchLogic.ts';
import {
  HeartHandshake,
  Phone,
  MessageCircle,
  Calendar,
  CheckCircle2,
  Clock,
  Plus,
  AlertCircle,
  X,
  UserCheck,
  History,
  Trash2,
  ShieldCheck,
} from 'lucide-react';
import { ConfirmDeleteModal } from '../components/ConfirmDeleteModal.tsx';
import { checkSimpleEntityDeleteSafety, DeleteCheckResult } from '../utils/deleteSafetyLogic.ts';

export const FollowUpManager: React.FC = () => {
  const {
    currentUser,
    students,
    stages,
    classes,
    attendanceRecords,
    visitationNotes,
    isOnline,
    addVisitationNote,
    deleteVisitationNote,
  } = useChurch();

  // Permitted service groups for current servant
  const servantGroups = getServantServiceGroups(currentUser, classes);

  // Filter students by permitted service groups so servants only see absentees in their groups
  const permittedStudents =
    currentUser?.role === 'admin'
      ? students
      : students.filter((s) => servantGroups.includes(getServiceGroupForStage(s.stageId)));

  // Find students who have been absent 2+ weeks within authorized service groups
  const absenteesList = findStudentsNeedingVisitation(permittedStudents, attendanceRecords, 2);

  // Filter pastoral notes strictly according to service group policy
  const permittedNotes = filterPermittedVisitationNotes(
    visitationNotes,
    currentUser,
    students,
    classes
  );

  // Modal state
  const [isNoteModalOpen, setIsNoteModalOpen] = useState(false);
  const [selectedStudentForNote, setSelectedStudentForNote] = useState<Student | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{
    noteId: string;
    safety: DeleteCheckResult;
  } | null>(null);

  const [noteForm, setNoteForm] = useState({
    type: 'call' as 'call' | 'visit' | 'whatsapp',
    status: 'completed' as 'pending' | 'completed' | 'unreachable',
    notes: '',
    nextFollowUpDate: '',
  });

  const handleOpenNoteModal = (student: Student) => {
    setSelectedStudentForNote(student);
    setNoteForm({
      type: 'call',
      status: 'completed',
      notes: '',
      nextFollowUpDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
        .toISOString()
        .split('T')[0],
    });
    setIsNoteModalOpen(true);
  };

  const handleSaveNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStudentForNote || !noteForm.notes.trim()) return;

    setIsSubmitting(true);
    try {
      const studentStageId = selectedStudentForNote.stageId;
      const serviceGroup = getServiceGroupForStage(studentStageId);

      await addVisitationNote({
        studentId: selectedStudentForNote.id,
        stageId: studentStageId,
        serviceGroup,
        servantId: currentUser?.id || 'unknown',
        servantName: currentUser?.name || 'الخادم',
        date: new Date().toISOString().split('T')[0],
        type: noteForm.type,
        status: noteForm.status,
        notes: noteForm.notes,
        nextFollowUpDate: noteForm.nextFollowUpDate || undefined,
      });

      setSuccessMsg('تم حفظ وتدوين ملاحظة الافتقاد في Cloud Firestore بنجاح!');
      setIsNoteModalOpen(false);
    } catch (err: any) {
      setErrorMsg(`تعذر حفظ الافتقاد: ${err?.message || 'خطأ في الصلاحيات أو الاتصال'}`);
    } finally {
      setIsSubmitting(false);
    }
  };

  // WhatsApp generator helper
  const getWhatsAppLink = (student: Student) => {
    const rawPhone = student.parentPhone || student.phone || '';
    const cleanNumber = rawPhone.replace(/\D/g, '');
    const fullNumber = cleanNumber.startsWith('0') ? '2' + cleanNumber : cleanNumber;
    const message = encodeURIComponent(
      `سلام ونعمة من كنيسة العذراء والملاك كفر أسعد. بنطمن على المخدوم الحبيب (${student.fullName}) ونشتاق لرؤيته في مدارس الأحد والقداس الإلهي الجمعة القادمة بنعمة المسيح.`
    );
    return `https://wa.me/${fullNumber}?text=${message}`;
  };

  return (
    <div className="space-y-6 pb-12 text-right">
      {/* Error Notification Banner */}
      {errorMsg && (
        <div role="alert" className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-900 text-xs font-bold flex items-center justify-between shadow-sm">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{errorMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="text-rose-700 hover:text-rose-900 text-xs"
          >
            إغلاق
          </button>
        </div>
      )}

      {/* Success Notification Banner */}
      {successMsg && (
        <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center justify-between shadow-sm animate-in fade-in">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{successMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setSuccessMsg(null)}
            className="text-emerald-700 hover:text-emerald-900 text-xs"
          >
            إغلاق
          </button>
        </div>
      )}

      {/* Top Banner */}
      <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 flex items-center gap-2">
              <HeartHandshake className="w-6 h-6 text-rose-600" />
              سجل الافتقاد الرعوي ومتابعة الغائبين
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 mt-1">
              رصد ذكي وتلقائي للأطفال والشباب المتغيبين أسبوعين أو أكثر لتسهيل الافتقاد والتواصل
            </p>
          </div>

          <div className="bg-rose-50 border border-rose-200 px-4 py-2 rounded-xl text-xs font-bold text-rose-800 flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-rose-600 animate-ping" />
            <span>{absenteesList.length} مخدوم يحتاجون افتقاد حالياً</span>
          </div>
        </div>
      </div>

      {/* Absentees List */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="p-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
          <h2 className="font-bold text-sm text-slate-800">
            قائمة المخدومين الأكثر غياباً (تغيبوا أسبوعين أو أكثر على التوالي)
          </h2>
          <span className="text-xs text-slate-500">مرتبة بحسب عدد أسابيع الغياب</span>
        </div>

        {absenteesList.length === 0 ? (
          <div className="p-12 text-center text-slate-500 space-y-2">
            <CheckCircle2 className="w-12 h-12 mx-auto text-emerald-500" />
            <p className="text-sm font-bold text-slate-800">
              نشكر الله! لا يوجد أي مخدوم متغيب لأسبوعين متتاليين حالياً.
            </p>
            <p className="text-xs text-slate-400">جميع الفصول تشهد نسبة حضور طيبة ومواظبة منتظمة.</p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {absenteesList.map(({ student, consecutiveAbsences }) => {
              const stageObj = stages.find((s) => s.id === student.stageId);
              const classObj = classes.find((c) => c.id === student.classId);

              // Find past follow ups for this student
              const studentNotes = visitationNotes.filter((n) => n.studentId === student.id);

              return (
                <div
                  key={student.id}
                  className="p-5 hover:bg-rose-50/20 transition-colors flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4"
                >
                  <div className="flex items-start space-x-3 space-x-reverse min-w-[280px]">
                    <div className="w-12 h-12 rounded-2xl bg-rose-100 text-rose-700 flex flex-col items-center justify-center font-bold shrink-0">
                      <span className="text-base leading-none">{consecutiveAbsences}</span>
                      <span className="text-[9px]">أسابيع</span>
                    </div>

                    <div>
                      <div className="font-bold text-sm text-slate-900">{student.fullName}</div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        {classObj?.name || 'فصل غير محدد'} • {stageObj?.name || 'مرحلة غير محددة'}
                      </div>
                      <div className="text-[11px] text-slate-600 mt-1">
                        ولي الأمر: {student.parentName} (
                        <span className="font-mono font-medium">{student.parentPhone}</span>)
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5">
                        العنوان: {student.address}
                      </div>
                    </div>
                  </div>

                  {/* Previous Notes Preview */}
                  <div className="flex-1 w-full lg:w-auto bg-slate-50 p-2.5 rounded-xl border border-slate-200/80 text-xs text-slate-700">
                    <span className="text-[10px] font-bold text-slate-400 block mb-1">
                      آخر متابعة سُجلت:
                    </span>
                    {studentNotes.length > 0 ? (
                      <div>
                        <div className="flex items-center gap-1.5 font-semibold text-slate-800">
                          <span>
                            {studentNotes[0].type === 'call'
                              ? '📞 اتصال هاتفي'
                              : studentNotes[0].type === 'whatsapp'
                              ? '💬 رسالة واتساب'
                              : '🏠 زيارة منزلية'}
                          </span>
                          <span className="text-[10px] text-slate-400">
                            ({studentNotes[0].date})
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-600 mt-0.5 line-clamp-1">
                          {studentNotes[0].notes}
                        </p>
                      </div>
                    ) : (
                      <span className="text-[11px] text-slate-400 italic">
                        لم يتم تسجيل أي محاولات افتقاد سابقة لهذا المخدوم بعد.
                      </span>
                    )}
                  </div>

                  {/* Action buttons */}
                  <div className="flex items-center gap-2 self-stretch lg:self-auto justify-end">
                    {/* WhatsApp button */}
                    <a
                      href={getWhatsAppLink(student)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all"
                    >
                      <MessageCircle className="w-4 h-4" />
                      <span>واتساب</span>
                    </a>

                    {/* Call button */}
                    <a
                      href={`tel:${student.parentPhone}`}
                      className="px-3 py-2 rounded-xl bg-sky-500 hover:bg-sky-600 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all"
                    >
                      <Phone className="w-4 h-4" />
                      <span>اتصال</span>
                    </a>

                    {/* Record Follow Up Note */}
                    <button
                      type="button"
                      onClick={() => handleOpenNoteModal(student)}
                      className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all"
                    >
                      <Plus className="w-4 h-4" />
                      <span>تدوين متابعة</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Complete Visitation History Log */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <h2 className="font-bold text-base text-slate-900 flex items-center gap-2">
            <History className="w-5 h-5 text-amber-600" />
            سجل ومحاضر الافتقادات الرعوية المصرح بها ({permittedNotes.length})
          </h2>
          <span className="text-[11px] text-slate-500 bg-slate-100 px-2.5 py-1 rounded-full w-fit">
            نطاق الخصوصية: {currentUser?.role === 'admin' ? 'كامل الكنيسة (مشرف عام)' : servantGroups.map((g) => SERVICE_GROUP_NAMES[g]).join(' + ')}
          </span>
        </div>

        {permittedNotes.length === 0 ? (
          <p className="text-xs text-slate-400 py-4 text-center">لا توجد سجلات افتقاد مصرح بها ضمن مجموعتك الخدمية.</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {permittedNotes.map((note) => {
              const student = students.find((s) => s.id === note.studentId);
              const group = note.serviceGroup || (student ? getServiceGroupForStage(student.stageId) : 'general');
              const groupLabel = SERVICE_GROUP_NAMES[group] || 'خدمة عامة';
              const isUnverifiedLegacy = !note.serviceGroup && !student;

              return (
                <div
                  key={note.id}
                  className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 text-xs space-y-2 relative overflow-hidden"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-slate-900 text-sm">
                        {student?.fullName || 'مخدوم (سجل)'}
                      </span>
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-amber-100/70 text-amber-900 border border-amber-200/50">
                        {groupLabel}
                      </span>
                      {note.stageName && note.stageId && !stages.some((s) => s.id === note.stageId) && (
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 border border-slate-200">
                          {note.stageName} (مرحلة سابقة)
                        </span>
                      )}
                      {note.className && note.classId && !classes.some((c) => c.id === note.classId) && (
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 border border-slate-200">
                          {note.className} (فصل سابق)
                        </span>
                      )}
                      {isUnverifiedLegacy && (
                        <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 border border-rose-200" title="سجل قديم غير مرتبط بمخدوم حالي، محجوب عن الخدام ومعروض للمشرف فقط">
                          تدقيق مشرف
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] text-slate-400">{note.date}</span>
                      {currentUser?.role === 'admin' && (
                        <button
                          type="button"
                          disabled={!isOnline}
                          onClick={() => {
                            setErrorMsg(null);
                            const safety = checkSimpleEntityDeleteSafety({
                              entityTypeLabel: 'ملاحظة الافتقاد',
                              targetName: `${student?.fullName || 'مخدوم'} — ${note.date}`,
                            });
                            setDeleteTarget({ noteId: note.id, safety });
                          }}
                          className="text-slate-400 hover:text-red-600 disabled:opacity-40 disabled:cursor-not-allowed p-0.5 rounded transition-colors"
                          title={!isOnline ? 'حذف الملاحظة يتطلب اتصالاً بالإنترنت' : 'حذف الملاحظة (خاص بالمشرف)'}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 text-slate-600">
                    <span className="font-semibold text-amber-800">
                      {note.type === 'call'
                        ? '📞 مكالمة هاتفية'
                        : note.type === 'whatsapp'
                        ? '💬 محادثة واتساب'
                        : '🏠 زيارة منزلية'}
                    </span>
                    <span>• الخادم: {note.servantName}</span>
                  </div>

                  <p className="text-slate-700 bg-white p-2.5 rounded-lg border border-slate-200/80 leading-relaxed">
                    {note.notes}
                  </p>

                  {note.nextFollowUpDate && (
                    <div className="text-[10px] text-amber-700 font-semibold flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      <span>موعد المتابعة القادمة: {note.nextFollowUpDate}</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Add Visitation Note Modal */}
      {isNoteModalOpen && selectedStudentForNote && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm" role="dialog" aria-modal="true">
          <div className="relative w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden text-right animate-in fade-in zoom-in-95">
            <div className="bg-slate-900 p-4 text-white flex items-center justify-between border-b border-amber-600/30">
              <h2 className="font-bold text-base text-amber-100">
                تدوين افتقاد: {selectedStudentForNote.fullName}
              </h2>
              <button
                onClick={() => setIsNoteModalOpen(false)}
                className="text-slate-400 hover:text-white"
                aria-label="إغلاق"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveNote} className="p-6 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    طريقة الافتقاد
                  </label>
                  <select
                    value={noteForm.type}
                    onChange={(e) =>
                      setNoteForm({
                        ...noteForm,
                        type: e.target.value as 'call' | 'visit' | 'whatsapp',
                      })
                    }
                    className="w-full p-2.5 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-amber-500 outline-none"
                  >
                    <option value="call">اتصال هاتفي</option>
                    <option value="visit">زيارة منزلية</option>
                    <option value="whatsapp">محادثة واتساب</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    حالة التواصل
                  </label>
                  <select
                    value={noteForm.status}
                    onChange={(e) =>
                      setNoteForm({
                        ...noteForm,
                        status: e.target.value as 'pending' | 'completed' | 'unreachable',
                      })
                    }
                    className="w-full p-2.5 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-amber-500 outline-none"
                  >
                    <option value="completed">تم التواصل بنجاح</option>
                    <option value="unreachable">لم يتم الرد / مغلق</option>
                    <option value="pending">في انتظار المتابعة</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  تقرير الزيارة / المكالمة والنتيجة <span className="text-red-500">*</span>
                </label>
                <textarea
                  rows={3}
                  required
                  value={noteForm.notes}
                  onChange={(e) => setNoteForm({ ...noteForm, notes: e.target.value })}
                  placeholder="ما تم مناقشته مع الأسرة أو المخدوم، سبب الغياب، والترتيب لحضوره..."
                  className="w-full p-2.5 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-amber-500 outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  تاريخ المتابعة القادمة (اختياري)
                </label>
                <input
                  type="date"
                  value={noteForm.nextFollowUpDate}
                  onChange={(e) =>
                    setNoteForm({ ...noteForm, nextFollowUpDate: e.target.value })
                  }
                  className="w-full p-2.5 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-amber-500 outline-none"
                />
              </div>

              <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsNoteModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shadow-sm"
                >
                  حفظ في سجل الافتقاد
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Confirm Delete Visitation Note Modal */}
      <ConfirmDeleteModal
        isOpen={Boolean(deleteTarget)}
        safety={deleteTarget?.safety || null}
        isOnline={isOnline}
        onClose={() => setDeleteTarget(null)}
        onConfirmDelete={async () => {
          if (!deleteTarget) return;
          await deleteVisitationNote(deleteTarget.noteId);
          setSuccessMsg('تم حذف ملاحظة الافتقاد من Cloud Firestore بنجاح.');
          setTimeout(() => setSuccessMsg(null), 4000);
        }}
      />
    </div>
  );
};
