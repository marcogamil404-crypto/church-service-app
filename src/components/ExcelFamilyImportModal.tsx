import React, { useState, useRef } from 'react';
import {
  FileSpreadsheet,
  Upload,
  X,
  AlertTriangle,
  CheckCircle2,
  Users,
  Eye,
  ChevronDown,
  ChevronUp,
  Search,
  Filter,
  Info,
  ShieldCheck,
  FileText,
  AlertCircle,
  HelpCircle,
  Save,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { useChurch } from '../context/ChurchContext.tsx';
import {
  parseExcelWorkbook,
  ExcelImportSummary,
  ParsedFamily,
} from '../utils/excelFamilyParser.ts';
import { getFamilyRelationshipArabicLabel } from '../utils/churchLogic.ts';
import {
  executeExcelFamilyImport,
  ImportProgress,
  ImportResult,
} from '../services/excelImportService.ts';

interface ExcelFamilyImportModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const ExcelFamilyImportModal: React.FC<ExcelFamilyImportModalProps> = ({
  isOpen,
  onClose,
}) => {
  const {
    families: existingFamilies,
    people: existingPeople,
    currentUser,
    refreshImportedFamiliesAndPeople,
    isOnline,
  } = useChurch();

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isParsing, setIsParsing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [summary, setSummary] = useState<ExcelImportSummary | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);

  // Filter & Search inside the preview
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTab, setActiveTab] = useState<'all' | 'duplicates' | 'warnings' | 'excluded'>('all');
  const [expandedFamilies, setExpandedFamilies] = useState<Record<number, boolean>>({});

  // Confirmation dialog and Firestore execution state
  const [isConfirmDialogOpen, setIsConfirmDialogOpen] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [importProgress, setImportProgress] = useState<ImportProgress | null>(null);
  const [importResult, setImportResult] = useState<ImportResult | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  if (!isOpen) return null;

  // Process and parse an Excel File object
  const processExcelFile = async (file: File) => {
    setIsParsing(true);
    setParseError(null);
    setSuccessMessage(null);
    setSelectedFile(file);

    try {
      const buffer = await file.arrayBuffer();
      const parsedSummary = parseExcelWorkbook(
        buffer,
        file.name,
        existingFamilies,
        existingPeople
      );

      if (parsedSummary.totalParsedFamilies === 0) {
        setParseError('لم يتم العثور على أوراق عمل صالحة أو بيانات أسر في الملف المحدد. يرجى التأكد من صياغة الملف.');
        setSummary(null);
      } else {
        setSummary(parsedSummary);
        setSuccessMessage(
          `تم تحليل الملف بنجاح: تم استخراج ${parsedSummary.totalParsedFamilies} أسرة تضم ${parsedSummary.totalMembers} فرداً عبر ${parsedSummary.totalSheets} ورقة عمل.`
        );

        // Expand the first 3 families by default for immediate inspection
        const initialExpanded: Record<number, boolean> = {};
        parsedSummary.families.slice(0, 3).forEach((f) => {
          initialExpanded[f.sheetIndex] = true;
        });
        setExpandedFamilies(initialExpanded);
      }
    } catch (err: any) {
      console.error('Error parsing Excel workbook:', err);
      setParseError(
        `حدث خطأ أثناء قراءة ملف الإكسل: ${err?.message || 'تأكد من سلامة صياغة الملف (.xlsx أو .xls).'}`
      );
      setSummary(null);
    } finally {
      setIsParsing(false);
      // Reset input element value so re-selecting the same file also triggers onChange
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      processExcelFile(file);
    }
  };

  // Drag and drop handlers
  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);

    const file = e.dataTransfer.files?.[0];
    if (file) {
      if (
        file.name.endsWith('.xlsx') ||
        file.name.endsWith('.xls') ||
        file.type === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
        file.type === 'application/vnd.ms-excel'
      ) {
        processExcelFile(file);
      } else {
        setParseError('يرجى اختيار ملف Excel بصيغة (.xlsx أو .xls).');
      }
    }
  };

  const triggerFileInput = () => {
    if (fileInputRef.current) {
      fileInputRef.current.click();
    }
  };

  const handleReset = () => {
    setSelectedFile(null);
    setSummary(null);
    setParseError(null);
    setSuccessMessage(null);
    setSearchQuery('');
    setExpandedFamilies({});
    setIsConfirmDialogOpen(false);
    setIsImporting(false);
    setImportProgress(null);
    setImportResult(null);
    setImportError(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleStartImport = async () => {
    if (!summary || !currentUser) return;
    setIsConfirmDialogOpen(false);
    setIsImporting(true);
    setImportError(null);
    setImportResult(null);

    try {
      const res = await executeExcelFamilyImport({
        familiesToImport: summary.families,
        existingFamilies,
        existingPeople,
        currentUser,
        onProgress: (p) => setImportProgress(p),
      });

      if (res.success) {
        setImportResult(res);
        refreshImportedFamiliesAndPeople(res.savedFamilies, res.savedPeople);
        setSuccessMessage(
          `تم بنجاح استيراد وحفظ ${res.savedFamiliesCount} أسرة و ${res.savedPeopleCount} فرداً في قاعدة البيانات السحابية (Cloud Firestore).`
        );
      } else {
        setImportError(
          res.errors.join(' | ') || 'حدث خطأ أثناء حفظ حزم البيانات في قاعدة بيانات Firestore.'
        );
      }
    } catch (err: any) {
      console.error('Import execution error:', err);
      setImportError(err?.message || 'تعذر استكمال عملية الاستيراد والحفظ.');
    } finally {
      setIsImporting(false);
    }
  };

  const toggleExcludeFamily = (sheetIndex: number) => {
    if (!summary) return;
    setSummary((prev) => {
      if (!prev) return null;
      const updatedFamilies = prev.families.map((f) =>
        f.sheetIndex === sheetIndex ? { ...f, isExcluded: !f.isExcluded } : f
      );
      return {
        ...prev,
        families: updatedFamilies,
      };
    });
  };

  const toggleExpand = (sheetIndex: number) => {
    setExpandedFamilies((prev) => ({
      ...prev,
      [sheetIndex]: !prev[sheetIndex],
    }));
  };

  const expandAll = () => {
    if (!summary) return;
    const allExp: Record<number, boolean> = {};
    summary.families.forEach((f) => {
      allExp[f.sheetIndex] = true;
    });
    setExpandedFamilies(allExp);
  };

  const collapseAll = () => {
    setExpandedFamilies({});
  };

  // Filtered families based on tab & search query
  const filteredFamilies = (summary?.families || []).filter((f) => {
    if (activeTab === 'duplicates' && !f.familyDuplicate) return false;
    if (
      activeTab === 'warnings' &&
      f.warnings.length === 0 &&
      !f.members.some((m) => m.warnings.length > 0)
    ) {
      return false;
    }
    if (activeTab === 'excluded' && !f.isExcluded) return false;

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      const matchNum = f.familyNumber?.includes(q);
      const matchSheet = f.sheetName.toLowerCase().includes(q);
      const matchHead = f.headOfHousehold.toLowerCase().includes(q);
      const matchPhone = f.phone.includes(q);
      const matchMember = f.members.some(
        (m) =>
          m.name.toLowerCase().includes(q) ||
          (m.nationalId && m.nationalId.includes(q)) ||
          (m.occupation && m.occupation.toLowerCase().includes(q))
      );
      return matchNum || matchSheet || matchHead || matchPhone || matchMember;
    }

    return true;
  });

  const excludedCount = (summary?.families || []).filter((f) => f.isExcluded).length;
  const includedFamiliesCount = (summary?.families || []).filter((f) => !f.isExcluded).length;
  const includedMembersCount = (summary?.families || [])
    .filter((f) => !f.isExcluded)
    .reduce((acc, f) => acc + f.members.length, 0);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-950/80 backdrop-blur-xs animate-in fade-in"
      role="dialog"
      aria-modal="true"
      dir="rtl"
    >
      {/* Hidden file input placed centrally at the root */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".xlsx, .xls"
        onChange={handleFileChange}
        className="hidden"
        id="excel-file-hidden-input"
        disabled={isParsing}
      />

      <div className="bg-white rounded-2xl max-w-6xl w-full max-h-[92vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white flex items-center justify-between border-b border-slate-800">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500/20 border border-amber-400/30 flex items-center justify-center text-amber-400">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-bold">استيراد ومعاينة سجلات الأسر من Excel</h2>
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                  معاينة وفحص أمني
                </span>
              </div>
              <p className="text-xs text-slate-300 mt-0.5">
                قراءة أوراق العمل، استخراج رقم الأسرة والأعمدة الثمانية، وفحص التكرارات دون كتابة في Firebase
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 text-slate-300 hover:text-white flex items-center justify-center transition"
            title="إغلاق"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6">
          {/* Upload Dropzone Section (shown when no summary is parsed) */}
          {!summary ? (
            <div
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              className={`border-2 border-dashed rounded-2xl p-8 sm:p-12 text-center transition ${
                isDragOver
                  ? 'border-indigo-600 bg-indigo-100/50 scale-[0.99]'
                  : 'border-indigo-200 hover:border-indigo-400 bg-indigo-50/40'
              }`}
            >
              <div className="max-w-md mx-auto space-y-4">
                <div className="w-16 h-16 rounded-2xl bg-indigo-100 text-indigo-600 flex items-center justify-center mx-auto shadow-inner">
                  {isParsing ? (
                    <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-indigo-600" />
                  ) : (
                    <Upload className="w-8 h-8" />
                  )}
                </div>

                <div className="space-y-1">
                  <h3 className="font-bold text-base text-slate-900">
                    {isParsing
                      ? 'جاري قراءة وتحليل ملف الإكسل...'
                      : 'اختر أو اسحب ملف دفتر الأسر (.xlsx أو .xls)'}
                  </h3>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    يحتوي الملف على ورقة عمل لكل أسرة، بحيث يتضمن الصف الأول رقم الأسرة (مثل: رقم الأسرة :- 21)،
                    والصف الثاني الأعمدة القياسية: (م، الاسم، الرقم القومي، تاريخ الميلاد، درجة القرابة، العمل / الدراسة، رقم الهاتف، ملاحظات).
                  </p>
                </div>

                <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={triggerFileInput}
                    disabled={isParsing}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 text-white rounded-xl text-xs sm:text-sm font-bold cursor-pointer transition shadow-md hover:shadow-lg disabled:opacity-50"
                  >
                    <FileSpreadsheet className="w-4 h-4" />
                    <span>تصفح ملفات الجهاز</span>
                  </button>

                  {selectedFile && (
                    <button
                      type="button"
                      onClick={() => processExcelFile(selectedFile)}
                      disabled={isParsing}
                      className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs sm:text-sm font-bold cursor-pointer transition shadow-md disabled:opacity-50"
                    >
                      <Eye className="w-4 h-4" />
                      <span>تحليل ومعاينة الملف</span>
                    </button>
                  )}
                </div>

                {isParsing && (
                  <div className="p-3 bg-indigo-50 border border-indigo-200 rounded-xl text-xs text-indigo-700 flex items-center justify-center gap-2">
                    <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-indigo-700" />
                    <span>جاري فحص أوراق العمل ومطابقة الأسر والأفراد مع قاعدة البيانات الحالية...</span>
                  </div>
                )}

                {parseError && (
                  <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700 flex items-start gap-2 text-right mt-4">
                    <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <span>{parseError}</span>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              {/* Success Banner */}
              {successMessage && (
                <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span className="font-semibold">{successMessage}</span>
                  </div>
                  <button
                    onClick={() => setSuccessMessage(null)}
                    className="text-emerald-700 hover:text-emerald-900 text-xs"
                  >
                    ✕
                  </button>
                </div>
              )}

              {/* Summary Stats Cards - All 7 Required Metrics */}
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
                <div className="bg-blue-50/80 border border-blue-200 rounded-xl p-3 text-center">
                  <div className="text-[11px] text-blue-700 font-medium">أسر داخل كفر أسعد</div>
                  <div className="text-xl font-bold text-blue-900 mt-0.5">{summary.insideKafrFamiliesCount}</div>
                </div>

                <div className="bg-purple-50/80 border border-purple-200 rounded-xl p-3 text-center">
                  <div className="text-[11px] text-purple-700 font-medium">أسر ترعاها الكنيسة (خارج الكفر)</div>
                  <div className="text-xl font-bold text-purple-900 mt-0.5">{summary.outsideKafrFamiliesCount}</div>
                </div>

                <div className="bg-emerald-50/80 border border-emerald-200 rounded-xl p-3 text-center">
                  <div className="text-[11px] text-emerald-700 font-medium">إجمالي الأفراد المقروءين</div>
                  <div className="text-xl font-bold text-emerald-900 mt-0.5">{summary.totalMembers}</div>
                </div>

                <div className="bg-slate-100/90 border border-slate-300 rounded-xl p-3 text-center">
                  <div className="text-[11px] text-slate-600 font-medium">أوراق فارغة مستبعدة</div>
                  <div className="text-xl font-bold text-slate-800 mt-0.5">{summary.emptySheetsCount}</div>
                </div>

                <div className="bg-amber-50/80 border border-amber-200 rounded-xl p-3 text-center">
                  <div className="text-[11px] text-amber-700 font-medium">تنبيهات وتكرار</div>
                  <div className="text-xl font-bold text-amber-900 mt-0.5">
                    {summary.duplicateFamiliesCount + summary.duplicatePeopleCount}
                  </div>
                </div>

                <div className="bg-orange-50/80 border border-orange-200 rounded-xl p-3 text-center">
                  <div className="text-[11px] text-orange-700 font-medium">صفوف غير صالحة</div>
                  <div className="text-xl font-bold text-orange-900 mt-0.5">{summary.invalidRowsCount}</div>
                </div>

                <div className="bg-indigo-50/90 border border-indigo-300 rounded-xl p-3 text-center">
                  <div className="text-[11px] text-indigo-700 font-medium">معتمدة للاستيراد</div>
                  <div className="text-xl font-bold text-indigo-900 mt-0.5">{includedFamiliesCount}</div>
                </div>
              </div>

              {/* Live Saving Progress Card */}
              {isImporting && importProgress && (
                <div className="p-4 bg-indigo-50/90 border border-indigo-200 rounded-xl space-y-3 shadow-xs animate-in fade-in">
                  <div className="flex items-center justify-between text-xs font-bold text-indigo-950">
                    <div className="flex items-center gap-2">
                      <div className="w-4 h-4 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin" />
                      <span>{importProgress.statusMessage}</span>
                    </div>
                    <span className="text-indigo-700 font-mono text-sm">{importProgress.percent}%</span>
                  </div>

                  {/* Animated Progress Bar */}
                  <div className="w-full bg-indigo-200/60 rounded-full h-3 overflow-hidden">
                    <div
                      className="bg-gradient-to-r from-indigo-600 to-emerald-500 h-3 rounded-full transition-all duration-300 ease-out"
                      style={{ width: `${importProgress.percent}%` }}
                    />
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] text-slate-600 pt-1 border-t border-indigo-100">
                    <div>
                      <span>الحزمة: </span>
                      <strong className="text-indigo-800">{importProgress.currentBatch} من {importProgress.totalBatches}</strong>
                    </div>
                    <div>
                      <span>الأفراد المحفوظون: </span>
                      <strong className="text-indigo-800">{importProgress.savedPeople}</strong>
                    </div>
                    <div>
                      <span>الأسر المحفوظة: </span>
                      <strong className="text-indigo-800">{importProgress.savedFamilies}</strong>
                    </div>
                    <div>
                      <span>الحالة: </span>
                      <strong className="text-emerald-700">تزامن حي مباشر</strong>
                    </div>
                  </div>
                </div>
              )}

              {/* Success Report Card */}
              {importResult && (
                <div className="p-5 bg-emerald-50 border border-emerald-300 rounded-2xl space-y-3 shadow-sm animate-in fade-in">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-sm">
                      <CheckCircle2 className="w-6 h-6" />
                    </div>
                    <div>
                      <h4 className="font-bold text-base text-emerald-950">
                        اكتمل استيراد وحفظ بيانات الأسر بنجاح في Cloud Firestore!
                      </h4>
                      <p className="text-xs text-emerald-800 mt-0.5">
                        تم توثيق وتخزين الأسر المعتمدة وربط أفرادها مركزياً بقاعدة الأشخاص السحابية.
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 text-center">
                    <div className="p-2.5 bg-white rounded-xl border border-emerald-200">
                      <div className="text-[11px] text-slate-500 font-medium">الأسر المحفوظة</div>
                      <div className="text-xl font-bold text-emerald-700 mt-0.5">{importResult.savedFamiliesCount}</div>
                    </div>
                    <div className="p-2.5 bg-white rounded-xl border border-emerald-200">
                      <div className="text-[11px] text-slate-500 font-medium">أفراد مسجلون مركزياً</div>
                      <div className="text-xl font-bold text-indigo-700 mt-0.5">{importResult.savedPeopleCount}</div>
                    </div>
                    <div className="p-2.5 bg-white rounded-xl border border-emerald-200">
                      <div className="text-[11px] text-slate-500 font-medium">أفراد مرتبطون مسبقاً</div>
                      <div className="text-xl font-bold text-purple-700 mt-0.5">{importResult.linkedExistingPeopleCount}</div>
                    </div>
                    <div className="p-2.5 bg-white rounded-xl border border-emerald-200">
                      <div className="text-[11px] text-slate-500 font-medium">أسر متخطاة (لتفادي التكرار)</div>
                      <div className="text-xl font-bold text-slate-700 mt-0.5">{importResult.skippedFamiliesCount}</div>
                    </div>
                  </div>

                  {(importResult.normalizedPhonesCount > 0 ||
                    importResult.preservedInvalidPhonesCount > 0 ||
                    importResult.preservedInvalidNationalIdsCount > 0 ||
                    importResult.dataIssues.length > 0) && (
                    <div className="p-3.5 bg-amber-50/90 border border-amber-200 rounded-xl text-xs text-amber-950 space-y-2">
                      <div className="font-bold flex items-center gap-1.5 text-amber-900">
                        <Info className="w-4 h-4 text-amber-600 shrink-0" />
                        <span>ملخص معالجة الأرقام والتنسيقات أثناء الحفظ:</span>
                      </div>
                      <div className="flex flex-wrap gap-3 text-[11px]">
                        <span>
                          أرقام موبايل مُطبَّعة تلقائياً:{' '}
                          <strong className="text-emerald-800">{importResult.normalizedPhonesCount}</strong>
                        </span>
                        <span>
                          هواتف أرضية/غير صالحة محفوظة في الملاحظات:{' '}
                          <strong className="text-amber-900">{importResult.preservedInvalidPhonesCount}</strong>
                        </span>
                        <span>
                          أرقام قومية غير صالحة محفوظة في الملاحظات:{' '}
                          <strong className="text-amber-900">{importResult.preservedInvalidNationalIdsCount}</strong>
                        </span>
                      </div>
                      {importResult.dataIssues.length > 0 && (
                        <ul className="max-h-32 overflow-y-auto space-y-1 text-[11px] pt-1 border-t border-amber-200/70">
                          {importResult.dataIssues.slice(0, 20).map((issue, idx) => (
                            <li key={`${issue.sheetName}_${issue.targetName}_${idx}`} className="bg-white/80 px-2 py-1 rounded border border-amber-200/80">
                              <strong>{issue.targetName}</strong> ({issue.sheetName}
                              {issue.rowNumber ? ` - صف ${issue.rowNumber}` : ''}): حفظ القيمة{' '}
                              <span className="font-mono" dir="ltr">«{issue.originalValue}»</span> بالملاحظات — {issue.message}
                            </li>
                          ))}
                          {importResult.dataIssues.length > 20 && (
                            <li className="text-amber-800 font-medium">
                              وعدد {importResult.dataIssues.length - 20} ملاحظة إضافية محفوظة داخل الملاحظات...
                            </li>
                          )}
                        </ul>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Import Error Alert */}
              {importError && (
                <div className="p-4 bg-rose-50 border border-rose-300 rounded-xl flex items-start gap-3 text-rose-800 text-xs">
                  <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <strong className="font-bold text-sm block">حدث خطأ أثناء حفظ البيانات:</strong>
                    <p className="leading-relaxed">{importError}</p>
                    <p className="text-[11px] text-rose-600 mt-1">
                      ملاحظة: يمكنك إعادة المحاولة بأمان؛ لن تتكرر السجلات التي تم حفظها بالفعل.
                    </p>
                  </div>
                </div>
              )}

              {/* Readiness Notice (shown when not importing and not yet completed) */}
              {!isImporting && !importResult && (
                <div className="p-3.5 bg-indigo-50/70 border border-indigo-200 rounded-xl flex items-start gap-3">
                  <ShieldCheck className="w-5 h-5 text-indigo-600 shrink-0 mt-0.5" />
                  <div className="text-xs text-indigo-950 leading-relaxed">
                    <strong>جاهز للاستيراد السحابي:</strong> تم فحص وتدقيق <strong className="text-indigo-800">{includedFamiliesCount} أسرة</strong> تضم <strong className="text-indigo-800">{includedMembersCount} فرداً</strong>.
                    {' '}تتضمن الأسر أسر كفر أسعد والأسر الخمس المعتمدة تحت مظلة أسر ترعاهم الكنيسة. يمكنك مراجعة الأسر أدناه ثم الضغط على زر <strong className="text-emerald-700">«تأكيد الاستيراد وحفظ البيانات»</strong> لبدء الحفظ في Firestore.
                  </div>
                </div>
              )}

              {/* Controls bar: search, tabs, expand/collapse, re-upload */}
              <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 pt-1">
                {/* Tabs */}
                <div className="flex items-center gap-1.5 p-1 bg-slate-100 rounded-xl text-xs font-semibold overflow-x-auto">
                  <button
                    onClick={() => setActiveTab('all')}
                    className={`px-3 py-1.5 rounded-lg transition ${
                      activeTab === 'all'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    الكل ({summary.families.length})
                  </button>
                  <button
                    onClick={() => setActiveTab('duplicates')}
                    className={`px-3 py-1.5 rounded-lg transition flex items-center gap-1.5 ${
                      activeTab === 'duplicates'
                        ? 'bg-white text-amber-800 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <span>أسر مكررة</span>
                    <span className="w-5 h-5 rounded-full bg-amber-100 text-amber-700 text-[10px] flex items-center justify-center font-bold">
                      {summary.duplicateFamiliesCount}
                    </span>
                  </button>
                  <button
                    onClick={() => setActiveTab('warnings')}
                    className={`px-3 py-1.5 rounded-lg transition flex items-center gap-1.5 ${
                      activeTab === 'warnings'
                        ? 'bg-white text-rose-800 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <span>تنبيهات</span>
                    <span className="w-5 h-5 rounded-full bg-rose-100 text-rose-700 text-[10px] flex items-center justify-center font-bold">
                      {summary.warningsCount}
                    </span>
                  </button>
                  <button
                    onClick={() => setActiveTab('excluded')}
                    className={`px-3 py-1.5 rounded-lg transition flex items-center gap-1.5 ${
                      activeTab === 'excluded'
                        ? 'bg-white text-slate-800 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <span>المستبعدة</span>
                    <span className="w-5 h-5 rounded-full bg-slate-200 text-slate-700 text-[10px] flex items-center justify-center font-bold">
                      {excludedCount}
                    </span>
                  </button>
                </div>

                {/* Search & Actions */}
                <div className="flex items-center gap-2">
                  <div className="relative flex-1 md:w-64">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      placeholder="بحث في الأسر المقروءة..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="w-full pl-3 pr-8 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800 placeholder-slate-400 focus:outline-hidden focus:border-indigo-500 focus:bg-white transition"
                    />
                  </div>

                  <button
                    onClick={expandAll}
                    type="button"
                    className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-medium transition"
                    title="توسيع الكل"
                  >
                    توسيع الكل
                  </button>
                  <button
                    onClick={collapseAll}
                    type="button"
                    className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-medium transition"
                    title="طي الكل"
                  >
                    طي الكل
                  </button>

                  <button
                    type="button"
                    onClick={triggerFileInput}
                    className="px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-lg text-xs font-bold cursor-pointer transition flex items-center gap-1.5 shrink-0"
                    title="تحميل ملف Excel مختلف"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>ملف آخر</span>
                  </button>
                </div>
              </div>

              {/* Families Accordion List */}
              <div className="space-y-3">
                {filteredFamilies.length === 0 ? (
                  <div className="p-8 text-center bg-slate-50 rounded-xl border border-slate-200 text-slate-500 text-xs">
                    لا توجد أسر تطابق معايير الفلترة أو البحث الحالية.
                  </div>
                ) : (
                  filteredFamilies.map((family) => {
                    const isExpanded = !!expandedFamilies[family.sheetIndex];
                    return (
                      <div
                        key={family.sheetIndex}
                        className={`border rounded-xl transition overflow-hidden ${
                          family.isExcluded
                            ? 'bg-slate-50/70 border-slate-200 opacity-70'
                            : family.familyDuplicate
                            ? 'bg-amber-50/30 border-amber-300'
                            : family.warnings.length > 0
                            ? 'bg-rose-50/20 border-rose-200'
                            : 'bg-white border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        {/* Family Accordion Header */}
                        <div className="p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="flex items-start sm:items-center gap-3">
                            {/* Exclusion Checkbox */}
                            <label className="flex items-center gap-1.5 cursor-pointer mt-0.5 sm:mt-0">
                              <input
                                type="checkbox"
                                checked={!family.isExcluded}
                                onChange={() => toggleExcludeFamily(family.sheetIndex)}
                                className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 border-slate-300"
                              />
                              <span className="text-[11px] font-semibold text-slate-600 select-none">
                                {family.isExcluded ? 'مستبعدة' : 'مشمولة'}
                              </span>
                            </label>

                            {/* Family Number Badge */}
                            <div className="flex items-center gap-2">
                              {family.familyNumber ? (
                                <span className="px-2.5 py-1 rounded-md bg-indigo-100 text-indigo-800 text-xs font-bold font-mono">
                                  أسرة رقم {family.familyNumber}
                                </span>
                              ) : (
                                <span className="px-2.5 py-1 rounded-md bg-slate-100 text-slate-700 text-xs font-medium">
                                  {family.sheetName} (رقم غير محدد)
                                </span>
                              )}

                              <div>
                                <h4 className="font-bold text-sm text-slate-900 flex items-center gap-2">
                                  <span>{family.headOfHousehold}</span>
                                  {family.isExcluded && (
                                    <span className="text-[10px] text-slate-400 font-normal">
                                      (تم استبعادها من الاستيراد)
                                    </span>
                                  )}
                                </h4>
                                <div className="text-[11px] text-slate-500 flex items-center gap-3 mt-0.5">
                                  <span>الهاتف: {family.phone}</span>
                                  <span>•</span>
                                  <span>الأفراد: {family.members.length} فرد</span>
                                  <span>•</span>
                                  <span>العنوان: {family.address}</span>
                                </div>
                              </div>
                            </div>
                          </div>

                          {/* Right Badges & Expand Trigger */}
                          <div className="flex items-center gap-2 shrink-0">
                            {family.familyDuplicate && (
                              <span className="px-2 py-0.5 bg-amber-100 text-amber-800 border border-amber-300 rounded-md text-[10px] font-bold flex items-center gap-1">
                                <AlertTriangle className="w-3 h-3" />
                                <span>مكررة مسجلة</span>
                              </span>
                            )}

                            {family.warnings.length > 0 && (
                              <span className="px-2 py-0.5 bg-rose-100 text-rose-800 border border-rose-300 rounded-md text-[10px] font-bold flex items-center gap-1">
                                <AlertCircle className="w-3 h-3" />
                                <span>{family.warnings.length} تنبيه</span>
                              </span>
                            )}

                            <button
                              type="button"
                              onClick={() => toggleExpand(family.sheetIndex)}
                              className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold flex items-center gap-1 transition"
                            >
                              <span>{isExpanded ? 'إخفاء الأفراد' : 'عرض الأفراد'}</span>
                              {isExpanded ? (
                                <ChevronUp className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronDown className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>
                        </div>

                        {/* Duplicate Alert Banner if matched */}
                        {family.familyDuplicate && (
                          <div className="mx-3.5 mb-2 p-2.5 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 flex items-start gap-2">
                            <Info className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                            <div>
                              <strong>تنبيه تكرار:</strong> {family.familyDuplicate.reason}
                            </div>
                          </div>
                        )}

                        {/* Expanded Members Table */}
                        {isExpanded && (
                          <div className="border-t border-slate-200 bg-slate-50/50 p-3 sm:p-4 overflow-x-auto">
                            <div className="mb-2 flex items-center justify-between text-xs text-slate-600 font-semibold">
                              <span>قائمة أفراد الأسرة ({family.members.length} فرد):</span>
                              <span className="text-[11px] text-slate-500">
                                تم استخراج البيانات وتجاهل أي صفوف فارغة تلقائياً
                              </span>
                            </div>

                            <table className="w-full text-xs text-right border-collapse">
                              <thead>
                                <tr className="border-b border-slate-300 text-slate-700 bg-slate-200/60 font-bold">
                                  <th className="p-2 w-10 text-center">م</th>
                                  <th className="p-2">الاسم</th>
                                  <th className="p-2">درجة القرابة</th>
                                  <th className="p-2">الرقم القومي</th>
                                  <th className="p-2">تاريخ الميلاد</th>
                                  <th className="p-2">العمل / الدراسة</th>
                                  <th className="p-2">رقم الهاتف</th>
                                  <th className="p-2">ملاحظات والتنبيهات</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-200 bg-white">
                                {family.members.length === 0 ? (
                                  <tr>
                                    <td colSpan={8} className="p-4 text-center text-slate-400">
                                      لا توجد صفوف أفراد في ورقة العمل هذه.
                                    </td>
                                  </tr>
                                ) : (
                                  family.members.map((member, idx) => (
                                    <tr
                                      key={idx}
                                      className={`hover:bg-slate-50 transition ${
                                        member.personDuplicate ? 'bg-purple-50/30' : ''
                                      }`}
                                    >
                                      <td className="p-2 text-center font-mono text-slate-500 font-medium">
                                        {member.sequence || idx + 1}
                                      </td>
                                      <td className="p-2 font-bold text-slate-900">
                                        <div className="flex items-center gap-1.5">
                                          <span>{member.name}</span>
                                          {member.personDuplicate && (
                                            <span
                                              className="px-1.5 py-0.5 rounded text-[10px] bg-purple-100 text-purple-800 font-medium"
                                              title={member.personDuplicate.reason}
                                            >
                                              شخص مسجل
                                            </span>
                                          )}
                                        </div>
                                      </td>
                                      <td className="p-2">
                                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700">
                                          {getFamilyRelationshipArabicLabel(
                                            member.relationship,
                                            member.customRelationship
                                          )}
                                        </span>
                                      </td>
                                      <td className="p-2 font-mono" dir="ltr">
                                        {member.nationalId ? (
                                          <span className="text-slate-800">{member.nationalId}</span>
                                        ) : (
                                          <span className="text-slate-400">-</span>
                                        )}
                                      </td>
                                      <td className="p-2 font-mono" dir="ltr">
                                        {member.birthDate ? (
                                          <span className="text-slate-800">{member.birthDate}</span>
                                        ) : (
                                          <span className="text-slate-400">-</span>
                                        )}
                                      </td>
                                      <td className="p-2 text-slate-700">
                                        {member.occupation || <span className="text-slate-400">-</span>}
                                      </td>
                                      <td className="p-2 font-mono" dir="ltr">
                                        {member.phone ? (
                                          <span className="text-slate-800">{member.phone}</span>
                                        ) : member.rawPhone ? (
                                          <span className="text-amber-700" title="سيُحفظ في الملاحظات لحماية حقل الموبايل">
                                            {member.rawPhone} (بالملاحظات)
                                          </span>
                                        ) : (
                                          <span className="text-slate-400">-</span>
                                        )}
                                      </td>
                                      <td className="p-2">
                                        <div className="space-y-1">
                                          {member.notes && (
                                            <div className="text-[11px] text-slate-600">{member.notes}</div>
                                          )}
                                          {member.warnings.map((w, wIdx) => (
                                            <div
                                              key={wIdx}
                                              className="text-[10px] font-semibold text-rose-600 flex items-center gap-1"
                                            >
                                              <AlertCircle className="w-3 h-3 shrink-0" />
                                              <span>{w}</span>
                                            </div>
                                          ))}
                                          {member.personDuplicate && (
                                            <div className="text-[10px] text-purple-700">
                                              {member.personDuplicate.reason}
                                            </div>
                                          )}
                                          {!member.notes &&
                                            member.warnings.length === 0 &&
                                            !member.personDuplicate && (
                                              <span className="text-slate-400">-</span>
                                            )}
                                        </div>
                                      </td>
                                    </tr>
                                  ))
                                )}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="text-xs text-slate-600 flex items-center gap-2">
            {summary && (
              <span>
                الأسر المعتمدة للاستيراد:{' '}
                <strong className="text-indigo-700">{includedFamiliesCount} أسرة</strong> (
                {includedMembersCount} فرد) • المستبعدة:{' '}
                <strong className="text-slate-700">{excludedCount}</strong>
              </span>
            )}
          </div>

          <div className="flex items-center gap-2.5 w-full sm:w-auto justify-end">
            <button
              type="button"
              onClick={onClose}
              disabled={isImporting}
              className="px-4 py-2 bg-slate-200 hover:bg-slate-300 disabled:opacity-50 text-slate-700 rounded-xl text-xs font-bold transition"
            >
              {importResult ? 'إغلاق' : 'إلغاء وإغلاق'}
            </button>

            {importResult ? (
              <button
                type="button"
                onClick={onClose}
                className="px-5 py-2.5 bg-indigo-700 hover:bg-indigo-800 text-white rounded-xl text-xs sm:text-sm font-bold flex items-center gap-2 shadow-sm transition"
              >
                <CheckCircle2 className="w-4 h-4 text-emerald-300" />
                <span>عرض سجل العائلات الآن ({importResult.savedFamiliesCount} أسرة)</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={!isOnline || isImporting || !summary || includedFamiliesCount === 0 || !currentUser}
                onClick={() => setIsConfirmDialogOpen(true)}
                className={`px-5 py-2.5 rounded-xl text-xs sm:text-sm font-bold flex items-center gap-2 shadow-md transition ${
                  !isOnline || isImporting || !summary || includedFamiliesCount === 0 || !currentUser
                    ? 'bg-emerald-800/40 text-emerald-200 cursor-not-allowed border border-emerald-700/30'
                    : 'bg-emerald-600 hover:bg-emerald-700 text-white border border-emerald-500 shadow-emerald-900/20 active:scale-95'
                }`}
                title={
                  !isOnline
                    ? 'استيراد Excel يتطلب اتصالاً مباشراً بالإنترنت'
                    : !currentUser
                    ? 'يجب تسجيل الدخول بحساب مسؤول لتنفيذ الحفظ'
                    : 'تأكيد وحفظ بيانات الأسر المعتمدة'
                }
              >
                {isImporting ? (
                  <>
                    <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    <span>جارٍ الحفظ في Firestore...</span>
                  </>
                ) : (
                  <>
                    <Save className="w-4 h-4" />
                    <span>
                      {!isOnline
                        ? 'متاح عند الاتصال بالإنترنت فقط'
                        : `تأكيد الاستيراد وحفظ البيانات (${includedFamiliesCount})`}
                    </span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>

        {/* Bottom Safety Info Bar */}
        <div className="bg-slate-100 border-t border-slate-200 px-5 py-1.5 text-center text-[11px] text-slate-500 font-medium">
          {importResult
            ? `اكتملت العملية بنجاح: تم تخزين ${importResult.savedFamiliesCount} أسرة و ${importResult.savedPeopleCount} فرد في Cloud Firestore.`
            : 'يتم حفظ البيانات السحابية في Firestore بأمان على دفعات مجزأة مع ربط أفراد الأسر تلقائياً بالسجل العام للأفراد.'}
        </div>
      </div>

      {/* Final Confirmation Dialog Modal */}
      {isConfirmDialogOpen && summary && (
        <div className="fixed inset-0 z-60 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full shadow-2xl border border-slate-200 overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            {/* Dialog Header */}
            <div className="bg-gradient-to-r from-emerald-800 to-teal-800 px-6 py-4 text-white flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-white/10 flex items-center justify-center text-emerald-300">
                  <ShieldCheck className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-base font-bold">تأكيد استيراد وحفظ الأسر في السجل الكنسي</h3>
                  <p className="text-xs text-emerald-100">
                    كنيسة السيدة العذراء والملاك ميخائيل بكفر أسعد
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsConfirmDialogOpen(false)}
                className="text-white/70 hover:text-white p-1 rounded-lg hover:bg-white/10"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Dialog Content */}
            <div className="p-6 space-y-4">
              <div className="text-sm text-slate-700 leading-relaxed">
                أنت على وشك تنفيذ عملية الاستيراد النهائي وحفظ بيانات الأسر وأفرادها في قاعدة بيانات
                Cloud Firestore.
              </div>

              {/* Summary Stats in Dialog */}
              <div className="grid grid-cols-3 gap-2.5 bg-slate-50 p-3.5 rounded-xl border border-slate-200 text-center">
                <div className="bg-white p-2.5 rounded-lg border border-slate-100 shadow-xs">
                  <div className="text-xl font-bold text-emerald-700">{includedFamiliesCount}</div>
                  <div className="text-[11px] text-slate-500 font-medium">أسرة معتمدة</div>
                </div>
                <div className="bg-white p-2.5 rounded-lg border border-slate-100 shadow-xs">
                  <div className="text-xl font-bold text-indigo-700">{includedMembersCount}</div>
                  <div className="text-[11px] text-slate-500 font-medium">فرداً فعلياً</div>
                </div>
                <div className="bg-white p-2.5 rounded-lg border border-slate-100 shadow-xs">
                  <div className="text-xl font-bold text-slate-600">{excludedCount}</div>
                  <div className="text-[11px] text-slate-500 font-medium">أوراق مستبعدة</div>
                </div>
              </div>

              {/* Assurances & Breakdown */}
              <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-3.5 space-y-2 text-xs text-emerald-950">
                <div className="font-bold flex items-center gap-1.5 text-emerald-800">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>تفاصيل الحفظ والضمانات الأمنية:</span>
                </div>
                <ul className="list-disc list-inside space-y-1 text-emerald-900 pr-2">
                  <li>
                    يشمل الحفظ أسر كفر أسعد (105 أسرة) والـ 5 أسر المعتمدة برقم 1 إلى 5 تحت مظلة &quot;أسر ترعاهم الكنيسة&quot;.
                  </li>
                  <li>
                    يتم إنشاء سجل لكل فرد في جدول الأفراد المركزي وربطه بالأسرة تلقائياً.
                  </li>
                  <li>
                    الحفظ يتم على دفعات مجزأة متتالية لضمان استقرار الشبكة وعدم تجاوز حدود Firestore.
                  </li>
                  <li>
                    عملية الحفظ آمنة ومحمية من التكرار (Idempotent) ولا تمسح أو تتلف أي بيانات قائمة مسبقاً.
                  </li>
                </ul>
              </div>

              {!isOnline && (
                <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-900 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>أنت غير متصل بالإنترنت — استيراد Excel الجماعي يتطلب اتصالاً مباشراً بالإنترنت.</span>
                </div>
              )}

              {!currentUser && (
                <div className="bg-rose-50 border border-rose-200 rounded-xl p-3 text-xs text-rose-800 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>تنبيه: يجب تسجيل الدخول بحساب كنسي معتمد للمتابعة.</span>
                </div>
              )}
            </div>

            {/* Dialog Footer */}
            <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setIsConfirmDialogOpen(false)}
                className="px-4 py-2 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-xl text-xs font-bold transition"
              >
                تراجع ومراجعة
              </button>
              <button
                type="button"
                disabled={!isOnline || !currentUser || includedFamiliesCount === 0}
                onClick={handleStartImport}
                className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-xl text-xs sm:text-sm font-bold flex items-center gap-2 shadow-md transition active:scale-95"
              >
                <Save className="w-4 h-4" />
                <span>{!isOnline ? 'متاح عند الاتصال بالإنترنت فقط' : 'تأكيد وبدء الحفظ السحابي الآن'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

