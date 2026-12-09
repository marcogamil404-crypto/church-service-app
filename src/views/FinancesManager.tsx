import React, { useState } from 'react';
import { useChurch } from '../context/ChurchContext.tsx';
import { FinancialRecord, FinancialCategory, TransactionType, PaymentMethod } from '../types/church.ts';
import {
  DollarSign,
  TrendingUp,
  TrendingDown,
  Plus,
  Search,
  Filter,
  Calendar,
  CreditCard,
  FileText,
  Printer,
  ShieldAlert,
  Trash2,
  Edit2,
  CheckCircle,
  Clock,
  Layers,
  HeartHandshake,
  AlertCircle,
} from 'lucide-react';
import { PersonSelectorModal } from '../components/PersonSelectorModal.tsx';
import { ConfirmDeleteModal } from '../components/ConfirmDeleteModal.tsx';
import { checkSimpleEntityDeleteSafety, DeleteCheckResult } from '../utils/deleteSafetyLogic.ts';

const CATEGORY_MAP: Record<FinancialCategory, { label: string; color: string }> = {
  tithes: { label: 'العشور والاشتراكات', color: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  donations: { label: 'تبرعات ونذور عامة', color: 'bg-amber-50 text-amber-800 border-amber-200' },
  altar_needs: { label: 'احتياجات المذبح والقداسات', color: 'bg-purple-50 text-purple-800 border-purple-200' },
  maintenance: { label: 'صيانة وترميم مباني الكنيسة', color: 'bg-blue-50 text-blue-800 border-blue-200' },
  activities: { label: 'أنشطة ومؤتمرات وخدمات', color: 'bg-indigo-50 text-indigo-800 border-indigo-200' },
  charity: { label: 'خدمة إخوة الرب والحالات الخاصة', color: 'bg-rose-50 text-rose-800 border-rose-200' },
  utilities: { label: 'فواتير ومرافق وتشغيل', color: 'bg-slate-50 text-slate-800 border-slate-200' },
  other: { label: 'بنود أخرى', color: 'bg-slate-100 text-slate-700 border-slate-300' },
};

export const FinancesManager: React.FC = () => {
  const { financialRecords, saveFinancialRecord, deleteFinancialRecord, currentUser, people, isOnline } = useChurch();

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedType, setSelectedType] = useState<TransactionType | 'all'>('all');
  const [selectedCategory, setSelectedCategory] = useState<FinancialCategory | 'all'>('all');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<FinancialRecord | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{
    record: FinancialRecord;
    safety: DeleteCheckResult;
  } | null>(null);

  // Form State
  const [formType, setFormType] = useState<TransactionType>('income');
  const [formAmount, setFormAmount] = useState<number | ''>('');
  const [formCategory, setFormCategory] = useState<FinancialCategory>('tithes');
  const [formDescription, setFormDescription] = useState('');
  const [formDate, setFormDate] = useState(new Date().toISOString().split('T')[0]);
  const [formPaymentMethod, setFormPaymentMethod] = useState<PaymentMethod>('cash');
  const [formReceiptNumber, setFormReceiptNumber] = useState('');
  const [formDonorPersonId, setFormDonorPersonId] = useState<string | undefined>(undefined);
  const [formNotes, setFormNotes] = useState('');
  const [formVerified, setFormVerified] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Check authorization (Admin or Finance role)
  const isAuthorized = currentUser?.role === 'admin' || currentUser?.role === 'finance';

  if (!isAuthorized) {
    return (
      <div className="bg-white rounded-2xl p-8 border border-slate-200 text-center max-w-lg mx-auto mt-12" dir="rtl">
        <ShieldAlert className="w-12 h-12 text-amber-600 mx-auto mb-3" />
        <h2 className="text-xl font-bold text-slate-900 mb-2">قسم الحسابات والماليات محمي</h2>
        <p className="text-sm text-slate-600 leading-relaxed">
          البيانات المالية للكنيسة والتبرعات سرية ومقيدة بصلاحيات خاصة للمشرف العام والمسؤول المالي بالكنيسة فقط.
        </p>
      </div>
    );
  }

  // Calculate Aggregates
  const totalIncome = financialRecords
    .filter((r) => r.type === 'income' || r.type === 'donation')
    .reduce((sum, r) => sum + (Number(r.amount) || 0), 0);

  const totalExpense = financialRecords
    .filter((r) => r.type === 'expense')
    .reduce((sum, r) => sum + (Number(r.amount) || 0), 0);

  const netBalance = totalIncome - totalExpense;

  const openCreateModal = () => {
    setEditingRecord(null);
    setFormType('income');
    setFormAmount('');
    setFormCategory('tithes');
    setFormDescription('');
    setFormDate(new Date().toISOString().split('T')[0]);
    setFormPaymentMethod('cash');
    setFormReceiptNumber(`REC-${Date.now().toString().slice(-6)}`);
    setFormDonorPersonId(undefined);
    setFormNotes('');
    setFormVerified(true);
    setFormError(null);
    setIsModalOpen(true);
  };

  const openEditModal = (rec: FinancialRecord) => {
    setEditingRecord(rec);
    setFormType(rec.type);
    setFormAmount(rec.amount);
    setFormCategory(rec.category);
    setFormDescription(rec.description);
    setFormDate(rec.date);
    setFormPaymentMethod(rec.paymentMethod);
    setFormReceiptNumber(rec.receiptNumber || '');
    setFormDonorPersonId(rec.donorPersonId);
    setFormNotes(rec.notes || '');
    setFormVerified(rec.verified);
    setFormError(null);
    setIsModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formAmount || Number(formAmount) <= 0) {
      setFormError('يرجى إدخال مبلغ مالي صحيح أكبر من الصفر');
      return;
    }
    if (!formDescription.trim()) {
      setFormError('يرجى إدخال بيان القيد المالي');
      return;
    }

    setIsSubmitting(true);
    try {
      await saveFinancialRecord({
        id: editingRecord ? editingRecord.id : undefined,
        type: formType,
        amount: Number(formAmount),
        category: formCategory,
        description: formDescription.trim(),
        date: formDate,
        paymentMethod: formPaymentMethod,
        receiptNumber: formReceiptNumber.trim() || undefined,
        donorPersonId: formDonorPersonId,
        notes: formNotes.trim() || undefined,
        verified: formVerified,
      });
      setIsModalOpen(false);
    } catch (err: any) {
      setFormError(err.message || 'حدث خطأ أثناء حفظ القيد المالي');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleOpenDelete = (rec: FinancialRecord) => {
    if (currentUser?.role !== 'admin') return;
    setFeedback(null);
    const safety = checkSimpleEntityDeleteSafety({
      entityTypeLabel: 'القيد المالي',
      targetName: `«${rec.description}» — ${Number(rec.amount).toLocaleString('ar-EG')} ج.م (${rec.date})`,
      warnings: [
        'سيؤثر حذف هذا القيد على إجمالي الإيرادات/المصروفات وصافي الرصيد النقدي.',
      ],
    });
    setDeleteTarget({ record: rec, safety });
  };

  const filteredRecords = financialRecords.filter((rec) => {
    const matchesType =
      selectedType === 'all' ||
      (selectedType === 'income' && (rec.type === 'income' || rec.type === 'donation')) ||
      rec.type === selectedType;
    const matchesCategory = selectedCategory === 'all' || rec.category === selectedCategory;
    const matchesSearch =
      !searchQuery.trim() ||
      rec.description.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (rec.receiptNumber && rec.receiptNumber.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (rec.recordedByName && rec.recordedByName.toLowerCase().includes(searchQuery.toLowerCase()));
    return matchesType && matchesCategory && matchesSearch;
  });

  return (
    <div className="space-y-6" dir="rtl">
      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`p-3.5 rounded-2xl border text-xs font-bold flex items-center justify-between shadow-sm ${
            feedback.type === 'error'
              ? 'bg-rose-50 border-rose-200 text-rose-900'
              : 'bg-emerald-50 border-emerald-200 text-emerald-800'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'error' ? (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            ) : (
              <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button type="button" onClick={() => setFeedback(null)} className="text-xs underline">
            إغلاق
          </button>
        </div>
      )}

      {/* Header Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-slate-800 to-emerald-950 border border-slate-800 rounded-2xl p-6 text-white shadow-lg">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center space-x-2 space-x-reverse text-amber-400 text-xs font-semibold mb-1">
              <span>كنيسة السيدة العذراء ورئيس الملائكة ميخائيل بكفر أسعد</span>
              <span>•</span>
              <span>الإدارة المالية والتبرعات</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold">دفتر الحسابات والتبرعات الكنسية</h1>
            <p className="text-slate-300 text-xs sm:text-sm mt-1 max-w-2xl leading-relaxed">
              سجل تدقيق الإيرادات، العشور، النذور، مصروفات الصيانة، احتياجات المذبح، وخدمة إخوة الرب بأمانة ودقة محاسبية.
            </p>
          </div>

          <div className="flex items-center gap-2 self-start md:self-auto shrink-0">
            <button
              onClick={() => window.print()}
              className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold flex items-center gap-1.5 border border-slate-700 transition"
            >
              <Printer className="w-4 h-4" />
              <span>طباعة كشف الحساب</span>
            </button>
            <button
              onClick={openCreateModal}
              className="inline-flex items-center justify-center space-x-2 space-x-reverse px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm shadow transition"
            >
              <Plus className="w-4 h-4" />
              <span>إضافة قيد مالي</span>
            </button>
          </div>
        </div>

        {/* Aggregated Totals Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-6 pt-5 border-t border-slate-700/60">
          <div className="bg-slate-800/60 rounded-xl p-4 border border-slate-700 flex items-center justify-between">
            <div>
              <span className="text-xs text-slate-400 block font-medium">إجمالي الإيرادات والتبرعات</span>
              <span className="text-2xl font-black text-emerald-400 mt-1 block">
                {totalIncome.toLocaleString('ar-EG')} ج.م
              </span>
            </div>
            <div className="p-3 rounded-xl bg-emerald-500/10 text-emerald-400">
              <TrendingUp className="w-6 h-6" />
            </div>
          </div>

          <div className="bg-slate-800/60 rounded-xl p-4 border border-slate-700 flex items-center justify-between">
            <div>
              <span className="text-xs text-slate-400 block font-medium">إجمالي المصروفات والتشغيل</span>
              <span className="text-2xl font-black text-rose-400 mt-1 block">
                {totalExpense.toLocaleString('ar-EG')} ج.م
              </span>
            </div>
            <div className="p-3 rounded-xl bg-rose-500/10 text-rose-400">
              <TrendingDown className="w-6 h-6" />
            </div>
          </div>

          <div className="bg-slate-800/60 rounded-xl p-4 border border-slate-700 flex items-center justify-between">
            <div>
              <span className="text-xs text-slate-400 block font-medium">صافي الرصيد النقدي</span>
              <span className={`text-2xl font-black mt-1 block ${netBalance >= 0 ? 'text-amber-300' : 'text-rose-400'}`}>
                {netBalance.toLocaleString('ar-EG')} ج.م
              </span>
            </div>
            <div className="p-3 rounded-xl bg-amber-500/10 text-amber-400">
              <DollarSign className="w-6 h-6" />
            </div>
          </div>
        </div>
      </div>

      {/* Filters and Search */}
      <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-sm flex flex-col md:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 absolute right-3.5 top-3 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="البحث في البيان، رقم الإيصال، أو اسم الموثق..."
            className="w-full pl-4 pr-10 py-2 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500"
          />
        </div>

        <div className="flex items-center gap-2">
          <select
            value={selectedType}
            onChange={(e) => setSelectedType(e.target.value as any)}
            className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold focus:ring-2 focus:ring-amber-500/20"
          >
            <option value="all">كل المعاملات</option>
            <option value="income">إيرادات وتبرعات</option>
            <option value="expense">مصروفات وتشغيل</option>
          </select>

          <select
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value as any)}
            className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold focus:ring-2 focus:ring-amber-500/20"
          >
            <option value="all">كل الأبواب المالية</option>
            {(Object.keys(CATEGORY_MAP) as FinancialCategory[]).map((cat) => (
              <option key={cat} value={cat}>
                {CATEGORY_MAP[cat].label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Transactions Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-right border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 text-xs font-bold">
                <th className="py-3 px-4">التاريخ</th>
                <th className="py-3 px-4">رقم الإيصال</th>
                <th className="py-3 px-4">النوع والباب</th>
                <th className="py-3 px-4">بيان المعاملة</th>
                <th className="py-3 px-4">طريقة الدفع</th>
                <th className="py-3 px-4 text-left">المبلغ (ج.م)</th>
                <th className="py-3 px-4 text-center">التدقيق</th>
                <th className="py-3 px-4 text-center">إجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs text-slate-700">
              {filteredRecords.map((rec) => {
                const isIncome = rec.type === 'income' || rec.type === 'donation';
                const catInfo = CATEGORY_MAP[rec.category] || CATEGORY_MAP.other;

                return (
                  <tr key={rec.id} className="hover:bg-slate-50/70 transition">
                    <td className="py-3 px-4 font-mono font-medium text-slate-600">
                      {rec.date}
                    </td>
                    <td className="py-3 px-4 font-mono font-bold text-slate-900">
                      {rec.receiptNumber || '—'}
                    </td>
                    <td className="py-3 px-4">
                      <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold border ${catInfo.color}`}>
                        {catInfo.label}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900">{rec.description}</div>
                      {rec.notes && <div className="text-[11px] text-slate-400 mt-0.5">{rec.notes}</div>}
                    </td>
                    <td className="py-3 px-4 text-slate-600 font-medium">
                      {rec.paymentMethod === 'cash' ? 'نقدي (خزينة)' : rec.paymentMethod === 'bank_transfer' ? 'تحويل بنكي' : 'شيك'}
                    </td>
                    <td className={`py-3 px-4 text-left font-mono font-black text-sm ${isIncome ? 'text-emerald-600' : 'text-rose-600'}`}>
                      {isIncome ? '+' : '-'}{Number(rec.amount).toLocaleString('ar-EG')}
                    </td>
                    <td className="py-3 px-4 text-center">
                      {rec.verified ? (
                        <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full font-bold border border-emerald-200">
                          <CheckCircle className="w-3 h-3" />
                          <span>موثق</span>
                        </span>
                      ) : (
                        <span className="text-[11px] text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full font-bold border border-amber-200">
                          معلق
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-center">
                      <div className="flex items-center justify-center space-x-1 space-x-reverse">
                        <button
                          onClick={() => openEditModal(rec)}
                          className="p-1 rounded text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                          title="تعديل القيد"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        {currentUser?.role === 'admin' && (
                          <button
                            type="button"
                            disabled={!isOnline}
                            onClick={() => handleOpenDelete(rec)}
                            className="p-1 rounded text-rose-500 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-40 disabled:cursor-not-allowed"
                            title={!isOnline ? 'حذف القيد المالي يتطلب اتصالاً بالإنترنت' : 'حذف القيد'}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {filteredRecords.length === 0 && (
          <div className="p-10 text-center text-slate-400">
            <FileText className="w-10 h-10 mx-auto mb-2 opacity-50" />
            <p className="font-semibold text-slate-600 text-sm">لا توجد قيود مالية مسجلة</p>
            <p className="text-xs text-slate-400 mt-1">اضغط على زر "إضافة قيد مالي" لتوثيق تبرع أو مصروف جديد.</p>
          </div>
        )}
      </div>

      {/* Modal: Add / Edit Financial Record */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 max-h-[90vh] overflow-y-auto animate-in zoom-in-95 duration-150">
            <h2 className="text-lg font-bold text-slate-900 mb-1">
              {editingRecord ? 'تعديل القيد المالي' : 'إضافة قيد مالي جديد'}
            </h2>
            <p className="text-xs text-slate-500 mb-5">
              سجل التبرع أو المصروف بدقة لأغراض التدقيق المحاسبي الكنسي.
            </p>

            {formError && (
              <div className="mb-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
                {formError}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">نوع المعاملة</label>
                  <select
                    value={formType}
                    onChange={(e) => setFormType(e.target.value as TransactionType)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-emerald-500/20"
                  >
                    <option value="income">إيراد كنسي</option>
                    <option value="donation">تبرع / نذر</option>
                    <option value="expense">مصروف / تشغيل</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">المبلغ (ج.م) *</label>
                  <input
                    type="number"
                    step="0.01"
                    min="1"
                    required
                    value={formAmount}
                    onChange={(e) => setFormAmount(e.target.value === '' ? '' : Number(e.target.value))}
                    placeholder="مثال: 500"
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm font-mono font-bold focus:ring-2 focus:ring-emerald-500/20"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">الباب المالي</label>
                  <select
                    value={formCategory}
                    onChange={(e) => setFormCategory(e.target.value as FinancialCategory)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-emerald-500/20"
                  >
                    {(Object.keys(CATEGORY_MAP) as FinancialCategory[]).map((cat) => (
                      <option key={cat} value={cat}>
                        {CATEGORY_MAP[cat].label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">التاريخ</label>
                  <input
                    type="date"
                    required
                    value={formDate}
                    onChange={(e) => setFormDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-emerald-500/20"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">البيان / تفاصيل القيد *</label>
                <input
                  type="text"
                  required
                  value={formDescription}
                  onChange={(e) => setFormDescription(e.target.value)}
                  placeholder="مثال: تبرع لصالح شراء مستلزمات المذبح والقداسات"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-emerald-500/20"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">طريقة الدفع</label>
                  <select
                    value={formPaymentMethod}
                    onChange={(e) => setFormPaymentMethod(e.target.value as PaymentMethod)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-emerald-500/20"
                  >
                    <option value="cash">نقداً (خزينة الكنيسة)</option>
                    <option value="bank_transfer">تحويل بنكي / فودافون كاش</option>
                    <option value="check">شيك بنكي</option>
                    <option value="other">أخرى</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">رقم الإيصال / السند</label>
                  <input
                    type="text"
                    value={formReceiptNumber}
                    onChange={(e) => setFormReceiptNumber(e.target.value)}
                    placeholder="REC-..."
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm font-mono focus:ring-2 focus:ring-emerald-500/20"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">ملاحظات محاسبية إضافية</label>
                <textarea
                  rows={2}
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  placeholder="اسم المتبرع (إن رغب)، رقم الفاتورة، أو المورد..."
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-emerald-500/20"
                />
              </div>

              <div className="flex items-center space-x-2 space-x-reverse pt-1">
                <input
                  type="checkbox"
                  id="formVerified"
                  checked={formVerified}
                  onChange={(e) => setFormVerified(e.target.checked)}
                  className="rounded text-emerald-600 focus:ring-emerald-500"
                />
                <label htmlFor="formVerified" className="text-xs font-semibold text-slate-700 cursor-pointer">
                  قيد موثق ومطابق للصندوق
                </label>
              </div>

              <div className="flex items-center justify-end space-x-2 space-x-reverse pt-4 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-slate-600 hover:bg-slate-100 text-xs font-semibold"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow disabled:opacity-50"
                >
                  {isSubmitting ? 'جاري الحفظ...' : editingRecord ? 'تحديث القيد' : 'حفظ القيد'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Confirm Delete Financial Record Modal */}
      <ConfirmDeleteModal
        isOpen={Boolean(deleteTarget)}
        safety={deleteTarget?.safety || null}
        isOnline={isOnline}
        onClose={() => setDeleteTarget(null)}
        onConfirmDelete={async () => {
          if (!deleteTarget) return;
          await deleteFinancialRecord(deleteTarget.record.id);
          setFeedback({
            type: 'success',
            text: `تم حذف القيد المالي «${deleteTarget.record.description}» من السجل المالي بنجاح.`,
          });
        }}
      />
    </div>
  );
};
