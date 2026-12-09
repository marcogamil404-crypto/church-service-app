import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  History,
  PowerOff,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import type {
  AttendanceRecord,
  ClassRoom,
  Stage,
  Student,
  User,
  VisitationFollowUp,
} from '../types/church.ts';
import {
  analyzeClassDeletionDependencies,
  analyzeStageDeletionDependencies,
  buildClassDeleteMutations,
  buildStageDeleteMutations,
  createInitialClassDeletePlan,
  createInitialStageDeletePlan,
  getSurvivingClassTargetsForStagePlan,
  SAFE_ATOMIC_BATCH_LIMIT,
  splitStageClassDeleteMutations,
  validateClassDeletePlan,
  validateStageDeletePlan,
  type ClassDeleteResolutionPlan,
  type LinkedServantInfo,
  type ServantClassAction,
  type StageClassDeleteBatchAnalysis,
  type StageChildClassAction,
  type StageDeleteResolutionPlan,
  type StageServantAction,
} from '../utils/stageClassDeletionLogic.ts';

interface StageClassDeleteModalProps {
  isOpen: boolean;
  mode: 'stage' | 'class';
  targetStage?: Stage;
  targetClass?: ClassRoom;
  stages: Stage[];
  classes: ClassRoom[];
  students: Student[];
  users: User[];
  attendanceRecords: AttendanceRecord[];
  visitationNotes: VisitationFollowUp[];
  isOnline: boolean;
  onClose: () => void;
  onDeactivateStage?: () => Promise<void>;
  onConfirmDeleteStage?: (plan: StageDeleteResolutionPlan) => Promise<void>;
  onConfirmDeleteClass?: (plan: ClassDeleteResolutionPlan) => Promise<void>;
}

export const StageClassDeleteModal: React.FC<StageClassDeleteModalProps> = ({
  isOpen,
  mode,
  targetStage,
  targetClass,
  stages,
  classes,
  students,
  users,
  attendanceRecords,
  visitationNotes,
  isOnline,
  onClose,
  onDeactivateStage,
  onConfirmDeleteStage,
  onConfirmDeleteClass,
}) => {
  const [classPlan, setClassPlan] = useState<ClassDeleteResolutionPlan | null>(null);
  const [stagePlan, setStagePlan] = useState<StageDeleteResolutionPlan | null>(null);
  const [showIndividualClassStudents, setShowIndividualClassStudents] = useState(false);
  const [showDirectStudentsIndividually, setShowDirectStudentsIndividually] = useState(false);
  const [expandedChildStudentLists, setExpandedChildStudentLists] = useState<Record<string, boolean>>({});
  const [expandedClassStudentsPreview, setExpandedClassStudentsPreview] = useState(false);
  const [finalConfirmed, setFinalConfirmed] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const classAnalysis = useMemo(() => {
    if (!isOpen || mode !== 'class' || !targetClass) return null;
    return analyzeClassDeletionDependencies(targetClass, {
      stages,
      classes,
      students,
      users,
      attendanceRecords,
      visitationNotes,
    });
  }, [isOpen, mode, targetClass, stages, classes, students, users, attendanceRecords, visitationNotes]);

  const stageAnalysis = useMemo(() => {
    if (!isOpen || mode !== 'stage' || !targetStage) return null;
    return analyzeStageDeletionDependencies(targetStage, {
      stages,
      classes,
      students,
      users,
      attendanceRecords,
      visitationNotes,
    });
  }, [isOpen, mode, targetStage, stages, classes, students, users, attendanceRecords, visitationNotes]);

  // Reset modal wizard state cleanly whenever opened for a different target
  const resetKey = `${isOpen}-${mode}-${targetStage?.id || ''}-${targetClass?.id || ''}`;
  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    setFinalConfirmed(false);
    setShowIndividualClassStudents(false);
    setShowDirectStudentsIndividually(false);
    setExpandedChildStudentLists({});
    setExpandedClassStudentsPreview(false);

    if (mode === 'class' && classAnalysis) {
      setClassPlan(createInitialClassDeletePlan(classAnalysis));
      setStagePlan(null);
    } else if (mode === 'stage' && stageAnalysis) {
      setStagePlan(createInitialStageDeletePlan(stageAnalysis));
      setClassPlan(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetKey]);

  // Revalidate whenever plan changes
  const classValidation = useMemo(() => {
    if (!classAnalysis || !classPlan) {
      return { valid: false, errors: [], unresolvedStepsCount: 1 };
    }
    return validateClassDeletePlan(classAnalysis, classPlan, classes);
  }, [classAnalysis, classPlan, classes]);

  const survivingStageClasses = useMemo(() => {
    if (!stageAnalysis || !stagePlan) return [];
    return getSurvivingClassTargetsForStagePlan(stageAnalysis, stagePlan, classes, stages);
  }, [stageAnalysis, stagePlan, classes, stages]);

  const stageValidation = useMemo(() => {
    if (!stageAnalysis || !stagePlan) {
      return { valid: false, errors: [], unresolvedStepsCount: 1 };
    }
    return validateStageDeletePlan(stageAnalysis, stagePlan, classes, stages);
  }, [stageAnalysis, stagePlan, classes, stages]);

  // Reset final confirmation checkbox if plan becomes invalid again
  const activeValidation = mode === 'stage' ? stageValidation : classValidation;

  const batchSafety: StageClassDeleteBatchAnalysis | null = useMemo(() => {
    if (!activeValidation.valid) return null;
    try {
      if (mode === 'class' && targetClass && classPlan) {
        const mutations = buildClassDeleteMutations({
          targetClass,
          plan: classPlan,
          stages,
          classes,
          students,
          users,
          attendanceRecords,
          visitationNotes,
          performedByName: 'معاينة',
        });
        return splitStageClassDeleteMutations(mutations).analysis;
      }
      if (mode === 'stage' && targetStage && stagePlan) {
        const mutations = buildStageDeleteMutations({
          targetStage,
          plan: stagePlan,
          stages,
          classes,
          students,
          users,
          attendanceRecords,
          visitationNotes,
          performedByName: 'معاينة',
        });
        return splitStageClassDeleteMutations(mutations).analysis;
      }
    } catch {
      return null;
    }
    return null;
  }, [
    activeValidation.valid,
    mode,
    targetClass,
    targetStage,
    classPlan,
    stagePlan,
    stages,
    classes,
    students,
    users,
    attendanceRecords,
    visitationNotes,
  ]);

  const exceedsAtomicBatchLimit = Boolean(batchSafety?.exceedsAtomicLimit);

  useEffect(() => {
    if ((!activeValidation.valid || exceedsAtomicBatchLimit) && finalConfirmed) {
      setFinalConfirmed(false);
    }
  }, [activeValidation.valid, exceedsAtomicBatchLimit, finalConfirmed]);

  if (!isOpen) return null;
  if (mode === 'class' && (!targetClass || !classAnalysis || !classPlan)) return null;
  if (mode === 'stage' && (!targetStage || !stageAnalysis || !stagePlan)) return null;

  const targetTitle = mode === 'stage' ? targetStage!.name : targetClass!.name;
  const totalStudents =
    mode === 'stage' ? stageAnalysis!.allStageStudents.length : classAnalysis!.students.length;
  const activeStudents =
    mode === 'stage' ? stageAnalysis!.activeStudentCount : classAnalysis!.activeStudentCount;
  const inactiveStudents =
    mode === 'stage' ? stageAnalysis!.inactiveStudentCount : classAnalysis!.inactiveStudentCount;
  const attendanceCount =
    mode === 'stage'
      ? stageAnalysis!.attendanceRecords.length
      : classAnalysis!.attendanceRecords.length;
  const visitationCount =
    mode === 'stage'
      ? stageAnalysis!.visitationNotes.length
      : classAnalysis!.visitationNotes.length;
  const transferRefCount =
    mode === 'stage'
      ? stageAnalysis!.transferHistoryRefCount
      : classAnalysis!.transferHistoryRefCount;

  const formatServantSourceLabel = (info: LinkedServantInfo) => {
    const parts: string[] = [];
    if (info.fromAssignedClassIds) parts.push('صلاحيات الحساب');
    if (info.fromClassServantIds) parts.push('بطاقة الفصل');
    return parts.join(' + ');
  };

  // Class mode bulk helpers
  const bulkClassStudentTarget = (() => {
    if (!classAnalysis || !classPlan || classAnalysis.students.length === 0) return '';
    const first = classPlan.studentTargets[classAnalysis.students[0].id] || '';
    const allSame = classAnalysis.students.every((s) => classPlan.studentTargets[s.id] === first);
    return allSame ? first : '';
  })();

  const handleSetAllClassStudentsTarget = (targetClassId: string) => {
    if (!classAnalysis || !classPlan) return;
    const nextTargets: Record<string, string> = {};
    for (const s of classAnalysis.students) {
      if (targetClassId) nextTargets[s.id] = targetClassId;
    }
    setClassPlan({ ...classPlan, studentTargets: nextTargets });
  };

  const handleSetServantClassAction = (
    userId: string,
    action: ServantClassAction
  ) => {
    if (!classPlan) return;
    setClassPlan({
      ...classPlan,
      servantActions: {
        ...classPlan.servantActions,
        [userId]: action,
      },
    });
  };

  const handleRemoveAllClassServantAssignments = () => {
    if (!classAnalysis || !classPlan) return;
    const next: Record<string, ServantClassAction> = {};
    for (const s of classAnalysis.assignedServants) {
      next[s.user.id] = { action: 'remove_assignment' };
    }
    setClassPlan({ ...classPlan, servantActions: next });
  };

  // Stage mode helpers
  const handleSelectChildClassMode = (
    clsId: string,
    actionType: 'move_to_stage' | 'delete_class'
  ) => {
    if (!stagePlan) return;
    const prev = stagePlan.classActions[clsId];
    if (actionType === 'move_to_stage') {
      const nextAction: StageChildClassAction = {
        action: 'move_to_stage',
        targetStageId:
          prev?.action === 'move_to_stage'
            ? prev.targetStageId
            : stageAnalysis?.availableTargetStages[0]?.id || '',
      };
      setStagePlan({
        ...stagePlan,
        classActions: { ...stagePlan.classActions, [clsId]: nextAction },
      });
    } else {
      const nextAction: StageChildClassAction = {
        action: 'delete_class',
        studentTargets: prev?.action === 'delete_class' ? prev.studentTargets : {},
        servantActions: prev?.action === 'delete_class' ? prev.servantActions : {},
      };
      setStagePlan({
        ...stagePlan,
        classActions: { ...stagePlan.classActions, [clsId]: nextAction },
      });
    }
  };

  const handleMoveAllChildClassesToStage = (targetStageId: string) => {
    if (!stageAnalysis || !stagePlan || !targetStageId) return;
    const nextActions: Record<string, StageChildClassAction> = {};
    for (const child of stageAnalysis.childClasses) {
      nextActions[child.cls.id] = {
        action: 'move_to_stage',
        targetStageId,
      };
    }
    setStagePlan({ ...stagePlan, classActions: nextActions });
  };

  const handleSetChildDeleteBulkStudents = (
    clsId: string,
    childStudents: Student[],
    targetClassId: string
  ) => {
    if (!stagePlan) return;
    const current = stagePlan.classActions[clsId];
    if (!current || current.action !== 'delete_class') return;
    const nextTargets: Record<string, string> = {};
    for (const st of childStudents) {
      if (targetClassId) nextTargets[st.id] = targetClassId;
    }
    setStagePlan({
      ...stagePlan,
      classActions: {
        ...stagePlan.classActions,
        [clsId]: { ...current, studentTargets: nextTargets },
      },
    });
  };

  const handleSetChildDeleteSingleStudent = (
    clsId: string,
    studentId: string,
    targetClassId: string
  ) => {
    if (!stagePlan) return;
    const current = stagePlan.classActions[clsId];
    if (!current || current.action !== 'delete_class') return;
    setStagePlan({
      ...stagePlan,
      classActions: {
        ...stagePlan.classActions,
        [clsId]: {
          ...current,
          studentTargets: {
            ...current.studentTargets,
            [studentId]: targetClassId,
          },
        },
      },
    });
  };

  const handleSetChildDeleteServantAction = (
    clsId: string,
    userId: string,
    sAction: ServantClassAction
  ) => {
    if (!stagePlan) return;
    const current = stagePlan.classActions[clsId];
    if (!current || current.action !== 'delete_class') return;
    setStagePlan({
      ...stagePlan,
      classActions: {
        ...stagePlan.classActions,
        [clsId]: {
          ...current,
          servantActions: {
            ...current.servantActions,
            [userId]: sAction,
          },
        },
      },
    });
  };

  const handleSetAllDirectStudentsTarget = (targetClassId: string) => {
    if (!stageAnalysis || !stagePlan) return;
    const next: Record<string, string> = {};
    for (const st of stageAnalysis.directUnclassedStudents) {
      if (targetClassId) next[st.id] = targetClassId;
    }
    setStagePlan({ ...stagePlan, directStudentTargets: next });
  };

  const handleSetStageServantAction = (userId: string, sAction: StageServantAction) => {
    if (!stagePlan) return;
    setStagePlan({
      ...stagePlan,
      servantActions: {
        ...stagePlan.servantActions,
        [userId]: sAction,
      },
    });
  };

  const handleRemoveAllStageServantAssignments = () => {
    if (!stageAnalysis || !stagePlan) return;
    const next: Record<string, StageServantAction> = {};
    for (const u of stageAnalysis.assignedStageUsers) {
      next[u.id] = { action: 'remove_assignment' };
    }
    setStagePlan({ ...stagePlan, servantActions: next });
  };

  const handleConfirm = async () => {
    if (!isOnline || !activeValidation.valid || exceedsAtomicBatchLimit || !finalConfirmed) return;
    setIsSubmitting(true);
    setErrorMsg(null);
    try {
      if (mode === 'class' && classPlan && onConfirmDeleteClass) {
        await onConfirmDeleteClass(classPlan);
      } else if (mode === 'stage' && stagePlan && onConfirmDeleteStage) {
        await onConfirmDeleteStage(stagePlan);
      }
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'تعذر تنفيذ الحذف النهائي. يرجى المراجعة وإعادة المحاولة.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeactivate = async () => {
    if (!onDeactivateStage || !isOnline) return;
    setIsSubmitting(true);
    setErrorMsg(null);
    try {
      await onDeactivateStage();
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'تعذر تعطيل المرحلة.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/75 backdrop-blur-sm overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="stage-class-delete-title"
    >
      <div className="relative w-full max-w-3xl bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden text-right my-auto max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="bg-slate-900 p-4 sm:p-5 text-white flex items-center justify-between border-b border-red-500/40 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-red-600/20 border border-red-400/30 text-red-300 flex items-center justify-center shrink-0">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div>
              <h2 id="stage-class-delete-title" className="font-bold text-sm sm:text-base text-white">
                {mode === 'stage'
                  ? `معالجة الارتباطات والحذف النهائي للمرحلة: «${targetTitle}»`
                  : `معالجة الارتباطات والحذف النهائي للفصل: «${targetTitle}»`}
              </h2>
              <p className="text-[11px] text-slate-300 mt-0.5">
                {mode === 'class' && classAnalysis?.parentStage
                  ? `تابع لمرحلة: ${classAnalysis.parentStage.name} • `
                  : ''}
                معالجة منظمة مع حماية 100% للمخدومين وسجلات الحضور والافتقاد والتاريخ
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            className="text-slate-400 hover:text-white disabled:opacity-50 p-1 rounded-lg"
            aria-label="إغلاق النافذة"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-4 sm:p-6 space-y-5 overflow-y-auto flex-1">
          {!isOnline && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs font-bold flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 text-amber-700" />
              <span>الحذف النهائي متاح فقط للمشرف العام أثناء الاتصال الفعلي بالإنترنت ولا يعمل في وضع الأوفلاين.</span>
            </div>
          )}

          {errorMsg && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-300 text-red-900 text-xs font-bold">
              {errorMsg}
            </div>
          )}

          {/* 1. Dependency Breakdown & Active vs Inactive Clarification */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                <Users className="w-4 h-4 text-amber-600" />
                ملخص الارتباطات الفعلية في قاعدة البيانات
              </h3>
              {mode === 'stage' && (
                <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-slate-200 text-slate-800">
                  {stageAnalysis!.childClasses.length} فصول تابعة
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
              <div className="p-3 rounded-lg bg-white border border-slate-200">
                <div className="text-[11px] text-slate-500">إجمالي المخدومين المرتبطين</div>
                <div className="text-lg font-extrabold text-slate-900 mt-0.5">{totalStudents} مخدوم</div>
                <div className="text-[11px] text-slate-600 mt-1 flex flex-wrap gap-1.5">
                  <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 font-semibold border border-emerald-200">
                    {activeStudents} نشط
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold border border-slate-200">
                    {inactiveStudents} غير نشط
                  </span>
                </div>
              </div>

              <div className="p-3 rounded-lg bg-white border border-slate-200">
                <div className="text-[11px] text-slate-500">الخدام المرتبطون</div>
                <div className="text-lg font-extrabold text-slate-900 mt-0.5">
                  {mode === 'stage'
                    ? `${stageAnalysis!.assignedStageUsers.length} بمرحلة + فصول`
                    : `${classAnalysis!.assignedServants.length} خادم`}
                </div>
                <div className="text-[11px] text-slate-600 mt-1">
                  {mode === 'class'
                    ? `${classAnalysis!.assignedServants.filter((s) => s.user.isActive).length} نشط • ${classAnalysis!.assignedServants.filter((s) => !s.user.isActive).length} غير نشط`
                    : 'تُعالج صلاحياتهم دون حذف أي حساب'}
                </div>
              </div>

              <div className="p-3 rounded-lg bg-emerald-50/70 border border-emerald-200">
                <div className="text-[11px] text-emerald-800 font-semibold">السجلات التاريخية المحمية</div>
                <div className="text-[11px] text-emerald-900 mt-1 space-y-0.5 font-semibold">
                  <div>• {attendanceCount} كشف حضور وغياب</div>
                  <div>• {visitationCount} سجل افتقاد</div>
                  <div>• {transferRefCount} حركة في سجل التنقلات</div>
                </div>
              </div>
            </div>

            {inactiveStudents > 0 && (
              <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-950 leading-relaxed">
                <strong>توضيح فرق الأعداد:</strong> بطاقات العرض تعرض المخدومين <strong>النشطين فقط ({activeStudents})</strong>، بينما يحتوي السجل الفعلي على <strong>{inactiveStudents}</strong> مخدوم غير نشط/منقطع مسجلين على نفس {mode === 'stage' ? 'المرحلة' : 'الفصل'}، ليصبح الإجمالي <strong>{totalStudents}</strong>. سيتم نقلهم جميعًا (النشطين وغير النشطين) دون حذف أي ملف.
              </div>
            )}
          </div>

          {/* ================= CLASS MODE RESOLUTION ================= */}
          {mode === 'class' && classAnalysis && classPlan && (
            <div className="space-y-4">
              {/* Step 1: Class Students */}
              <div className="rounded-xl border border-slate-200 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                    <ArrowLeftRight className="w-4 h-4 text-sky-600" />
                    1. معالجة المخدومين المسجلين بالفصل ({classAnalysis.students.length})
                  </h4>
                  {classAnalysis.students.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setExpandedClassStudentsPreview((v) => !v)}
                      className="text-[11px] font-bold text-slate-600 hover:text-slate-900 flex items-center gap-1"
                    >
                      <span>{expandedClassStudentsPreview ? 'إخفاء الأسماء' : 'عرض أسماء المخدومين'}</span>
                      {expandedClassStudentsPreview ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>
                  )}
                </div>

                {classAnalysis.students.length === 0 ? (
                  <p className="text-xs text-emerald-700 font-semibold flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4" />
                    لا يوجد أي مخدوم مسجل حاليًا في هذا الفصل.
                  </p>
                ) : (
                  <>
                    {expandedClassStudentsPreview && (
                      <div className="max-h-40 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 p-2 space-y-1">
                        {classAnalysis.students.map((st) => (
                          <div
                            key={st.id}
                            className="flex items-center justify-between text-[11px] px-2 py-1 rounded bg-white border border-slate-100"
                          >
                            <span className="font-semibold text-slate-800">{st.fullName}</span>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                st.isActive
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              {st.isActive ? 'نشط' : 'غير نشط'}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="space-y-2">
                      <label className="block text-[11px] font-bold text-slate-700">
                        نقل جميع مخدومي الفصل ({classAnalysis.students.length}) إلى فصل بديل:
                      </label>
                      <select
                        value={bulkClassStudentTarget}
                        onChange={(e) => handleSetAllClassStudentsTarget(e.target.value)}
                        className="w-full p-2.5 rounded-xl border border-slate-300 text-xs bg-white focus:ring-2 focus:ring-amber-500 outline-none"
                      >
                        <option value="">-- اختر الفصل الوجهة لنقل جميع المخدومين --</option>
                        {classAnalysis.availableTargetClasses.map((opt) => (
                          <option key={opt.cls.id} value={opt.cls.id}>
                            {opt.cls.name} ({opt.stageName})
                          </option>
                        ))}
                      </select>

                      <button
                        type="button"
                        onClick={() => setShowIndividualClassStudents((v) => !v)}
                        className="text-[11px] font-bold text-amber-700 hover:text-amber-900 underline"
                      >
                        {showIndividualClassStudents
                          ? 'إخفاء التخصيص الفردي للمخدومين'
                          : 'أو تخصيص فصل مختلف لكل مخدوم على حدة'}
                      </button>

                      {showIndividualClassStudents && (
                        <div className="max-h-56 overflow-y-auto rounded-lg border border-slate-200 p-2 space-y-2 bg-slate-50">
                          {classAnalysis.students.map((st) => (
                            <div
                              key={st.id}
                              className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-white p-2 rounded-lg border border-slate-200"
                            >
                              <div className="flex items-center gap-2 text-xs">
                                <span className="font-bold text-slate-900">{st.fullName}</span>
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                                    st.isActive
                                      ? 'bg-emerald-50 text-emerald-700'
                                      : 'bg-slate-100 text-slate-600'
                                  }`}
                                >
                                  {st.isActive ? 'نشط' : 'غير نشط'}
                                </span>
                              </div>
                              <select
                                value={classPlan.studentTargets[st.id] || ''}
                                onChange={(e) =>
                                  setClassPlan({
                                    ...classPlan,
                                    studentTargets: {
                                      ...classPlan.studentTargets,
                                      [st.id]: e.target.value,
                                    },
                                  })
                                }
                                className="p-1.5 rounded-lg border border-slate-300 text-xs bg-white min-w-[200px]"
                              >
                                <option value="">-- اختر الفصل --</option>
                                {classAnalysis.availableTargetClasses.map((opt) => (
                                  <option key={opt.cls.id} value={opt.cls.id}>
                                    {opt.cls.name} ({opt.stageName})
                                  </option>
                                ))}
                              </select>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>

              {/* Step 2: Class Servants */}
              <div className="rounded-xl border border-slate-200 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                    <UserCheck className="w-4 h-4 text-indigo-600" />
                    2. معالجة ارتباطات الخدام بهذا الفصل ({classAnalysis.assignedServants.length})
                  </h4>
                  {classAnalysis.assignedServants.length > 0 && (
                    <button
                      type="button"
                      onClick={handleRemoveAllClassServantAssignments}
                      className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700"
                    >
                      إزالة إسناد هذا الفصل للجميع مع حفظ حساباتهم
                    </button>
                  )}
                </div>

                {classAnalysis.assignedServants.length === 0 ? (
                  <p className="text-xs text-emerald-700 font-semibold flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4" />
                    لا يوجد خدام مرتبطون حاليًا بهذا الفصل.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {classAnalysis.assignedServants.map((info) => {
                      const currentAction = classPlan.servantActions[info.user.id];
                      return (
                        <div
                          key={info.user.id}
                          className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-bold text-slate-900">{info.user.name}</span>
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                  info.user.isActive
                                    ? 'bg-emerald-50 text-emerald-700'
                                    : 'bg-slate-200 text-slate-700'
                                }`}
                              >
                                {info.user.isActive ? 'نشط' : 'غير نشط'}
                              </span>
                              {info.user.role !== 'admin' && (
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                    info.user.permissionScope === 'stage_wide'
                                      ? 'bg-amber-100 text-amber-900 border border-amber-300'
                                      : 'bg-sky-50 text-sky-800 border border-sky-200'
                                  }`}
                                >
                                  {info.user.permissionScope === 'stage_wide'
                                    ? 'إشراف كامل على المرحلة'
                                    : 'فصول محددة فقط'}
                                </span>
                              )}
                              <span className="text-[10px] text-slate-500 bg-white px-2 py-0.5 rounded border border-slate-200">
                                مصدر الربط: {formatServantSourceLabel(info)}
                              </span>
                            </div>
                          </div>

                          <div className="flex flex-col sm:flex-row gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                handleSetServantClassAction(info.user.id, {
                                  action: 'remove_assignment',
                                })
                              }
                              className={`flex-1 px-3 py-2 rounded-lg border text-xs font-bold text-right transition-all ${
                                currentAction?.action === 'remove_assignment'
                                  ? 'bg-slate-900 text-white border-slate-900'
                                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                              }`}
                            >
                              إزالة إسناد هذا الفصل فقط (يبقى الحساب وباقي الصلاحيات)
                            </button>

                            <button
                              type="button"
                              disabled={classAnalysis.availableTargetClasses.length === 0}
                              onClick={() => {
                                const isStageWide =
                                  info.user.role !== 'admin' &&
                                  info.user.permissionScope === 'stage_wide';
                                const preferredOpt = isStageWide
                                  ? classAnalysis.availableTargetClasses.find((opt) =>
                                      (info.user.assignedStageIds || []).includes(opt.cls.stageId)
                                    )
                                  : classAnalysis.availableTargetClasses[0];
                                handleSetServantClassAction(info.user.id, {
                                  action: 'reassign_to_class',
                                  targetClassId:
                                    currentAction?.targetClassId ||
                                    preferredOpt?.cls.id ||
                                    '',
                                });
                              }}
                              className={`flex-1 px-3 py-2 rounded-lg border text-xs font-bold text-right transition-all disabled:opacity-40 ${
                                currentAction?.action === 'reassign_to_class'
                                  ? 'bg-amber-600 text-white border-amber-600'
                                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                              }`}
                            >
                              إعادة إسناد إلى فصل آخر
                            </button>
                          </div>

                          {currentAction?.action === 'reassign_to_class' && (
                            <div className="space-y-1.5">
                              <select
                                value={currentAction.targetClassId || ''}
                                onChange={(e) =>
                                  handleSetServantClassAction(info.user.id, {
                                    action: 'reassign_to_class',
                                    targetClassId: e.target.value,
                                  })
                                }
                                className="w-full p-2 rounded-lg border border-amber-300 bg-white text-xs"
                              >
                                <option value="">-- اختر الفصل البديل للخادم --</option>
                                {classAnalysis.availableTargetClasses.map((opt) => {
                                  const isOutOfStageScope =
                                    info.user.role !== 'admin' &&
                                    info.user.permissionScope === 'stage_wide' &&
                                    !(info.user.assignedStageIds || []).includes(opt.cls.stageId);
                                  return (
                                    <option key={opt.cls.id} value={opt.cls.id}>
                                      {opt.cls.name} ({opt.stageName})
                                      {isOutOfStageScope ? ' — خارج مراحل إشرافه' : ''}
                                    </option>
                                  );
                                })}
                              </select>
                              {info.user.role !== 'admin' &&
                                info.user.permissionScope === 'stage_wide' &&
                                currentAction.targetClassId &&
                                !classAnalysis.availableTargetClasses.some(
                                  (opt) =>
                                    opt.cls.id === currentAction.targetClassId &&
                                    (info.user.assignedStageIds || []).includes(opt.cls.stageId)
                                ) && (
                                  <p className="text-[11px] font-semibold text-red-700 bg-red-50 border border-red-200 rounded-lg p-2">
                                    تنبيه الصلاحيات: هذا الخادم يملك صلاحية «إشراف كامل على المرحلة» ولا يمكن إعادة إسناده لفصل منفرد في مرحلة أخرى حتى لا تتوسع صلاحياته تلقائيًا؛ اختر فصلًا ضمن مرحلة يشرف عليها أو أزل إسناد هذا الفصل، أو عدّل نطاقه من إدارة الخدام.
                                  </p>
                                )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ================= STAGE MODE RESOLUTION ================= */}
          {mode === 'stage' && stageAnalysis && stagePlan && (
            <div className="space-y-4">
              {/* Step 1: Child Classes */}
              <div className="rounded-xl border border-slate-200 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                    <BookOpen className="w-4 h-4 text-amber-600" />
                    1. معالجة الفصول التابعة للمرحلة ({stageAnalysis.childClasses.length})
                  </h4>

                  {stageAnalysis.childClasses.length > 0 &&
                    stageAnalysis.availableTargetStages.length > 0 && (
                      <select
                        value=""
                        onChange={(e) => handleMoveAllChildClassesToStage(e.target.value)}
                        className="p-1.5 rounded-lg border border-slate-300 text-[11px] bg-white font-semibold"
                        aria-label="نقل جميع الفصول التابعة دفعة واحدة"
                      >
                        <option value="">إجراء سريع: نقل كل الفصول إلى مرحلة...</option>
                        {stageAnalysis.availableTargetStages.map((s) => (
                          <option key={s.id} value={s.id}>
                            نقل جميع الفصول إلى: {s.name}
                          </option>
                        ))}
                      </select>
                    )}
                </div>

                {stageAnalysis.childClasses.length === 0 ? (
                  <p className="text-xs text-emerald-700 font-semibold flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4" />
                    لا توجد فصول تابعة لهذه المرحلة.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {stageAnalysis.childClasses.map((child) => {
                      const classAction = stagePlan.classActions[child.cls.id];
                      const isExpanded = Boolean(expandedChildStudentLists[child.cls.id]);

                      return (
                        <div
                          key={child.cls.id}
                          className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <div className="font-bold text-xs text-slate-900">
                                فصل: {child.cls.name}
                              </div>
                              <div className="text-[11px] text-slate-600 mt-0.5">
                                {child.students.length} مخدوم ({child.activeStudentCount} نشط +{' '}
                                {child.inactiveStudentCount} غير نشط) •{' '}
                                {child.assignedServants.length} خادم •{' '}
                                {child.attendanceRecords.length} كشف حضور
                              </div>
                            </div>

                            {child.students.length > 0 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedChildStudentLists((prev) => ({
                                    ...prev,
                                    [child.cls.id]: !prev[child.cls.id],
                                  }))
                                }
                                className="text-[11px] font-bold text-slate-600 hover:text-slate-900 flex items-center gap-1"
                              >
                                <span>{isExpanded ? 'إخفاء القائمة' : 'عرض الأسماء'}</span>
                                {isExpanded ? (
                                  <ChevronUp className="w-3.5 h-3.5" />
                                ) : (
                                  <ChevronDown className="w-3.5 h-3.5" />
                                )}
                              </button>
                            )}
                          </div>

                          {isExpanded && (
                            <div className="max-h-36 overflow-y-auto rounded-lg border border-slate-200 bg-white p-2 space-y-1">
                              {child.students.map((st) => (
                                <div
                                  key={st.id}
                                  className="flex items-center justify-between text-[11px] px-2 py-0.5 border-b border-slate-100 last:border-none"
                                >
                                  <span className="font-medium text-slate-800">{st.fullName}</span>
                                  <span
                                    className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                                      st.isActive
                                        ? 'bg-emerald-50 text-emerald-700'
                                        : 'bg-slate-100 text-slate-600'
                                    }`}
                                  >
                                    {st.isActive ? 'نشط' : 'غير نشط'}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}

                          {/* Choice: Move class OR Delete class */}
                          <div className="flex flex-col sm:flex-row gap-2">
                            <button
                              type="button"
                              disabled={stageAnalysis.availableTargetStages.length === 0}
                              onClick={() => handleSelectChildClassMode(child.cls.id, 'move_to_stage')}
                              className={`flex-1 px-3 py-2 rounded-lg border text-xs font-bold text-right transition-all disabled:opacity-40 ${
                                classAction?.action === 'move_to_stage'
                                  ? 'bg-sky-700 text-white border-sky-700'
                                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                              }`}
                            >
                              نقل الفصل إلى مرحلة أخرى (مع كل مخدوميه وخدامه)
                            </button>

                            <button
                              type="button"
                              onClick={() => handleSelectChildClassMode(child.cls.id, 'delete_class')}
                              className={`flex-1 px-3 py-2 rounded-lg border text-xs font-bold text-right transition-all ${
                                classAction?.action === 'delete_class'
                                  ? 'bg-red-700 text-white border-red-700'
                                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                              }`}
                            >
                              حذف هذا الفصل أيضًا بعد معالجة ارتباطاته
                            </button>
                          </div>

                          {classAction?.action === 'move_to_stage' && (
                            <select
                              value={classAction.targetStageId || ''}
                              onChange={(e) =>
                                setStagePlan({
                                  ...stagePlan,
                                  classActions: {
                                    ...stagePlan.classActions,
                                    [child.cls.id]: {
                                      action: 'move_to_stage',
                                      targetStageId: e.target.value,
                                    },
                                  },
                                })
                              }
                              className="w-full p-2 rounded-lg border border-sky-300 bg-white text-xs"
                            >
                              <option value="">-- اختر المرحلة البديلة لنقل الفصل --</option>
                              {stageAnalysis.availableTargetStages.map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.name}
                                </option>
                              ))}
                            </select>
                          )}

                          {classAction?.action === 'delete_class' && (
                            <div className="rounded-lg border border-red-200 bg-white p-3 space-y-3">
                              {/* Child class students resolution */}
                              {child.students.length > 0 && (
                                <div className="space-y-1.5">
                                  <label className="block text-[11px] font-bold text-slate-700">
                                    نقل مخدومي فصل «{child.cls.name}» ({child.students.length}) إلى:
                                  </label>
                                  <select
                                    value={(() => {
                                      const first =
                                        classAction.studentTargets[child.students[0].id] || '';
                                      const same = child.students.every(
                                        (s) => classAction.studentTargets[s.id] === first
                                      );
                                      return same ? first : '';
                                    })()}
                                    onChange={(e) =>
                                      handleSetChildDeleteBulkStudents(
                                        child.cls.id,
                                        child.students,
                                        e.target.value
                                      )
                                    }
                                    className="w-full p-2 rounded-lg border border-slate-300 text-xs bg-white"
                                  >
                                    <option value="">-- اختر فصل وجهة باقٍ لنقل المخدومين --</option>
                                    {survivingStageClasses
                                      .filter((opt) => opt.cls.id !== child.cls.id)
                                      .map((opt) => (
                                        <option key={opt.cls.id} value={opt.cls.id}>
                                          {opt.cls.name} ({opt.stageName})
                                        </option>
                                      ))}
                                  </select>

                                  {child.students.length > 1 && (
                                    <details className="text-[11px]">
                                      <summary className="cursor-pointer font-bold text-amber-700 py-1">
                                        توزيع فردي لكل مخدوم في فصل «{child.cls.name}»
                                      </summary>
                                      <div className="mt-1.5 max-h-40 overflow-y-auto space-y-1.5 p-2 rounded bg-slate-50 border border-slate-200">
                                        {child.students.map((st) => (
                                          <div
                                            key={st.id}
                                            className="flex items-center justify-between gap-2"
                                          >
                                            <span className="font-medium text-slate-800 truncate">
                                              {st.fullName} ({st.isActive ? 'نشط' : 'غير نشط'})
                                            </span>
                                            <select
                                              value={classAction.studentTargets[st.id] || ''}
                                              onChange={(e) =>
                                                handleSetChildDeleteSingleStudent(
                                                  child.cls.id,
                                                  st.id,
                                                  e.target.value
                                                )
                                              }
                                              className="p-1 rounded border border-slate-300 text-[11px] bg-white max-w-[200px]"
                                            >
                                              <option value="">-- اختر الفصل --</option>
                                              {survivingStageClasses
                                                .filter((opt) => opt.cls.id !== child.cls.id)
                                                .map((opt) => (
                                                  <option key={opt.cls.id} value={opt.cls.id}>
                                                    {opt.cls.name} ({opt.stageName})
                                                  </option>
                                                ))}
                                            </select>
                                          </div>
                                        ))}
                                      </div>
                                    </details>
                                  )}
                                </div>
                              )}

                              {/* Child class servants resolution */}
                              {child.assignedServants.length > 0 && (
                                <div className="space-y-2 pt-2 border-t border-slate-100">
                                  <div className="flex items-center justify-between">
                                    <span className="text-[11px] font-bold text-slate-700">
                                      خدام فصل «{child.cls.name}» ({child.assignedServants.length}):
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const next: Record<string, ServantClassAction> = {};
                                        for (const s of child.assignedServants) {
                                          next[s.user.id] = { action: 'remove_assignment' };
                                        }
                                        setStagePlan({
                                          ...stagePlan,
                                          classActions: {
                                            ...stagePlan.classActions,
                                            [child.cls.id]: {
                                              ...classAction,
                                              servantActions: next,
                                            },
                                          },
                                        });
                                      }}
                                      className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700"
                                    >
                                      إزالة إسناد الفصل للجميع
                                    </button>
                                  </div>

                                  {child.assignedServants.map((sInfo) => {
                                    const sAct = classAction.servantActions[sInfo.user.id];
                                    const isStageWideServant =
                                      sInfo.user.role !== 'admin' &&
                                      sInfo.user.permissionScope === 'stage_wide';
                                    const postStageIds = new Set(
                                      (sInfo.user.assignedStageIds || []).filter(
                                        (sid) => sid !== targetStage?.id
                                      )
                                    );
                                    const stageServantAct = stagePlan.servantActions[sInfo.user.id];
                                    if (
                                      stageServantAct?.action === 'reassign_to_stage' &&
                                      stageServantAct.targetStageId
                                    ) {
                                      postStageIds.add(stageServantAct.targetStageId);
                                    }
                                    const isOptPermittedForStageWide = (optCls: ClassRoom) => {
                                      if (!isStageWideServant) return true;
                                      const childAct = stagePlan.classActions[optCls.id];
                                      const destStage =
                                        childAct?.action === 'move_to_stage' && childAct.targetStageId
                                          ? childAct.targetStageId
                                          : optCls.stageId;
                                      return postStageIds.has(destStage);
                                    };
                                    const selectedOpt = survivingStageClasses.find(
                                      (opt) => opt.cls.id === sAct?.targetClassId
                                    );

                                    return (
                                      <div
                                        key={sInfo.user.id}
                                        className="p-2 rounded-lg bg-slate-50 border border-slate-200 space-y-1.5"
                                      >
                                        <div className="flex items-center justify-between text-[11px] gap-1.5 flex-wrap">
                                          <span className="font-bold text-slate-900">
                                            {sInfo.user.name}{' '}
                                            <span className="font-normal text-slate-500">
                                              ({sInfo.user.isActive ? 'نشط' : 'غير نشط'} •{' '}
                                              {formatServantSourceLabel(sInfo)})
                                            </span>
                                          </span>
                                          {sInfo.user.role !== 'admin' && (
                                            <span
                                              className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                                isStageWideServant
                                                  ? 'bg-amber-100 text-amber-900 border border-amber-300'
                                                  : 'bg-sky-50 text-sky-800 border border-sky-200'
                                              }`}
                                            >
                                              {isStageWideServant
                                                ? 'إشراف كامل على المرحلة'
                                                : 'فصول محددة'}
                                            </span>
                                          )}
                                        </div>
                                        <div className="flex flex-wrap gap-1.5">
                                          <button
                                            type="button"
                                            onClick={() =>
                                              handleSetChildDeleteServantAction(
                                                child.cls.id,
                                                sInfo.user.id,
                                                { action: 'remove_assignment' }
                                              )
                                            }
                                            className={`px-2.5 py-1 rounded border text-[11px] font-bold ${
                                              sAct?.action === 'remove_assignment'
                                                ? 'bg-slate-900 text-white border-slate-900'
                                                : 'bg-white text-slate-700 border-slate-300'
                                            }`}
                                          >
                                            إزالة إسناد الفصل فقط
                                          </button>
                                          <button
                                            type="button"
                                            disabled={survivingStageClasses.length === 0}
                                            onClick={() => {
                                              const eligible = survivingStageClasses.filter(
                                                (opt) =>
                                                  opt.cls.id !== child.cls.id &&
                                                  isOptPermittedForStageWide(opt.cls)
                                              );
                                              handleSetChildDeleteServantAction(
                                                child.cls.id,
                                                sInfo.user.id,
                                                {
                                                  action: 'reassign_to_class',
                                                  targetClassId:
                                                    sAct?.targetClassId ||
                                                    eligible[0]?.cls.id ||
                                                    '',
                                                }
                                              );
                                            }}
                                            className={`px-2.5 py-1 rounded border text-[11px] font-bold disabled:opacity-40 ${
                                              sAct?.action === 'reassign_to_class'
                                                ? 'bg-amber-600 text-white border-amber-600'
                                                : 'bg-white text-slate-700 border-slate-300'
                                            }`}
                                          >
                                            إعادة إسناد لفصل آخر
                                          </button>
                                        </div>
                                        {sAct?.action === 'reassign_to_class' && (
                                          <div className="space-y-1">
                                            <select
                                              value={sAct.targetClassId || ''}
                                              onChange={(e) =>
                                                handleSetChildDeleteServantAction(
                                                  child.cls.id,
                                                  sInfo.user.id,
                                                  {
                                                    action: 'reassign_to_class',
                                                    targetClassId: e.target.value,
                                                  }
                                                )
                                              }
                                              className="w-full p-1.5 rounded border border-amber-300 bg-white text-[11px]"
                                            >
                                              <option value="">-- اختر الفصل البديل --</option>
                                              {survivingStageClasses
                                                .filter((opt) => opt.cls.id !== child.cls.id)
                                                .map((opt) => (
                                                  <option key={opt.cls.id} value={opt.cls.id}>
                                                    {opt.cls.name} ({opt.stageName})
                                                    {!isOptPermittedForStageWide(opt.cls)
                                                      ? ' — خارج مراحل إشرافه'
                                                      : ''}
                                                  </option>
                                                ))}
                                            </select>
                                            {isStageWideServant &&
                                              selectedOpt &&
                                              !isOptPermittedForStageWide(selectedOpt.cls) && (
                                                <p className="text-[10px] font-semibold text-red-700 bg-red-50 border border-red-200 rounded p-1.5">
                                                  خادم بإشراف كامل على المرحلة: يجب اختيار «إزالة إسناد الفصل» أو منحه صلاحية المرحلة البديلة صراحةً في خطوة صلاحيات المرحلة أدناه.
                                                </p>
                                              )}
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Step 2: Direct unclassed stage students */}
              {stageAnalysis.directUnclassedStudents.length > 0 && (
                <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                      <ArrowLeftRight className="w-4 h-4 text-amber-600" />
                      2. مخدومون مرتبطون بالمرحلة مباشرة بدون فصل قائم (
                      {stageAnalysis.directUnclassedStudents.length})
                    </h4>
                    <button
                      type="button"
                      onClick={() => setShowDirectStudentsIndividually((v) => !v)}
                      className="text-[11px] font-bold text-amber-800 underline"
                    >
                      {showDirectStudentsIndividually ? 'إخفاء القائمة الفردية' : 'عرض/توزيع فردي'}
                    </button>
                  </div>

                  <select
                    value={(() => {
                      const list = stageAnalysis.directUnclassedStudents;
                      const first = stagePlan.directStudentTargets[list[0].id] || '';
                      return list.every((s) => stagePlan.directStudentTargets[s.id] === first)
                        ? first
                        : '';
                    })()}
                    onChange={(e) => handleSetAllDirectStudentsTarget(e.target.value)}
                    className="w-full p-2.5 rounded-xl border border-amber-300 bg-white text-xs"
                  >
                    <option value="">-- اختر فصل وجهة لنقل المخدومين المرتبطين مباشرة --</option>
                    {survivingStageClasses.map((opt) => (
                      <option key={opt.cls.id} value={opt.cls.id}>
                        {opt.cls.name} ({opt.stageName})
                      </option>
                    ))}
                  </select>

                  {showDirectStudentsIndividually && (
                    <div className="max-h-44 overflow-y-auto space-y-1.5 rounded-lg border border-amber-200 bg-white p-2">
                      {stageAnalysis.directUnclassedStudents.map((st) => (
                        <div key={st.id} className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-slate-800">
                            {st.fullName} ({st.isActive ? 'نشط' : 'غير نشط'})
                          </span>
                          <select
                            value={stagePlan.directStudentTargets[st.id] || ''}
                            onChange={(e) =>
                              setStagePlan({
                                ...stagePlan,
                                directStudentTargets: {
                                  ...stagePlan.directStudentTargets,
                                  [st.id]: e.target.value,
                                },
                              })
                            }
                            className="p-1.5 rounded border border-slate-300 text-[11px] bg-white min-w-[180px]"
                          >
                            <option value="">-- اختر الفصل --</option>
                            {survivingStageClasses.map((opt) => (
                              <option key={opt.cls.id} value={opt.cls.id}>
                                {opt.cls.name} ({opt.stageName})
                              </option>
                            ))}
                          </select>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Step 3: Stage-level user permissions */}
              <div className="rounded-xl border border-slate-200 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                    <UserCheck className="w-4 h-4 text-indigo-600" />
                    {stageAnalysis.directUnclassedStudents.length > 0 ? '3.' : '2.'} صلاحيات الخدام على مستوى هذه المرحلة ({stageAnalysis.assignedStageUsers.length})
                  </h4>

                  {stageAnalysis.assignedStageUsers.length > 0 && (
                    <button
                      type="button"
                      onClick={handleRemoveAllStageServantAssignments}
                      className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700"
                    >
                      إزالة صلاحية هذه المرحلة للجميع مع حفظ حساباتهم
                    </button>
                  )}
                </div>

                {stageAnalysis.assignedStageUsers.length === 0 ? (
                  <p className="text-xs text-emerald-700 font-semibold flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4" />
                    لا توجد صلاحيات مرحلة مرتبطة مباشرة بهذا المعرّف.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {stageAnalysis.assignedStageUsers.map((u) => {
                      const sAct = stagePlan.servantActions[u.id];
                      return (
                        <div
                          key={u.id}
                          className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2"
                        >
                          <div className="flex items-center justify-between text-xs gap-2 flex-wrap">
                            <span className="font-bold text-slate-900">{u.name}</span>
                            <div className="flex items-center gap-1.5">
                              {u.role !== 'admin' && (
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                    u.permissionScope === 'stage_wide'
                                      ? 'bg-amber-100 text-amber-900 border border-amber-300'
                                      : 'bg-sky-50 text-sky-800 border border-sky-200'
                                  }`}
                                >
                                  {u.permissionScope === 'stage_wide'
                                    ? 'إشراف كامل على المرحلة'
                                    : 'فصول محددة فقط'}
                                </span>
                              )}
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                  u.isActive
                                    ? 'bg-emerald-50 text-emerald-700'
                                    : 'bg-slate-200 text-slate-700'
                                }`}
                              >
                                {u.isActive ? 'نشط' : 'غير نشط'}
                              </span>
                            </div>
                          </div>

                          <div className="flex flex-col sm:flex-row gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                handleSetStageServantAction(u.id, { action: 'remove_assignment' })
                              }
                              className={`flex-1 px-3 py-2 rounded-lg border text-xs font-bold text-right ${
                                sAct?.action === 'remove_assignment'
                                  ? 'bg-slate-900 text-white border-slate-900'
                                  : 'bg-white text-slate-700 border-slate-300'
                              }`}
                            >
                              إزالة إسناد هذه المرحلة فقط (تبقى باقي الصلاحيات)
                            </button>

                            <button
                              type="button"
                              disabled={stageAnalysis.availableTargetStages.length === 0}
                              onClick={() =>
                                handleSetStageServantAction(u.id, {
                                  action: 'reassign_to_stage',
                                  targetStageId:
                                    sAct?.targetStageId ||
                                    stageAnalysis.availableTargetStages[0]?.id ||
                                    '',
                                })
                              }
                              className={`flex-1 px-3 py-2 rounded-lg border text-xs font-bold text-right disabled:opacity-40 ${
                                sAct?.action === 'reassign_to_stage'
                                  ? 'bg-amber-600 text-white border-amber-600'
                                  : 'bg-white text-slate-700 border-slate-300'
                              }`}
                            >
                              إعادة إسناد إلى مرحلة أخرى
                            </button>
                          </div>

                          {sAct?.action === 'reassign_to_stage' && (
                            <select
                              value={sAct.targetStageId || ''}
                              onChange={(e) =>
                                handleSetStageServantAction(u.id, {
                                  action: 'reassign_to_stage',
                                  targetStageId: e.target.value,
                                })
                              }
                              className="w-full p-2 rounded-lg border border-amber-300 bg-white text-xs"
                            >
                              <option value="">-- اختر المرحلة البديلة للخادم --</option>
                              {stageAnalysis.availableTargetStages.map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.name}
                                </option>
                              ))}
                            </select>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 2. Clear Summary: What will be deleted vs What stays preserved */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 space-y-1.5">
              <h4 className="font-bold text-red-900 flex items-center gap-1.5">
                <Trash2 className="w-4 h-4 text-red-600" />
                ما سيتم حذفه نهائيًا:
              </h4>
              <ul className="list-disc list-inside text-red-800 space-y-0.5 text-[11px]">
                {mode === 'stage' ? (
                  <>
                    <li>بطاقة المرحلة «{targetTitle}» فقط.</li>
                    {stageAnalysis!.childClasses
                      .filter((c) => stagePlan!.classActions[c.cls.id]?.action === 'delete_class')
                      .map((c) => (
                        <li key={c.cls.id}>الفصل التابع «{c.cls.name}» (حسب اختيارك).</li>
                      ))}
                  </>
                ) : (
                  <li>بطاقة الفصل «{targetTitle}» فقط.</li>
                )}
              </ul>
            </div>

            <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 space-y-1.5">
              <h4 className="font-bold text-emerald-900 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
                ما سيبقى محفوظًا 100% دون فقد أو تكرار:
              </h4>
              <ul className="list-disc list-inside text-emerald-800 space-y-0.5 text-[11px]">
                <li>جميع ملفات المخدومين ({totalStudents}) بمعرّفاتها الأصلية.</li>
                <li>جميع حسابات الخدام وباقي صلاحياتهم دون أي حذف.</li>
                <li>جميع سجلات الحضور ({attendanceCount}) والافتقاد ({visitationCount}) بأسمائها التاريخية.</li>
                <li>سجل التنقلات والترقيات السابق ({transferRefCount}) مضافًا إليه توثيق النقل الجديد.</li>
              </ul>
            </div>
          </div>

          {/* 3. Validation Checklist, Atomic Batch Limit Check, or Final Confirmation Gate */}
          {!activeValidation.valid ? (
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-300 space-y-2">
              <div className="text-xs font-bold text-amber-950 flex items-center gap-1.5">
                <History className="w-4 h-4 text-amber-700" />
                تبقى ({activeValidation.unresolvedStepsCount}) خطوة لمعالجة الارتباطات قبل إتاحة زر «تأكيد الحذف النهائي»:
              </div>
              <ul className="list-disc list-inside text-[11px] text-amber-900 space-y-1">
                {activeValidation.errors.slice(0, 6).map((err, idx) => (
                  <li key={idx}>{err}</li>
                ))}
                {activeValidation.errors.length > 6 && (
                  <li>وعدد {activeValidation.errors.length - 6} خطوات أخرى...</li>
                )}
              </ul>
            </div>
          ) : exceedsAtomicBatchLimit && batchSafety ? (
            <div className="p-4 rounded-xl bg-red-50 border-2 border-red-300 space-y-2">
              <div className="text-xs font-bold text-red-950 flex items-center gap-1.5">
                <ShieldAlert className="w-4 h-4 text-red-700 shrink-0" />
                <span>
                  يتجاوز عدد العمليات الهيكلية المترابطة ({batchSafety.atomicStructuralCount} عملية) الحد الآمن للدفعة الذرية الواحدة ({SAFE_ATOMIC_BATCH_LIMIT} عملية).
                </span>
              </div>
              <p className="text-[11px] text-red-900 leading-relaxed">
                حفاظًا على سلامة البيانات ومنع أي تجزئة أو تنفيذ جزئي بين الفصول والمخدومين وصلاحيات الخدام، لا يُسمح بتقسيم هذه الخطوة. يرجى أولًا نقل جزء من المخدومين أو نقل بعض الفصول لمرحلة أخرى على دفعات أصغر من شاشة الإدارة، ثم العودة لإتمام الحذف.
              </p>
            </div>
          ) : (
            <div className="p-4 rounded-xl bg-red-50/70 border border-red-200 space-y-2.5">
              <div className="text-xs font-bold text-emerald-800 flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                <span>
                  تم التحقق: جميع الارتباطات معالجة بالكامل وجاهزة للتنفيذ الذري الآمن
                  {batchSafety
                    ? ` (${batchSafety.atomicStructuralCount} / ${SAFE_ATOMIC_BATCH_LIMIT} عملية هيكلية في دفعة واحدة${batchSafety.preparatorySnapshotCount > 0 ? ` + ${batchSafety.preparatorySnapshotCount} توثيق تاريخي تمهيدي` : ''}).`
                    : '.'}
                </span>
              </div>
              <label className="flex items-start gap-2.5 cursor-pointer text-xs text-slate-900 font-bold pt-1">
                <input
                  type="checkbox"
                  checked={finalConfirmed}
                  onChange={(e) => setFinalConfirmed(e.target.checked)}
                  className="mt-0.5 rounded text-red-600 focus:ring-red-500"
                />
                <span>
                  أؤكد أنني راجعت خطة نقل المخدومين وإعادة توزيع صلاحيات الخدام، وأوافق على تنفيذ الحذف النهائي لـ «{targetTitle}» مع الاحتفاظ الكامل بالتاريخ والسجلات.
                </span>
              </label>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div>
            {mode === 'stage' && onDeactivateStage && targetStage?.isActive !== false && (
              <button
                type="button"
                disabled={isSubmitting || !isOnline}
                onClick={handleDeactivate}
                className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5"
              >
                <PowerOff className="w-4 h-4" />
                <span>تعطيل المرحلة بدل الحذف</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs font-bold"
            >
              إلغاء
            </button>

            {activeValidation.valid && !exceedsAtomicBatchLimit && (
              <button
                type="button"
                disabled={!isOnline || !finalConfirmed || isSubmitting}
                onClick={handleConfirm}
                className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs font-bold flex items-center gap-1.5 shadow-sm"
              >
                <Trash2 className="w-4 h-4" />
                <span>{isSubmitting ? 'جاري التنفيذ...' : 'تأكيد الحذف النهائي'}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
