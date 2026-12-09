import React, { useState, useEffect } from 'react';
import { ChurchProvider, useChurch, ActiveTab } from './context/ChurchContext.tsx';
import { Navbar } from './components/Navbar.tsx';
import { Sidebar } from './components/Sidebar.tsx';
import { LoginModal } from './components/LoginModal.tsx';
import { BackupModal } from './components/BackupModal.tsx';
import { OfflineSyncModal } from './components/OfflineSyncModal.tsx';
import { PWAInstallButton } from './components/PWAInstallButton.tsx';
import { HomeLanding } from './views/HomeLanding.tsx';
import { AttendanceManager } from './views/AttendanceManager.tsx';
import { StudentsManager } from './views/StudentsManager.tsx';
import { StagesManager } from './views/StagesManager.tsx';
import { ServantsManager } from './views/ServantsManager.tsx';
import { FollowUpManager } from './views/FollowUpManager.tsx';
import { ReportsDashboard } from './views/ReportsDashboard.tsx';
import { FamiliesManager } from './views/FamiliesManager.tsx';
import { MinistriesManager } from './views/MinistriesManager.tsx';
import { EventsCalendarManager } from './views/EventsCalendarManager.tsx';
import { FinancesManager } from './views/FinancesManager.tsx';
import { AssetsInventoryManager } from './views/AssetsInventoryManager.tsx';
import { DocumentsManager } from './views/DocumentsManager.tsx';
import { EducationalStageManager } from './views/EducationalStageManager.tsx';
import {
  ShieldAlert,
  RefreshCw,
  WifiOff,
  LogOut,
  Download,
} from 'lucide-react';

function AuthenticatedLayout() {
  const {
    activeTab,
    setActiveTab,
    authError,
    setAuthError,
    authLoading,
    currentUser,
    firebaseAuthUser,
    deviceMode,
    isOnline,
    outboxItems,
    isSyncingOutbox,
    setIsOutboxModalOpen,
    syncOutboxNow,
    wipeBlockedError,
    offlineLockState,
    legacyStorageAudit,
    retryPendingWipe,
    retryOnlineVerification,
    resendEmailVerificationHandler,
    recheckEmailVerificationHandler,
    logout,
    exportLegacyStorageSnapshot,
    dismissLegacyStorageAudit,
  } = useChurch();

  const outboxConflictCount = outboxItems.filter((i) => i.status === 'conflict').length;

  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isLoginModalOpen, setIsLoginModalOpen] = useState(false);
  const [isBackupModalOpen, setIsBackupModalOpen] = useState(false);
  const [isRetryingAction, setIsRetryingAction] = useState(false);
  const [verificationFeedback, setVerificationFeedback] = useState<string | null>(null);

  // Read URL navigation parameters.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const tabParam = params.get('tab') as ActiveTab | null;

    if (
      tabParam &&
      [
        'home',
        'attendance',
        'students',
        'stages',
        'servants',
        'followup',
        'reports',
        'families',
        'ministries',
        'events',
        'finances',
        'inventory',
        'documents',
      ].includes(tabParam)
    ) {
      setActiveTab(tabParam);
    }
  }, [setActiveTab]);

  // Fail-closed blocking screen if cache wipe failed (prevents any login/account switching)
  if (wipeBlockedError) {
    return (
      <div
        className="min-h-screen flex items-center justify-center bg-slate-100 p-6 font-sans"
        dir="rtl"
      >
        <div className="w-full max-w-lg rounded-2xl bg-white p-7 shadow-lg border border-rose-200 text-right">
          <div className="flex items-center gap-3 mb-4">
            <div className="w-12 h-12 rounded-xl bg-rose-50 border border-rose-200 flex items-center justify-center shrink-0">
              <ShieldAlert className="w-6 h-6 text-rose-600" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-slate-900">
                تعذر مسح الكاش المحلي — تم حظر تبديل الحساب
              </h1>
              <p className="text-xs text-rose-700 font-semibold">
                الحالة: wipe_pending
              </p>
            </div>
          </div>

          <p className="text-xs text-slate-700 leading-relaxed mb-4">
            لضمان عدم تسرّب بيانات الحساب السابق إلى حساب آخر، لن يسمح التطبيق بتسجيل الدخول
            قبل إتمام مسح قاعدة البيانات المحلية (IndexedDB). يرجى إغلاق أي تبويبات أخرى مفتوحة
            للتطبيق ثم إعادة المحاولة.
          </p>

          <p className="text-[11px] font-mono text-rose-800 bg-rose-50 p-2.5 rounded border border-rose-200 mb-5 break-words" dir="ltr">
            {wipeBlockedError}
          </p>

          <button
            type="button"
            disabled={isRetryingAction}
            onClick={async () => {
              setIsRetryingAction(true);
              try {
                await retryPendingWipe();
              } finally {
                setIsRetryingAction(false);
              }
            }}
            className="w-full py-3 px-4 rounded-xl bg-rose-700 hover:bg-rose-800 text-white font-bold text-sm flex items-center justify-center gap-2 transition disabled:opacity-60"
          >
            <RefreshCw className={`w-4 h-4 ${isRetryingAction ? 'animate-spin' : ''}`} />
            <span>{isRetryingAction ? 'جاري المسح...' : 'إعادة محاولة مسح الكاش المحلي'}</span>
          </button>
        </div>
      </div>
    );
  }

  // Do not display the application until Firebase resolves authentication.
  if (authLoading) {
    return (
      <div
        className="min-h-screen flex items-center justify-center bg-slate-100 p-6"
        dir="rtl"
      >
        <div className="text-center">
          <div
            className="mx-auto mb-4 h-10 w-10 animate-spin rounded-full border-4 border-slate-300 border-t-slate-800"
            aria-label="جاري التحميل"
          />
          <p className="text-slate-700 font-semibold">
            جاري التحقق من تسجيل الدخول...
          </p>
        </div>
      </div>
    );
  }

  // Offline operational TTL lock or uncached offline state
  if (offlineLockState) {
    return (
      <div
        className="min-h-screen flex items-center justify-center bg-slate-100 p-6 font-sans"
        dir="rtl"
      >
        <div className="w-full max-w-lg rounded-2xl bg-white p-7 shadow-lg border border-amber-200 text-right space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center shrink-0">
              <WifiOff className="w-6 h-6 text-amber-700" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-slate-900">
                يلزم الاتصال بالإنترنت للتحقق من الجلسة
              </h1>
              <p className="text-xs text-amber-800 font-semibold">
                {offlineLockState.reason === 'offline_unavailable'
                  ? 'لا توجد نسخة محلية موثقة لبيانات هذا الحساب'
                  : 'إجراء تشغيلي لإعادة التحقق الدوري (Offline TTL)'}
              </p>
            </div>
          </div>

          <p className="text-xs text-slate-700 leading-relaxed bg-amber-50/70 p-3.5 rounded-xl border border-amber-200">
            {offlineLockState.message}
          </p>

          {authError && (
            <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-3 font-semibold">
              {authError}
            </p>
          )}

          <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
            <button
              type="button"
              disabled={isRetryingAction}
              onClick={async () => {
                setIsRetryingAction(true);
                try {
                  await retryOnlineVerification();
                } finally {
                  setIsRetryingAction(false);
                }
              }}
              className="flex-1 py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs flex items-center justify-center gap-2 disabled:opacity-60"
            >
              <RefreshCw className={`w-4 h-4 ${isRetryingAction ? 'animate-spin' : ''}`} />
              <span>إعادة التحقق عبر الإنترنت</span>
            </button>

            <button
              type="button"
              disabled={isRetryingAction}
              onClick={async () => {
                setIsRetryingAction(true);
                try {
                  await logout();
                } finally {
                  setIsRetryingAction(false);
                }
              }}
              className="py-2.5 px-4 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-800 font-bold text-xs flex items-center justify-center gap-1.5 disabled:opacity-60"
            >
              <LogOut className="w-4 h-4" />
              <span>تسجيل الخروج ومسح الكاش</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Hide all management sections from unauthenticated visitors.
  if (!currentUser) {
    return (
      <div
        className="min-h-screen flex flex-col items-center justify-center bg-slate-100 p-6 text-center font-sans"
        dir="rtl"
      >
        <div className="w-full max-w-lg rounded-2xl bg-white p-8 shadow-sm border border-slate-200">
          <h1 className="text-2xl font-bold text-slate-800 mb-3">
            كنيسة العذراء والملاك كفر أسعد
          </h1>

          <p className="text-slate-600 mb-2">
            منظومة إدارة الخدمة ومدارس الأحد الإلكترونية
          </p>

          <p className="text-sm text-slate-500 mb-6">
            سجّل الدخول للوصول إلى خدمات النظام.
          </p>

          {authError && (
            <div
              role="alert"
              className="mb-5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"
            >
              {authError}
              <button
                type="button"
                onClick={() => setAuthError(null)}
                className="mr-3 font-bold underline"
              >
                إغلاق
              </button>
            </div>
          )}

          {firebaseAuthUser && !firebaseAuthUser.emailVerified && (
            <div className="mb-5 rounded-xl border border-amber-300 bg-amber-50/90 p-3.5 text-right text-xs space-y-2.5">
              <div className="font-bold text-amber-950">
                بانتظار تأكيد البريد الإلكتروني:{' '}
                <span className="font-mono" dir="ltr">
                  {firebaseAuthUser.email}
                </span>
              </div>
              {verificationFeedback && (
                <div className="text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg p-2 font-semibold">
                  {verificationFeedback}
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={isRetryingAction}
                  onClick={async () => {
                    setIsRetryingAction(true);
                    setVerificationFeedback(null);
                    try {
                      const verified = await recheckEmailVerificationHandler();
                      if (!verified) {
                        setAuthError(
                          'لم يتم تأكيد البريد الإلكتروني بعد. يرجى فتح رابط التحقق في بريدك ثم إعادة المحاولة.'
                        );
                      }
                    } finally {
                      setIsRetryingAction(false);
                    }
                  }}
                  className="flex-1 py-2 px-3 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold disabled:opacity-50"
                >
                  تم تأكيد البريد — فحص الدخول الآن
                </button>
                <button
                  type="button"
                  disabled={isRetryingAction}
                  onClick={async () => {
                    setIsRetryingAction(true);
                    try {
                      await resendEmailVerificationHandler();
                      setVerificationFeedback('تم إرسال رابط التأكيد مجددًا إلى بريدك الإلكتروني.');
                    } catch (err: any) {
                      setAuthError(err?.message || 'تعذر إعادة إرسال رابط التحقق.');
                    } finally {
                      setIsRetryingAction(false);
                    }
                  }}
                  className="py-2 px-3 rounded-lg bg-white border border-amber-300 hover:bg-amber-100 text-amber-900 font-bold disabled:opacity-50"
                >
                  إعادة إرسال الرابط
                </button>
                <button
                  type="button"
                  disabled={isRetryingAction}
                  onClick={() => logout()}
                  className="py-2 px-3 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 font-bold"
                >
                  تسجيل الخروج
                </button>
              </div>
            </div>
          )}

          <p className="text-xs text-slate-500 mb-2">
            للخدام والمسؤولين فقط
          </p>

          <button
            type="button"
            onClick={() => setIsLoginModalOpen(true)}
            className="w-full rounded-lg bg-slate-800 px-6 py-3 font-semibold text-white transition hover:bg-slate-700 focus:outline-none focus:ring-2 focus:ring-slate-500 focus:ring-offset-2"
          >
            متابعة
          </button>

          <PWAInstallButton variant="card" />
        </div>

        <LoginModal
          isOpen={isLoginModalOpen}
          onClose={() => setIsLoginModalOpen(false)}
        />
      </div>
    );
  }

  const handleDownloadLegacyBackup = () => {
    const json = exportLegacyStorageSnapshot();
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kafrasad_legacy_local_snapshot_${new Date().toISOString().split('T')[0]}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const renderActiveView = () => {
    switch (activeTab) {
      case 'home':
        return (
          <HomeLanding
            onOpenLoginModal={() => setIsLoginModalOpen(true)}
          />
        );

      case 'attendance':
        return <AttendanceManager />;

      case 'students':
        return <StudentsManager />;

      case 'stages':
        return <StagesManager />;

      case 'servants':
        return <ServantsManager />;

      case 'followup':
        return <FollowUpManager />;

      case 'reports':
        return <ReportsDashboard />;

      case 'families':
        return <FamiliesManager />;

      case 'ministries':
        return <MinistriesManager />;

      case 'events':
        return <EventsCalendarManager />;

      case 'finances':
        return <FinancesManager />;

      case 'inventory':
        return <AssetsInventoryManager />;

      case 'documents':
        return <DocumentsManager />;

      case 'education_review':
        return <EducationalStageManager />;

      default:
        return (
          <HomeLanding
            onOpenLoginModal={() => setIsLoginModalOpen(true)}
          />
        );
    }
  };

  return (
    <div
      className="min-h-screen bg-slate-100 flex flex-col font-sans text-slate-900"
      dir="rtl"
    >
      <Navbar
        onOpenMobileMenu={() => setIsMobileMenuOpen(true)}
        onOpenLoginModal={() => setIsLoginModalOpen(true)}
      />

      {authError && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 flex items-center justify-between text-xs font-semibold shadow-sm">
          <div className="flex items-center gap-2 max-w-5xl mx-auto flex-1">
            <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
            <span>{authError}</span>
          </div>

          <button
            type="button"
            onClick={() => setAuthError(null)}
            className="p-1 hover:bg-amber-100 rounded text-amber-700 text-xs font-bold"
            aria-label="إغلاق التنبيه"
          >
            إغلاق
          </button>
        </div>
      )}

      {legacyStorageAudit && !legacyStorageAudit.allSafeToRemove && (
        <div className="bg-sky-50 border-b border-sky-200 text-sky-950 px-4 py-2.5 text-xs">
          <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-2">
            <span>
              <strong>تنبيه حماية البيانات المحلية:</strong> وُجد {legacyStorageAudit.totalUnsyncedCount} سجل
              في تخزين المتصفح القديم لم يُطابق البيانات المحملة حاليًا من السحابة، لذا{' '}
              <strong>تم الإبقاء عليه دون حذف</strong> منعًا لأي فقدان.
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleDownloadLegacyBackup}
                className="px-2.5 py-1 rounded bg-sky-700 hover:bg-sky-800 text-white font-bold flex items-center gap-1"
              >
                <Download className="w-3.5 h-3.5" />
                <span>تنزيل نسخة أمان JSON</span>
              </button>
              <button
                type="button"
                onClick={dismissLegacyStorageAudit}
                className="px-2 py-1 rounded text-sky-800 hover:bg-sky-100 font-bold"
              >
                إخفاء
              </button>
            </div>
          </div>
        </div>
      )}

      {(!isOnline || outboxItems.length > 0) && (
        <div
          className={`border-b px-4 py-2 text-xs ${
            outboxConflictCount > 0
              ? 'bg-rose-50 border-rose-200 text-rose-950'
              : !isOnline
                ? 'bg-amber-50 border-amber-200 text-amber-950'
                : 'bg-sky-50 border-sky-200 text-sky-950'
          }`}
        >
          <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-semibold">
              <WifiOff className="w-4 h-4 shrink-0" />
              <span>
                {outboxConflictCount > 0
                  ? `توجد ${outboxConflictCount} تعديلات متضاربة مع السيرفر وتحتاج قرارك اليدوي لحل التضارب.`
                  : !isOnline && deviceMode === 'shared'
                    ? 'وضع عدم الاتصال (جهاز مشترك): البيانات في الذاكرة المؤقتة فقط ولا يُسمح بحفظ تعديلات محلية هنا.'
                    : !isOnline
                      ? 'وضع عدم الاتصال (جهاز شخصي): التعديلات محفوظة مؤقتًا في قائمة المزامنة (بيانات المتصفح المحلية غير مشفرة) وستُرفع تلقائيًا عند عودة الإنترنت.'
                      : `توجد ${outboxItems.length} تعديلات محلية بانتظار المزامنة مع السحابة.`}
              </span>
            </div>
            <div className="flex items-center gap-2">
              {isOnline && outboxItems.length > 0 && (
                <button
                  type="button"
                  disabled={isSyncingOutbox}
                  onClick={() => syncOutboxNow()}
                  className="px-2.5 py-1 rounded bg-slate-900 hover:bg-slate-800 text-white font-bold disabled:opacity-50"
                >
                  {isSyncingOutbox ? 'جاري المزامنة...' : 'مزامنة الآن'}
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsOutboxModalOpen(true)}
                className="px-2.5 py-1 rounded border border-current/25 bg-white/80 hover:bg-white font-bold"
              >
                عرض التفاصيل ({outboxItems.length})
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="flex-1 flex max-w-7xl w-full mx-auto">
        <Sidebar
          isMobileOpen={isMobileMenuOpen}
          onCloseMobile={() => setIsMobileMenuOpen(false)}
          onOpenBackupModal={() => setIsBackupModalOpen(true)}
        />

        <main className="flex-1 p-4 sm:p-6 lg:p-8 min-w-0 overflow-y-auto">
          {renderActiveView()}
        </main>
      </div>

      <LoginModal
        isOpen={isLoginModalOpen}
        onClose={() => setIsLoginModalOpen(false)}
      />

      <BackupModal
        isOpen={isBackupModalOpen}
        onClose={() => setIsBackupModalOpen(false)}
      />

      <OfflineSyncModal />
    </div>
  );
}

export default function AuthenticatedApp() {
  return (
    <ChurchProvider>
      <AuthenticatedLayout />
    </ChurchProvider>
  );
}
