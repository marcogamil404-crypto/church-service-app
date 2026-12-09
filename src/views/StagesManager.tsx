import React, { useState } from 'react';
import { useChurch } from '../context/ChurchContext.tsx';
import { Stage, ClassRoom } from '../types/church.ts';
import {
  Layers,
  Plus,
  Edit2,
  Trash2,
  Clock,
  Users,
  ShieldCheck,
  CheckCircle,
  X,
  BookOpen,
  Sparkles,
} from 'lucide-react';
import { AutoStageAssignmentModal } from '../components/AutoStageAssignmentModal.tsx';
import { StageClassDeleteModal } from '../components/StageClassDeleteModal.tsx';

export const StagesManager: React.FC = () => {
  const {
    currentUser,
    stages,
    classes,
    students,
    users,
    attendanceRecords,
    visitationNotes,
    isOnline,
    saveStage,
    deleteStageWithResolution,
    saveClass,
    deleteClassWithResolution,
  } = useChurch();

  // Modals
  const [isAutoAssignModalOpen, setIsAutoAssignModalOpen] = useState(false);
  const [isStageModalOpen, setIsStageModalOpen] = useState(false);
  const [editingStage, setEditingStage] = useState<Stage | null>(null);

  const [isClassModalOpen, setIsClassModalOpen] = useState(false);
  const [editingClass, setEditingClass] = useState<ClassRoom | null>(null);
  const [classModalStageId, setClassModalStageId] = useState<string>('');

  const [deleteTarget, setDeleteTarget] = useState<{
    kind: 'stage' | 'class';
    stage?: Stage;
    cls?: ClassRoom;
  } | null>(null);

  // Stage form
  const [stageFormData, setStageFormData] = useState({
    name: '',
    description: '',
    code: '',
    meetingDay: 'الجمعة',
    meetingTime: '10:00 ص',
  });

  // Class form
  const [classFormData, setClassFormData] = useState({
    name: '',
    gradeLevel: '',
    servantIds: [] as string[],
  });

  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const isAdmin = currentUser?.role === 'admin';

  // Open Stage Modal
  const handleOpenStageModal = (stage?: Stage) => {
    if (stage) {
      setEditingStage(stage);
      setStageFormData({
        name: stage.name,
        description: stage.description,
        code: stage.code,
        meetingDay: stage.meetingDay,
        meetingTime: stage.meetingTime,
      });
    } else {
      setEditingStage(null);
      setStageFormData({
        name: '',
        description: '',
        code: `STAGE_${stages.length + 1}`,
        meetingDay: 'الجمعة',
        meetingTime: '10:00 ص',
      });
    }
    setIsStageModalOpen(true);
  };

  const handleSaveStage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stageFormData.name.trim()) return;

    setIsSubmitting(true);
    setFeedback(null);
    try {
      await saveStage({
        ...(editingStage ? { id: editingStage.id } : {}),
        name: stageFormData.name,
        description: stageFormData.description,
        code: stageFormData.code,
        meetingDay: stageFormData.meetingDay,
        meetingTime: stageFormData.meetingTime,
      });
      setIsStageModalOpen(false);
      setFeedback({
        type: 'success',
        text: editingStage
          ? 'تم تحديث بيانات المرحلة وحفظها في Cloud Firestore بنجاح!'
          : 'تمت إضافة المرحلة الجديدة وحفظها في Cloud Firestore بنجاح!',
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: `تعذر حفظ المرحلة: ${err?.message || 'تحقق من صلاحيات الأدمن والاتصال'}`,
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  // Open Class Modal
  const handleOpenClassModal = (stageId: string, cls?: ClassRoom) => {
    setClassModalStageId(stageId);
    if (cls) {
      setEditingClass(cls);
      setClassFormData({
        name: cls.name,
        gradeLevel: cls.gradeLevel,
        servantIds: cls.servantIds || [],
      });
    } else {
      setEditingClass(null);
      setClassFormData({
        name: '',
        gradeLevel: '',
        servantIds: [],
      });
    }
    setIsClassModalOpen(true);
  };

  const handleSaveClass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!classFormData.name.trim() || !classModalStageId) return;

    setIsSubmitting(true);
    setFeedback(null);
    try {
      await saveClass({
        ...(editingClass ? { id: editingClass.id } : {}),
        stageId: classModalStageId,
        name: classFormData.name,
        gradeLevel: classFormData.gradeLevel,
        servantIds: classFormData.servantIds,
      });
      setIsClassModalOpen(false);
      setFeedback({
        type: 'success',
        text: editingClass
          ? 'تم تحديث بيانات الفصل وحفظها في Cloud Firestore بنجاح!'
          : 'تمت إضافة الفصل الجديد وحفظه في Cloud Firestore بنجاح!',
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: `تعذر حفظ الفصل: ${err?.message || 'تحقق من صلاحيات الأدمن والاتصال'}`,
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-6 pb-12 text-right">
      {/* Feedback Alert */}
      {feedback && (
        <div
          className={`p-4 rounded-2xl text-xs font-bold flex items-center justify-between border shadow-sm ${
            feedback.type === 'success'
              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
              : 'bg-red-50 text-red-800 border-red-200'
          }`}
        >
          <div className="flex items-center gap-2">
            <CheckCircle className="w-4 h-4 shrink-0" />
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs opacity-70 hover:opacity-100"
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
              <Layers className="w-6 h-6 text-amber-600" />
              إدارة المراحل الدراسية والفصول
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 mt-1">
              نظام مرن بالكامل لإضافة وتعديل المراحل والفصول دون الحاجة لأي تعديل في الأكواد البرمجية
            </p>
          </div>

          {isAdmin && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => setIsAutoAssignModalOpen(true)}
                disabled={!isOnline}
                title={!isOnline ? 'التوزيع التلقائي يتطلب اتصالاً بالإنترنت' : undefined}
                className="px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-700 hover:from-emerald-700 hover:to-teal-800 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all"
              >
                <Sparkles className="w-4 h-4 text-emerald-200" />
                <span>التوزيع التلقائي للمخدومين</span>
              </button>

              <button
                onClick={() => handleOpenStageModal()}
                disabled={!isOnline}
                title={!isOnline ? 'إضافة المراحل يتطلب اتصالاً بالإنترنت' : undefined}
                className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all"
              >
                <Plus className="w-4 h-4" />
                <span>إضافة مرحلة جديدة</span>
              </button>
            </div>
          )}
        </div>
        {isAdmin && !isOnline && (
          <div className="mt-3 p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-semibold">
            وضع عدم الاتصال: تعديل أو حذف المراحل والفصول والتوزيع التلقائي متاح فقط أثناء الاتصال بالإنترنت.
          </div>
        )}
      </div>

      {/* Stages List */}
      <div className="space-y-6">
        {stages.map((stage) => {
          const stageClasses = classes.filter((c) => c.stageId === stage.id);
          const stageStudents = students.filter((s) => s.stageId === stage.id && s.isActive);

          return (
            <div
              key={stage.id}
              className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden"
            >
              {/* Stage Header */}
              <div className="p-5 bg-gradient-to-r from-slate-900 to-slate-800 text-white flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 border-b border-amber-600/30">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="font-bold text-base sm:text-lg text-amber-200">
                      {stage.name}
                    </h2>
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 font-mono">
                      {stage.code}
                    </span>
                  </div>
                  <p className="text-xs text-slate-300 mt-1">{stage.description}</p>
                </div>

                <div className="flex items-center gap-3">
                  <div className="text-left text-xs text-amber-300 flex items-center gap-1 bg-slate-800 px-3 py-1.5 rounded-lg border border-slate-700">
                    <Clock className="w-3.5 h-3.5" />
                    <span>{stage.meetingDay} ({stage.meetingTime})</span>
                  </div>

                  {isAdmin && (
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => handleOpenStageModal(stage)}
                        disabled={!isOnline}
                        className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed text-slate-300 hover:text-white"
                        title={!isOnline ? 'متاح عند الاتصال بالإنترنت' : 'تعديل المرحلة'}
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={!isOnline}
                        onClick={() => {
                          setFeedback(null);
                          setDeleteTarget({ kind: 'stage', stage });
                        }}
                        className="p-1.5 rounded-lg bg-slate-800 hover:bg-red-900 disabled:opacity-40 disabled:cursor-not-allowed text-slate-300 hover:text-red-300"
                        title={!isOnline ? 'متاح عند الاتصال بالإنترنت' : 'حذف المرحلة'}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Classrooms within this Stage */}
              <div className="p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                    <BookOpen className="w-4 h-4 text-amber-600" />
                    الفصول التابعة ({stageClasses.length})
                  </h3>

                  {isAdmin && (
                    <button
                      onClick={() => handleOpenClassModal(stage.id)}
                      disabled={!isOnline}
                      title={!isOnline ? 'إضافة الفصول يتطلب اتصالاً بالإنترنت' : undefined}
                      className="text-xs font-bold text-amber-700 hover:text-amber-800 disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>إضافة فصل جديد لهذه المرحلة</span>
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {stageClasses.length === 0 ? (
                    <p className="text-xs text-slate-400 col-span-3 py-4 text-center">
                      لم يتم إضافة فصول لهذه المرحلة بعد.
                    </p>
                  ) : (
                    stageClasses.map((cls) => {
                      const classStudentsCount = students.filter(
                        (s) => s.classId === cls.id && s.isActive
                      ).length;
                      const assignedServantNames = (cls.servantIds || [])
                        .map((id) => cls.servantNames?.[id] || users.find((u) => u.id === id)?.name)
                        .filter(Boolean) as string[];

                      return (
                        <div
                          key={cls.id}
                          className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 hover:bg-white hover:border-amber-300 transition-all flex flex-col justify-between"
                        >
                          <div>
                            <div className="flex items-center justify-between">
                              <span className="font-bold text-xs text-slate-900">
                                {cls.name}
                              </span>
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-200 text-slate-700">
                                {cls.gradeLevel}
                              </span>
                            </div>

                            <div className="mt-2 text-[11px] text-slate-500 flex items-center gap-1">
                              <Users className="w-3.5 h-3.5 text-slate-400" />
                              <span>{classStudentsCount} مخدوم مسجل</span>
                            </div>

                            <div className="mt-1.5 text-[10px] text-slate-600">
                              الخدام المخصصون:
                              <span className="font-semibold text-slate-800 mr-1">
                                {assignedServantNames.length > 0
                                  ? assignedServantNames.join('، ')
                                  : 'لم يُعين بعد'}
                              </span>
                            </div>
                          </div>

                          {isAdmin && (
                            <div className="mt-3 pt-2 border-t border-slate-200/80 flex items-center justify-end gap-1.5">
                              <button
                                onClick={() => handleOpenClassModal(stage.id, cls)}
                                disabled={!isOnline}
                                className="p-1 rounded text-slate-500 hover:text-amber-700 disabled:opacity-40 disabled:cursor-not-allowed"
                                title={!isOnline ? 'متاح عند الاتصال بالإنترنت' : 'تعديل الفصل'}
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={!isOnline}
                                onClick={() => {
                                  setFeedback(null);
                                  setDeleteTarget({ kind: 'class', cls });
                                }}
                                className="p-1 rounded text-slate-500 hover:text-red-600 disabled:opacity-40 disabled:cursor-not-allowed"
                                title={!isOnline ? 'متاح عند الاتصال بالإنترنت' : 'حذف الفصل'}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Stage Add/Edit Modal */}
      {isStageModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm" role="dialog" aria-modal="true">
          <div className="relative w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden text-right animate-in fade-in zoom-in-95">
            <div className="bg-slate-900 p-4 text-white flex items-center justify-between border-b border-amber-600/30">
              <h2 className="font-bold text-base text-amber-100">
                {editingStage ? 'تعديل المرحلة' : 'إضافة مرحلة جديدة'}
              </h2>
              <button
                onClick={() => setIsStageModalOpen(false)}
                className="text-slate-400 hover:text-white"
                aria-label="إغلاق"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveStage} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  اسم المرحلة <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={stageFormData.name}
                  onChange={(e) => setStageFormData({ ...stageFormData, name: e.target.value })}
                  placeholder="مثال: مرحلة إعداد خدام"
                  className="w-full p-2.5 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-amber-500 outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  رمز المرحلة (كود تعريفي)
                </label>
                <input
                  type="text"
                  value={stageFormData.code}
                  onChange={(e) => setStageFormData({ ...stageFormData, code: e.target.value })}
                  placeholder="مثال: SERV_PREP"
                  className="w-full p-2.5 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-amber-500 outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">يوم الاجتماع</label>
                  <select
                    value={stageFormData.meetingDay}
                    onChange={(e) =>
                      setStageFormData({ ...stageFormData, meetingDay: e.target.value })
                    }
                    className="w-full p-2.5 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-amber-500 outline-none"
                  >
                    <option value="الجمعة">الجمعة</option>
                    <option value="السبت">السبت</option>
                    <option value="الأحد">الأحد</option>
                    <option value="الخميس">الخميس</option>
                    <option value="الأربعاء">الأربعاء</option>
                    <option value="الثلاثاء">الثلاثاء</option>
                    <option value="الاثنين">الاثنين</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">وقت الاجتماع</label>
                  <input
                    type="text"
                    value={stageFormData.meetingTime}
                    onChange={(e) =>
                      setStageFormData({ ...stageFormData, meetingTime: e.target.value })
                    }
                    placeholder="مثال: 10:30 ص"
                    className="w-full p-2.5 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-amber-500 outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">وصف المرحلة</label>
                <textarea
                  rows={2}
                  value={stageFormData.description}
                  onChange={(e) =>
                    setStageFormData({ ...stageFormData, description: e.target.value })
                  }
                  placeholder="نبذة عن الفئة العمرية وأهداف الخدمة..."
                  className="w-full p-2.5 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-amber-500 outline-none"
                />
              </div>

              <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsStageModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shadow-sm"
                >
                  حفظ المرحلة
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Class Add/Edit Modal */}
      {isClassModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm" role="dialog" aria-modal="true">
          <div className="relative w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden text-right animate-in fade-in zoom-in-95">
            <div className="bg-slate-900 p-4 text-white flex items-center justify-between border-b border-amber-600/30">
              <h2 className="font-bold text-base text-amber-100">
                {editingClass ? 'تعديل الفصل' : 'إضافة فصل جديد'}
              </h2>
              <button
                onClick={() => setIsClassModalOpen(false)}
                className="text-slate-400 hover:text-white"
                aria-label="إغلاق"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveClass} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  اسم الفصل <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={classFormData.name}
                  onChange={(e) => setClassFormData({ ...classFormData, name: e.target.value })}
                  placeholder="مثال: أولى إعدادي بنين - الشهيد مارجرجس"
                  className="w-full p-2.5 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-amber-500 outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  الصف الدراسي
                </label>
                <input
                  type="text"
                  value={classFormData.gradeLevel}
                  onChange={(e) =>
                    setClassFormData({ ...classFormData, gradeLevel: e.target.value })
                  }
                  placeholder="مثال: الأول الإعدادي"
                  className="w-full p-2.5 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-amber-500 outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  تحديد الخدام المسؤولين عن هذا الفصل:
                </label>
                <div className="max-h-40 overflow-y-auto space-y-1.5 p-2 rounded-xl border border-slate-200 bg-slate-50">
                  {users
                    .filter((u) => u.isActive)
                    .map((servant) => {
                      const isChecked = classFormData.servantIds.includes(servant.id);
                      return (
                        <label
                          key={servant.id}
                          className="flex items-center space-x-2 space-x-reverse text-xs text-slate-800 cursor-pointer p-1 rounded hover:bg-slate-200"
                        >
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setClassFormData({
                                  ...classFormData,
                                  servantIds: [...classFormData.servantIds, servant.id],
                                });
                              } else {
                                setClassFormData({
                                  ...classFormData,
                                  servantIds: classFormData.servantIds.filter(
                                    (id) => id !== servant.id
                                  ),
                                });
                              }
                            }}
                            className="rounded text-amber-600 focus:ring-amber-500"
                          />
                          <span>
                            {servant.name} ({servant.role === 'admin' ? 'مشرف' : 'خادم'})
                          </span>
                        </label>
                      );
                    })}
                </div>
              </div>

              <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsClassModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shadow-sm"
                >
                  حفظ الفصل
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Auto Stage & Class Assignment Modal */}
      <AutoStageAssignmentModal
        isOpen={isAutoAssignModalOpen}
        onClose={() => setIsAutoAssignModalOpen(false)}
      />

      {/* Safe Stage / Class Deletion Wizard Modal */}
      <StageClassDeleteModal
        isOpen={Boolean(deleteTarget)}
        mode={deleteTarget?.kind || 'class'}
        targetStage={deleteTarget?.stage}
        targetClass={deleteTarget?.cls}
        stages={stages}
        classes={classes}
        students={students}
        users={users}
        attendanceRecords={attendanceRecords}
        visitationNotes={visitationNotes}
        isOnline={isOnline}
        onClose={() => setDeleteTarget(null)}
        onDeactivateStage={
          deleteTarget?.kind === 'stage' && deleteTarget.stage
            ? async () => {
                const target = deleteTarget.stage!;
                await saveStage({ ...target, isActive: false });
                setFeedback({
                  type: 'success',
                  text: `تم تعطيل مرحلة «${target.name}» بنجاح مع الحفاظ على فصولها ومخدوميها.`,
                });
              }
            : undefined
        }
        onConfirmDeleteStage={async (plan) => {
          if (!deleteTarget?.stage) return;
          const stageName = deleteTarget.stage.name;
          const res = await deleteStageWithResolution(plan);
          setFeedback({
            type: 'success',
            text: `تم حذف مرحلة «${stageName}» نهائيًا بعد معالجة الارتباطات بنجاح (نُقل/حُفظ ${res.updatedStudents.length} سجل مخدوم، ${res.updatedAttendanceRecords.length} كشف حضور، و${res.updatedVisitationNotes.length} سجل افتقاد).`,
          });
        }}
        onConfirmDeleteClass={async (plan) => {
          if (!deleteTarget?.cls) return;
          const className = deleteTarget.cls.name;
          const res = await deleteClassWithResolution(plan);
          setFeedback({
            type: 'success',
            text: `تم حذف فصل «${className}» نهائيًا بنجاح مع نقل المخدومين وحفظ جميع السجلات التاريخية (${res.updatedStudents.length} سجل مخدوم، ${res.updatedAttendanceRecords.length} كشف حضور).`,
          });
        }}
      />
    </div>
  );
};
