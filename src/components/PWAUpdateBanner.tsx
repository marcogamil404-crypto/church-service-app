import React from 'react';
import { RefreshCw, WifiOff, X } from 'lucide-react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { useOnlineStatus } from '../hooks/useOnlineStatus.ts';

const UPDATE_CHECK_INTERVAL_MS = 60 * 60 * 1000;

export const PWAUpdateBanner: React.FC = () => {
  const isOnline = useOnlineStatus();

  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return;

      setInterval(() => {
        if (navigator.onLine) {
          registration.update().catch(() => {
            // Ignore transient network errors when checking for updates
          });
        }
      }, UPDATE_CHECK_INTERVAL_MS);
    },
  });

  return (
    <>
      {needRefresh && (
        <div
          role="status"
          aria-live="polite"
          dir="rtl"
          className="fixed bottom-4 right-4 left-4 sm:left-auto sm:max-w-md z-50 rounded-xl bg-slate-900 text-white p-4 shadow-2xl border border-amber-500/50 flex flex-col gap-3"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <div className="mt-0.5 rounded-lg bg-amber-500/20 p-1.5 text-amber-400 shrink-0">
                <RefreshCw className="w-4 h-4" />
              </div>
              <div>
                <p className="text-sm font-bold text-amber-100">
                  يتوفر تحديث جديد للتطبيق
                </p>
                <p className="text-xs text-slate-300 mt-0.5 leading-relaxed">
                  حفاظاً على البيانات المفتوحة، لن يتم التحديث تلقائياً. اضغط «تحديث الآن» عند انتهائك.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setNeedRefresh(false)}
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              aria-label="تأجيل التحديث"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setNeedRefresh(false)}
              className="rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-300 hover:bg-slate-800 transition-colors"
            >
              لاحقاً
            </button>
            <button
              type="button"
              onClick={() => updateServiceWorker(true)}
              className="rounded-lg bg-amber-500 hover:bg-amber-400 px-3.5 py-1.5 text-xs font-bold text-slate-950 transition-colors"
            >
              تحديث الآن
            </button>
          </div>
        </div>
      )}

      {!isOnline && (
        <div
          role="status"
          aria-live="polite"
          dir="rtl"
          className="fixed bottom-4 left-4 z-40 flex items-center gap-2 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-bold text-white shadow-lg border border-amber-400/50"
        >
          <WifiOff className="w-3.5 h-3.5 shrink-0" />
          <span>وضع عدم الاتصال — واجهة التطبيق مخزنة محلياً</span>
        </div>
      )}
    </>
  );
};
