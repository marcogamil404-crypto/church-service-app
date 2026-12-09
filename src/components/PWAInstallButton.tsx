import React, { useState } from 'react';
import { Download, Share, PlusSquare, X, Smartphone } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';

interface PWAInstallButtonProps {
  variant?: 'navbar' | 'card';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  variant = 'navbar',
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        aria-label="تثبيت التطبيق على الجهاز"
        className={
          variant === 'navbar'
            ? 'flex items-center gap-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/40 px-2.5 py-1.5 text-xs font-bold text-amber-200 transition-colors focus:outline-none focus:ring-2 focus:ring-amber-400'
            : 'mt-3 w-full flex items-center justify-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm font-bold text-amber-900 hover:bg-amber-100 transition-colors focus:outline-none focus:ring-2 focus:ring-amber-500'
        }
      >
        <Download className="w-4 h-4 shrink-0" />
        <span>تثبيت التطبيق</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          aria-label="طريقة تثبيت التطبيق على آيفون وآيباد"
          className={
            variant === 'navbar'
              ? 'flex items-center gap-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/40 px-2.5 py-1.5 text-xs font-bold text-amber-200 transition-colors focus:outline-none focus:ring-2 focus:ring-amber-400'
              : 'mt-3 w-full flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-slate-50 px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-100 transition-colors focus:outline-none focus:ring-2 focus:ring-slate-400'
          }
        >
          <Smartphone className="w-4 h-4 shrink-0" />
          <span>تثبيت على iPhone / iPad</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
            dir="rtl"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ios-install-title"
          >
            <div className="w-full max-w-sm rounded-2xl bg-white p-6 text-right shadow-2xl border border-slate-200">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <h3
                  id="ios-install-title"
                  className="text-base font-bold text-slate-900"
                >
                  تثبيت التطبيق على iPhone / iPad
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                  aria-label="إغلاق نافذة التثبيت"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <ol className="mt-4 space-y-3 text-sm text-slate-700">
                <li className="flex items-start gap-2.5">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-amber-100 text-xs font-bold text-amber-900">
                    1
                  </span>
                  <span className="leading-relaxed">
                    افتح الموقع في متصفح <strong>Safari</strong> ثم اضغط على زر{' '}
                    <span className="inline-flex items-center gap-1 font-bold text-slate-900">
                      مشاركة <Share className="w-3.5 h-3.5 text-sky-600" />
                    </span>{' '}
                    في شريط الأدوات.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-amber-100 text-xs font-bold text-amber-900">
                    2
                  </span>
                  <span className="leading-relaxed">
                    مرر للأسفل واختر{' '}
                    <span className="inline-flex items-center gap-1 font-bold text-slate-900">
                      إضافة إلى الشاشة الرئيسية{' '}
                      <PlusSquare className="w-3.5 h-3.5 text-amber-700" />
                    </span>
                    .
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-amber-100 text-xs font-bold text-amber-900">
                    3
                  </span>
                  <span className="leading-relaxed">
                    اضغط <strong>إضافة (Add)</strong> ليظهر التطبيق بأيقونة الكنيسة.
                  </span>
                </li>
              </ol>

              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 w-full rounded-xl bg-slate-900 py-2.5 text-sm font-bold text-white hover:bg-slate-800 transition-colors"
              >
                فهمت
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
