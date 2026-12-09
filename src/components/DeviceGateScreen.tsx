import React, { useState } from 'react';
import { ShieldAlert, RefreshCw } from 'lucide-react';
import { type LocalCacheState } from '../utils/deviceSessionLogic.ts';

interface DeviceGateScreenProps {
  cacheState: LocalCacheState;
  onRetryWipe: () => Promise<void>;
}

export const DeviceGateScreen: React.FC<DeviceGateScreenProps> = ({
  cacheState,
  onRetryWipe,
}) => {
  const [isWiping, setIsWiping] = useState(false);

  const handleRetryWipe = async () => {
    setIsWiping(true);
    try {
      await onRetryWipe();
    } finally {
      setIsWiping(false);
    }
  };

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
              تعذر إتمام مسح الكاش المحلي
            </h1>
            <p className="text-xs text-rose-700 font-semibold">
              الحماية الصارمة مفعّلة (wipe_pending) — الدخول محظور مؤقتًا
            </p>
          </div>
        </div>

        <div className="rounded-xl bg-rose-50/70 border border-rose-200 p-4 text-xs text-slate-800 space-y-2 leading-relaxed mb-5">
          <p className="font-bold text-rose-900">
            لماذا تم إيقاف فتح التطبيق أو تبديل الحساب؟
          </p>
          <p>
            لحماية خصوصية الخادم السابق، يمنع النظام تحميل أي حساب جديد طالما لم يتم
            التأكد من مسح قاعدة البيانات المحلية (IndexedDB) بالكامل.
          </p>
          <p>
            يحدث هذا عادةً عند وجود <strong>تبويب آخر للتطبيق ما زال مفتوحًا</strong> في
            المتصفح. يرجى إغلاق جميع تبويبات التطبيق الأخرى ثم الضغط على زر إعادة المحاولة.
          </p>
          {cacheState.lastError && (
            <p className="text-[11px] font-mono text-rose-800 bg-white/80 p-2 rounded border border-rose-200 break-words" dir="ltr">
              {cacheState.lastError}
            </p>
          )}
        </div>

        <button
          type="button"
          onClick={handleRetryWipe}
          disabled={isWiping}
          className="w-full py-3 px-4 rounded-xl bg-rose-700 hover:bg-rose-800 text-white font-bold text-sm flex items-center justify-center gap-2 transition disabled:opacity-60"
        >
          <RefreshCw className={`w-4 h-4 ${isWiping ? 'animate-spin' : ''}`} />
          <span>{isWiping ? 'جاري محاولة المسح...' : 'إعادة محاولة مسح الكاش المحلي'}</span>
        </button>
      </div>
    </div>
  );
};
