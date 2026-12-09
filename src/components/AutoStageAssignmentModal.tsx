import React, { useState, useMemo, useEffect } from 'react';
import { useChurch } from '../context/ChurchContext.tsx';
import {
  X,
  Sparkles,
  Users,
  CheckCircle2,
  ArrowRightLeft,
  UserPlus,
  AlertTriangle,
  HelpCircle,
  Search,
  CheckSquare,
  Square,
  Loader2,
  ShieldAlert,
  ArrowRight,
  Filter,
  Layers,
  GraduationCap,
  Calendar,
  AlertCircle,
} from 'lucide-react';
import {
  buildAssignmentPreviews,
  PersonAssignmentPreview,
  AssignmentSummaryStats,
} from '../utils/stageClassMatching.ts';
import {
  executeStageClassAssignments,
  AssignmentExecutionItem,
  AssignmentExecutionResult,
} from '../services/stageAssignmentService.ts';

interface AutoStageAssignmentModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type FilterTab = 'all' | 'ready' | 'new' | 'change' | 'already' | 'review';

export const AutoStageAssignmentModal: React.FC<AutoStageAssignmentModalProps> = ({
  isOpen,
  onClose,
}) => {
  const {
    currentUser,
    people,
    students,
    stages,
    classes,
    families,
    refreshUpdatedStudents,
    isOnline,
  } = useChurch();

  const isAdmin = currentUser?.role === 'admin';

  // Search and filters
  const [searchTerm, setSearchTerm] = useState('');
  const [activeTab, setActiveTab] = useState<FilterTab>('ready');

  // Selected people for assignment
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // Execution states
  const [showConfirmDialog, setShowConfirmDialog] = useState(false);
  const [isExecuting, setIsExecuting] = useState(false);
  const [progress, setProgress] = useState<{ current: number; total: number }>({ current: 0, total: 0 });
  const [executionResult, setExecutionResult] = useState<AssignmentExecutionResult | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Compute previews and stats dynamically
  const { previews, stats } = useMemo(() => {
    return buildAssignmentPreviews(people, students, stages, classes, families);
  }, [people, students, stages, classes, families]);

  // When modal opens or previews change, pre-select all actionable people by default
  useEffect(() => {
    if (isOpen) {
      const actionableIds = new Set(
        previews.filter((p) => p.canAutoAssign).map((p) => p.person.id)
      );
      setSelectedIds(actionableIds);
      setExecutionResult(null);
      setErrorMessage(null);
      setShowConfirmDialog(false);
    }
  }, [isOpen, previews]);

  // Filtered list
  const filteredPreviews = useMemo(() => {
    let list = previews;

    // Filter by tab
    if (activeTab === 'ready') {
      list = list.filter((p) => p.status === 'ready_new' || p.status === 'ready_change');
    } else if (activeTab === 'new') {
      list = list.filter((p) => p.status === 'ready_new');
    } else if (activeTab === 'change') {
      list = list.filter((p) => p.status === 'ready_change');
    } else if (activeTab === 'already') {
      list = list.filter((p) => p.status === 'already_assigned');
    } else if (activeTab === 'review') {
      list = list.filter((p) => p.requiresReview);
    }

    // Filter by search term
    if (searchTerm.trim()) {
      const q = searchTerm.trim().toLowerCase();
      list = list.filter(
        (p) =>
          p.person.fullName.toLowerCase().includes(q) ||
          (p.person.nationalId && p.person.nationalId.includes(q)) ||
          (p.person.phone && p.person.phone.includes(q)) ||
          (p.currentStageText && p.currentStageText.toLowerCase().includes(q))
      );
    }

    return list;
  }, [previews, activeTab, searchTerm]);

  // Handle selection toggles
  const handleToggleSelect = (personId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(personId)) {
        next.delete(personId);
      } else {
        next.add(personId);
      }
      return next;
    });
  };

  const handleSelectAllActionable = () => {
    const visibleActionable = filteredPreviews.filter((p) => p.canAutoAssign).map((p) => p.person.id);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      visibleActionable.forEach((id) => next.add(id));
      return next;
    });
  };

  const handleDeselectAllVisible = () => {
    const visibleIds = new Set(filteredPreviews.map((p) => p.person.id));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      visibleIds.forEach((id) => next.delete(id));
      return next;
    });
  };

  // Execute assignment
  const handleExecuteAssignments = async () => {
    if (!isAdmin) {
      setErrorMessage('غير مصرح لغير المشرف العام بتنفيذ التوزيع التلقائي للمخدومين.');
      return;
    }

    const itemsToAssign: AssignmentExecutionItem[] = previews
      .filter((p) => selectedIds.has(p.person.id) && p.canAutoAssign && p.proposedStage && p.proposedClass)
      .map((p) => ({
        personId: p.person.id,
        targetStageId: p.proposedStage!.id,
        targetClassId: p.proposedClass!.id,
      }));

    if (itemsToAssign.length === 0) {
      setErrorMessage('لم يتم تحديد أي مخدومين صالحين للتوزيع.');
      setShowConfirmDialog(false);
      return;
    }

    setIsExecuting(true);
    setErrorMessage(null);
    setProgress({ current: 0, total: itemsToAssign.length });

    try {
      const result = await executeStageClassAssignments(
        itemsToAssign,
        people,
        students,
        stages,
        classes,
        families,
        currentUser,
        {},
        (current, total) => {
          setProgress({ current, total });
        }
      );

      setExecutionResult(result);
      setShowConfirmDialog(false);

      if (result.success && result.updatedStudents.length > 0) {
        refreshUpdatedStudents(result.updatedStudents);
      }
    } catch (err: any) {
      console.error('Error executing auto assignments:', err);
      setErrorMessage(err?.message || 'حدث خطأ أثناء تنفيذ عملية التوزيع التلقائي.');
      setShowConfirmDialog(false);
    } finally {
      setIsExecuting(false);
    }
  };

  if (!isOpen) return null;

  const totalSelectedActionable = previews.filter(
    (p) => selectedIds.has(p.person.id) && p.canAutoAssign
  ).length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-slate-950/70 backdrop-blur-sm overflow-y-auto"
      dir="rtl"
    >
      <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-6xl max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200">
        {/* Modal Header */}
        <div className="p-5 sm:p-6 bg-gradient-to-r from-slate-900 via-slate-800 to-amber-950 text-white flex items-center justify-between border-b border-amber-600/30">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-amber-500/20 border border-amber-400/40 flex items-center justify-center text-amber-300 shadow-inner">
              <Sparkles className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg sm:text-xl font-bold text-amber-200">
                  التوزيع التلقائي للمخدومين على المراحل والفصول
                </h2>
                <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-amber-400/20 text-amber-300 border border-amber-400/30">
                  خاص بالمشرفين
                </span>
              </div>
              <p className="text-xs text-slate-300 mt-0.5">
                فحص ومطابقة مراحل المخدومين الدراسية وتوزيعهم تلقائياً على فصول كنيسة العذراء والملاك بكفر أسعد
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            disabled={isExecuting}
            className="p-2 text-slate-300 hover:text-white rounded-xl hover:bg-white/10 transition-colors disabled:opacity-50"
            title="إغلاق النافذة"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-6">
          {/* Permission warning if non-admin */}
          {!isAdmin && (
            <div className="p-4 rounded-2xl bg-red-50 border border-red-200 text-red-800 flex items-center gap-3">
              <ShieldAlert className="w-6 h-6 text-red-600 shrink-0" />
              <div className="text-sm">
                <p className="font-bold">تنبيه صلاحيات:</p>
                <p className="text-xs mt-0.5">
                  هذه الخاصية تتطلب صلاحيات المشرف العام (Admin). يمكنك معاينة نتائج الفحص فقط دون صلاحية تنفيذ التوزيع في قاعدة البيانات.
                </p>
              </div>
            </div>
          )}

          {/* Feedback & Error messages */}
          {errorMessage && (
            <div className="p-4 rounded-2xl bg-red-50 border border-red-200 text-red-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <AlertTriangle className="w-5 h-5 text-red-600 shrink-0" />
                <span>{errorMessage}</span>
              </div>
              <button
                onClick={() => setErrorMessage(null)}
                className="text-xs underline hover:text-red-950"
              >
                تجاهل
              </button>
            </div>
          )}

          {/* Execution Result Banner */}
          {executionResult && (
            <div className="p-5 rounded-2xl bg-emerald-50 border border-emerald-300 text-emerald-950 shadow-sm space-y-2">
              <div className="flex items-center gap-2 text-base font-bold text-emerald-800">
                <CheckCircle2 className="w-6 h-6 text-emerald-600" />
                <span>اكتملت عملية التوزيع التلقائي بنجاح!</span>
              </div>
              <p className="text-xs text-emerald-900 leading-relaxed">
                {executionResult.message}
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 text-xs font-semibold">
                <div className="p-2.5 rounded-xl bg-white border border-emerald-200 text-center">
                  <span className="text-slate-500 block text-[10px]">توزيعات جديدة:</span>
                  <span className="text-emerald-700 text-base font-black">
                    {executionResult.createdCount}
                  </span>
                </div>
                <div className="p-2.5 rounded-xl bg-white border border-emerald-200 text-center">
                  <span className="text-slate-500 block text-[10px]">تعديلات توزيع:</span>
                  <span className="text-amber-700 text-base font-black">
                    {executionResult.modifiedCount}
                  </span>
                </div>
                <div className="p-2.5 rounded-xl bg-white border border-emerald-200 text-center">
                  <span className="text-slate-500 block text-[10px]">بدون تغيير (مطابق):</span>
                  <span className="text-slate-700 text-base font-black">
                    {executionResult.unchangedCount}
                  </span>
                </div>
                <div className="p-2.5 rounded-xl bg-white border border-emerald-200 text-center">
                  <span className="text-slate-500 block text-[10px]">فشل:</span>
                  <span className="text-red-700 text-base font-black">
                    {executionResult.failedCount}
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* 7 Summary Statistics Cards */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-amber-600" />
                <span>إحصائيات الفحص والمطابقة الشاملة (7 مؤشرات)</span>
              </h3>
              <span className="text-[11px] text-slate-500">
                إجمالي الأفراد في النظام: {people.length}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
              {/* 1. Total Examined */}
              <div className="bg-slate-50 border border-slate-200 p-3 rounded-2xl flex flex-col justify-between">
                <div className="flex items-center justify-between text-slate-500 mb-1">
                  <span className="text-[11px] font-bold">المفحوصين</span>
                  <Users className="w-4 h-4 text-slate-600" />
                </div>
                <div>
                  <div className="text-xl font-black text-slate-800">
                    {stats.totalExamined}
                  </div>
                  <span className="text-[10px] text-slate-500 block">إجمالي أفراد الكنيسة</span>
                </div>
              </div>

              {/* 2. Ready for Assignment */}
              <div className="bg-emerald-50 border border-emerald-200 p-3 rounded-2xl flex flex-col justify-between">
                <div className="flex items-center justify-between text-emerald-700 mb-1">
                  <span className="text-[11px] font-bold">جاهزون للتوزيع</span>
                  <Sparkles className="w-4 h-4 text-emerald-600" />
                </div>
                <div>
                  <div className="text-xl font-black text-emerald-800">
                    {stats.readyForAssignment}
                  </div>
                  <span className="text-[10px] text-emerald-700 block">
                    {stats.newAssignments} جديد + {stats.assignmentsWillChange} تعديل
                  </span>
                </div>
              </div>

              {/* 3. Already Correctly Assigned */}
              <div className="bg-blue-50 border border-blue-200 p-3 rounded-2xl flex flex-col justify-between">
                <div className="flex items-center justify-between text-blue-700 mb-1">
                  <span className="text-[11px] font-bold">موزعون بالفعل</span>
                  <CheckCircle2 className="w-4 h-4 text-blue-600" />
                </div>
                <div>
                  <div className="text-xl font-black text-blue-800">
                    {stats.alreadyCorrectlyAssigned}
                  </div>
                  <span className="text-[10px] text-blue-700 block">توزيعهم الحالي مطابق</span>
                </div>
              </div>

              {/* 4. Assignments Will Change */}
              <div className="bg-amber-50 border border-amber-200 p-3 rounded-2xl flex flex-col justify-between">
                <div className="flex items-center justify-between text-amber-700 mb-1">
                  <span className="text-[11px] font-bold">تعديل التوزيع</span>
                  <ArrowRightLeft className="w-4 h-4 text-amber-600" />
                </div>
                <div>
                  <div className="text-xl font-black text-amber-800">
                    {stats.assignmentsWillChange}
                  </div>
                  <span className="text-[10px] text-amber-700 block">نقل لمرحلة/فصل آخر</span>
                </div>
              </div>

              {/* 5. New Assignments */}
              <div className="bg-teal-50 border border-teal-200 p-3 rounded-2xl flex flex-col justify-between">
                <div className="flex items-center justify-between text-teal-700 mb-1">
                  <span className="text-[11px] font-bold">توزيع جديد</span>
                  <UserPlus className="w-4 h-4 text-teal-600" />
                </div>
                <div>
                  <div className="text-xl font-black text-teal-800">
                    {stats.newAssignments}
                  </div>
                  <span className="text-[10px] text-teal-700 block">غير مسجلين سابقاً</span>
                </div>
              </div>

              {/* 6. Missing Stage */}
              <div className="bg-rose-50 border border-rose-200 p-3 rounded-2xl flex flex-col justify-between">
                <div className="flex items-center justify-between text-rose-700 mb-1">
                  <span className="text-[11px] font-bold">بدون مرحلة</span>
                  <AlertCircle className="w-4 h-4 text-rose-600" />
                </div>
                <div>
                  <div className="text-xl font-black text-rose-800">
                    {stats.missingEducationalStages}
                  </div>
                  <span className="text-[10px] text-rose-700 block">حقل المرحلة فارغ</span>
                </div>
              </div>

              {/* 7. Requiring Manual Review */}
              <div className="bg-purple-50 border border-purple-200 p-3 rounded-2xl flex flex-col justify-between">
                <div className="flex items-center justify-between text-purple-700 mb-1">
                  <span className="text-[11px] font-bold">مراجعة يدوية</span>
                  <HelpCircle className="w-4 h-4 text-purple-600" />
                </div>
                <div>
                  <div className="text-xl font-black text-purple-800">
                    {stats.requiringManualReview}
                  </div>
                  <span className="text-[10px] text-purple-700 block">خريج/غير مطابق/غامض</span>
                </div>
              </div>
            </div>
          </div>

          {/* Filtering and Controls Bar */}
          <div className="bg-slate-50 border border-slate-200 p-4 rounded-2xl space-y-3">
            <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
              {/* Tabs */}
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  onClick={() => setActiveTab('ready')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 ${
                    activeTab === 'ready'
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : 'bg-white text-slate-700 hover:bg-slate-100 border border-slate-200'
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>جاهزون للتوزيع ({stats.readyForAssignment})</span>
                </button>

                <button
                  onClick={() => setActiveTab('all')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                    activeTab === 'all'
                      ? 'bg-slate-900 text-white shadow-sm'
                      : 'bg-white text-slate-700 hover:bg-slate-100 border border-slate-200'
                  }`}
                >
                  الكل ({previews.length})
                </button>

                <button
                  onClick={() => setActiveTab('new')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                    activeTab === 'new'
                      ? 'bg-teal-600 text-white shadow-sm'
                      : 'bg-white text-slate-700 hover:bg-slate-100 border border-slate-200'
                  }`}
                >
                  توزيع جديد ({stats.newAssignments})
                </button>

                <button
                  onClick={() => setActiveTab('change')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                    activeTab === 'change'
                      ? 'bg-amber-600 text-white shadow-sm'
                      : 'bg-white text-slate-700 hover:bg-slate-100 border border-slate-200'
                  }`}
                >
                  تعديل توزيع ({stats.assignmentsWillChange})
                </button>

                <button
                  onClick={() => setActiveTab('already')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                    activeTab === 'already'
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'bg-white text-slate-700 hover:bg-slate-100 border border-slate-200'
                  }`}
                >
                  مطابق بالفعل ({stats.alreadyCorrectlyAssigned})
                </button>

                <button
                  onClick={() => setActiveTab('review')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                    activeTab === 'review'
                      ? 'bg-purple-600 text-white shadow-sm'
                      : 'bg-white text-slate-700 hover:bg-slate-100 border border-slate-200'
                  }`}
                >
                  مراجعة يدوية ({stats.requiringManualReview})
                </button>
              </div>

              {/* Search Box */}
              <div className="relative min-w-[220px]">
                <Search className="w-4 h-4 text-slate-400 absolute right-3 top-2.5" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="بحث بالاسم أو الرقم القومي أو المرحلة..."
                  className="w-full pl-3 pr-9 py-1.5 bg-white border border-slate-200 rounded-xl text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500"
                />
              </div>
            </div>

            {/* Quick selection helpers */}
            <div className="flex items-center justify-between text-xs pt-1 border-t border-slate-200/80">
              <div className="flex items-center gap-2">
                <button
                  onClick={handleSelectAllActionable}
                  className="text-amber-800 hover:text-amber-950 font-bold flex items-center gap-1"
                >
                  <CheckSquare className="w-3.5 h-3.5 text-amber-600" />
                  <span>تحديد كل الصالحين المعروضين</span>
                </button>
                <span className="text-slate-300">|</span>
                <button
                  onClick={handleDeselectAllVisible}
                  className="text-slate-600 hover:text-slate-800 flex items-center gap-1"
                >
                  <Square className="w-3.5 h-3.5 text-slate-400" />
                  <span>إلغاء تحديد المعروضين</span>
                </button>
              </div>

              <div className="text-slate-600 font-semibold text-[11px]">
                تم تحديد <span className="font-bold text-amber-700">{totalSelectedActionable}</span> مخدوم صالح للتوزيع
              </div>
            </div>
          </div>

          {/* Previews Table */}
          <div className="border border-slate-200 rounded-2xl overflow-hidden bg-white shadow-sm">
            <div className="overflow-x-auto max-h-[380px]">
              <table className="w-full text-right text-xs">
                <thead className="bg-slate-100/80 text-slate-700 font-bold sticky top-0 z-10 border-b border-slate-200">
                  <tr>
                    <th className="p-3 w-10 text-center">اختيار</th>
                    <th className="p-3">اسم المخدوم</th>
                    <th className="p-3">المرحلة الدراسية المسجلة</th>
                    <th className="p-3">التوزيع الحالي (إن وجد)</th>
                    <th className="p-3">المرحلة والفصل المقترح</th>
                    <th className="p-3">حالة التطابق والقرار</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredPreviews.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="p-8 text-center text-slate-400">
                        لا توجد نتائج مطابقة لخيارات البحث والتصفية المحددة
                      </td>
                    </tr>
                  ) : (
                    filteredPreviews.map((item) => {
                      const isSelected = selectedIds.has(item.person.id);
                      const isActionable = item.canAutoAssign;

                      return (
                        <tr
                          key={item.person.id}
                          className={`hover:bg-slate-50/80 transition-colors ${
                            isSelected && isActionable ? 'bg-amber-50/30' : ''
                          }`}
                        >
                          {/* Selection Checkbox */}
                          <td className="p-3 text-center">
                            {isActionable ? (
                              <input
                                type="checkbox"
                                checked={isSelected}
                                onChange={() => handleToggleSelect(item.person.id)}
                                className="w-4 h-4 rounded text-amber-600 focus:ring-amber-500 border-slate-300 cursor-pointer"
                              />
                            ) : (
                              <span className="text-slate-300 block text-center select-none" title="غير متاح للتوزيع التلقائي">
                                —
                              </span>
                            )}
                          </td>

                          {/* Person Details */}
                          <td className="p-3 font-semibold text-slate-900">
                            <div>{item.person.fullName}</div>
                            <div className="text-[10px] text-slate-400 font-normal flex items-center gap-2 mt-0.5">
                              {item.person.nationalId && (
                                <span className="font-mono bg-slate-100 px-1 rounded">
                                  {item.person.nationalId}
                                </span>
                              )}
                              {item.person.phone && <span>{item.person.phone}</span>}
                            </div>
                          </td>

                          {/* Recorded Stage in Occupation */}
                          <td className="p-3">
                            {item.currentStageText ? (
                              <span className="font-medium text-slate-800 bg-slate-100 px-2 py-0.5 rounded-lg border border-slate-200">
                                {item.currentStageText}
                              </span>
                            ) : (
                              <span className="text-rose-600 font-medium italic">
                                غير مسجلة (فارغة)
                              </span>
                            )}
                          </td>

                          {/* Current Assigned Stage & Class */}
                          <td className="p-3">
                            {item.currentStudent && item.currentAssignedClass ? (
                              <div>
                                <span className="text-slate-800 font-semibold">
                                  {item.currentAssignedClass.name}
                                </span>
                                <span className="text-[10px] text-slate-500 block">
                                  {item.currentAssignedStage?.name || ''}
                                </span>
                              </div>
                            ) : (
                              <span className="text-slate-400 italic">غير مسجل بأي فصل</span>
                            )}
                          </td>

                          {/* Proposed Stage & Class */}
                          <td className="p-3">
                            {item.proposedStage && item.proposedClass ? (
                              <div>
                                <span className="font-bold text-amber-900">
                                  {item.proposedClass.name}
                                </span>
                                <span className="text-[10px] text-amber-700 block">
                                  {item.proposedStage.name}
                                </span>
                              </div>
                            ) : (
                              <span className="text-slate-400 italic">لا يوجد فصل مطابق</span>
                            )}
                          </td>

                          {/* Status Badge */}
                          <td className="p-3">
                            <span
                              className={`inline-block px-2.5 py-1 rounded-full text-[11px] border ${item.statusColor}`}
                            >
                              {item.statusLabel}
                            </span>
                            {item.reviewReason && (
                              <p className="text-[10px] text-slate-500 mt-1 max-w-[200px] leading-tight">
                                {item.reviewReason}
                              </p>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Table Footer info */}
            <div className="p-3 bg-slate-50 border-t border-slate-200 text-slate-500 text-[11px] flex items-center justify-between">
              <span>
                عرض {filteredPreviews.length} من إجمالي {previews.length} مخدوم
              </span>
              <span>
                المحددين لتنفيذ التوزيع: {totalSelectedActionable} مخدوم
              </span>
            </div>
          </div>
        </div>

        {/* Modal Footer */}
        <div className="p-4 sm:p-5 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="text-xs text-slate-600">
            <span className="font-semibold text-slate-800">ملاحظة أمان:</span> لن يتم حذف أي بيانات أو أفراد، وسيتم توثيق كل حركة نقل في سجل الحالة التاريخي لكل مخدوم.
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto">
            <button
              onClick={onClose}
              disabled={isExecuting}
              className="flex-1 sm:flex-none px-4 py-2.5 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-100 font-bold text-xs transition-colors disabled:opacity-50"
            >
              إلغاء وإغلاق
            </button>

            <button
              onClick={() => setShowConfirmDialog(true)}
              disabled={!isAdmin || !isOnline || totalSelectedActionable === 0 || isExecuting}
              title={!isOnline ? 'التوزيع التلقائي يتطلب اتصالاً بالإنترنت' : undefined}
              className="flex-1 sm:flex-none px-6 py-2.5 rounded-xl bg-gradient-to-r from-amber-600 to-amber-700 hover:from-amber-700 hover:to-amber-800 text-white font-bold text-xs shadow-md flex items-center justify-center gap-2 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Sparkles className="w-4 h-4" />
              <span>
                {!isOnline
                  ? 'متاح عند الاتصال بالإنترنت فقط'
                  : `تأكيد وتنفيذ التوزيع (${totalSelectedActionable} مخدوم)`}
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Confirmation Dialog with Progress Bar */}
      {showConfirmDialog && (
        <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md">
          <div className="bg-white rounded-3xl p-6 shadow-2xl border border-slate-200 max-w-md w-full space-y-4 animate-in fade-in zoom-in-95">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <div>
                <h3 className="font-bold text-slate-900 text-base">
                  تأكيد توزيع المخدومين تلقائياً
                </h3>
                <p className="text-xs text-slate-500">
                  كنيسة السيدة العذراء والملاك ميخائيل بكفر أسعد
                </p>
              </div>
            </div>

            <div className="p-3.5 bg-slate-50 rounded-2xl border border-slate-200 text-xs text-slate-700 space-y-2">
              <p className="font-semibold text-slate-900">
                أنت على وشك تنفيذ التوزيع التالي في قاعدة بيانات السحابة (Firestore):
              </p>
              <ul className="space-y-1 list-disc list-inside text-slate-600">
                <li>
                  سيتم توزيع أو نقل <strong>{totalSelectedActionable}</strong> مخدوم إلى فصولهم الصحيحة.
                </li>
                <li>
                  يتم تنفيذ التحديث في حزم دفعية آمنة (Batches) بحد أقصى 350 عملية للحزمة.
                </li>
                <li>
                  تسجيل حركة الانتقال في سجل <code>statusHistory</code> لجميع عمليات النقل.
                </li>
                <li>
                  الحفاظ الكامل على جميع البيانات الشخصية وأرقام الهوية القومية والعائلات.
                </li>
              </ul>
            </div>

            {/* Progress Bar during execution */}
            {isExecuting && (
              <div className="space-y-2 pt-2">
                <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
                  <span className="flex items-center gap-1.5">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-600" />
                    <span>جارٍ تنفيذ التوزيع وحفظ البيانات في Firestore...</span>
                  </span>
                  <span className="font-mono text-amber-700">
                    {progress.current} / {progress.total}
                  </span>
                </div>
                <div className="w-full bg-slate-200 rounded-full h-2.5 overflow-hidden">
                  <div
                    className="bg-gradient-to-r from-amber-500 to-amber-600 h-2.5 rounded-full transition-all duration-300"
                    style={{
                      width: `${progress.total > 0 ? (progress.current / progress.total) * 100 : 10}%`,
                    }}
                  />
                </div>
              </div>
            )}

            {!isOnline && (
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900 font-semibold">
                أنت غير متصل بالإنترنت — تنفيذ التوزيع التلقائي متاح فقط أثناء الاتصال المباشر بالإنترنت.
              </div>
            )}

            {/* Actions */}
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowConfirmDialog(false)}
                disabled={isExecuting}
                className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-100 text-xs font-bold disabled:opacity-50"
              >
                رجوع وتعديل
              </button>

              <button
                type="button"
                onClick={handleExecuteAssignments}
                disabled={isExecuting || !isOnline}
                className="px-5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isExecuting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>جارٍ الحفظ...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4" />
                    <span>{!isOnline ? 'متاح عند الاتصال بالإنترنت فقط' : 'نعم، ابدأ التوزيع الآن'}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
