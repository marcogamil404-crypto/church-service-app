import React, { useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Database,
  Download,
  Eye,
  FileCheck2,
  Loader2,
  Lock,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useChurch } from '../context/ChurchContext.tsx';
import { exportFullServerBackup } from '../services/backupService.ts';
import { formatBackupByteSize } from '../utils/backupLogic.ts';
import {
  executeVerifiedDuplicateCleanup,
  REQUIRED_CLEANUP_CONFIRMATION_PHRASE,
  runDuplicateServantServerAudit,
  type DuplicateCleanupExecutionReceipt,
} from '../services/duplicateServantCleanupService.ts';
import type {
  DuplicateServantAuditReport,
  InspectedUserReport,
} from '../utils/duplicateServantAudit.ts';

interface DuplicateServantCleanupModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const DuplicateServantCleanupModal: React.FC<DuplicateServantCleanupModalProps> = ({
  isOpen,
  onClose,
}) => {
  const { currentUser, isOnline } = useChurch();

  const [isScanning, setIsScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [auditReport, setAuditReport] = useState<DuplicateServantAuditReport | null>(null);

  const [isExportingBackup, setIsExportingBackup] = useState(false);
  const [backupReceipt, setBackupReceipt] = useState<{
    filename: string;
    totalDocuments: number;
    byteSize: number;
  } | null>(null);
  const [copiedReport, setCopiedReport] = useState(false);

  // Locked Step 2 state (never runs automatically)
  const [showExecuteSection, setShowExecuteSection] = useState(false);
  const [explicitAccepted, setExplicitAccepted] = useState(false);
  const [confirmationPhrase, setConfirmationPhrase] = useState('');
  const [isExecuting, setIsExecuting] = useState(false);
  const [executeError, setExecuteError] = useState<string | null>(null);
  const [execReceipt, setExecReceipt] = useState<DuplicateCleanupExecutionReceipt | null>(null);

  if (!isOpen || currentUser?.role !== 'admin') return null;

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

  const handleRunReadOnlyAudit = async () => {
    setIsScanning(true);
    setScanError(null);
    setExecuteError(null);
    setExecReceipt(null);
    setCopiedReport(false);
    try {
      const report = await runDuplicateServantServerAudit(currentUser);
      setAuditReport(report);
    } catch (err: any) {
      setScanError(err?.message || 'تعذر قراءة بيانات الخادم لفحص التكرار.');
    } finally {
      setIsScanning(false);
    }
  };

  const handleDownloadFullBackup = async () => {
    setIsExportingBackup(true);
    setScanError(null);
    try {
      const artifact = await exportFullServerBackup(currentUser);
      triggerJsonDownload(artifact.jsonString, artifact.filename);
      setBackupReceipt({
        filename: artifact.filename,
        totalDocuments: artifact.totalDocuments,
        byteSize: artifact.byteSize,
      });
    } catch (err: any) {
      setScanError(err?.message || 'تعذر تصدير النسخة الاحتياطية من الخادم.');
    } finally {
      setIsExportingBackup(false);
    }
  };

  const handleCopyReport = async () => {
    if (!auditReport) return;
    try {
      await navigator.clipboard.writeText(auditReport.reportTextAr);
      setCopiedReport(true);
      setTimeout(() => setCopiedReport(false), 3000);
    } catch {
      setScanError('تعذر النسخ التلقائي للحافظة؛ يمكنك تحديد نص التقرير أسفله ونسخه يدويًا.');
    }
  };

  const handleExecuteCleanup = async () => {
    if (!auditReport || isExecuting) return;
    setIsExecuting(true);
    setExecuteError(null);
    try {
      const receipt = await executeVerifiedDuplicateCleanup(currentUser, auditReport, {
        backupDownloaded: Boolean(backupReceipt),
        explicitConfirmationAccepted: explicitAccepted,
        confirmationPhrase,
      });
      setExecReceipt(receipt);
      // Re-run read-only audit after cleanup so displayed state reflects exact live server truth
      const postReport = await runDuplicateServantServerAudit(currentUser);
      setAuditReport(postReport);
      setExplicitAccepted(false);
      setConfirmationPhrase('');
    } catch (err: any) {
      setExecuteError(err?.message || 'تعذر إتمام التنظيف. لم يتم حذف السجلات المتبقية.');
    } finally {
      setIsExecuting(false);
    }
  };

  const renderUserInspectionCard = (item: InspectedUserReport, variant: 'protected' | 'duplicate' | 'extra') => {
    const borderClass =
      variant === 'protected'
        ? 'border-emerald-300 bg-emerald-50/40'
        : item.canSafelyDeleteUserDoc
          ? 'border-amber-300 bg-amber-50/30'
          : 'border-rose-300 bg-rose-50/40';

    return (
      <div key={`${item.slot}_${item.docId}`} className={`rounded-2xl border p-4 space-y-3 ${borderClass}`}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-bold text-slate-900 text-sm">{item.user.name}</span>
              <span className="text-xs font-mono bg-white border border-slate-200 px-2 py-0.5 rounded-md text-slate-700" dir="ltr">
                @{item.user.username}
              </span>
              <span
                className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${
                  variant === 'protected'
                    ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
                    : item.canSafelyDeleteUserDoc
                      ? 'bg-amber-100 text-amber-900 border-amber-300'
                      : 'bg-rose-100 text-rose-900 border-rose-300'
                }`}
              >
                {item.slotLabel}
              </span>
            </div>
            <p className="text-[11px] text-slate-600 mt-1">{item.uidClassificationLabel}</p>
          </div>

          <span
            className={`text-[11px] font-bold px-2.5 py-1 rounded-lg ${
              variant === 'protected'
                ? 'bg-emerald-700 text-white'
                : item.canSafelyDeleteUserDoc
                  ? 'bg-amber-700 text-white'
                  : 'bg-rose-700 text-white'
            }`}
          >
            {variant === 'protected'
              ? 'محمي — لا يُمس'
              : item.canSafelyDeleteUserDoc
                ? 'آمن للحذف (Firestore)'
                : 'ممنوع الحذف / مراجعة'}
          </span>
        </div>

        {/* Key Identifiers Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs bg-white/90 p-3 rounded-xl border border-slate-200">
          <div>
            <span className="text-[11px] text-slate-500 block">Document ID (users):</span>
            <code className="font-mono font-bold text-slate-900 break-all" dir="ltr">
              {item.docId}
            </code>
          </div>
          <div>
            <span className="text-[11px] text-slate-500 block">حقل UID الصريح (إن وجد):</span>
            <code className="font-mono text-slate-800 break-all" dir="ltr">
              {item.explicitUidField || 'غير منفصل (DocID = UID)'}
            </code>
          </div>
          <div>
            <span className="text-[11px] text-slate-500 block">البريد / الهاتف / آخر دخول:</span>
            <span className="text-slate-800 font-mono text-[11px] block break-all" dir="ltr">
              {item.user.email || '—'} | {item.user.phone || '—'}
            </span>
            <span className="text-[11px] text-slate-500">
              آخر دخول: {item.user.lastLogin || 'لم يسجل دخولًا'}
            </span>
          </div>
        </div>

        {/* Links Grid: admins, people, classes, stages, historical */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs">
          <div className="bg-white p-3 rounded-xl border border-slate-200 space-y-1">
            <div className="font-bold text-slate-800">علاقة admins و people:</div>
            <div className="text-slate-600">
              وثائق <code className="font-mono">admins</code>:{' '}
              {item.adminMatches.length === 0 ? (
                <span className="font-semibold text-slate-800">لا توجد</span>
              ) : (
                item.adminMatches.map((a) => `${a.docId} (${a.matchReason})`).join('، ')
              )}
            </div>
            <div className="text-slate-600">
              ربط <code className="font-mono">people</code>:{' '}
              {item.user.personId ? (
                <code className="font-mono text-slate-900">{item.user.personId}</code>
              ) : (
                'غير مربوط بـ personId'
              )}
            </div>
            {item.linkedPeople.map((lp) => (
              <div
                key={lp.person.id}
                className={`mt-1 p-2 rounded-lg text-[11px] border ${
                  lp.safeToDeletePerson
                    ? 'bg-amber-50 border-amber-200 text-amber-900'
                    : 'bg-slate-50 border-slate-200 text-slate-700'
                }`}
              >
                <div>
                  <strong>{lp.person.fullName}</strong> — {lp.decisionReason}
                </div>
              </div>
            ))}
          </div>

          <div className="bg-white p-3 rounded-xl border border-slate-200 space-y-1">
            <div className="font-bold text-slate-800">المراحل والفصول والسجلات التاريخية:</div>
            <div className="text-slate-600">
              المراحل ({item.assignedStages.length}):{' '}
              {item.assignedStages.map((s) => s.name).join('، ') || 'لا يوجد'}
            </div>
            <div className="text-slate-600">
              فصول مسندة في ملف المستخدم ({item.assignedClassesByUserField.length}):{' '}
              {item.assignedClassesByUserField.map((c) => c.name).join('، ') || 'لا يوجد'}
            </div>
            <div className="text-slate-600">
              فصول تشير لمعرفه في <code className="font-mono">classes.servantIds</code> ({item.referencedInClasses.length}):{' '}
              {item.referencedInClasses.map((c) => c.className).join('، ') || 'لا يوجد'}
            </div>
            <div className="text-slate-700 pt-1">
              السجلات التاريخية المرتبطة:{' '}
              <strong>{item.historicalRefs.totalHistoricalCount}</strong>{' '}
              (حضور: {item.historicalRefs.attendanceCreatedOrEditedIds.length}، افتقاد:{' '}
              {item.historicalRefs.visitationNoteIds.length}، خدمات:{' '}
              {item.historicalRefs.ministryResponsibleIds.length}، فعاليات:{' '}
              {item.historicalRefs.eventOrganizerIds.length}، مهام:{' '}
              {item.historicalRefs.taskAssignedOrCreatedIds.length}، مالية:{' '}
              {item.historicalRefs.financialRecordedOrVerifiedIds.length}، مستندات:{' '}
              {item.historicalRefs.documentRecordedIds.length}، أسر:{' '}
              {item.historicalRefs.familyCreatedOrUpdatedIds.length}، طلاب:{' '}
              {item.historicalRefs.studentAssignedIds.length})
            </div>
          </div>
        </div>

        {item.blockingReasonsForUserDeletion.length > 0 && variant !== 'protected' && (
          <div className="p-2.5 rounded-xl bg-rose-100 border border-rose-300 text-rose-950 text-xs font-semibold">
            {item.blockingReasonsForUserDeletion.join(' | ')}
          </div>
        )}
      </div>
    );
  };

  const canRunExecution =
    Boolean(auditReport) &&
    Boolean(backupReceipt) &&
    Boolean(auditReport?.isProtectedAccountIntact) &&
    (auditReport?.cleanupPlan.safeToDeleteUserDocIds.length || 0) > 0 &&
    explicitAccepted &&
    confirmationPhrase.trim() === REQUIRED_CLEANUP_CONFIRMATION_PHRASE &&
    isOnline &&
    !isExecuting;

  return (
    <div
      className="fixed inset-0 z-[75] flex items-center justify-center p-3 sm:p-4 bg-slate-950/80 backdrop-blur-sm animate-in fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="duplicate-cleanup-modal-title"
      dir="rtl"
    >
      <div className="relative w-full max-w-4xl bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="bg-gradient-to-r from-slate-900 via-slate-800 to-slate-900 p-5 text-white flex items-center justify-between border-b border-amber-500/30">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-300">
              <Users className="w-6 h-6" />
            </div>
            <div>
              <h2 id="duplicate-cleanup-modal-title" className="text-base sm:text-lg font-bold text-amber-100">
                أداة فحص وتنظيف تكرار الخدام (مؤقتة — للمشرف العام فقط)
              </h2>
              <p className="text-xs text-slate-300 mt-0.5">
                تبدأ بالفحص والمعاينة فقط من خادم Firestore بدون أي حذف تلقائي وبدون لمس Firebase Auth أو @user_003857
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isScanning || isExecuting}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 disabled:opacity-40"
            aria-label="إغلاق"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-5 overflow-y-auto flex-1 text-right">
          {/* Action Control Strip */}
          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-slate-700 space-y-1 max-w-xl">
              <div className="font-bold text-slate-900">الخطوة 1: الفحص والمعاينة الشاملة (قراءة فقط)</div>
              <p>
                تقرأ هذه الخطوة المجموعات الـ 15 من الخادم مباشرة (<code className="font-mono">getDocsFromServer</code>) لاستخراج{' '}
                <code className="font-mono">Document ID</code> و<code className="font-mono">UID</code> والعلاقات مع{' '}
                <code className="font-mono">admins</code> و<code className="font-mono">people</code> والفصول والسجلات التاريخية.
              </p>
            </div>

            <button
              type="button"
              onClick={handleRunReadOnlyAudit}
              disabled={!isOnline || isScanning}
              className="px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-2 shadow-sm"
            >
              {isScanning ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>جاري الفحص المباشر من الخادم...</span>
                </>
              ) : (
                <>
                  <Eye className="w-4 h-4 text-amber-400" />
                  <span>{auditReport ? 'إعادة الفحص من الخادم' : 'بدء الفحص والمعاينة (بدون حذف)'}</span>
                </>
              )}
            </button>
          </div>

          {!isOnline && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-xs font-bold flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 text-amber-700" />
              <span>يجب الاتصال بالإنترنت لإجراء الفحص الخادمي أو تنزيل النسخة الاحتياطية.</span>
            </div>
          )}

          {scanError && (
            <div role="alert" className="p-3.5 rounded-xl bg-rose-50 border border-rose-300 text-rose-900 text-xs font-semibold flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{scanError}</span>
            </div>
          )}

          {execReceipt && (
            <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-300 text-emerald-950 space-y-2 text-xs">
              <div className="flex items-center gap-2 font-bold text-sm text-emerald-900">
                <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                <span>تم تنفيذ التنظيف المعتمد في Firestore بنجاح</span>
              </div>
              <ul className="list-disc list-inside space-y-1">
                <li>وثائق <code>users</code> المحذوفة: {execReceipt.deletedUserDocIds.join('، ') || 'لا يوجد'}</li>
                <li>وثائق <code>admins</code> المحذوفة: {execReceipt.deletedAdminDocIds.join('، ') || 'لا يوجد'}</li>
                <li>وثائق <code>people</code> المعزولة المحذوفة: {execReceipt.deletedPersonDocIds.join('، ') || 'لا يوجد'}</li>
                <li>فصول أُزيل منها معرف التكرار: {execReceipt.updatedClassIds.join('، ') || 'لا يوجد'}</li>
                <li>
                  التحقق الخادمي من سلامة <strong>@user_003857</strong> ({execReceipt.protectedDocId}):{' '}
                  <strong>{execReceipt.protectedAccountVerifiedIntact ? 'سليم وبكامل صلاحياته وتعييناته' : 'يرجى المراجعة'}</strong>
                </li>
              </ul>
              {execReceipt.skippedOrFailed.length > 0 && (
                <div className="p-2 rounded-lg bg-amber-50 border border-amber-200 text-amber-900">
                  ملاحظات/تخطي: {execReceipt.skippedOrFailed.map((s) => `${s.path}: ${s.reason}`).join(' | ')}
                </div>
              )}
            </div>
          )}

          {/* Inspection Results */}
          {auditReport && (
            <div className="space-y-5">
              {/* Auth Correlation & Safety Matrix */}
              <div className="p-4 rounded-2xl bg-indigo-50/70 border border-indigo-200 space-y-2.5 text-xs">
                <div className="flex items-center gap-2 font-bold text-indigo-950 text-sm">
                  <ShieldCheck className="w-5 h-5 text-indigo-600" />
                  <span>تحليل Firebase Authentication والتقاطع مع @user_003857</span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 bg-white p-3 rounded-xl border border-indigo-100">
                  <div>
                    <span className="text-slate-500">عدد السجلات المكررة المرصودة:</span>{' '}
                    <strong>{auditReport.authCorrelation.duplicateUsersFound}</strong>
                  </div>
                  <div>
                    <span className="text-slate-500">اشتراك المكررين في البريد الإلكتروني:</span>{' '}
                    <strong>{auditReport.authCorrelation.targetsShareSameEmail ? 'نعم (نفس البريد)' : 'لا'}</strong>
                  </div>
                  <div>
                    <span className="text-slate-500">معرفات بصيغة Firebase Auth UID:</span>{' '}
                    <strong>{auditReport.authCorrelation.firebaseAuthUidDocCount}</strong>
                  </div>
                  <div>
                    <span className="text-slate-500">معرفات مولدة يدويًا (u_...):</span>{' '}
                    <strong>{auditReport.authCorrelation.manualAppDocCount}</strong>
                  </div>
                  <div className="md:col-span-2">
                    <span className="text-slate-500">تقاطع مع السجل الصحيح @user_003857:</span>{' '}
                    <strong
                      className={
                        auditReport.authCorrelation.anyTargetSharesWithProtected
                          ? 'text-rose-700'
                          : 'text-emerald-700'
                      }
                    >
                      {auditReport.authCorrelation.anyTargetSharesWithProtected
                        ? 'نعم — يوجد تقاطع (الحذف محجوب)'
                        : 'لا — مستقل تمامًا عن @user_003857'}
                    </strong>
                  </div>
                </div>
                <p className="text-indigo-950 leading-relaxed">
                  <strong>تحليل الارتباط بـ Auth:</strong> {auditReport.authCorrelation.relationshipSummaryAr}
                </p>
                <p className="text-emerald-900 leading-relaxed">
                  <strong>نتيجة حماية @user_003857:</strong> {auditReport.authCorrelation.protectedComparisonAr}
                </p>
                <p className="text-slate-700 leading-relaxed">
                  <strong>سياسة حساب الدخول:</strong> {auditReport.authCorrelation.authDeletionPolicyNoteAr}
                </p>
              </div>

              {/* Protected Account Section */}
              <div className="space-y-2">
                <h3 className="text-xs font-bold text-emerald-900">1. الحساب الصحيح المحمي (@user_003857)</h3>
                {auditReport.protectedAccounts.length === 0 ? (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-300 text-rose-900 text-xs font-bold">
                    تحذير: لم يتم العثور على الحساب @user_003857 أثناء الفحص! يوصى بعدم تنفيذ أي حذف حتى التحقق.
                  </div>
                ) : (
                  auditReport.protectedAccounts.map((acc) => renderUserInspectionCard(acc, 'protected'))
                )}
              </div>

              {/* Duplicate Targets Section */}
              <div className="space-y-2">
                <h3 className="text-xs font-bold text-amber-900">
                  2. السجلات المكررة المستهدفة بالفحص ({auditReport.duplicateTargets.length})
                </h3>
                {auditReport.duplicateTargets.length === 0 ? (
                  <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-semibold">
                    لا توجد حاليًا أي وثائق لـ @marcogamil217 أو @marcogamil في مجموعة users على الخادم.
                  </div>
                ) : (
                  auditReport.duplicateTargets.map((acc) => renderUserInspectionCard(acc, 'duplicate'))
                )}
              </div>

              {/* Extra matches / unlinked duplicate people if any */}
              {auditReport.extraRelatedUsers.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-bold text-slate-800">
                    سجلات أخرى تطابق نفس البريد أو الهاتف (للمراجعة فقط — لن تُحذف)
                  </h3>
                  {auditReport.extraRelatedUsers.map((acc) => renderUserInspectionCard(acc, 'extra'))}
                </div>
              )}

              {auditReport.unlinkedDuplicatePeople.length > 0 && (
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1.5">
                  <div className="font-bold text-slate-800">
                    ملفات في <code className="font-mono">people</code> تطابق الاسم/الهاتف بدون ربط عبر <code className="font-mono">personId</code> (تُحفظ للمراجعة):
                  </div>
                  {auditReport.unlinkedDuplicatePeople.map((lp) => (
                    <div key={lp.person.id} className="text-slate-700">
                      • <code className="font-mono">{lp.person.id}</code> — {lp.person.fullName} ({lp.decisionReason})
                    </div>
                  ))}
                </div>
              )}

              {/* Clear Deletion Plan Summary */}
              <div className="p-4 rounded-2xl bg-slate-900 text-slate-100 space-y-2.5 text-xs">
                <div className="font-bold text-amber-300 text-sm flex items-center gap-2">
                  <FileCheck2 className="w-4 h-4" />
                  <span>ملخص خطة التنظيف المعتمدة (معاينة قبل التأكيد)</span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="bg-slate-800/80 p-3 rounded-xl border border-slate-700 space-y-1">
                    <div className="font-bold text-rose-300">ما يمكن حذفه/تنظيفه بأمان من Firestore:</div>
                    <div>
                      • <code className="font-mono">users</code>:{' '}
                      {auditReport.cleanupPlan.safeToDeleteUserDocIds.join('، ') || 'لا يوجد'}
                    </div>
                    <div>
                      • <code className="font-mono">admins</code>:{' '}
                      {auditReport.cleanupPlan.safeToDeleteAdminDocIds.join('، ') || 'لا يوجد'}
                    </div>
                    <div>
                      • <code className="font-mono">people</code> (المعزولة فقط):{' '}
                      {auditReport.cleanupPlan.safeToDeletePersonDocIds.join('، ') || 'لا يوجد'}
                    </div>
                    <div>
                      • تنظيف <code className="font-mono">classes.servantIds</code>:{' '}
                      {auditReport.cleanupPlan.classesToRemoveServantIdsFrom
                        .map((c) => `${c.className} (${c.classId})`)
                        .join('، ') || 'لا يوجد'}
                    </div>
                  </div>
                  <div className="bg-slate-800/80 p-3 rounded-xl border border-slate-700 space-y-1">
                    <div className="font-bold text-emerald-300">ما سيتم الاحتفاظ به دون مساس:</div>
                    <div>
                      • الحساب الصحيح <code className="font-mono">users</code>:{' '}
                      {auditReport.cleanupPlan.keptUserDocIds.join('، ') || '—'}
                    </div>
                    <div>
                      • ملفات <code className="font-mono">people</code> المحفوظة:{' '}
                      {auditReport.cleanupPlan.keptPersonDocIds.join('، ') || 'لا يوجد'}
                    </div>
                    <div>• جميع كشوف الحضور والافتقاد والمالية والأنشطة والخدمات.</div>
                    <div>• جميع حسابات Firebase Authentication (لا تُحذف من التطبيق).</div>
                  </div>
                </div>
                {auditReport.cleanupPlan.preservedHistoricalNotes.length > 0 && (
                  <div className="p-2.5 rounded-lg bg-slate-800 border border-slate-700 text-slate-300 text-[11px] space-y-0.5">
                    {auditReport.cleanupPlan.preservedHistoricalNotes.map((note, idx) => (
                      <div key={idx}>• {note}</div>
                    ))}
                  </div>
                )}
              </div>

              {/* Backup & Copy Report Strip */}
              <div className="flex flex-wrap items-center gap-2.5 p-3.5 rounded-2xl bg-amber-50 border border-amber-200">
                <button
                  type="button"
                  onClick={handleDownloadFullBackup}
                  disabled={!isOnline || isExportingBackup}
                  className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm"
                >
                  {isExportingBackup ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Download className="w-4 h-4" />
                  )}
                  <span>تنزيل نسخة احتياطية كاملة (JSON) قبل التنظيف</span>
                </button>

                <button
                  type="button"
                  onClick={handleCopyReport}
                  className="px-4 py-2 rounded-xl bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 text-xs font-bold flex items-center gap-1.5"
                >
                  <Copy className="w-4 h-4 text-slate-600" />
                  <span>{copiedReport ? 'تم نسخ التقرير!' : 'نسخ تقرير الفحص الكامل'}</span>
                </button>

                {backupReceipt && (
                  <span className="text-[11px] font-bold text-emerald-800 flex items-center gap-1">
                    <Database className="w-3.5 h-3.5" />
                    تم تنزيل {backupReceipt.filename} ({backupReceipt.totalDocuments} وثيقة •{' '}
                    {formatBackupByteSize(backupReceipt.byteSize)})
                  </span>
                )}
              </div>

              {/* Locked Step 2: Explicit Manual Confirmation Required */}
              <div className="border border-rose-200 rounded-2xl overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowExecuteSection((prev) => !prev)}
                  className="w-full p-3.5 bg-rose-50 hover:bg-rose-100/70 text-rose-950 text-xs font-bold flex items-center justify-between"
                >
                  <span className="flex items-center gap-2">
                    <Lock className="w-4 h-4 text-rose-600" />
                    الخطوة 2 (مقفلة لحين المراجعة والتأكيد الصريح): تنفيذ حذف وثائق التكرار من Firestore
                  </span>
                  {showExecuteSection ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                </button>

                {showExecuteSection && (
                  <div className="p-4 bg-white space-y-3 text-xs border-t border-rose-200">
                    <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 flex items-start gap-2">
                      <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                      <span>
                        هذا القسم لا يُنفذ تلقائيًا. راجع نتائج الفحص أعلاه، نزّل النسخة الاحتياطية الكاملة أولًا، ولا تضغط التنفيذ إلا بعد التأكد الصريح من قائمة المعرفات المستهدفة.
                      </span>
                    </div>

                    {!backupReceipt && (
                      <div className="text-rose-700 font-bold">
                        • مطلوب أولًا: اضغط «تنزيل نسخة احتياطية كاملة (JSON)» أعلاه قبل تفعيل زر الحذف.
                      </div>
                    )}

                    <label className="flex items-start gap-2 cursor-pointer text-slate-800 font-semibold">
                      <input
                        type="checkbox"
                        checked={explicitAccepted}
                        onChange={(e) => setExplicitAccepted(e.target.checked)}
                        className="mt-0.5 rounded text-rose-600"
                      />
                      <span>
                        أقر أنني راجعت Document ID وUID وروابط الخادمين المكررين وتأكدت من حماية @user_003857، وأؤكد تنفيذ حذف الوثائق المحددة من Firestore فقط.
                      </span>
                    </label>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        للتأكيد النهائي اكتب العبارة التالية:{' '}
                        <code className="bg-slate-100 px-1.5 py-0.5 rounded text-rose-700">
                          {REQUIRED_CLEANUP_CONFIRMATION_PHRASE}
                        </code>
                      </label>
                      <input
                        type="text"
                        value={confirmationPhrase}
                        onChange={(e) => setConfirmationPhrase(e.target.value)}
                        placeholder={REQUIRED_CLEANUP_CONFIRMATION_PHRASE}
                        className="w-full max-w-sm px-3 py-2 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-rose-500"
                      />
                    </div>

                    {executeError && (
                      <div role="alert" className="p-3 rounded-xl bg-rose-50 border border-rose-300 text-rose-900 font-semibold">
                        {executeError}
                      </div>
                    )}

                    <div className="pt-1">
                      <button
                        type="button"
                        disabled={!canRunExecution}
                        onClick={handleExecuteCleanup}
                        className="px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs font-bold flex items-center gap-2 shadow-sm"
                      >
                        {isExecuting ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            <span>جاري تنفيذ الحذف النظيف والتحقق...</span>
                          </>
                        ) : (
                          <>
                            <Trash2 className="w-4 h-4" />
                            <span>تنفيذ حذف وثائق التكرار المعتمدة من Firestore</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs text-slate-500">
          <span>أداة تنظيف مؤقتة — لا تلمس السجلات التاريخية أو باقي بيانات الكنيسة</span>
          <button
            type="button"
            onClick={onClose}
            disabled={isScanning || isExecuting}
            className="px-4 py-1.5 rounded-lg bg-white hover:bg-slate-200 border border-slate-300 text-slate-700 font-bold disabled:opacity-50"
          >
            إغلاق
          </button>
        </div>
      </div>
    </div>
  );
};
