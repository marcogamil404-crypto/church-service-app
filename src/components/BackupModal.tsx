import React, { useState } from 'react';
import { useChurch } from '../context/ChurchContext.tsx';
import {
  executeServiceGroupMigration,
  type MigrationExecutionServiceResult,
  previewServiceGroupMigration,
  rollbackServiceGroupMigration,
} from '../services/migrationService.ts';
import { exportFullServerBackup } from '../services/backupService.ts';
import {
  type BackupRestoreResult,
  buildNonOverwritingBackupFilename,
  formatBackupByteSize,
} from '../utils/backupLogic.ts';
import type { MigrationPlan, MigrationRollbackSnapshot } from '../utils/migrationLogic.ts';
import {
  Database,
  Download,
  Upload,
  X,
  Check,
  AlertCircle,
  Loader2,
  ShieldCheck,
  RotateCcw,
  Eye,
  Play,
} from 'lucide-react';

interface BackupModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const BackupModal: React.FC<BackupModalProps> = ({ isOpen, onClose }) => {
  const {
    currentUser,
    isOnline,
    exportDatabaseBackup,
    importDatabaseBackup,
    seedToCloudFirestore,
    isSyncingToCloud,
  } = useChurch();
  const [jsonText, setJsonText] = useState('');
  const [isRestoring, setIsRestoring] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [lastBackupReceipt, setLastBackupReceipt] = useState<{
    filename: string;
    exportDate: string;
    totalDocuments: number;
    byteSize: number;
    source: 'server' | 'client';
  } | null>(null);
  const [statusMessage, setStatusMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [restoreReport, setRestoreReport] = useState<BackupRestoreResult | null>(null);

  // Step 2.2 Migration State (Admin only, online only, never auto-run)
  const [migrationPreview, setMigrationPreview] = useState<MigrationPlan | null>(null);
  const [backupDownloadedBeforeMigration, setBackupDownloadedBeforeMigration] = useState(false);
  const [migrationSnapshot, setMigrationSnapshot] = useState<MigrationRollbackSnapshot | null>(null);
  const [migrationExecStats, setMigrationExecStats] = useState<MigrationExecutionServiceResult | null>(null);
  const [isMigrating, setIsMigrating] = useState(false);

  if (!isOpen) return null;

  const isAdmin = currentUser?.role === 'admin';

  const triggerJsonDownload = (content: string, filename: string) => {
    const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleDownload = async () => {
    setIsExporting(true);
    setStatusMessage(null);
    try {
      if (isAdmin && isOnline) {
        const artifact = await exportFullServerBackup(currentUser);
        triggerJsonDownload(artifact.jsonString, artifact.filename);
        setLastBackupReceipt({
          filename: artifact.filename,
          exportDate: artifact.exportDate,
          totalDocuments: artifact.totalDocuments,
          byteSize: artifact.byteSize,
          source: 'server',
        });
        setBackupDownloadedBeforeMigration(true);
        setStatusMessage({
          type: 'success',
          text: `تم تنزيل نسخة احتياطية كاملة مباشرة من خادم Firestore (${artifact.totalDocuments} وثيقة في 15 مجموعة، بحجم ${formatBackupByteSize(artifact.byteSize)}) باسم ${artifact.filename}.`,
        });
      } else {
        const dataStr = exportDatabaseBackup();
        const nowIso = new Date().toISOString();
        const filename = buildNonOverwritingBackupFilename('kafrasad_church_backup', nowIso);
        const byteSize = new TextEncoder().encode(dataStr).byteLength;
        triggerJsonDownload(dataStr, filename);
        setLastBackupReceipt({
          filename,
          exportDate: nowIso,
          totalDocuments: 0,
          byteSize,
          source: 'client',
        });
        setStatusMessage({
          type: 'success',
          text: `تم تنزيل نسخة الجلسة الحالية (${formatBackupByteSize(byteSize)}). للنسخة الخادمية الكاملة قبل الترحيل يلزم حساب مشرف واتصال بالإنترنت.`,
        });
      }
    } catch (err: any) {
      setStatusMessage({
        type: 'error',
        text: err?.message || 'تعذر تصدير النسخة الاحتياطية.',
      });
    } finally {
      setIsExporting(false);
    }
  };

  const executeRestore = async (content: string, sourceName?: string) => {
    if (!isOnline) {
      setStatusMessage({
        type: 'error',
        text: 'استرجاع النسخة الاحتياطية غير مسموح بدون اتصال بالإنترنت.',
      });
      return;
    }
    setIsRestoring(true);
    setStatusMessage(null);
    setRestoreReport(null);
    try {
      const res = await importDatabaseBackup(content);
      setRestoreReport(res);
      if (res.success && res.failedCount === 0) {
        setStatusMessage({
          type: 'success',
          text: sourceName
            ? `${res.message} (الملف: "${sourceName}")`
            : res.message,
        });
        setJsonText('');
      } else {
        setStatusMessage({
          type: 'error',
          text: res.message,
        });
      }
    } catch (err: any) {
      setStatusMessage({
        type: 'error',
        text: `حدث خطأ أثناء استعادة النسخة الاحتياطية: ${err?.message || 'خطأ غير متوقع'}`,
      });
    } finally {
      setIsRestoring(false);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (event) => {
      const content = event.target?.result as string;
      if (content) {
        setJsonText(content);
        await executeRestore(content, file.name);
      }
    };
    reader.onerror = () => {
      setStatusMessage({ type: 'error', text: 'تعذر قراءة الملف المحدد.' });
    };
    reader.readAsText(file);
  };

  const handleImport = async () => {
    if (!jsonText.trim()) {
      setStatusMessage({ type: 'error', text: 'يرجى اختيار ملف أو لصق بيانات JSON للاستيراد أولاً' });
      return;
    }
    await executeRestore(jsonText);
  };

  const handlePreviewMigration = async () => {
    setIsMigrating(true);
    setStatusMessage(null);
    try {
      const { plan, rollbackSnapshot } = await previewServiceGroupMigration(currentUser);
      setMigrationPreview(plan);
      setMigrationSnapshot(rollbackSnapshot);
      setStatusMessage({
        type: 'success',
        text: `تم الفحص التجريبي (Dry Run): إجمالي ${plan.totalOperationsCount} تعديل مقترح دون تغيير قاعدة البيانات بعد.`,
      });
    } catch (err: any) {
      setStatusMessage({
        type: 'error',
        text: err?.message || 'تعذر معاينة خطة الترحيل.',
      });
    } finally {
      setIsMigrating(false);
    }
  };

  const handleExecuteMigration = async () => {
    if (!backupDownloadedBeforeMigration) {
      setStatusMessage({
        type: 'error',
        text: 'يلزم تنزيل نسخة احتياطية كاملة (JSON) أولًا قبل تنفيذ الترحيل السحابي.',
      });
      return;
    }
    setIsMigrating(true);
    setStatusMessage(null);
    try {
      const res = await executeServiceGroupMigration(currentUser);
      setMigrationSnapshot(res.rollbackSnapshot);
      setMigrationPreview(res.plan);
      setMigrationExecStats(res);
      if (res.failedOperations > 0) {
        const primaryErr = res.errorDetails[0]?.rawError || res.errors[0] || 'خطأ غير محدد';
        setStatusMessage({
          type: 'error',
          text: `تم تحديث ${res.committedOperations} وثيقة وفشل ${res.failedOperations} وثيقة في ${res.failedBatches} دفعة — السبب المسجل من Firebase: ${primaryErr}`,
        });
      } else {
        setStatusMessage({
          type: 'success',
          text: `اكتمل الترحيل بأمان: تم تحديث ${res.committedOperations} وثيقة (0 فشل) في ${res.durationMs}ms مع الحفاظ الكامل على [ترتيب_الاستيراد] والأسر غير المرتبطة.`,
        });
      }
    } catch (err: any) {
      setStatusMessage({
        type: 'error',
        text: err?.message || 'تعذر تنفيذ الترحيل السحابي.',
      });
    } finally {
      setIsMigrating(false);
    }
  };

  const handleDownloadMigrationDiagnostics = () => {
    if (!migrationExecStats) return;
    const report = {
      exportedAt: new Date().toISOString(),
      durationMs: migrationExecStats.durationMs,
      committedOperations: migrationExecStats.committedOperations,
      failedOperations: migrationExecStats.failedOperations,
      totalBatches: migrationExecStats.totalBatches,
      succeededBatches: migrationExecStats.succeededBatches,
      failedBatches: migrationExecStats.failedBatches,
      authContext: migrationExecStats.authContext,
      collectionSummary: migrationExecStats.collectionSummary,
      errorDetails: migrationExecStats.errorDetails,
      failedDocs: migrationExecStats.failedDocs,
      succeededDocsCount: migrationExecStats.succeededDocs.length,
    };
    const filename = buildNonOverwritingBackupFilename(
      'kafrasad_migration_diagnostics',
      report.exportedAt
    );
    triggerJsonDownload(JSON.stringify(report, null, 2), filename);
  };

  const handleDownloadRollbackSnapshot = () => {
    if (!migrationSnapshot) return;
    const json = JSON.stringify(migrationSnapshot, null, 2);
    const filename = buildNonOverwritingBackupFilename(
      'kafrasad_migration_rollback',
      migrationSnapshot.createdAt || new Date().toISOString()
    );
    triggerJsonDownload(json, filename);
  };

  const handleRollbackFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (ev) => {
      try {
        const raw = ev.target?.result as string;
        const parsed = JSON.parse(raw) as MigrationRollbackSnapshot;
        if (!parsed || !Array.isArray(parsed.families) || !Array.isArray(parsed.people)) {
          throw new Error('ملف Rollback غير صالح.');
        }
        setIsMigrating(true);
        const res = await rollbackServiceGroupMigration(parsed, currentUser);
        setStatusMessage({
          type: 'success',
          text: `تم التراجع بأمان عن ${res.restoredCount} وثيقة من ملف الـ Rollback.`,
        });
      } catch (err: any) {
        setStatusMessage({
          type: 'error',
          text: err?.message || 'تعذر قراءة أو تنفيذ ملف التراجع.',
        });
      } finally {
        setIsMigrating(false);
      }
    };
    reader.readAsText(file);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm" role="dialog" aria-modal="true">
      <div className="relative w-full max-w-xl max-h-[90vh] flex flex-col bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden text-right animate-in fade-in zoom-in-95">
        <div className="bg-slate-900 p-4 text-white flex items-center justify-between border-b border-amber-600/30 shrink-0">
          <div className="flex items-center space-x-2 space-x-reverse">
            <Database className="w-5 h-5 text-amber-400" />
            <h2 className="font-bold text-base text-amber-100">
              إدارة قاعدة البيانات والنسخ الاحتياطي
            </h2>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-white" aria-label="إغلاق">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5 overflow-y-auto flex-1">
          {statusMessage && (
            <div
              className={`p-3 rounded-xl text-xs font-semibold flex items-center space-x-2 space-x-reverse ${
                statusMessage.type === 'success'
                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                  : 'bg-red-50 text-red-800 border border-red-200'
              }`}
            >
              {statusMessage.type === 'success' ? (
                <Check className="w-4 h-4 text-emerald-600 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
              )}
              <span>{statusMessage.text}</span>
            </div>
          )}

          {/* Export section */}
          <div className="p-4 rounded-xl border border-slate-200 bg-slate-50">
            <h3 className="text-xs font-bold text-slate-800 mb-1 flex items-center gap-1.5">
              <Download className="w-4 h-4 text-amber-600" />
              تصدير نسخة احتياطية كاملة (JSON)
            </h3>
            <p className="text-[11px] text-slate-500 mb-3">
              {isAdmin
                ? 'جلب وتنزيل نسخة مستقلة غير قابلة للاستبدال من جميع المجموعات الـ 15 مباشرة من خادم Cloud Firestore.'
                : 'حفظ بيانات الجلسة الحالية في ملف آمن على جهازك.'}
            </p>
            <button
              type="button"
              onClick={handleDownload}
              disabled={isExporting}
              className="px-4 py-2 bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white rounded-lg text-xs font-bold flex items-center gap-2 shadow-sm transition-all"
            >
              {isExporting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
              <span>{isExporting ? 'جاري جلب النسخة الكاملة من الخادم...' : 'تحميل ملف النسخة الاحتياطية الكاملة'}</span>
            </button>
            {lastBackupReceipt && (
              <div className="mt-2.5 p-2 rounded-lg bg-white border border-slate-200 text-[11px] text-slate-700 space-y-0.5">
                <div>اسم الملف: <span className="font-mono text-slate-900" dir="ltr">{lastBackupReceipt.filename}</span></div>
                <div>التوقيت: <span className="font-mono" dir="ltr">{lastBackupReceipt.exportDate}</span> — الحجم: <strong>{formatBackupByteSize(lastBackupReceipt.byteSize)}</strong></div>
                {lastBackupReceipt.source === 'server' && (
                  <div className="text-emerald-700 font-semibold">
                    المصدر: خادم Firestore مباشرة ({lastBackupReceipt.totalDocuments} وثيقة في 15 مجموعة)
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Step 2.2: Admin-only Service Groups Migration & Rollback */}
          {isAdmin && (
            <div className="p-4 rounded-xl border border-indigo-200 bg-indigo-50/50 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold text-indigo-950 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-indigo-700" />
                  تهيئة وترحيل عزل الخدمات (serviceGroups) — للمشرف فقط
                </h3>
                {!isOnline && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-100 text-amber-900">
                    يتطلب إنترنت
                  </span>
                )}
              </div>
              <p className="text-[11px] text-indigo-900 leading-relaxed">
                يضيف هذا الإجراء غير التدميري حقل <code>serviceGroups</code> لوثائق الأسر والأفراد والافتقاد،
                وأسماء العرض غير الحساسة على الفصول والمخدومين، مع الحفاظ التام على{' '}
                <code>[ترتيب_الاستيراد]</code> وإبقاء الأسر غير المرتبطة لمراجعة المشرف العام فقط.
              </p>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={!isOnline || isMigrating}
                  onClick={handlePreviewMigration}
                  className="px-3 py-1.5 rounded-lg bg-indigo-700 hover:bg-indigo-800 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5"
                >
                  {isMigrating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Eye className="w-3.5 h-3.5" />}
                  <span>1. فحص ومعاينة (Dry Run)</span>
                </button>

                <button
                  type="button"
                  disabled={!isOnline || isMigrating || !migrationPreview || !backupDownloadedBeforeMigration}
                  onClick={handleExecuteMigration}
                  className="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5"
                  title={!backupDownloadedBeforeMigration ? 'يرجى تحميل نسخة احتياطية JSON أولاً أعلاه' : undefined}
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>2. تنفيذ الترحيل السحابي</span>
                </button>
              </div>

              {!backupDownloadedBeforeMigration && (
                <p className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded-lg p-2">
                  لضمان الأمان: قم أولًا بالضغط على «تحميل ملف النسخة الاحتياطية» أعلاه لتفعيل زر التنفيذ.
                </p>
              )}

              {migrationPreview && (
                <div className="bg-white rounded-lg border border-indigo-200 p-3 text-[11px] text-slate-700 space-y-2">
                  <div className="grid grid-cols-2 gap-1.5">
                    <span>إجمالي الأسر المفحوصة: <strong>{migrationPreview.stats.totalFamiliesScanned}</strong></span>
                    <span>أسر ستُحدَّث: <strong>{migrationPreview.stats.familiesUpdated}</strong></span>
                    <span>أسر محدثة مسبقًا (متجاهلة): <strong>{migrationPreview.stats.familiesAlreadyUpToDate}</strong></span>
                    <span>أسر غير مرتبطة (للمشرف فقط): <strong>{migrationPreview.stats.familiesLeftAdminOnly}</strong></span>
                    <span>إجمالي الأفراد المفحوصين: <strong>{migrationPreview.stats.totalPeopleScanned}</strong></span>
                    <span>أفراد سيُحدَّثون: <strong>{migrationPreview.stats.peopleUpdated}</strong></span>
                    <span>أفراد محدثون مسبقًا: <strong>{migrationPreview.stats.peopleAlreadyUpToDate}</strong></span>
                    <span>أفراد غير مرتبطين (للمشرف فقط): <strong>{migrationPreview.stats.peopleLeftAdminOnly}</strong></span>
                    <span>سجلات افتقاد: <strong>{migrationPreview.stats.visitationUpdated}</strong> / {migrationPreview.stats.totalVisitationScanned}</span>
                    <span>فصول ومخدومون (أسماء عرض): <strong>{migrationPreview.stats.classesUpdated + migrationPreview.stats.studentsUpdated}</strong></span>
                    <span>علاقات مستنتجة بالاسم (تحتاج مراجعة): <strong>{migrationPreview.stats.ambiguousRelationsCount}</strong></span>
                    <span>وسوم [ترتيب_الاستيراد] المحفوظة: <strong>{migrationPreview.stats.importOrderTagsPreservedCount} / {migrationPreview.stats.importOrderTagsCount}</strong></span>
                  </div>
                  <div className={`px-2 py-1 rounded text-[11px] font-semibold ${migrationPreview.stats.piiAndNotesUntouched ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-800'}`}>
                    {migrationPreview.stats.piiAndNotesUntouched
                      ? 'تم التحقق: الهواتف والعناوين والملاحظات وترتيب الاستيراد لم تُمس بالكامل.'
                      : 'تحذير: تم رصد تعديل غير متوقع في الهواتف أو الملاحظات — أوقف التنفيذ!'}
                  </div>

                  {migrationPreview.compatibilityIssues && migrationPreview.compatibilityIssues.length > 0 && (
                    <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-300 text-amber-950 space-y-1.5">
                      <div className="font-bold text-[11px]">
                        تنبيهات فحص التوافق مع قواعد الأمان ({migrationPreview.compatibilityIssues.length} ملاحظة):
                      </div>
                      <ul className="max-h-28 overflow-y-auto space-y-1 text-[10px] font-mono" dir="ltr">
                        {migrationPreview.compatibilityIssues.slice(0, 15).map((iss, idx) => (
                          <li key={`${iss.collection}_${iss.docId}_${idx}`} className="bg-white/80 px-1.5 py-0.5 rounded border border-amber-200">
                            [{iss.severity.toUpperCase()}] {iss.collection}/{iss.docId} ({iss.rule}): {iss.details}
                          </li>
                        ))}
                      </ul>
                      {migrationPreview.compatibilityIssues.length > 15 && (
                        <div className="text-[10px] text-amber-800">
                          وعدد {migrationPreview.compatibilityIssues.length - 15} ملاحظة إضافية...
                        </div>
                      )}
                    </div>
                  )}

                  {migrationExecStats && (
                    <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-[11px] space-y-2">
                      <div>
                        نتيجة التنفيذ: نجح <strong>{migrationExecStats.committedOperations}</strong>، فشل{' '}
                        <strong>{migrationExecStats.failedOperations}</strong> ({migrationExecStats.durationMs}ms)
                        {' '}— الدفعات: {migrationExecStats.succeededBatches}/{migrationExecStats.totalBatches}
                      </div>

                      {Object.keys(migrationExecStats.collectionSummary).length > 0 && (
                        <div className="flex flex-wrap gap-1.5" dir="ltr">
                          {Object.entries(migrationExecStats.collectionSummary).map(([col, st]) => (
                            <span
                              key={col}
                              className={`px-1.5 py-0.5 rounded border text-[10px] font-mono ${
                                st.failed > 0
                                  ? 'bg-rose-50 border-rose-200 text-rose-900'
                                  : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                              }`}
                            >
                              {col}: {st.succeeded}/{st.total} ok ({st.failed} fail)
                            </span>
                          ))}
                        </div>
                      )}

                      {migrationExecStats.failedOperations > 0 && (
                        <div className="space-y-1.5 pt-1 border-t border-slate-200">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-rose-800">
                              سجل أخطاء Firebase التفصيلي:
                            </span>
                            <button
                              type="button"
                              onClick={handleDownloadMigrationDiagnostics}
                              className="px-2 py-1 rounded bg-rose-700 hover:bg-rose-800 text-white text-[10px] font-bold flex items-center gap-1"
                            >
                              <Download className="w-3 h-3" />
                              <span>تصدير تقرير الأخطاء (JSON)</span>
                            </button>
                          </div>
                          <div className="max-h-36 overflow-y-auto space-y-1 font-mono text-[10px] text-left" dir="ltr">
                            {migrationExecStats.errorDetails.slice(0, 25).map((ed, idx) => (
                              <div key={idx} className="p-1.5 rounded bg-rose-50 border border-rose-200 text-rose-950 break-words">
                                <strong>[{ed.code}]</strong> ({ed.scope}:{ed.collection}
                                {ed.docId ? `/${ed.docId}` : ed.batchIndex ? ` #${ed.batchIndex}` : ''}) — {ed.message}
                              </div>
                            ))}
                            {migrationExecStats.errorDetails.length > 25 && (
                              <div className="text-rose-700">
                                +{migrationExecStats.errorDetails.length - 25} more entries in downloaded JSON report...
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {migrationSnapshot && (
                <button
                  type="button"
                  onClick={handleDownloadRollbackSnapshot}
                  className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>تنزيل ملف التراجع التلقائي (Rollback Snapshot)</span>
                </button>
              )}

              <div className="pt-2 border-t border-indigo-200/70">
                <label className="block text-[11px] font-bold text-indigo-950 mb-1 flex items-center gap-1">
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>التراجع الاختياري من ملف Rollback Snapshot (.json):</span>
                </label>
                <input
                  type="file"
                  accept=".json,application/json"
                  disabled={!isOnline || isMigrating}
                  onChange={handleRollbackFileUpload}
                  className="w-full text-[11px] text-slate-600 file:ml-2 file:py-1 file:px-2.5 file:rounded file:border-0 file:text-[11px] file:font-bold file:bg-indigo-100 file:text-indigo-900 disabled:opacity-50"
                />
              </div>
            </div>
          )}

          {/* Cloud Firestore Seed Section */}
          <div className="p-4 rounded-xl border border-emerald-200 bg-emerald-50/60">
            <h3 className="text-xs font-bold text-emerald-900 mb-1 flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              مزامنة ورفع البيانات إلى Cloud Firestore
            </h3>
            <p className="text-[11px] text-emerald-700 mb-3">
              التحقق من حالة السحابة (تم تعطيل الكتابة العشوائية لحماية بيانات الكنيسة الحية).
            </p>
            <button
              onClick={async () => {
                const res = await seedToCloudFirestore();
                if (res.success) {
                  setStatusMessage({ type: 'success', text: res.message });
                } else {
                  setStatusMessage({ type: 'error', text: res.message });
                }
              }}
              disabled={isSyncingToCloud || !isOnline}
              className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white rounded-lg text-xs font-bold flex items-center gap-2 shadow-sm transition-all"
            >
              {isSyncingToCloud ? (
                <span>جاري المزامنة مع السحابة...</span>
              ) : (
                <>
                  <Upload className="w-4 h-4" />
                  <span>رفع البيانات الحالية إلى Cloud Firestore</span>
                </>
              )}
            </button>
          </div>

          {/* Import section (Online-only & Admin-only) */}
          <div className="p-4 rounded-xl border border-slate-200 bg-slate-50">
            <h3 className="text-xs font-bold text-slate-800 mb-1 flex items-center gap-1.5">
              <Upload className="w-4 h-4 text-sky-600" />
              استرجاع نسخة احتياطية سابقة {!isOnline ? '(يتطلب إنترنت)' : ''}
            </h3>
            <div className="mb-3">
              <label className="block text-[11px] font-bold text-slate-700 mb-1">
                اختر ملف النسخة الاحتياطية (.json) من جهازك:
              </label>
              <input
                type="file"
                accept=".json,application/json"
                disabled={!isOnline || isRestoring}
                onChange={handleFileUpload}
                className="w-full text-xs text-slate-600 file:ml-2 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-bold file:bg-sky-100 file:text-sky-800 hover:file:bg-sky-200 cursor-pointer disabled:opacity-50"
              />
            </div>

            <p className="text-[11px] text-slate-500 mb-2">
              أو الصق نص الـ JSON الخاص بالنسخة الاحتياطية يدويًا هنا:
            </p>
            <textarea
              rows={3}
              value={jsonText}
              disabled={!isOnline || isRestoring}
              onChange={(e) => setJsonText(e.target.value)}
              placeholder='{"version": "2.0", ...}'
              className="w-full p-2.5 rounded-lg border border-slate-300 font-mono text-xs bg-white focus:ring-2 focus:ring-sky-500 outline-none disabled:bg-slate-100"
            />
            <button
              onClick={handleImport}
              disabled={!isOnline || isRestoring}
              className="mt-2 px-4 py-2 bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white rounded-lg text-xs font-bold flex items-center gap-2 shadow-sm transition-all"
            >
              {isRestoring ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>جاري استعادة البيانات إلى Cloud Firestore...</span>
                </>
              ) : (
                <>
                  <Upload className="w-4 h-4" />
                  <span>تطبيق واسترجاع البيانات إلى السحابة</span>
                </>
              )}
            </button>

            {restoreReport && (
              <div className="mt-4 p-3.5 rounded-xl border border-slate-200 bg-white space-y-3 text-xs">
                <div className="font-bold text-slate-800 flex items-center justify-between gap-2">
                  <span>تقرير استرجاع النسخة الاحتياطية</span>
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                      restoreReport.failedCount === 0
                        ? 'bg-emerald-100 text-emerald-800'
                        : restoreReport.partialSuccess
                          ? 'bg-amber-100 text-amber-900'
                          : 'bg-rose-100 text-rose-800'
                    }`}
                  >
                    {restoreReport.failedCount === 0
                      ? 'استرجاع مكتمل'
                      : restoreReport.partialSuccess
                        ? 'استرجاع جزئي'
                        : 'تعذر الاسترجاع'}
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                  <div className="p-2 rounded-lg bg-emerald-50 border border-emerald-200">
                    <div className="text-[10px] text-emerald-700 font-medium">مسترجعة بنجاح</div>
                    <div className="text-base font-bold text-emerald-900">{restoreReport.restoredCount}</div>
                  </div>
                  <div className="p-2 rounded-lg bg-slate-100 border border-slate-200">
                    <div className="text-[10px] text-slate-600 font-medium">متجاوزة (موجودة)</div>
                    <div className="text-base font-bold text-slate-800">{restoreReport.skippedCount}</div>
                  </div>
                  <div className="p-2 rounded-lg bg-amber-50 border border-amber-200">
                    <div className="text-[10px] text-amber-800 font-medium">بيانات نُقلت للملاحظات / تنبيه</div>
                    <div className="text-base font-bold text-amber-950">{restoreReport.invalidDataCount}</div>
                  </div>
                  <div className="p-2 rounded-lg bg-rose-50 border border-rose-200">
                    <div className="text-[10px] text-rose-700 font-medium">تعذر استرجاعها</div>
                    <div className="text-base font-bold text-rose-900">{restoreReport.failedCount}</div>
                  </div>
                </div>

                {restoreReport.normalizedPhonesCount > 0 && (
                  <div className="text-[11px] text-emerald-800 bg-emerald-50/70 border border-emerald-200 rounded-lg px-2.5 py-1.5">
                    تم تطبيع {restoreReport.normalizedPhonesCount} رقم موبايل تلقائياً لصيغة <span className="font-mono" dir="ltr">01xxxxxxxxx</span>.
                  </div>
                )}

                {restoreReport.preservedIssues.length > 0 && (
                  <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 space-y-1.5">
                    <div className="font-bold text-[11px] text-amber-950">
                      سجلات حُفظت قيمها غير الصالحة/الأرضية في الملاحظات ({restoreReport.preservedIssues.length}):
                    </div>
                    <ul className="max-h-28 overflow-y-auto space-y-1 text-[10px] text-amber-900">
                      {restoreReport.preservedIssues.slice(0, 20).map((item, idx) => (
                        <li key={`${item.collection}_${item.docId}_${idx}`} className="bg-white/80 px-2 py-1 rounded border border-amber-200">
                          <strong>{item.recordName}</strong> ({item.collection}):{' '}
                          {item.originalValue ? (
                            <span className="font-mono" dir="ltr">«{item.originalValue}»</span>
                          ) : null}{' '}
                          — {item.reason}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {restoreReport.unrestoredDetails.length > 0 && (
                  <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 space-y-1.5">
                    <div className="font-bold text-[11px] text-rose-950">
                      سجلات تعذر استرجاعها وأسباب الرفض ({restoreReport.unrestoredDetails.length}):
                    </div>
                    <ul className="max-h-32 overflow-y-auto space-y-1 text-[10px] text-rose-900">
                      {restoreReport.unrestoredDetails.slice(0, 25).map((item, idx) => (
                        <li key={`${item.collection}_${item.docId}_${idx}`} className="bg-white/90 px-2 py-1 rounded border border-rose-200">
                          <strong>{item.recordName}</strong> ({item.collection}/{item.docId}): {item.reason}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Data Protection Notice */}
          <div className="pt-2 border-t border-slate-200 flex items-center justify-between text-xs">
            <span className="flex items-center gap-1.5 text-emerald-800 font-medium">
              <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
              حماية البيانات: إعادة الضبط الشامل معطلة أمنياً للحفاظ على السجلات الحية لكنيسة كفر أسعد.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};

