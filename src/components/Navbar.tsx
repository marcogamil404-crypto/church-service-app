import React, { useState } from 'react';
import { useChurch } from '../context/ChurchContext.tsx';
import { CopticCross } from './CopticCross.tsx';
import {
  Bell,
  CheckCircle,
  ChevronDown,
  LogOut,
  Menu,
  ShieldCheck,
  UserCheck,
  X,
  User as UserIcon,
  Laptop,
  MonitorCheck,
  Wifi,
  WifiOff,
  RefreshCw,
} from 'lucide-react';
import { findStudentsNeedingVisitation } from '../utils/churchLogic.ts';
import { PWAInstallButton } from './PWAInstallButton.tsx';

interface NavbarProps {
  onOpenMobileMenu: () => void;
  onOpenLoginModal: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  onOpenMobileMenu,
  onOpenLoginModal,
}) => {
  const {
    currentUser,
    users,
    students,
    attendanceRecords,
    authLoading,
    logout,
    switchAccountSafely,
    deviceMode,
    setActiveTab,
    isFirebaseConnected,
    isOnline,
    outboxItems,
    isSyncingOutbox,
    setIsOutboxModalOpen,
    signInWithGoogleHandler,
  } = useChurch();

  const conflictCount = outboxItems.filter((i) => i.status === 'conflict').length;
  const pendingCount = outboxItems.length;

  const [showUserDropdown, setShowUserDropdown] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);

  // Calculate absentees needing attention
  const needingVisitation = findStudentsNeedingVisitation(students, attendanceRecords, 2);

  return (
    <header className="sticky top-0 z-30 bg-slate-900 text-white shadow-md border-b border-amber-600/30">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16">
          {/* Right side: Church Brand and Cross */}
          <div className="flex items-center space-x-3 space-x-reverse">
            <button
              type="button"
              onClick={onOpenMobileMenu}
              className="md:hidden p-2 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500"
              aria-label="فتح القائمة الرئيسية"
            >
              <Menu className="w-6 h-6" />
            </button>

            <button
              onClick={() => setActiveTab('home')}
              className="flex items-center space-x-3 space-x-reverse text-right group focus:outline-none"
            >
              <div className="w-10 h-10 rounded-full bg-gradient-to-tr from-amber-600 to-amber-400 p-0.5 shadow-sm flex items-center justify-center shrink-0">
                <div className="w-full h-full bg-slate-900 rounded-full flex items-center justify-center group-hover:bg-slate-800 transition-colors">
                  <CopticCross size={24} variant="gold" />
                </div>
              </div>
              <div className="hidden sm:block">
                <div className="flex items-center space-x-1.5 space-x-reverse">
                  <h1 className="font-bold text-base sm:text-lg text-amber-100 tracking-tight leading-tight">
                    كنيسة السيدة العذراء ورئيس الملائكة ميخائيل
                  </h1>
                </div>
                <p className="text-xs text-amber-400/90 font-medium">
                 إيبارشية الزقازيق ومنيا القمح • كفر أسعد
                </p>
              </div>
            </button>
          </div>

          {/* Left side: User profile, quick switcher, notifications & actions */}
          <div className="flex items-center space-x-2 sm:space-x-3 space-x-reverse">
            {/* Online/Offline & Outbox Sync Status Button */}
            <button
              type="button"
              onClick={() => setIsOutboxModalOpen(true)}
              aria-label="حالة الاتصال وقائمة المزامنة المحلية"
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors ${
                conflictCount > 0
                  ? 'bg-rose-950/80 text-rose-200 border-rose-500/60 hover:bg-rose-900'
                  : !isOnline
                    ? 'bg-amber-950/70 text-amber-300 border-amber-500/50 hover:bg-amber-900/70'
                    : pendingCount > 0
                      ? 'bg-sky-950/70 text-sky-200 border-sky-500/50 hover:bg-sky-900/70'
                      : isFirebaseConnected
                        ? 'bg-emerald-950/60 text-emerald-300 border-emerald-500/40 hover:bg-emerald-900/60'
                        : 'bg-amber-950/60 text-amber-300 border-amber-500/40 hover:bg-amber-900/60'
              }`}
              title={
                !isOnline
                  ? 'العمل بدون اتصال بالإنترنت — اضغط لفتح قائمة المزامنة'
                  : isFirebaseConnected
                    ? 'متصل بقاعدة بيانات Cloud Firestore السحابية'
                    : 'جاري الاتصال بقاعدة البيانات السحابية'
              }
            >
              {!isOnline ? (
                <WifiOff className="w-3.5 h-3.5 text-amber-300 shrink-0" />
              ) : isSyncingOutbox ? (
                <RefreshCw className="w-3.5 h-3.5 text-sky-300 animate-spin shrink-0" />
              ) : (
                <Wifi className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              )}
              <span className="hidden sm:inline">
                {conflictCount > 0
                  ? `تضارب مزامنة (${conflictCount})`
                  : !isOnline
                    ? 'بدون إنترنت'
                    : pendingCount > 0
                      ? `مزامنة معلقة (${pendingCount})`
                      : isFirebaseConnected
                        ? 'متصل سحابيًا'
                        : 'جاري الاتصال'}
              </span>
              {pendingCount > 0 && (
                <span
                  className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                    conflictCount > 0 ? 'bg-rose-600 text-white' : 'bg-amber-400 text-slate-950'
                  }`}
                >
                  {pendingCount}
                </span>
              )}
            </button>

            {/* PWA Install Button (hidden automatically when installed) */}
            <PWAInstallButton variant="navbar" />

            {/* Real Firebase User Badge or Login Button */}
            {authLoading ? (
              <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 text-slate-300 text-xs">
                <span className="w-3 h-3 border-2 border-amber-400 border-t-transparent rounded-full animate-spin" />
                <span>جاري التحقق...</span>
              </div>
            ) : currentUser ? (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setShowUserDropdown(!showUserDropdown)}
                  className="flex items-center space-x-2 space-x-reverse bg-slate-800 hover:bg-slate-700/80 border border-slate-700 px-3 py-1.5 rounded-lg text-sm transition-all focus:outline-none focus:ring-2 focus:ring-amber-500"
                  aria-expanded={showUserDropdown}
                  aria-haspopup="true"
                >
                  <div className="w-7 h-7 rounded-full bg-amber-500/20 text-amber-300 flex items-center justify-center text-xs font-bold border border-amber-500/40">
                    {currentUser.role === 'admin' ? (
                      <ShieldCheck className="w-4 h-4 text-amber-400" />
                    ) : (
                      <UserCheck className="w-4 h-4 text-sky-400" />
                    )}
                  </div>
                  <div className="text-right hidden md:block">
                    <div className="text-xs font-semibold text-slate-200 leading-tight">
                      {currentUser.name}
                    </div>
                    <div className="text-[10px] text-amber-400 font-medium">
                      {currentUser.role === 'admin' ? 'مشرف عام (Admin)' : 'خادم معتمد (Servant)'}
                    </div>
                  </div>
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                </button>

                {/* Dropdown Menu */}
                {showUserDropdown && (
                  <div className="absolute left-0 mt-2 w-72 bg-white rounded-xl shadow-2xl border border-slate-200 py-2 text-slate-800 z-50 animate-in fade-in slide-in-from-top-2">
                    <div className="px-4 py-2.5 border-b border-slate-100 bg-slate-50">
                      <div className="text-xs font-bold text-slate-900">{currentUser.name}</div>
                      <div className="text-[11px] text-slate-500 font-mono mt-0.5" dir="ltr">
                        {currentUser.email || currentUser.username}
                      </div>
                      <div className="mt-1.5 flex items-center justify-between">
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-200">
                          {currentUser.role === 'admin' ? 'مشرف عام كامل الصلاحيات' : 'خادم معتمد'}
                        </span>
                        <span className="text-[10px] text-emerald-700 font-semibold flex items-center gap-1">
                          <CheckCircle className="w-3 h-3 text-emerald-600" />
                          حساب نشط
                        </span>
                      </div>
                    </div>

                    <div className="p-2 space-y-1">
                      <button
                        type="button"
                        onClick={() => {
                          setShowUserDropdown(false);
                          setActiveTab('attendance');
                        }}
                        className="w-full text-right px-3 py-2 rounded-lg text-xs font-semibold hover:bg-amber-50 text-slate-700 transition-colors"
                      >
                        تسجيل الحضور والغياب
                      </button>
                      {currentUser.role === 'admin' && (
                        <button
                          type="button"
                          onClick={() => {
                            setShowUserDropdown(false);
                            setActiveTab('servants');
                          }}
                          className="w-full text-right px-3 py-2 rounded-lg text-xs font-semibold hover:bg-amber-50 text-slate-700 transition-colors"
                        >
                          إدارة حسابات الخدام والصلاحيات
                        </button>
                      )}
                    </div>

                    <div className="px-4 py-2 bg-slate-50/70 border-b border-slate-100 flex items-center gap-1.5 text-[11px] text-slate-600">
                      {deviceMode === 'personal' ? (
                        <Laptop className="w-3.5 h-3.5 text-sky-700 shrink-0" />
                      ) : (
                        <MonitorCheck className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                      )}
                      <span>
                        {deviceMode === 'personal' ? 'جهاز شخصي (كاش أوفلاين)' : 'جهاز مشترك (ذاكرة فقط)'}
                      </span>
                    </div>

                    <div className="border-t border-slate-100 p-2 bg-slate-50 flex items-center justify-between">
                      <button
                        type="button"
                        onClick={async () => {
                          setShowUserDropdown(false);
                          const cleared = await switchAccountSafely();
                          if (cleared) {
                            onOpenLoginModal();
                          }
                        }}
                        className="text-xs text-slate-600 hover:text-amber-700 font-medium px-2 py-1"
                      >
                        تبديل الحساب
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          setShowUserDropdown(false);
                          await logout();
                        }}
                        className="text-xs text-red-600 hover:text-red-700 font-bold flex items-center gap-1 px-2.5 py-1 rounded-lg hover:bg-red-50 transition-colors"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        <span>تسجيل الخروج الفعلي</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={onOpenLoginModal}
                className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold px-4 py-1.5 rounded-lg text-sm shadow transition-all focus:outline-none focus:ring-2 focus:ring-amber-300"
              >
                تسجيل الدخول
              </button>
            )}

            {/* Visitation Alert Bell */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowNotifications(!showNotifications)}
                className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 relative focus:outline-none focus:ring-2 focus:ring-amber-500"
                aria-label="تنبيهات الافتقاد والمتابعة"
              >
                <Bell className="w-5 h-5" />
                {needingVisitation.length > 0 && (
                  <span className="absolute -top-1 -right-1 bg-rose-600 text-white text-[10px] font-bold w-4 h-4 rounded-full flex items-center justify-center animate-pulse">
                    {needingVisitation.length}
                  </span>
                )}
              </button>

              {/* Notification Popup */}
              {showNotifications && (
                <div className="absolute left-0 mt-2 w-80 bg-white rounded-xl shadow-2xl border border-slate-200 p-3 text-slate-800 z-50">
                  <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                    <h3 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                      <Bell className="w-4 h-4 text-amber-600" />
                      تنبيهات الغياب والافتقاد
                    </h3>
                    <button
                      onClick={() => setShowNotifications(false)}
                      className="text-slate-400 hover:text-slate-600"
                      aria-label="إغلاق"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="mt-2 divide-y divide-slate-100 max-h-60 overflow-y-auto">
                    {needingVisitation.length === 0 ? (
                      <p className="text-xs text-slate-500 text-center py-4">
                        لا يوجد مخدومين متغيبين لأكثر من أسبوعين حالياً!
                      </p>
                    ) : (
                      needingVisitation.map((item) => (
                        <div key={item.student.id} className="py-2 text-right">
                          <p className="text-xs font-semibold text-slate-800">
                            {item.student.fullName}
                          </p>
                          <p className="text-[11px] text-rose-600 font-medium">
                            غائب {item.consecutiveAbsences} أسابيع متتالية
                          </p>
                        </div>
                      ))
                    )}
                  </div>
                  {needingVisitation.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowNotifications(false);
                        setActiveTab('followup');
                      }}
                      className="mt-2 w-full py-1.5 text-center bg-amber-50 hover:bg-amber-100 text-amber-900 rounded-lg text-xs font-bold block"
                    >
                      فتح سجل الافتقاد الكامل
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </header>
  );
};
