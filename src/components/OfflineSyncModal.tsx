import React, { useState } from 'react';
import { useChurch } from '../context/ChurchContext.tsx';
import {
  filterPermittedOutboxOverrideOptions,
  OutboxConflictResolutionStrategy,
  OutboxItem,
} from '../utils/offlineOutboxLogic.ts';
import {
  AlertTriangle,
  CheckCircle2,
  CloudOff,
  Download,
  GitMerge,
  Loader2,
  RefreshCw,
  Trash2,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';

function formatConflictValue(value: unknown): string {
  if (value === undefined || value === null || value === '') return '— (فارغ)';
  if (typeof value === 'boolean') return value ? 'نعم' : 'لا';
  if (Array.isArray(value)) return `${value.length} عنصر`;
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }
  return String(value);
}

function getStatusBadge(status: OutboxItem['status']) {
  switch (status) {
    case 'conflict':
      return {
        label: 'تضارب يحتاج مراجعة',
        className: 'bg-rose-100 text-rose-800 border-rose-300',
      };
    case 'failed':
      return {
        label: 'تعذرت المزامنة مؤقتًا',
        className: 'bg-amber-100 text-amber-900 border-amber-300',
      };
    case 'syncing':
      return {
        label: 'جاري المزامنة...',
        className: 'bg-sky-100 text-sky-800 border-sky-300',
      };
    default:
      return {
        label: 'بانتظار الإنترنت',
        className: 'bg-slate-100 text-slate-700 border-slate-300',
      };
  }
}

export const OfflineSyncModal: React.FC = () => {
  const {
    isOutboxModalOpen,
    setIsOutboxModalOpen,
    isOnline,
    deviceMode,
    currentUser,
    stages,
    classes,
    outboxItems,
    isSyncingOutbox,
    lastOutboxSyncMessage,
    pendingLogoutAction,
    cancelPendingLogoutAction,
    confirmDiscardOutboxAndProceed,
    exportUnsyncedOutboxJson,
    syncOutboxNow,
    resolveOutboxConflict,
  } = useChurch();

  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [resolutionError, setResolutionError] = useState<string | null>(null);
  const [refOverrides, setRefOverrides] = useState<Record<string, { stageId: string; classId: string }>>({});

  if (!isOutboxModalOpen) return null;

  const conflictItems = outboxItems.filter((i) => i.status === 'conflict');
  const pendingOrFailedItems = outboxItems.filter((i) => i.status !== 'conflict');

  const handleDownloadDraft = () => {
    const json = exportUnsyncedOutboxJson();
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kafrasad_unsynced_outbox_${new Date().toISOString().split('T')[0]}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleResolve = async (
    itemId: string,
    strategy: OutboxConflictResolutionStrategy,
    overrideRefs?: { stageId: string; classId: string }
  ) => {
    setResolutionError(null);
    setResolvingId(itemId);
    try {
      const res = await resolveOutboxConflict(itemId, strategy, overrideRefs);
      if (!res.resolved && res.error) {
        setResolutionError(res.error);
      } else if (res.resolved) {
        setRefOverrides((prev) => {
          const next = { ...prev };
          delete next[itemId];
          return next;
        });
      }
    } finally {
      setResolvingId(null);
    }
  };

  const handleClose = () => {
    if (pendingLogoutAction) {
      cancelPendingLogoutAction();
    }
    setIsOutboxModalOpen(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="حالة المزامنة المحلية وحل التضاربات"
    >
      <div
        className="relative w-full max-w-2xl max-h-[90vh] flex flex-col bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden text-right"
        dir="rtl"
      >
        {/* Header */}
        <div className="bg-slate-900 p-4 text-white flex items-center justify-between border-b border-amber-600/30 shrink-0">
          <div className="flex items-center gap-2.5">
            {isOnline ? (
              <Wifi className="w-5 h-5 text-emerald-400" />
            ) : (
              <WifiOff className="w-5 h-5 text-amber-400" />
            )}
            <div>
              <h2 className="font-bold text-base text-amber-100">
                قائمة المزامنة المحلية وحل التضاربات (Outbox)
              </h2>
              <p className="text-[11px] text-slate-300">
                {deviceMode === 'personal'
                  ? 'وضع الجهاز الشخصي: التعديلات غير المرفوعة محفوظة محليًا حتى إتمام المزامنة'
                  : 'وضع الجهاز المشترك: لا يتم حفظ تعديلات أوفلاين على هذا الجهاز'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
            aria-label="إغلاق نافذة المزامنة"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="p-5 space-y-4 overflow-y-auto flex-1">
          {/* Pending Logout / Switch Account / Switch Device Safety Guard */}
          {pendingLogoutAction && outboxItems.length > 0 && (
            <div className="rounded-xl border-2 border-rose-300 bg-rose-50 p-4 space-y-3">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-5 h-5 text-rose-700 shrink-0 mt-0.5" />
                <div>
                  <h3 className="text-sm font-bold text-rose-950">
                    تنبيه: توجد {outboxItems.length} تعديلات محلية لم تُرفع للسحابة بعد!
                  </h3>
                  <p className="text-xs text-rose-800 mt-1 leading-relaxed">
                    {pendingLogoutAction.type === 'switch_device'
                      ? 'تغيير وضع الجهاز سيمسح الكاش المحلي بالكامل. '
                      : pendingLogoutAction.type === 'switch_account'
                        ? 'تبديل الحساب سيمسح الكاش المحلي بالكامل. '
                        : 'تسجيل الخروج الفعلي سيمسح الكاش المحلي بالكامل. '}
                    لحماية تعبك من الضياع، يرجى مزامنة التعديلات أو تنزيل نسخة احتياطية JSON قبل المتابعة.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                {isOnline && (
                  <button
                    type="button"
                    disabled={isSyncingOutbox}
                    onClick={() => syncOutboxNow()}
                    className="px-3.5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
                  >
                    {isSyncingOutbox ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="w-3.5 h-3.5" />
                    )}
                    <span>مزامنة التعديلات الآن</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleDownloadDraft}
                  className="px-3.5 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>تصدير نسخة احتياطية JSON</span>
                </button>

                <button
                  type="button"
                  onClick={() => confirmDiscardOutboxAndProceed()}
                  className="px-3.5 py-2 rounded-lg bg-rose-700 hover:bg-rose-800 text-white text-xs font-bold flex items-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>تجاهل التعديلات ومتابعة الخروج</span>
                </button>

                <button
                  type="button"
                  onClick={handleClose}
                  className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold"
                >
                  إلغاء والبقاء بالحساب
                </button>
              </div>
            </div>
          )}

          {/* Action Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-xl p-3">
            <div className="flex items-center gap-2 text-xs">
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full font-bold border ${
                  isOnline
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : 'bg-amber-50 text-amber-800 border-amber-200'
                }`}
              >
                <span
                  className={`w-2 h-2 rounded-full ${
                    isOnline ? 'bg-emerald-500' : 'bg-amber-500'
                  }`}
                />
                {isOnline ? 'متصل بالإنترنت' : 'وضع عدم الاتصال (Offline)'}
              </span>
              <span className="text-slate-600 font-semibold">
                المعلّق: {outboxItems.length}
              </span>
            </div>

            <div className="flex items-center gap-2">
              {outboxItems.length > 0 && (
                <button
                  type="button"
                  onClick={handleDownloadDraft}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-xs font-bold flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>تصدير JSON</span>
                </button>
              )}

              <button
                type="button"
                disabled={!isOnline || isSyncingOutbox || outboxItems.length === 0}
                onClick={() => syncOutboxNow()}
                className="px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5"
              >
                {isSyncingOutbox ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                <span>مزامنة الآن</span>
              </button>
            </div>
          </div>

          {lastOutboxSyncMessage && (
            <div className="rounded-xl bg-sky-50 border border-sky-200 p-3 text-xs font-semibold text-sky-900">
              {lastOutboxSyncMessage}
            </div>
          )}

          {resolutionError && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs font-semibold text-rose-800">
              {resolutionError}
            </div>
          )}

          {/* Empty state */}
          {outboxItems.length === 0 ? (
            <div className="py-10 text-center space-y-2 border border-dashed border-slate-200 rounded-xl bg-slate-50/50">
              <CheckCircle2 className="w-10 h-10 text-emerald-600 mx-auto" />
              <p className="text-sm font-bold text-slate-800">
                جميع التعديلات متزامنة مع السحابة
              </p>
              <p className="text-xs text-slate-500">
                لا توجد أي تعديلات معلقة أو متضاربة في قائمة الانتظار المحلية.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Conflicted items first */}
              {conflictItems.map((item) => {
                const hasRefConflict = Boolean(item.referenceConflict);
                const isLockedExistingAttendance = Boolean(
                  item.collection === 'attendance_records' && (item.serverSnapshot || item.baseRecord)
                );
                const canRemapRef = hasRefConflict && !isLockedExistingAttendance;
                const { permittedStages, getClassesForStage } =
                  filterPermittedOutboxOverrideOptions({
                    user: currentUser,
                    stages,
                    classes,
                  });
                const initialStageId =
                  item.referenceConflict &&
                  !item.referenceConflict.missingStage &&
                  permittedStages.some((s) => s.id === item.referenceConflict!.stageId)
                    ? item.referenceConflict.stageId
                    : '';
                const selectedOverride = refOverrides[item.id] || {
                  stageId: initialStageId,
                  classId: '',
                };
                const availableClassesForSelectedStage = getClassesForStage(
                  selectedOverride.stageId
                );
                const hasValidOverride = Boolean(
                  canRemapRef &&
                    selectedOverride.stageId &&
                    selectedOverride.classId &&
                    permittedStages.some((s) => s.id === selectedOverride.stageId) &&
                    availableClassesForSelectedStage.some((c) => c.id === selectedOverride.classId)
                );

                return (
                  <div
                    key={item.id}
                    className="rounded-xl border-2 border-rose-300 bg-rose-50/40 p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <GitMerge className="w-4 h-4 text-rose-700 shrink-0" />
                        <span className="text-sm font-bold text-slate-900">{item.label}</span>
                      </div>
                      <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full border bg-rose-100 text-rose-800 border-rose-300">
                        {hasRefConflict
                          ? 'تضارب مرجعي — مرحلة أو فصل محذوف على السيرفر'
                          : 'تضارب — تم تعديله على السيرفر بواسطة مستخدم آخر'}
                      </span>
                    </div>

                    {hasRefConflict && item.referenceConflict && (
                      <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 space-y-2.5">
                        <div className="flex items-start gap-2 text-xs text-amber-950 font-semibold">
                          <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                          <div className="space-y-1">
                            <p>{item.referenceConflict.reason}</p>
                            <p className="text-[11px] text-amber-900 font-normal">
                              {isLockedExistingAttendance
                                ? 'هذا التعديل خاص بكشف حضور تاريخي محفوظ لفصل لم يعد نشطًا. يمكنك قبول نسخة السيرفر أو مراجعة أمين الخدمة لحماية تاريخ الحضور.'
                                : 'جميع تعديلاتك المحلية الأخرى محفوظة بالكامل ولن تضيع. اختر المرحلة والفصل النشطين ضمن صلاحياتك لتوجيه السجل إليهما قبل الإرسال:'}
                            </p>
                          </div>
                        </div>

                        {canRemapRef && (
                          permittedStages.length === 0 ? (
                            <p className="text-[11px] text-rose-800 bg-rose-50 border border-rose-200 rounded-lg p-2">
                              لا توجد فصول نشطة متاحة ضمن صلاحيات حسابك حاليًا؛ يرجى تصدير نسخة احتياطية JSON ومراجعة أمين الخدمة.
                            </p>
                          ) : (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              <div>
                                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                                  المرحلة النشطة البديلة
                                </label>
                                <select
                                  value={selectedOverride.stageId}
                                  onChange={(e) =>
                                    setRefOverrides((prev) => ({
                                      ...prev,
                                      [item.id]: { stageId: e.target.value, classId: '' },
                                    }))
                                  }
                                  className="w-full p-2 rounded-lg border border-slate-300 bg-white text-xs"
                                >
                                  <option value="">-- اختر المرحلة --</option>
                                  {permittedStages.map((s) => (
                                    <option key={s.id} value={s.id}>
                                      {s.name}
                                    </option>
                                  ))}
                                </select>
                              </div>

                              <div>
                                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                                  الفصل النشط البديل
                                </label>
                                <select
                                  value={selectedOverride.classId}
                                  disabled={!selectedOverride.stageId}
                                  onChange={(e) =>
                                    setRefOverrides((prev) => ({
                                      ...prev,
                                      [item.id]: {
                                        stageId: selectedOverride.stageId,
                                        classId: e.target.value,
                                      },
                                    }))
                                  }
                                  className="w-full p-2 rounded-lg border border-slate-300 bg-white text-xs disabled:opacity-50"
                                >
                                  <option value="">-- اختر الفصل --</option>
                                  {availableClassesForSelectedStage.map((c) => (
                                    <option key={c.id} value={c.id}>
                                      {c.name}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            </div>
                          )
                        )}
                      </div>
                    )}

                    {item.conflicts && item.conflicts.length > 0 && (
                      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                        <table className="w-full text-xs text-right">
                          <thead className="bg-slate-100 text-slate-700">
                            <tr>
                              <th className="p-2 font-bold">الحقل المتعارض</th>
                              <th className="p-2 font-bold text-sky-900">تعديلك المحلي</th>
                              <th className="p-2 font-bold text-emerald-900">النسخة الحالية بالسيرفر</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {item.conflicts.map((c, idx) => (
                              <tr key={`${c.field}_${idx}`}>
                                <td className="p-2 font-semibold text-slate-800">{c.label}</td>
                                <td className="p-2 text-sky-900 bg-sky-50/40 font-medium">
                                  {formatConflictValue(c.localValue)}
                                </td>
                                <td className="p-2 text-emerald-900 bg-emerald-50/40 font-medium">
                                  {formatConflictValue(c.serverValue)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}

                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        disabled={
                          !isOnline ||
                          resolvingId === item.id ||
                          (hasRefConflict && !hasValidOverride)
                        }
                        onClick={() =>
                          handleResolve(
                            item.id,
                            'keep_local',
                            hasRefConflict ? selectedOverride : undefined
                          )
                        }
                        className="px-3 py-1.5 rounded-lg bg-sky-700 hover:bg-sky-800 disabled:opacity-50 text-white text-xs font-bold"
                      >
                        {hasRefConflict
                          ? 'اعتماد تعديلاتي في الفصل الجديد'
                          : 'اعتماد نسختي المحلية'}
                      </button>
                      {item.serverSnapshot && (
                        <button
                          type="button"
                          disabled={!isOnline || resolvingId === item.id}
                          onClick={() => handleResolve(item.id, 'accept_server')}
                          className="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold"
                        >
                          قبول نسخة السيرفر
                        </button>
                      )}
                      {item.serverSnapshot && (
                        <button
                          type="button"
                          disabled={
                            !isOnline ||
                            resolvingId === item.id ||
                            (hasRefConflict && !hasValidOverride)
                          }
                          onClick={() =>
                            handleResolve(
                              item.id,
                              'merge_prefer_local',
                              hasRefConflict ? selectedOverride : undefined
                            )
                          }
                          className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white text-xs font-bold"
                        >
                          دمج الحقول تلقائيًا
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}

              {/* Queued / Pending / Failed items */}
              {pendingOrFailedItems.map((item) => {
                const badge = getStatusBadge(item.status);
                return (
                  <div
                    key={item.id}
                    className="rounded-xl border border-slate-200 bg-white p-3.5 flex flex-col gap-1.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <CloudOff className="w-4 h-4 text-slate-500 shrink-0" />
                        <span className="text-xs font-bold text-slate-900">{item.label}</span>
                      </div>
                      <span
                        className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${badge.className}`}
                      >
                        {badge.label}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 flex items-center justify-between">
                      <span>المجموعة: {item.collection}</span>
                      <span>
                        أُضيف:{' '}
                        {new Date(item.queuedAt).toLocaleTimeString('ar-EG', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                    {item.lastError && (
                      <p className="text-[11px] text-amber-800 bg-amber-50 rounded p-2 border border-amber-200 mt-1">
                        {item.lastError}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
