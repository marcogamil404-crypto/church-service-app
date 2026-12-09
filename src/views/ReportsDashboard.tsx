import React, { useMemo, useState } from 'react';
import { useChurch } from '../context/ChurchContext.tsx';
import {
  calculateAttendanceStats,
  calculateStudentAttendanceMetrics,
  getAgeFromBirthDate,
} from '../utils/churchLogic.ts';
import {
  buildStudentDataIssuesReport,
  DATA_ISSUES_REPORT_TITLE,
  getDataIssueCategoryArabicLabel,
  getDataIssueFieldArabicLabel,
} from '../utils/dataValidationLogic.ts';
import {
  BarChart3,
  Award,
  Cake,
  TrendingUp,
  Printer,
  Calendar,
  Users,
  CheckCircle,
  Clock,
  Sparkles,
  UserCheck,
  ShieldCheck,
  AlertCircle,
  AlertTriangle,
  Edit2,
  UserCog,
  HeartHandshake,
} from 'lucide-react';

export const ReportsDashboard: React.FC = () => {
  const {
    stages,
    classes,
    students,
    attendanceRecords,
    users,
    people,
    families,
    ministries,
    events,
    financialRecords,
    assets,
    tasks,
    currentUser,
    openStudentForEdit,
  } = useChurch();

  const [issuesFilter, setIssuesFilter] = useState<'all' | 'missing' | 'invalid' | 'warning'>('all');
  const dataIssuesReport = useMemo(
    () => buildStudentDataIssuesReport(students, stages, classes, currentUser),
    [students, stages, classes, currentUser]
  );
  const filteredIssueRows = useMemo(() => {
    if (issuesFilter === 'all') return dataIssuesReport.rows;
    if (issuesFilter === 'missing') return dataIssuesReport.rows.filter((r) => r.hasMissing);
    if (issuesFilter === 'invalid') return dataIssuesReport.rows.filter((r) => r.hasInvalid);
    return dataIssuesReport.rows.filter((r) => r.hasWarning);
  }, [dataIssuesReport.rows, issuesFilter]);

  const isAdmin = currentUser?.role === 'admin';
  const isFinanceAuthorized = isAdmin || currentUser?.role === 'finance';

  const totalIncome = financialRecords
    .filter((r) => r.type === 'income' || r.type === 'donation')
    .reduce((sum, r) => sum + (Number(r.amount) || 0), 0);

  const totalExpense = financialRecords
    .filter((r) => r.type === 'expense')
    .reduce((sum, r) => sum + (Number(r.amount) || 0), 0);

  const netBalance = totalIncome - totalExpense;

  // Aggregate all entries across all attendance records
  const allEntries = attendanceRecords.flatMap((r) => r.entries);
  const globalStats = calculateAttendanceStats(allEntries);

  // Servants analytics (Admin only; servants only read their own /users doc)
  const activeServants = users.filter((u) => u.isActive && u.role === 'servant');
  const activeAdmins = users.filter((u) => u.isActive && u.role === 'admin');
  const activeStudentsCount = students.filter((s) => s.isActive).length;
  const inactiveStudentsCount = students.filter((s) => !s.isActive).length;
  const servantRatio =
    activeServants.length > 0
      ? (activeStudentsCount / activeServants.length).toFixed(1)
      : '0';

  // Top committed students (attendance >= 75%)
  const studentsWithMetrics = students
    .filter((s) => s.isActive)
    .map((s) => ({
      student: s,
      metrics: calculateStudentAttendanceMetrics(s.id, attendanceRecords),
    }))
    .filter((item) => item.metrics.totalMeetings > 0)
    .sort((a, b) => b.metrics.attendancePercentage - a.metrics.attendancePercentage);

  const topStudents = studentsWithMetrics.slice(0, 6);

  // Absentee watch list (attendance < 60% with at least 2 meetings)
  const absenteesWatchList = studentsWithMetrics
    .filter((item) => item.metrics.attendancePercentage < 60 && item.metrics.totalMeetings >= 2)
    .sort((a, b) => a.metrics.attendancePercentage - b.metrics.attendancePercentage)
    .slice(0, 6);

  // Birthdays this month
  const currentMonth = new Date().getMonth() + 1; // 1-12
  const monthNames = [
    'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
    'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر',
  ];

  const birthdayStudents = students
    .filter((s) => s.isActive && s.birthDate)
    .filter((s) => {
      const bMonth = parseInt(s.birthDate.split('-')[1], 10);
      return bMonth === currentMonth;
    })
    .sort((a, b) => {
      const dayA = parseInt(a.birthDate.split('-')[2], 10);
      const dayB = parseInt(b.birthDate.split('-')[2], 10);
      return dayA - dayB;
    });

  return (
    <div className="space-y-6 pb-12 text-right">
      {/* Top Banner */}
      <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 flex items-center gap-2">
              <BarChart3 className="w-6 h-6 text-amber-600" />
              التقارير والإحصائيات العامة
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 mt-1">
              مؤشرات الأداء الكنسي، نسب الحضور والمواظبة، ولوحة شرف المتميزين بكفر أسعد
            </p>
          </div>

          <button
            onClick={() => window.print()}
            className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold flex items-center gap-2 transition-colors self-stretch sm:self-auto justify-center"
          >
            <Printer className="w-4 h-4" />
            <span>طباعة التقرير الشامل</span>
          </button>
        </div>
      </div>

      {/* Executive Church Directory & Operations KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="bg-slate-900 rounded-2xl p-4 border border-slate-800 text-white shadow-sm">
          <span className="text-[11px] font-bold text-slate-400 block mb-1">السجل المركزي للأشخاص</span>
          <div className="text-2xl font-black text-amber-400">{people.length}</div>
          <p className="text-[10px] text-slate-400 mt-1">فرد بهوية مركزية موحدة</p>
        </div>

        <div className="bg-slate-900 rounded-2xl p-4 border border-slate-800 text-white shadow-sm">
          <span className="text-[11px] font-bold text-slate-400 block mb-1">الأسر والعائلات</span>
          <div className="text-2xl font-black text-rose-400">{families.length}</div>
          <p className="text-[10px] text-slate-400 mt-1">أسرة مسجلة بالقرية</p>
        </div>

        <div className="bg-slate-900 rounded-2xl p-4 border border-slate-800 text-white shadow-sm">
          <span className="text-[11px] font-bold text-slate-400 block mb-1">قطاعات الخدمة والأنشطة</span>
          <div className="text-2xl font-black text-sky-400">{ministries.length}</div>
          <p className="text-[10px] text-slate-400 mt-1">نشاط وخدمة معتمدة</p>
        </div>

        <div className="bg-slate-900 rounded-2xl p-4 border border-slate-800 text-white shadow-sm">
          <span className="text-[11px] font-bold text-slate-400 block mb-1">القداسات والمناسبات</span>
          <div className="text-2xl font-black text-emerald-400">
            {events.filter((e) => e.status === 'upcoming').length}
          </div>
          <p className="text-[10px] text-slate-400 mt-1">فعالية كنسية قادمة</p>
        </div>

        <div className="bg-slate-900 rounded-2xl p-4 border border-slate-800 text-white shadow-sm">
          <span className="text-[11px] font-bold text-slate-400 block mb-1">بنود العهدة والأصول</span>
          <div className="text-2xl font-black text-purple-400">{assets.length}</div>
          <p className="text-[10px] text-slate-400 mt-1">جهاز وممتلكات محصورة</p>
        </div>

        <div className="bg-slate-900 rounded-2xl p-4 border border-slate-800 text-white shadow-sm">
          <span className="text-[11px] font-bold text-slate-400 block mb-1">المهام والتكليفات</span>
          <div className="text-2xl font-black text-amber-300">
            {tasks.filter((t) => t.status !== 'completed').length}
          </div>
          <p className="text-[10px] text-slate-400 mt-1">مهمة جارية للخدام</p>
        </div>
      </div>

      {/* Financial Overview (Authorized Roles Only) */}
      {isFinanceAuthorized && (
        <div className="bg-gradient-to-r from-emerald-950 via-slate-900 to-slate-900 rounded-2xl p-5 border border-emerald-900/60 text-white shadow-sm">
          <div className="flex items-center justify-between mb-3 border-b border-emerald-900/40 pb-2">
            <span className="text-xs font-bold text-emerald-400">
              المؤشرات المالية الكنسية (صلاحية خاصة للمشرف والإدارة المالية)
            </span>
            <span className="text-[10px] text-slate-400">تدقيق إلكتروني لحظي</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <span className="text-[11px] text-slate-400 block">إجمالي التبرعات والإيرادات</span>
              <span className="text-xl font-bold text-emerald-400">
                {totalIncome.toLocaleString('ar-EG')} ج.م
              </span>
            </div>
            <div>
              <span className="text-[11px] text-slate-400 block">إجمالي المصروفات والتشغيل</span>
              <span className="text-xl font-bold text-rose-400">
                {totalExpense.toLocaleString('ar-EG')} ج.م
              </span>
            </div>
            <div>
              <span className="text-[11px] text-slate-400 block">صافي رصيد الصندوق</span>
              <span className={`text-xl font-bold ${netBalance >= 0 ? 'text-amber-300' : 'text-rose-400'}`}>
                {netBalance.toLocaleString('ar-EG')} ج.م
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Data Quality & Validation Report ("بيانات ناقصة أو غير صحيحة") */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div>
            <h2 className="font-bold text-base sm:text-lg text-slate-900 flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-amber-600" />
              <span>{DATA_ISSUES_REPORT_TITLE}</span>
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              رصد تلقائي لبيانات المخدومين الناقصة أو غير الصالحة (بما في ذلك السجلات القديمة) دون تعديل تلقائي على قاعدة البيانات
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setIssuesFilter('all')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                issuesFilter === 'all'
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              الكل ({dataIssuesReport.totalStudentsWithIssues})
            </button>
            <button
              type="button"
              onClick={() => setIssuesFilter('missing')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                issuesFilter === 'missing'
                  ? 'bg-amber-600 text-white border-amber-600'
                  : 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
              }`}
            >
              ناقصة ({dataIssuesReport.missingCount})
            </button>
            <button
              type="button"
              onClick={() => setIssuesFilter('invalid')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                issuesFilter === 'invalid'
                  ? 'bg-rose-600 text-white border-rose-600'
                  : 'bg-rose-50 text-rose-800 border-rose-200 hover:bg-rose-100'
              }`}
            >
              غير صحيحة ({dataIssuesReport.invalidCount})
            </button>
            <button
              type="button"
              onClick={() => setIssuesFilter('warning')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                issuesFilter === 'warning'
                  ? 'bg-yellow-600 text-white border-yellow-600'
                  : 'bg-yellow-50 text-yellow-800 border-yellow-200 hover:bg-yellow-100'
              }`}
            >
              تنبيه عمر ({dataIssuesReport.warningCount})
            </button>
          </div>
        </div>

        {filteredIssueRows.length === 0 ? (
          <div className="p-8 text-center text-slate-500 text-xs">
            <CheckCircle className="w-8 h-8 mx-auto text-emerald-500 mb-2" />
            <span>لا توجد ملاحظات في هذا التصنيف حالياً؛ جميع البيانات الظاهرة سليمة ومكتملة.</span>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 max-h-96 overflow-y-auto">
            {filteredIssueRows.map((row) => (
              <div
                key={row.student.id}
                className="py-3 px-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50 rounded-xl transition-colors"
              >
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-xs sm:text-sm text-slate-900">
                      {row.student.fullName}
                    </span>
                    <span className="text-[11px] text-slate-500">
                      ({row.stageName} • {row.className})
                    </span>
                    {row.age !== null && (
                      <span className="text-[11px] font-semibold text-slate-600 bg-slate-100 px-2 py-0.5 rounded-lg">
                        العمر: {row.age} سنة
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {row.issues.map((issue, idx) => (
                      <div
                        key={`${row.student.id}_${issue.code}_${idx}`}
                        className={`inline-flex items-center gap-1.5 text-[11px] px-2.5 py-1 rounded-lg border font-medium ${
                          issue.category === 'invalid'
                            ? 'bg-rose-50 text-rose-800 border-rose-200'
                            : issue.category === 'missing'
                            ? 'bg-amber-50 text-amber-900 border-amber-200'
                            : 'bg-yellow-50 text-yellow-900 border-yellow-200'
                        }`}
                      >
                        <span className="font-bold">
                          [{getDataIssueCategoryArabicLabel(issue.category)}]
                        </span>
                        <span>{getDataIssueFieldArabicLabel(issue.field)}:</span>
                        <span>{issue.message}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => openStudentForEdit(row.student.id)}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shadow-sm transition shrink-0"
                >
                  <Edit2 className="w-3.5 h-3.5" />
                  <span>تعديل بيانات المخدوم</span>
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Main KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm">
          <span className="text-xs font-bold text-slate-500 block mb-1">
            متوسط نسبة الحضور العام
          </span>
          <div className="text-3xl font-extrabold text-amber-600 flex items-baseline gap-1">
            <span>{globalStats.attendancePercentage}%</span>
            <TrendingUp className="w-5 h-5 text-emerald-500 self-center" />
          </div>
          <p className="text-[11px] text-slate-500 mt-2">
            من إجمالي {globalStats.total} تسجيل حضور وغياب
          </p>
        </div>

        <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm">
          <span className="text-xs font-bold text-slate-500 block mb-1">
            إجمالي الحضور الفعلي
          </span>
          <div className="text-3xl font-extrabold text-emerald-600">
            {globalStats.present + globalStats.late}
          </div>
          <p className="text-[11px] text-slate-500 mt-2">
            حضور منتظم ({globalStats.present}) ومتأخر ({globalStats.late})
          </p>
        </div>

        <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm">
          <span className="text-xs font-bold text-slate-500 block mb-1">حالات الغياب المسجلة</span>
          <div className="text-3xl font-extrabold text-rose-600">{globalStats.absent}</div>
          <p className="text-[11px] text-slate-500 mt-2">
            بالإضافة إلى ({globalStats.excused}) غياب بعذر مقبول
          </p>
        </div>

        <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm">
          <span className="text-xs font-bold text-slate-500 block mb-1">
            أعياد ميلاد شهر {monthNames[currentMonth - 1]}
          </span>
          <div className="text-3xl font-extrabold text-purple-600">
            {birthdayStudents.length}
          </div>
          <p className="text-[11px] text-slate-500 mt-2">مخدوم ومخدومة يحتفلون هذا الشهر</p>
        </div>
      </div>

      {/* Servants & Pastoral Coverage Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm">
          <span className="text-xs font-bold text-slate-500 block mb-1">
            سجل المخدومين الإجمالي
          </span>
          <div className="text-3xl font-extrabold text-slate-900 flex items-baseline gap-1">
            <span>{students.length}</span>
            <Users className="w-5 h-5 text-amber-500 self-center" />
          </div>
          <p className="text-[11px] text-slate-500 mt-2">
            منهم <strong className="text-emerald-700">{activeStudentsCount} نشط</strong> و {inactiveStudentsCount} غير نشط
          </p>
        </div>

        {isAdmin ? (
          <>
            <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm">
              <span className="text-xs font-bold text-slate-500 block mb-1">
                الخدام والمشرفون
              </span>
              <div className="text-3xl font-extrabold text-sky-700 flex items-baseline gap-1">
                <span>{users.length}</span>
                <UserCheck className="w-5 h-5 text-sky-500 self-center" />
              </div>
              <p className="text-[11px] text-slate-500 mt-2">
                {activeServants.length} خادم معتمد و {activeAdmins.length} مشرف عام
              </p>
            </div>

            <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm">
              <span className="text-xs font-bold text-slate-500 block mb-1">
                معدل التغطية الرعوية
              </span>
              <div className="text-3xl font-extrabold text-indigo-600 flex items-baseline gap-1">
                <span>{servantRatio}</span>
                <HeartHandshake className="w-5 h-5 text-indigo-500 self-center" />
              </div>
              <p className="text-[11px] text-slate-500 mt-2">
                متوسط عدد المخدومين لكل خادم نشط
              </p>
            </div>
          </>
        ) : (
          <>
            <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm">
              <span className="text-xs font-bold text-slate-500 block mb-1">
                كشوف الحضور المسجلة
              </span>
              <div className="text-3xl font-extrabold text-sky-700 flex items-baseline gap-1">
                <span>{attendanceRecords.length}</span>
                <UserCheck className="w-5 h-5 text-sky-500 self-center" />
              </div>
              <p className="text-[11px] text-slate-500 mt-2">
                كشف حضور ضمن نطاق خدمتك
              </p>
            </div>

            <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm">
              <span className="text-xs font-bold text-slate-500 block mb-1">
                {currentUser?.permissionScope === 'stage_wide'
                  ? 'نطاق المراحل المسندة'
                  : 'نطاق الفصول المسندة'}
              </span>
              <div className="text-3xl font-extrabold text-indigo-600 flex items-baseline gap-1">
                <span>
                  {currentUser?.permissionScope === 'stage_wide'
                    ? currentUser.assignedStageIds?.length || 0
                    : currentUser?.assignedClassIds?.length || 0}
                </span>
                <HeartHandshake className="w-5 h-5 text-indigo-500 self-center" />
              </div>
              <p className="text-[11px] text-slate-500 mt-2">
                {currentUser?.permissionScope === 'stage_wide'
                  ? 'مرحلة كاملة مسندة لمتابعتك الرعوية'
                  : 'فصل مسند لمتابعتك الرعوية'}
              </p>
            </div>
          </>
        )}

        <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm">
          <span className="text-xs font-bold text-slate-500 block mb-1">
            الهيكل الخدمي
          </span>
          <div className="text-3xl font-extrabold text-amber-700 flex items-baseline gap-1">
            <span>{classes.length}</span>
            <span className="text-sm font-normal text-slate-500">فصل</span>
          </div>
          <p className="text-[11px] text-slate-500 mt-2">
            موزعة على {stages.length} مراحل دراسية
          </p>
        </div>
      </div>

      {/* Stage-by-Stage Attendance Rates */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-4">
        <h2 className="font-bold text-base text-slate-900 flex items-center gap-2">
          <TrendingUp className="w-5 h-5 text-amber-600" />
          مقارنة نسب الحضور والالتزام بحسب المراحل الدراسية
        </h2>

        <div className="space-y-4 pt-2">
          {stages.map((stage) => {
            const stageRecords = attendanceRecords.filter((r) => r.stageId === stage.id);
            const stageEntries = stageRecords.flatMap((r) => r.entries);
            const stageStats = calculateAttendanceStats(stageEntries);
            const stageClasses = classes.filter((c) => c.stageId === stage.id);

            return (
              <div key={stage.id} className="p-4 rounded-xl bg-slate-50 border border-slate-200/80">
                <div className="flex items-center justify-between mb-2">
                  <div>
                    <span className="font-bold text-sm text-slate-900">{stage.name}</span>
                    <span className="text-xs text-slate-500 mr-2">
                      ({stageClasses.length} فصول • {stageRecords.length} كشف حضور)
                    </span>
                  </div>
                  <span className="text-base font-extrabold text-slate-900 font-mono">
                    {stageStats.attendancePercentage}%
                  </span>
                </div>

                <div className="w-full h-3 bg-slate-200 rounded-full overflow-hidden">
                  <div
                    className={`h-full transition-all duration-500 ${
                      stageStats.attendancePercentage >= 80
                        ? 'bg-emerald-500'
                        : stageStats.attendancePercentage >= 60
                        ? 'bg-amber-500'
                        : 'bg-rose-500'
                    }`}
                    style={{ width: `${stageStats.attendancePercentage}%` }}
                  />
                </div>

                <div className="flex items-center justify-between text-[11px] text-slate-500 mt-2">
                  <span>حاضر: {stageStats.present}</span>
                  <span>متأخر: {stageStats.late}</span>
                  <span>غائب: {stageStats.absent}</span>
                  <span>بعذر: {stageStats.excused}</span>
                </div>
              </div>
            );
          })}

          {(() => {
            const activeStageIds = new Set(stages.map((s) => s.id));
            const archivedGroups = new Map<string, { name: string; records: typeof attendanceRecords }>();
            for (const rec of attendanceRecords) {
              if (!activeStageIds.has(rec.stageId)) {
                const existing = archivedGroups.get(rec.stageId);
                const resolvedName = rec.stageName || existing?.name || 'مرحلة سابقة (مؤرشفة)';
                if (existing) {
                  existing.records.push(rec);
                } else {
                  archivedGroups.set(rec.stageId, { name: resolvedName, records: [rec] });
                }
              }
            }
            return Array.from(archivedGroups.entries()).map(([stageId, group]) => {
              const stageEntries = group.records.flatMap((r) => r.entries);
              const stageStats = calculateAttendanceStats(stageEntries);
              return (
                <div
                  key={`archived_${stageId}`}
                  className="p-4 rounded-xl bg-slate-50/70 border border-dashed border-slate-300"
                >
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-sm text-slate-700">{group.name}</span>
                      <span className="text-[10px] px-2 py-0.5 rounded bg-slate-200 text-slate-700 font-semibold">
                        سجل تاريخي محفوظ
                      </span>
                      <span className="text-xs text-slate-500">
                        ({group.records.length} كشف حضور)
                      </span>
                    </div>
                    <span className="text-base font-extrabold text-slate-800 font-mono">
                      {stageStats.attendancePercentage}%
                    </span>
                  </div>

                  <div className="w-full h-3 bg-slate-200 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-slate-500 transition-all duration-500"
                      style={{ width: `${stageStats.attendancePercentage}%` }}
                    />
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-slate-500 mt-2">
                    <span>حاضر: {stageStats.present}</span>
                    <span>متأخر: {stageStats.late}</span>
                    <span>غائب: {stageStats.absent}</span>
                    <span>بعذر: {stageStats.excused}</span>
                  </div>
                </div>
              );
            });
          })()}
        </div>
      </div>

      {/* Two columns: Honor Roll & Birthdays */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Top Committed Students */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-bold text-base text-slate-900 flex items-center gap-2">
              <Award className="w-5 h-5 text-amber-500" />
              لوحة شرف المتميزين في المواظبة
            </h2>
            <Sparkles className="w-4 h-4 text-amber-400" />
          </div>

          <div className="divide-y divide-slate-100">
            {topStudents.map(({ student, metrics }, idx) => {
              const classObj = classes.find((c) => c.id === student.classId);
              return (
                <div
                  key={student.id}
                  className="py-3 flex items-center justify-between hover:bg-slate-50 rounded-lg px-2 transition-colors"
                >
                  <div className="flex items-center space-x-3 space-x-reverse">
                    <div
                      className={`w-7 h-7 rounded-full flex items-center justify-center font-bold text-xs shrink-0 ${
                        idx === 0
                          ? 'bg-amber-400 text-slate-950 shadow-md'
                          : idx === 1
                          ? 'bg-slate-300 text-slate-900'
                          : idx === 2
                          ? 'bg-amber-700 text-white'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {idx + 1}
                    </div>
                    <div>
                      <div className="font-bold text-xs text-slate-900">{student.fullName}</div>
                      <div className="text-[10px] text-slate-500">{classObj?.name || 'فصل غير محدد'}</div>
                    </div>
                  </div>

                  <div className="text-left">
                    <span className="font-bold text-xs text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                      {metrics.attendancePercentage}%
                    </span>
                    <div className="text-[10px] text-slate-400 mt-0.5">
                      حضر {metrics.attendedMeetings} من {metrics.totalMeetings}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Birthday Celebrations this Month */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-bold text-base text-slate-900 flex items-center gap-2">
              <Cake className="w-5 h-5 text-purple-600" />
              أعياد ميلاد المخدومين هذا الشهر ({monthNames[currentMonth - 1]})
            </h2>
            <span className="text-xs text-purple-700 font-bold bg-purple-50 px-2.5 py-0.5 rounded-full">
              كل سنة وأنتم طيبين
            </span>
          </div>

          {birthdayStudents.length === 0 ? (
            <p className="text-xs text-slate-400 py-8 text-center">
              لا توجد أعياد ميلاد مسجلة في هذا الشهر.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
              {birthdayStudents.map((student) => {
                const day = student.birthDate.split('-')[2];
                const age = getAgeFromBirthDate(student.birthDate);
                const classObj = classes.find((c) => c.id === student.classId);

                return (
                  <div
                    key={student.id}
                    className="py-3 flex items-center justify-between hover:bg-purple-50/30 rounded-lg px-2 transition-colors"
                  >
                    <div className="flex items-center space-x-3 space-x-reverse">
                      <div className="w-10 h-10 rounded-2xl bg-purple-100 text-purple-700 flex flex-col items-center justify-center font-bold shrink-0">
                        <span className="text-xs leading-none">{day}</span>
                        <span className="text-[9px]">{monthNames[currentMonth - 1]}</span>
                      </div>
                      <div>
                        <div className="font-bold text-xs text-slate-900">{student.fullName}</div>
                        <div className="text-[10px] text-slate-500">
                          {classObj?.name || 'فصل غير محدد'} • ولي الأمر: {student.parentPhone}
                        </div>
                      </div>
                    </div>

                    <span className="text-xs font-semibold text-purple-800 bg-purple-50 px-2.5 py-1 rounded-lg">
                      يتم {age + 1} سنة
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Absentees Watch List & Servants Distribution */}
      <div className={`grid grid-cols-1 ${isAdmin ? 'lg:grid-cols-2' : ''} gap-6`}>
        {/* Absentees Needing Attention */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-bold text-base text-slate-900 flex items-center gap-2">
              <AlertCircle className="w-5 h-5 text-rose-600" />
              مخدومون بحاجة لافتقاد ورعاية عاجلة (نسبة حضور أقل من 60%)
            </h2>
            <span className="text-xs text-rose-700 font-bold bg-rose-50 px-2.5 py-0.5 rounded-full border border-rose-200">
              {absenteesWatchList.length} مخدوم
            </span>
          </div>

          {absenteesWatchList.length === 0 ? (
            <div className="p-8 text-center text-slate-500 text-xs">
              <CheckCircle className="w-8 h-8 mx-auto text-emerald-500 mb-2" />
              رائع! لا يوجد مخدومون متكررو الغياب بنسبة أقل من 60% حالياً.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
              {absenteesWatchList.map(({ student, metrics }) => {
                const classObj = classes.find((c) => c.id === student.classId);
                const servantObj = users.find((u) => u.id === student.assignedServantId);
                const assignedServantDisplay =
                  student.assignedServantName || servantObj?.name || 'غير محدد';

                return (
                  <div
                    key={student.id}
                    className="py-3 flex items-center justify-between hover:bg-rose-50/20 rounded-lg px-2 transition-colors"
                  >
                    <div>
                      <div className="font-bold text-xs text-slate-900">{student.fullName}</div>
                      <div className="text-[10px] text-slate-500 mt-0.5">
                        {classObj?.name || 'فصل غير محدد'} • ولي الأمر: <span className="font-mono">{student.parentPhone}</span>
                      </div>
                      <div className="text-[10px] text-slate-400">
                        الخادم المسؤول: {assignedServantDisplay}
                      </div>
                    </div>

                    <div className="text-left">
                      <span className="font-bold text-xs text-rose-700 bg-rose-50 px-2 py-0.5 rounded-full border border-rose-200">
                        {metrics.attendancePercentage}%
                      </span>
                      <div className="text-[10px] text-slate-400 mt-0.5">
                        حضر {metrics.attendedMeetings} من {metrics.totalMeetings}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Servants Assignment Directory (Admin Only - protects servant phone/email PII) */}
        {isAdmin && (
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-base text-slate-900 flex items-center gap-2">
                <UserCog className="w-5 h-5 text-sky-600" />
                دليل الخدام والفصول المسندة وتوزيع الخدمة
              </h2>
              <span className="text-xs text-sky-800 font-bold bg-sky-50 px-2.5 py-0.5 rounded-full border border-sky-200">
                {activeServants.length + activeAdmins.length} خادم
              </span>
            </div>

            <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
              {users
                .filter((u) => u.isActive)
                .map((servant) => {
                  const assignedClasses = classes.filter((c) =>
                    servant.assignedClassIds?.includes(c.id)
                  );
                  const assignedStages = stages.filter((s) =>
                    servant.assignedStageIds?.includes(s.id)
                  );
                  const servantStudents = students.filter(
                    (s) => s.assignedServantId === servant.id && s.isActive
                  );

                  return (
                    <div
                      key={servant.id}
                      className="py-3 flex items-start justify-between hover:bg-slate-50 rounded-lg px-2 transition-colors text-xs"
                    >
                      <div>
                        <div className="font-bold text-slate-900 flex items-center gap-1.5">
                          <span>{servant.name}</span>
                          <span
                            className={`text-[9px] px-1.5 py-0.2 rounded font-normal ${
                              servant.role === 'admin'
                                ? 'bg-amber-100 text-amber-900'
                                : 'bg-sky-100 text-sky-900'
                            }`}
                          >
                            {servant.role === 'admin' ? 'مشرف عام' : 'خادم'}
                          </span>
                        </div>
                        <div className="text-[10px] text-slate-500 mt-1">
                          {servant.role === 'admin' ? (
                            <span>إشراف كامل على كل المراحل والفصول</span>
                          ) : servant.permissionScope === 'stage_wide' ? (
                            assignedStages.length > 0 ? (
                              <span>إشراف كامل على مراحل: {assignedStages.map((s) => s.name).join('، ')}</span>
                            ) : (
                              <span className="text-slate-400">لا توجد مراحل مسندة</span>
                            )
                          ) : assignedClasses.length > 0 ? (
                            <span>فصول: {assignedClasses.map((c) => c.name).join('، ')}</span>
                          ) : (
                            <span className="text-slate-400">لا توجد فصول مسندة</span>
                          )}
                        </div>
                        <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                          {servant.phone || servant.email || 'بدون اتصال'}
                        </div>
                      </div>

                      <div className="text-left shrink-0">
                        <span className="text-xs font-bold text-slate-800 bg-slate-100 px-2 py-0.5 rounded-lg">
                          {servantStudents.length} مخدوم
                        </span>
                      </div>
                    </div>
                  );
                })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
