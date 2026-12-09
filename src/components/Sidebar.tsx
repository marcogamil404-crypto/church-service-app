import React from 'react';
import { useChurch, ActiveTab } from '../context/ChurchContext.tsx';
import {
  CalendarCheck,
  Users,
  Layers,
  UserCog,
  HeartHandshake,
  BarChart3,
  Home,
  Shield,
  BookOpen,
  Database,
  X,
  Heart,
  Flame,
  Calendar,
  DollarSign,
  Package,
  FolderOpen,
  GraduationCap,
} from 'lucide-react';
import { CopticCross } from './CopticCross.tsx';

interface SidebarProps {
  isMobileOpen: boolean;
  onCloseMobile: () => void;
  onOpenBackupModal: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  isMobileOpen,
  onCloseMobile,
  onOpenBackupModal,
}) => {
  const {
    activeTab,
    setActiveTab,
    currentUser,
    students,
    attendanceRecords,
    families,
    ministries,
    events,
    tasks,
  } = useChurch();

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

  const sections: {
    title: string;
    items: {
      id: ActiveTab;
      label: string;
      icon: React.ElementType;
      badge?: string | number;
      requiresAdmin?: boolean;
      description: string;
    }[];
  }[] = [
    {
      title: 'الرعاية والخدمات الروحية',
      items: [
        {
          id: 'home',
          label: 'الرئيسية والتعريف',
          icon: Home,
          description: 'بوابة كنيسة كفر أسعد',
        },
        {
          id: 'attendance',
          label: 'تسجيل الحضور والغياب',
          icon: CalendarCheck,
          badge: attendanceWeeks,
          description: 'كشوف الحضور الإلكترونية',
        },
        {
          id: 'students',
          label: 'سجل المخدومين',
          icon: Users,
          badge: students.length,
          description: 'بيانات، فصول ونقل مخدومين',
        },
        {
          id: 'families',
          label: 'سجل العائلات والأسر',
          icon: Heart,
          badge: families.length,
          description: 'بيانات الأسر والروابط العائلية',
        },
        {
          id: 'ministries',
          label: 'قطاعات وأنشطة الكنيسة',
          icon: Flame,
          badge: ministries.length,
          description: 'الشباب، الكشافة، الألحان، التسبحة',
        },
        {
          id: 'followup',
          label: 'الافتقاد والمتابعة',
          icon: HeartHandshake,
          description: 'متابعة الغائبين والاتصال',
        },
      ],
    },
    {
      title: 'الأنشطة والمناسبات',
      items: [
        {
          id: 'events',
          label: 'التقويم الكنسي والمناسبات',
          icon: Calendar,
          badge: events.filter((e) => e.status === 'upcoming').length,
          description: 'القداسات، النهضات، والمؤتمرات',
        },
        {
          id: 'stages',
          label: 'المراحل والفصول',
          icon: Layers,
          description: 'إدارة الهيكل والخدمات',
        },
      ],
    },
    {
      title: 'الإدارة والماليات والموارد',
      items: [
        {
          id: 'finances',
          label: 'الحسابات والتبرعات',
          icon: DollarSign,
          requiresAdmin: true,
          description: 'الإيرادات والمصروفات والتدقيق',
        },
        {
          id: 'inventory',
          label: 'العهدة والأصول والمخازن',
          icon: Package,
          description: 'أجهزة الصوت، أواني المذبح، والأثاث',
        },
        {
          id: 'documents',
          label: 'السجلات والمهام الإدارية',
          icon: FolderOpen,
          badge: tasks.filter((t) => t.status === 'pending' || t.status === 'in_progress').length,
          description: 'محاضر الاجتماعات وتكليفات الخدام',
        },
        {
          id: 'servants',
          label: 'الخدام والصلاحيات',
          icon: UserCog,
          requiresAdmin: true,
          description: 'حسابات وتفعيل المشرفين',
        },
        {
          id: 'education_review',
          label: 'تحديث المراحل التعليمية',
          icon: GraduationCap,
          requiresAdmin: true,
          description: 'مراجعة وتحديث المراحل الدراسية للأفراد والطلاب',
        },
        {
          id: 'reports',
          label: 'التقارير والإحصائيات',
          icon: BarChart3,
          description: 'لوحة المؤشرات الشاملة',
        },
      ],
    },
  ];

  const handleSelectTab = (tab: ActiveTab) => {
    setActiveTab(tab);
    onCloseMobile();
  };

  const content = (
    <div className="flex flex-col h-full bg-slate-900 border-l border-slate-800 text-slate-200">
      {/* Top Banner inside Sidebar */}
      <div className="p-4 border-b border-slate-800/80 bg-gradient-to-b from-slate-950 to-slate-900">
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-2.5 space-x-reverse">
            <div className="p-2 rounded-lg bg-amber-500/10 border border-amber-500/20 text-amber-400">
              <CopticCross size={26} variant="gold" />
            </div>
            <div>
              <div className="font-bold text-sm text-amber-200">لوحة إدارة الخدمة</div>
              <div className="text-[11px] text-slate-400">كنيسة العذراء والملاك</div>
            </div>
          </div>
          {isMobileOpen && (
            <button
              onClick={onCloseMobile}
              className="p-1 rounded-lg text-slate-400 hover:text-white"
              aria-label="إغلاق القائمة"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* Spiritual Verse */}
        <div className="mt-3 p-2.5 rounded-lg bg-slate-800/60 border border-amber-500/20 text-right">
          <p className="font-amiri text-xs text-amber-200/90 leading-relaxed italic">
            «اِرْعَ غَنَمِي... اِرْعَ خِرَافِي»
          </p>
          <span className="block text-[10px] text-amber-400 font-semibold mt-0.5">
            (يوحنا 21 : 16)
          </span>
        </div>
      </div>

      {/* Navigation Links Grouped */}
      <nav className="flex-1 px-3 py-3 space-y-4 overflow-y-auto min-h-0 pb-6" aria-label="أقسام الموقع">
        {sections.map((section, sIdx) => (
          <div key={sIdx} className="space-y-1">
            <div className="px-3 py-1 text-[11px] font-bold text-amber-400/90 tracking-wider">
              {section.title}
            </div>
            {section.items.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              const isAdminOnly = item.requiresAdmin;
              const isUserAdmin = currentUser?.role === 'admin' || currentUser?.role === 'finance';

              if (isAdminOnly && !isUserAdmin) {
                return (
                  <div
                    key={item.id}
                    className="opacity-40 cursor-not-allowed flex items-center justify-between px-3 py-2 rounded-xl text-xs text-slate-400 bg-slate-800/20"
                    title="يتطلب صلاحية المشرف العام"
                  >
                    <div className="flex items-center space-x-2.5 space-x-reverse">
                      <Icon className="w-4 h-4 text-slate-500" />
                      <span>{item.label}</span>
                    </div>
                    <Shield className="w-3.5 h-3.5 text-slate-500" />
                  </div>
                );
              }

              return (
                <button
                  key={item.id}
                  onClick={() => handleSelectTab(item.id)}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-right transition-all group ${
                    isActive
                      ? 'bg-gradient-to-r from-amber-600 to-amber-700 text-white font-bold shadow-md shadow-amber-900/30 ring-1 ring-amber-400/30'
                      : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  <div className="flex items-center space-x-2.5 space-x-reverse">
                    <div
                      className={`p-1.5 rounded-lg transition-colors ${
                        isActive
                          ? 'bg-white/20 text-white'
                          : 'bg-slate-800 text-amber-400/80 group-hover:bg-slate-700 group-hover:text-amber-300'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="text-xs font-semibold">{item.label}</div>
                      <div
                        className={`text-[10px] hidden lg:block ${
                          isActive ? 'text-amber-100' : 'text-slate-400'
                        }`}
                      >
                        {item.description}
                      </div>
                    </div>
                  </div>

                  {item.badge !== undefined && (
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
                        isActive
                          ? 'bg-white text-amber-900'
                          : 'bg-slate-800 text-slate-300 border border-slate-700'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      {/* Bottom Footer Actions */}
      <div className="p-3 border-t border-slate-800 bg-slate-950/90 shrink-0">
        <button
          onClick={onOpenBackupModal}
          className="w-full flex items-center justify-center space-x-2 space-x-reverse py-2 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-amber-300 text-xs font-medium transition-colors border border-slate-700"
        >
          <Database className="w-3.5 h-3.5 text-amber-400" />
          <span>النسخ الاحتياطي وقاعدة البيانات</span>
        </button>
        <div className="mt-2 text-center text-[10px] text-slate-500">
         إيبارشية الزقازيق ومنيا القمح • كفر أسعد
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Sidebar */}
      <aside className="hidden md:block w-64 lg:w-72 shrink-0 h-[calc(100vh-4rem)] sticky top-16 overflow-hidden">
        {content}
      </aside>

      {/* Mobile Drawer */}
      {isMobileOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex" role="dialog" aria-modal="true">
          <div
            className="fixed inset-0 bg-slate-950/70 backdrop-blur-sm transition-opacity"
            onClick={onCloseMobile}
          />
          <div className="relative w-72 max-w-[80vw] h-full z-10 animate-in slide-in-from-right duration-200">
            {content}
          </div>
        </div>
      )}
    </>
  );
};
