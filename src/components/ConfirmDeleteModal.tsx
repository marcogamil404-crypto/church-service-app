import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Ban,
  Loader2,
  ShieldAlert,
  Trash2,
  WifiOff,
  X,
} from 'lucide-react';
import type { DeleteCheckResult } from '../utils/deleteSafetyLogic.ts';

interface ConfirmDeleteModalProps {
  isOpen: boolean;
  safety: DeleteCheckResult | null;
  isOnline: boolean;
  onClose: () => void;
  onConfirmDelete: () => Promise<void>;
  onDeactivate?: () => Promise<void>;
  confirmLabel?: string;
  deactivateLabel?: string;
}

export const ConfirmDeleteModal: React.FC<ConfirmDeleteModalProps> = ({
  isOpen,
  safety,
  isOnline,
  onClose,
  onConfirmDelete,
  onDeactivate,
  confirmLabel,
  deactivateLabel = 'تعطيل / أرشفة بدل الحذف',
}) => {
  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setErrorMessage(null);
      setIsProcessing(false);
    }
  }, [isOpen, safety?.targetName]);

  if (!isOpen || !safety) return null;

  const isBlocked = safety.blockingReasons.length > 0 || !safety.canHardDelete;
  const requiresOnline = safety.actionKind === 'permanent';
  const offlineBlocked = requiresOnline && !isOnline;

  const handleConfirm = async () => {
    if (isProcessing || isBlocked || offlineBlocked) return;
    setErrorMessage(null);
    setIsProcessing(true);
    try {
      await onConfirmDelete();
      onClose();
    } catch (err: any) {
      setErrorMessage(err?.message || 'تعذر تنفيذ عملية الحذف. يرجى المحاولة لاحقًا.');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleDeactivate = async () => {
    if (!onDeactivate || isProcessing) return;
    setErrorMessage(null);
    setIsProcessing(true);
    try {
      await onDeactivate();
      onClose();
    } catch (err: any) {
      setErrorMessage(err?.message || 'تعذر تعطيل السجل. يرجى المحاولة لاحقًا.');
    } finally {
      setIsProcessing(false);
    }
  };

  const defaultConfirmText =
    safety.actionKind === 'remove_link' ? 'نعم، إزالة الارتباط' : 'نعم، حذف نهائي';

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-sm animate-in fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-delete-modal-title"
      dir="rtl"
    >
      <div className="relative w-full max-w-lg bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden text-right">
        {/* Header */}
        <div
          className={`p-4 flex items-center justify-between border-b ${
            isBlocked
              ? 'bg-amber-900 text-white border-amber-700'
              : 'bg-rose-950 text-white border-rose-800'
          }`}
        >
          <div className="flex items-center gap-2.5">
            {isBlocked ? (
              <Ban className="w-5 h-5 text-amber-300 shrink-0" />
            ) : (
              <ShieldAlert className="w-5 h-5 text-rose-300 shrink-0" />
            )}
            <div>
              <h3 id="confirm-delete-modal-title" className="font-bold text-sm sm:text-base">
                {isBlocked
                  ? `تعذر حذف ${safety.entityTypeLabel}`
                  : safety.actionKind === 'remove_link'
                    ? `تأكيد ${safety.entityTypeLabel}`
                    : `تأكيد حذف ${safety.entityTypeLabel}`}
              </h3>
              <p className="text-[11px] opacity-85">
                {safety.actionKind === 'remove_link'
                  ? 'فصل عضوية بدون حذف السجل المركزي'
                  : 'عملية حساسة تخضع لفحص السجلات المرتبطة'}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={isProcessing}
            onClick={onClose}
            className="p-1 rounded-lg text-white/70 hover:text-white hover:bg-white/10 disabled:opacity-40"
            aria-label="إغلاق"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 max-h-[70vh] overflow-y-auto">
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
            <div>
              <span className="text-[11px] text-slate-500 font-bold block">العنصر المستهدف:</span>
              <span className="text-sm font-bold text-slate-900">{safety.targetName}</span>
            </div>
            <span
              className={`text-[11px] font-bold px-2.5 py-1 rounded-full border shrink-0 ${
                safety.actionKind === 'remove_link'
                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                  : 'bg-rose-50 text-rose-800 border-rose-200'
              }`}
            >
              {safety.actionKind === 'remove_link' ? 'فصل ارتباط فقط' : 'حذف نهائي'}
            </span>
          </div>

          {/* Blocking Reasons */}
          {isBlocked && (
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-300 space-y-2">
              <div className="flex items-center gap-2 text-amber-900 font-bold text-xs sm:text-sm">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
                <span>تم منع الحذف الصلب لحماية البيانات المرتبطة التالية:</span>
              </div>
              <ul className="list-disc list-inside space-y-1 text-xs text-amber-900 leading-relaxed">
                {safety.blockingReasons.map((reason, idx) => (
                  <li key={idx}>{reason}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Offline Notice */}
          {offlineBlocked && !isBlocked && (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-semibold flex items-center gap-2">
              <WifiOff className="w-4 h-4 shrink-0 text-amber-700" />
              <span>الحذف النهائي متاح فقط أثناء الاتصال بالإنترنت لحماية السجلات السحابية.</span>
            </div>
          )}

          {/* Factual Impact Warnings */}
          {safety.warnings.length > 0 && (
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5 text-xs text-slate-700">
              <span className="font-bold text-slate-900 block">ملاحظات الأمان ونطاق التأثير:</span>
              <ul className="list-disc list-inside space-y-1 leading-relaxed">
                {safety.warnings.map((w, idx) => (
                  <li key={idx}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Action Error Banner (keeps modal open & preserves record) */}
          {errorMessage && (
            <div
              role="alert"
              className="p-3.5 rounded-xl bg-rose-50 border border-rose-300 text-rose-900 text-xs font-semibold flex items-start gap-2"
            >
              <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{errorMessage}</span>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="p-4 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            disabled={isProcessing}
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-xs font-bold disabled:opacity-50"
          >
            إلغاء وتراجع
          </button>

          {safety.canDeactivate && onDeactivate && (
            <button
              type="button"
              disabled={isProcessing || !isOnline}
              onClick={handleDeactivate}
              className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-bold flex items-center gap-1.5 shadow-sm"
            >
              {isProcessing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Archive className="w-3.5 h-3.5" />
              )}
              <span>{deactivateLabel}</span>
            </button>
          )}

          {!isBlocked && (
            <button
              type="button"
              disabled={isProcessing || offlineBlocked}
              onClick={handleConfirm}
              className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-bold flex items-center gap-1.5 shadow-sm"
            >
              {isProcessing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Trash2 className="w-3.5 h-3.5" />
              )}
              <span>{isProcessing ? 'جاري التنفيذ...' : confirmLabel || defaultConfirmText}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
