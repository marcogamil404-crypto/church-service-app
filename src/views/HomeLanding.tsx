import React from 'react';
import { useChurch } from '../context/ChurchContext.tsx';
import { CopticCross } from '../components/CopticCross.tsx';
import { ChurchStagesHierarchySection } from '../components/ChurchStagesHierarchySection.tsx';
import {
  CalendarCheck,
  Users,
  Layers,
  HeartHandshake,
  ShieldCheck,
  Sparkles,
  ArrowLeft,
} from 'lucide-react';

interface HomeLandingProps {
  onOpenLoginModal: () => void;
}

export const HomeLanding: React.FC<HomeLandingProps> = ({ onOpenLoginModal }) => {
  const {
    currentUser,
    stages,
    classes,
    students,
    users,
    attendanceRecords,
    setActiveTab,
  } = useChurch();

  const totalServants = users.filter((u) => u.isActive).length;
  const activeStudents = students.filter((s) => s.isActive).length;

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

  return (
    <div className="space-y-8 pb-12">
      {/* Hero Banner with Church Visuals */}
      <div className="relative rounded-3xl overflow-hidden bg-gradient-to-br from-slate-950 via-slate-900 to-slate-950 text-white border border-amber-500/20 shadow-2xl p-6 sm:p-10">
        {/* Background ambient lighting */}
        <div className="absolute top-0 right-0 w-96 h-96 bg-amber-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute bottom-0 left-0 w-96 h-96 bg-sky-500/10 rounded-full blur-3xl pointer-events-none" />

        <div className="relative z-10 max-w-4xl mx-auto text-center space-y-6">
          {/* Coptic Cross & Crown emblem */}
          <div className="inline-flex items-center justify-center p-3 rounded-2xl bg-slate-900/90 border border-amber-500/40 shadow-xl backdrop-blur-sm">
            <CopticCross size={54} variant="gold" />
          </div>

          <div className="space-y-2">
            <div className="inline-block px-4 py-1 rounded-full bg-amber-500/10 border border-amber-400/30 text-amber-300 text-xs font-bold tracking-wide">
             إيبارشية الزقازيق ومنيا القمح
            </div>
            <h1 className="text-2xl sm:text-4xl md:text-5xl font-extrabold text-amber-100 tracking-tight leading-tight">
              كنيسة السيدة العذراء ورئيس الملائكة ميخائيل
            </h1>
            <p className="text-base sm:text-xl text-amber-300/90 font-medium">
              بكفر أسعد — منظومة إدارة الخدمة ومدارس الأحد الإلكترونية
            </p>
          </div>

          {/* Spiritual Verse Box */}
          <div className="max-w-2xl mx-auto p-4 rounded-2xl bg-slate-900/70 border border-amber-500/30 backdrop-blur-md text-amber-100">
            <p className="font-amiri text-lg sm:text-xl leading-relaxed italic text-amber-200">
              «اِرْعَ غَنَمِي... اِرْعَ خِرَافِي... كُلُّ مَا فَعَلْتُمُوهُ بِأَحَدِ إِخْوَتِي هؤُلاَءِ الأَصَاغِرِ، فَبِي فَعَلْتُمْ»
            </p>
            <p className="text-xs text-amber-400 font-bold mt-1">
              إنجيل يوحنا 21 : 16 | إنجيل متى 25 : 40
            </p>
          </div>

          {/* Quick Action Buttons */}
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              onClick={() => setActiveTab('attendance')}
              className="px-6 py-3 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-slate-950 font-bold text-sm shadow-lg shadow-amber-900/40 flex items-center gap-2 transition-all transform hover:-translate-y-0.5 active:translate-y-0"
            >
              <CalendarCheck className="w-4 h-4 text-slate-950" />
              <span>تسجيل الحضور والغياب اليوم</span>
              <ArrowLeft className="w-4 h-4" />
            </button>

            <button
              onClick={() => setActiveTab('students')}
              className="px-5 py-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white font-semibold text-sm transition-all flex items-center gap-2"
            >
              <Users className="w-4 h-4 text-amber-400" />
              <span>سجل المخدومين والطلاب</span>
            </button>

            {!currentUser && (
              <button
                onClick={onOpenLoginModal}
                className="px-5 py-3 rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-semibold text-sm transition-all"
              >
                تسجيل دخول الخادم / المشرف
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Numerical Stats Counters */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm text-right relative overflow-hidden group hover:border-amber-400 transition-colors">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-bold text-slate-500">إجمالي المخدومين</span>
            <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
              <Users className="w-5 h-5" />
            </div>
          </div>
          <div className="text-3xl font-extrabold text-slate-900">{activeStudents}</div>
          <div className="text-[11px] text-slate-500 mt-1">مخدوم ومخدومة مسجلين</div>
        </div>

        <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm text-right relative overflow-hidden group hover:border-amber-400 transition-colors">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-bold text-slate-500">
              {currentUser?.role === 'admin' ? 'هيئة الخدام' : 'نطاق الخدمة'}
            </span>
            <div className="w-9 h-9 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center">
              <ShieldCheck className="w-5 h-5" />
            </div>
          </div>
          {currentUser?.role === 'admin' ? (
            <>
              <div className="text-3xl font-extrabold text-slate-900">{totalServants}</div>
              <div className="text-[11px] text-slate-500 mt-1">خادم وخادمة معتمدين</div>
            </>
          ) : (
            <>
              <div className="text-3xl font-extrabold text-slate-900">
                {(currentUser?.assignedClassIds?.length || 0) + (currentUser?.assignedStageIds?.length || 0) || 1}
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                {currentUser?.assignedClassIds?.length
                  ? `${currentUser.assignedClassIds.length} فصل مسند لحسابك`
                  : 'فصل / مرحلة ضمن خدمتك'}
              </div>
            </>
          )}
        </div>

        <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm text-right relative overflow-hidden group hover:border-amber-400 transition-colors">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-bold text-slate-500">المراحل والفصول</span>
            <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <Layers className="w-5 h-5" />
            </div>
          </div>
          <div className="text-3xl font-extrabold text-slate-900">
            {stages.length} <span className="text-sm font-medium text-slate-500">({classes.length} فصل)</span>
          </div>
          <div className="text-[11px] text-slate-500 mt-1">من الحضانة حتى الجامعة</div>
        </div>

        <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm text-right relative overflow-hidden group hover:border-amber-400 transition-colors">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-bold text-slate-500">أسابيع الحضور المسجلة</span>
            <div className="w-9 h-9 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center">
              <CalendarCheck className="w-5 h-5" />
            </div>
          </div>
          <div className="text-3xl font-extrabold text-slate-900">{attendanceWeeks}</div>
          <div className="text-[11px] text-slate-500 mt-1">أسبوع تم تسجيل الحضور والغياب فيه</div>
        </div>
      </div>

      {/* Feature Navigation Cards */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-amber-600" />
            بوابات النظام والخدمات السريعة
          </h2>
          <span className="text-xs text-slate-500">اضغط على أي قسم للانتقال الفوري</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {/* Card 1: Attendance */}
          <div
            onClick={() => setActiveTab('attendance')}
            className="cursor-pointer bg-white p-6 rounded-2xl border border-slate-200 hover:border-amber-500 hover:shadow-lg transition-all group text-right"
          >
            <div className="w-12 h-12 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center mb-4 group-hover:scale-110 transition-transform">
              <CalendarCheck className="w-6 h-6" />
            </div>
            <h3 className="font-bold text-base text-slate-900 group-hover:text-amber-700 transition-colors">
              كشوف الحضور والغياب الإلكتروني
            </h3>
            <p className="text-xs text-slate-600 mt-2 leading-relaxed">
              تسجيل حضور وغياب الاجتماعات (حاضر، غائب، بعذر، متأخر) بنقرة واحدة مع منع التكرار وتسجيل من أجرى التعديل.
            </p>
            <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs font-bold text-amber-700">
              <span>فتح كشف الحضور</span>
              <ArrowLeft className="w-4 h-4" />
            </div>
          </div>

          {/* Card 2: Students */}
          <div
            onClick={() => setActiveTab('students')}
            className="cursor-pointer bg-white p-6 rounded-2xl border border-slate-200 hover:border-sky-500 hover:shadow-lg transition-all group text-right"
          >
            <div className="w-12 h-12 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center mb-4 group-hover:scale-110 transition-transform">
              <Users className="w-6 h-6" />
            </div>
            <h3 className="font-bold text-base text-slate-900 group-hover:text-sky-700 transition-colors">
              إدارة المخدومين ونقل الفصول
            </h3>
            <p className="text-xs text-slate-600 mt-2 leading-relaxed">
              إضافة وتعديل بيانات الطلاب، تعيين الخادم المسؤول، ونقل المخدوم بين الفصول مع الاحتفاظ الكامل بسجل حضوره السابق.
            </p>
            <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs font-bold text-sky-700">
              <span>عرض سجل المخدومين</span>
              <ArrowLeft className="w-4 h-4" />
            </div>
          </div>

          {/* Card 3: Follow up */}
          <div
            onClick={() => setActiveTab('followup')}
            className="cursor-pointer bg-white p-6 rounded-2xl border border-slate-200 hover:border-rose-500 hover:shadow-lg transition-all group text-right"
          >
            <div className="w-12 h-12 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center mb-4 group-hover:scale-110 transition-transform">
              <HeartHandshake className="w-6 h-6" />
            </div>
            <h3 className="font-bold text-base text-slate-900 group-hover:text-rose-700 transition-colors">
              سجل الافتقاد ومتابعة الغياب
            </h3>
            <p className="text-xs text-slate-600 mt-2 leading-relaxed">
              رصد تلقائي للمتغيبين أسبوعين متتاليين أو أكثر مع إمكانية التواصل الفوري عبر الواتساب والمكالمات وتوثيق الزيارات.
            </p>
            <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs font-bold text-rose-700">
              <span>بدء الافتقاد الرعوي</span>
              <ArrowLeft className="w-4 h-4" />
            </div>
          </div>
        </div>
      </div>

      {/* Church Stages & Classes Hierarchy */}
      <ChurchStagesHierarchySection
        stages={stages}
        classes={classes}
        students={students}
        onManageStages={() => setActiveTab('stages')}
      />
    </div>
  );
};
