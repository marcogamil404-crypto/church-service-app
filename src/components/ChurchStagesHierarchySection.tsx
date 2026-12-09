import React, { useMemo, useState } from 'react';
import { ClassRoom, Stage, Student } from '../types/church.ts';
import {
  buildStageRosterHierarchy,
  ClassRosterGroup,
  normalizeStudentGender,
} from '../utils/stageRosterLogic.ts';
import {
  ArrowLeft,
  BookOpen,
  ChevronDown,
  Clock,
  Layers,
  User,
  UserRound,
  Users,
} from 'lucide-react';

interface ChurchStagesHierarchySectionProps {
  stages: Stage[];
  classes: ClassRoom[];
  students: Student[];
  onManageStages: () => void;
}

export const ChurchStagesHierarchySection: React.FC<ChurchStagesHierarchySectionProps> = ({
  stages,
  classes,
  students,
  onManageStages,
}) => {
  const [expandedClassIds, setExpandedClassIds] = useState<Record<string, boolean>>({});

  const hierarchy = useMemo(
    () => buildStageRosterHierarchy({ stages, classes, students }),
    [stages, classes, students]
  );

  const totalClassesCount = useMemo(
    () => hierarchy.stageGroups.reduce((sum, group) => sum + group.classCount, 0),
    [hierarchy.stageGroups]
  );

  const toggleClassExpansion = (classId: string) => {
    setExpandedClassIds((prev) => ({
      ...prev,
      [classId]: !prev[classId],
    }));
  };

  const renderGenderIcon = (rawGender: unknown) => {
    const gender = normalizeStudentGender(rawGender);
    if (gender === 'male') {
      return <User className="w-4 h-4 shrink-0 text-[#3985C9]" aria-label="ولد" />;
    }
    if (gender === 'female') {
      return <UserRound className="w-4 h-4 shrink-0 text-[#C47AAB]" aria-label="بنت" />;
    }
    return <User className="w-4 h-4 shrink-0 text-slate-400" aria-label="غير محدد النوع" />;
  };

  const renderClassCard = (clsGroup: ClassRosterGroup) => {
    const isExpanded = Boolean(expandedClassIds[clsGroup.id]);
    const panelId = `stage-class-panel-${clsGroup.id}`;

    return (
      <div
        key={clsGroup.id}
        className={`rounded-xl border transition-colors ${
          isExpanded
            ? 'bg-[#F4F6F8] border-slate-300'
            : 'bg-[#F4F6F8] border-slate-200/90 hover:bg-[#EEF1F5] hover:border-slate-300/90'
        }`}
      >
        <button
          type="button"
          onClick={() => toggleClassExpansion(clsGroup.id)}
          aria-expanded={isExpanded}
          aria-controls={panelId}
          className="w-full px-4 py-3.5 min-h-[48px] flex items-center justify-between gap-3 text-right rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60 cursor-pointer"
        >
          <span className="text-sm font-bold text-slate-800 leading-snug text-right">
            {clsGroup.name}
          </span>

          <span className="shrink-0 flex items-center gap-2">
            <span className="text-xs font-semibold text-[#64748B] tabular-nums whitespace-nowrap">
              {clsGroup.studentCount} مخدوم
            </span>
            <ChevronDown
              className={`w-4 h-4 text-slate-400 transition-transform duration-200 ${
                isExpanded ? 'rotate-180 text-slate-700' : ''
              }`}
              aria-hidden="true"
            />
          </span>
        </button>

        {isExpanded && (
          <div
            id={panelId}
            className="border-t border-slate-200/80 px-4 py-2.5"
          >
            {clsGroup.students.length === 0 ? (
              <p className="py-2 text-xs text-slate-500">
                لا يوجد مخدومون مسجلون في هذا الفصل حاليًا.
              </p>
            ) : (
              <ul
                className="divide-y divide-slate-200/70"
                aria-label={`قائمة مخدومي ${clsGroup.name}`}
              >
                {clsGroup.students.map((student) => (
                  <li
                    key={student.id}
                    className="py-2 flex items-center gap-2.5 text-right"
                  >
                    {renderGenderIcon(student.gender)}
                    <span className="text-[13px] sm:text-sm font-medium text-slate-800 leading-relaxed break-words">
                      {student.fullName}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <section
      aria-labelledby="church-stages-heading"
      className="bg-white rounded-2xl border border-slate-200 shadow-sm text-right overflow-hidden"
    >
      {/* Section Header */}
      <div className="p-5 sm:p-6 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2
            id="church-stages-heading"
            className="text-base sm:text-lg font-bold text-slate-900 flex items-center gap-2"
          >
            <Layers className="w-5 h-5 text-amber-600 shrink-0" />
            <span>مراحل مدارس الأحد والخدمة بالكنيسة</span>
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            خدمة متكاملة تحت رعاية قداسة البابا ونيافة المطران
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <span className="text-xs text-[#64748B] font-medium tabular-nums">
            {hierarchy.stageGroups.length} مراحل · {totalClassesCount} فصل ·{' '}
            {hierarchy.totalActiveStudents} مخدوم
          </span>

          <button
            type="button"
            onClick={onManageStages}
            className="text-xs text-amber-700 hover:text-amber-800 font-bold flex items-center gap-1 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60 rounded-lg py-1"
          >
            <span>إدارة المراحل والفصول</span>
            <ArrowLeft className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Stages & Nested Classrooms */}
      <div className="p-4 sm:p-6 space-y-5">
        {hierarchy.stageGroups.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-[#F4F6F8] p-6 text-center text-xs text-slate-600">
            لا توجد مراحل مسجلة للعرض حاليًا.
          </div>
        ) : (
          hierarchy.stageGroups.map((stageGroup) => {
            const { stage } = stageGroup;
            return (
              <div
                key={stage.id}
                className="rounded-2xl border border-slate-200 bg-white overflow-hidden"
              >
                {/* Stage Header: Church Navy with subtle gold accents */}
                <div className="bg-slate-900 px-4 py-3.5 sm:px-5 border-b border-amber-500/30 flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <BookOpen
                      className="w-4 h-4 text-amber-400 shrink-0"
                      aria-hidden="true"
                    />
                    <h3 className="text-sm sm:text-base font-bold text-amber-50 leading-snug">
                      {stage.name}
                    </h3>
                    {(stage.meetingDay || stage.meetingTime) && (
                      <span className="text-[11px] text-slate-300/90 flex items-center gap-1">
                        <span aria-hidden="true" className="hidden sm:inline text-amber-400/70">
                          ·
                        </span>
                        <Clock className="w-3 h-3 text-amber-400/80 shrink-0" />
                        <span>
                          {stage.meetingDay} {stage.meetingTime}
                        </span>
                      </span>
                    )}
                  </div>

                  <div className="text-xs font-semibold text-slate-300 tabular-nums whitespace-nowrap flex items-center gap-2">
                    <span className="text-amber-200/90">
                      {stageGroup.totalStudentCount} مخدوم
                    </span>
                    <span aria-hidden="true" className="text-slate-500">
                      ·
                    </span>
                    <span>{stageGroup.classCount} فصل</span>
                  </div>
                </div>

                {/* Stage Statistics Cards (always visible directly below stage header) */}
                <div
                  className="px-3.5 pt-3.5 sm:px-4 sm:pt-4 bg-white"
                  aria-label={`إحصائيات ${stage.name}`}
                >
                  <div className="grid grid-cols-3 gap-2 sm:gap-3">
                    <div className="rounded-xl border border-[#3985C9]/25 bg-[#F7FAFD] px-3 py-2.5 sm:px-4 sm:py-3 flex flex-col justify-between gap-1">
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="text-[11px] sm:text-xs font-semibold text-slate-600">
                          الأولاد
                        </span>
                        <User
                          className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#3985C9] shrink-0"
                          aria-hidden="true"
                        />
                      </div>
                      <div
                        data-stat="boys"
                        className="text-xl sm:text-2xl font-extrabold text-[#3985C9] tabular-nums leading-tight"
                      >
                        {stageGroup.boysCount}
                      </div>
                    </div>

                    <div className="rounded-xl border border-[#C47AAB]/30 bg-[#FDF9FC] px-3 py-2.5 sm:px-4 sm:py-3 flex flex-col justify-between gap-1">
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="text-[11px] sm:text-xs font-semibold text-slate-600">
                          البنات
                        </span>
                        <UserRound
                          className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#C47AAB] shrink-0"
                          aria-hidden="true"
                        />
                      </div>
                      <div
                        data-stat="girls"
                        className="text-xl sm:text-2xl font-extrabold text-[#C47AAB] tabular-nums leading-tight"
                      >
                        {stageGroup.girlsCount}
                      </div>
                    </div>

                    <div className="rounded-xl border border-slate-200/90 bg-[#F4F6F8] px-3 py-2.5 sm:px-4 sm:py-3 flex flex-col justify-between gap-1">
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="text-[11px] sm:text-xs font-semibold text-[#64748B]">
                          الإجمالي
                        </span>
                        <Users
                          className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-slate-600 shrink-0"
                          aria-hidden="true"
                        />
                      </div>
                      <div
                        data-stat="total"
                        className="text-xl sm:text-2xl font-extrabold text-slate-900 tabular-nums leading-tight"
                      >
                        {stageGroup.totalStudentCount}
                      </div>
                    </div>
                  </div>

                  {stageGroup.unspecifiedGenderCount > 0 && (
                    <p className="mt-2 text-[11px] text-[#64748B] font-medium">
                      يشمل الإجمالي {stageGroup.unspecifiedGenderCount} مخدوم بدون نوع محدد
                    </p>
                  )}
                </div>

                {/* Classes Grid */}
                <div className="p-3.5 sm:p-4 bg-white">
                  {stageGroup.classes.length === 0 ? (
                    <p className="text-xs text-slate-500 py-3 px-2">
                      لا توجد فصول مضافة لهذه المرحلة بعد.
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-start">
                      {stageGroup.classes.map((clsGroup) => renderClassCard(clsGroup))}
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}

        {/* Fallback bucket rendered ONLY if active students lack both valid stageId and classId */}
        {hierarchy.unassignedStageStudents.length > 0 && (
          <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
            <div className="bg-slate-900 px-4 py-3.5 sm:px-5 border-b border-amber-500/30 flex items-center justify-between gap-2.5">
              <h3 className="text-sm sm:text-base font-bold text-amber-50">
                مخدومون غير مرتبطين بمرحلة أو فصل محدد
              </h3>
              <span className="text-xs font-semibold text-amber-200/90 tabular-nums">
                {hierarchy.unassignedStageStudents.length} مخدوم
              </span>
            </div>
            <div className="p-3.5 sm:p-4">
              {renderClassCard({
                id: '__unassigned_stage_students',
                name: 'قائمة المخدومين غير المصنفين',
                stageId: '',
                students: hierarchy.unassignedStageStudents,
                studentCount: hierarchy.unassignedStageStudents.length,
                isFallbackGroup: true,
              })}
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
