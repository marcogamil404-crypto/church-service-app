import React, { useState } from 'react';
import { useChurch } from '../context/ChurchContext.tsx';
import { ChurchAsset, AssetCategory, AssetCondition } from '../types/church.ts';
import {
  Package,
  Wrench,
  AlertTriangle,
  Plus,
  Search,
  Filter,
  CheckCircle,
  XCircle,
  MapPin,
  Calendar,
  DollarSign,
  Tag,
  Edit2,
  Trash2,
  Tv,
  Music,
  Armchair,
  BookOpen,
  Sparkles,
  AlertCircle,
} from 'lucide-react';
import { ConfirmDeleteModal } from '../components/ConfirmDeleteModal.tsx';
import { checkSimpleEntityDeleteSafety, DeleteCheckResult } from '../utils/deleteSafetyLogic.ts';

const CATEGORY_MAP: Record<AssetCategory, { label: string; icon: React.ElementType; color: string }> = {
  audio_visual: { label: 'صوتيات وشاشات وعرض', icon: Music, color: 'text-sky-600 bg-sky-50 border-sky-200' },
  electronics: { label: 'أجهزة إلكترونية وكمبيوتر', icon: Tv, color: 'text-indigo-600 bg-indigo-50 border-indigo-200' },
  altar_supplies: { label: 'أواني ومستلزمات الهيكل', icon: Sparkles, color: 'text-amber-600 bg-amber-50 border-amber-200' },
  furniture: { label: 'أثاث وكراسي ومنابر', icon: Armchair, color: 'text-emerald-600 bg-emerald-50 border-emerald-200' },
  books_curriculum: { label: 'كتب ومناهج ومكتبة', icon: BookOpen, color: 'text-blue-600 bg-blue-50 border-blue-200' },
  maintenance_tools: { label: 'أدوات صيانة ومرافق', icon: Wrench, color: 'text-slate-600 bg-slate-50 border-slate-200' },
  consumables: { label: 'مستهلكات ومواد تشغيل', icon: Package, color: 'text-purple-600 bg-purple-50 border-purple-200' },
  other: { label: 'أصول أخرى', icon: Tag, color: 'text-slate-600 bg-slate-50 border-slate-200' },
};

const CONDITION_MAP: Record<AssetCondition, { label: string; color: string }> = {
  excellent: { label: 'ممتازة', color: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  good: { label: 'جيدة', color: 'bg-blue-50 text-blue-700 border-blue-200' },
  fair: { label: 'مقبولة', color: 'bg-slate-100 text-slate-700 border-slate-200' },
  needs_maintenance: { label: 'تحتاج صيانة عاجلة', color: 'bg-amber-100 text-amber-800 border-amber-300' },
  damaged: { label: 'تالفة / معطلة', color: 'bg-rose-100 text-rose-700 border-rose-300' },
  disposed: { label: 'تم الاستبعاد / التكهين', color: 'bg-slate-200 text-slate-500 border-slate-300' },
};

export const AssetsInventoryManager: React.FC = () => {
  const { assets, saveAsset, deleteAsset, currentUser, isOnline } = useChurch();

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<AssetCategory | 'all'>('all');
  const [selectedCondition, setSelectedCondition] = useState<AssetCondition | 'all'>('all');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingAsset, setEditingAsset] = useState<ChurchAsset | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{
    asset: ChurchAsset;
    safety: DeleteCheckResult;
  } | null>(null);

  // Form State
  const [formName, setFormName] = useState('');
  const [formInventoryNumber, setFormInventoryNumber] = useState('');
  const [formCategory, setFormCategory] = useState<AssetCategory>('audio_visual');
  const [formQuantity, setFormQuantity] = useState<number>(1);
  const [formLocation, setFormLocation] = useState('الكنيسة الرئيسية');
  const [formCondition, setFormCondition] = useState<AssetCondition>('good');
  const [formResponsible, setFormResponsible] = useState('');
  const [formCost, setFormCost] = useState<number | ''>('');
  const [formNotes, setFormNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const isAdmin = currentUser?.role === 'admin';

  const totalItemsCount = assets.reduce((sum, a) => sum + (Number(a.quantity) || 1), 0);
  const needsMaintenanceCount = assets.filter(
    (a) => a.condition === 'needs_maintenance' || a.condition === 'damaged'
  ).length;
  const totalCost = assets.reduce((sum, a) => sum + (Number(a.purchaseCost) || 0), 0);

  const openCreateModal = () => {
    setEditingAsset(null);
    setFormName('');
    setFormInventoryNumber(`AST-${Date.now().toString().slice(-4)}`);
    setFormCategory('audio_visual');
    setFormQuantity(1);
    setFormLocation('الكنيسة الرئيسية');
    setFormCondition('good');
    setFormResponsible('');
    setFormCost('');
    setFormNotes('');
    setFormError(null);
    setIsModalOpen(true);
  };

  const openEditModal = (ast: ChurchAsset) => {
    setEditingAsset(ast);
    setFormName(ast.name);
    setFormInventoryNumber(ast.inventoryNumber);
    setFormCategory(ast.category);
    setFormQuantity(ast.quantity);
    setFormLocation(ast.location);
    setFormCondition(ast.condition);
    setFormResponsible(ast.responsiblePersonName || '');
    setFormCost(ast.purchaseCost || '');
    setFormNotes(ast.notes || '');
    setFormError(null);
    setIsModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formName.trim()) {
      setFormError('يرجى إدخال اسم الأصل أو العهدة');
      return;
    }

    setIsSubmitting(true);
    try {
      await saveAsset({
        id: editingAsset ? editingAsset.id : undefined,
        name: formName.trim(),
        inventoryNumber: formInventoryNumber.trim() || `AST-${Date.now().toString().slice(-4)}`,
        category: formCategory,
        quantity: Number(formQuantity) || 1,
        location: formLocation.trim(),
        condition: formCondition,
        responsiblePersonName: formResponsible.trim() || undefined,
        purchaseCost: formCost ? Number(formCost) : undefined,
        notes: formNotes.trim() || undefined,
      });
      setIsModalOpen(false);
    } catch (err: any) {
      setFormError(err.message || 'حدث خطأ أثناء حفظ العهدة');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleOpenDelete = (ast: ChurchAsset) => {
    if (!isAdmin) return;
    setFeedback(null);
    const safety = checkSimpleEntityDeleteSafety({
      entityTypeLabel: 'بند العهدة والأصل',
      targetName: `${ast.name} (${ast.inventoryNumber})`,
      warnings: [`الكمية المسجلة: ${ast.quantity} قطعة في «${ast.location}».`],
    });
    setDeleteTarget({ asset: ast, safety });
  };

  const filteredAssets = assets.filter((ast) => {
    const matchesCat = selectedCategory === 'all' || ast.category === selectedCategory;
    const matchesCond = selectedCondition === 'all' || ast.condition === selectedCondition;
    const matchesSearch =
      !searchQuery.trim() ||
      ast.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      ast.inventoryNumber.toLowerCase().includes(searchQuery.toLowerCase()) ||
      ast.location.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (ast.responsiblePersonName && ast.responsiblePersonName.toLowerCase().includes(searchQuery.toLowerCase()));
    return matchesCat && matchesCond && matchesSearch;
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

      {/* Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-slate-800 to-blue-950 border border-slate-800 rounded-2xl p-6 text-white shadow-lg">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center space-x-2 space-x-reverse text-amber-400 text-xs font-semibold mb-1">
              <span>كنيسة السيدة العذراء ورئيس الملائكة ميخائيل بكفر أسعد</span>
              <span>•</span>
              <span>إدارة العهدة والمخازن</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold">سجل العهدة والأصول وممتلكات الكنيسة</h1>
            <p className="text-slate-300 text-xs sm:text-sm mt-1 max-w-2xl leading-relaxed">
              حصر ممتلكات الكنيسة، أجهزة الصوت والعرض، أواني الهيكل المقدس، الأثاث، ومتابعة الصيانة الدورية لمنع التلف والفاقد.
            </p>
          </div>

          <button
            onClick={openCreateModal}
            className="inline-flex items-center justify-center space-x-2 space-x-reverse px-5 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-sm shadow transition shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>إضافة بند عهدة جديد</span>
          </button>
        </div>

        {/* Stats Row */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-6 pt-5 border-t border-slate-700/60">
          <div className="bg-slate-800/60 rounded-xl p-3 border border-slate-700">
            <span className="text-[11px] text-slate-400 block font-medium">إجمالي البنود المسجلة</span>
            <span className="text-xl font-bold text-amber-300">{assets.length} بند</span>
          </div>
          <div className="bg-slate-800/60 rounded-xl p-3 border border-slate-700">
            <span className="text-[11px] text-slate-400 block font-medium">إجمالي القطع في العهدة</span>
            <span className="text-xl font-bold text-sky-400">{totalItemsCount} قطعة</span>
          </div>
          <div className="bg-slate-800/60 rounded-xl p-3 border border-slate-700">
            <span className="text-[11px] text-slate-400 block font-medium">أجهزة تحتاج صيانة</span>
            <span className="text-xl font-bold text-rose-400">{needsMaintenanceCount} جهاز</span>
          </div>
          <div className="bg-slate-800/60 rounded-xl p-3 border border-slate-700">
            <span className="text-[11px] text-slate-400 block font-medium">القيمة الدفترية التقديرية</span>
            <span className="text-xl font-bold text-emerald-400">
              {totalCost.toLocaleString('ar-EG')} ج.م
            </span>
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
            placeholder="البحث باسم الجهاز، رقم الباركود/السجل، المكان، أو المستلم..."
            className="w-full pl-4 pr-10 py-2 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500"
          />
        </div>

        <div className="flex items-center gap-2">
          <select
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value as any)}
            className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold focus:ring-2 focus:ring-amber-500/20"
          >
            <option value="all">كل التصنيفات</option>
            {(Object.keys(CATEGORY_MAP) as AssetCategory[]).map((c) => (
              <option key={c} value={c}>
                {CATEGORY_MAP[c].label}
              </option>
            ))}
          </select>

          <select
            value={selectedCondition}
            onChange={(e) => setSelectedCondition(e.target.value as any)}
            className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold focus:ring-2 focus:ring-amber-500/20"
          >
            <option value="all">كل الحالات الفنية</option>
            {(Object.keys(CONDITION_MAP) as AssetCondition[]).map((cond) => (
              <option key={cond} value={cond}>
                {CONDITION_MAP[cond].label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Assets Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {filteredAssets.map((ast) => {
          const catInfo = CATEGORY_MAP[ast.category] || CATEGORY_MAP.other;
          const CatIcon = catInfo.icon;
          const condInfo = CONDITION_MAP[ast.condition] || CONDITION_MAP.good;

          return (
            <div
              key={ast.id}
              className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 hover:border-slate-300 transition flex flex-col justify-between"
            >
              <div>
                <div className="flex items-start justify-between gap-3 mb-2">
                  <div className="flex items-center space-x-2.5 space-x-reverse">
                    <div className={`p-2 rounded-xl border ${catInfo.color}`}>
                      <CatIcon className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="font-bold text-slate-900 text-sm leading-snug">{ast.name}</h3>
                      <span className="text-[10px] font-mono text-slate-400">
                        {ast.inventoryNumber}
                      </span>
                    </div>
                  </div>

                  <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold border ${condInfo.color}`}>
                    {condInfo.label}
                  </span>
                </div>

                <div className="space-y-1.5 text-xs text-slate-600 my-3 bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400">الكمية المسجلة:</span>
                    <span className="font-bold text-slate-800">{ast.quantity} قطعة</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400">المكان / القاعة:</span>
                    <span className="font-medium text-slate-800">{ast.location}</span>
                  </div>
                  {ast.responsiblePersonName && (
                    <div className="flex items-center justify-between">
                      <span className="text-slate-400">المسؤول عن العهدة:</span>
                      <span className="font-medium text-slate-800">{ast.responsiblePersonName}</span>
                    </div>
                  )}
                  {ast.purchaseCost && (
                    <div className="flex items-center justify-between">
                      <span className="text-slate-400">سعر الشراء:</span>
                      <span className="font-mono text-emerald-700 font-semibold">{ast.purchaseCost.toLocaleString('ar-EG')} ج.م</span>
                    </div>
                  )}
                </div>

                {ast.notes && (
                  <p className="text-[11px] text-slate-500 line-clamp-2 leading-relaxed">
                    {ast.notes}
                  </p>
                )}
              </div>

              {/* Actions Footer */}
              <div className="pt-3 border-t border-slate-100 flex items-center justify-between mt-3">
                <span className="text-[10px] text-slate-400">
                  {catInfo.label}
                </span>

                <div className="flex items-center space-x-1 space-x-reverse">
                  <button
                    onClick={() => openEditModal(ast)}
                    className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 transition"
                    title="تعديل العهدة"
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                  </button>
                  {isAdmin && (
                    <button
                      type="button"
                      disabled={!isOnline}
                      onClick={() => handleOpenDelete(ast)}
                      className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 disabled:opacity-40 disabled:cursor-not-allowed transition"
                      title={!isOnline ? 'حذف العهدة يتطلب اتصالاً بالإنترنت' : 'حذف البند'}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}

        {filteredAssets.length === 0 && (
          <div className="col-span-full bg-white rounded-2xl p-12 text-center border border-slate-200">
            <Package className="w-12 h-12 text-slate-300 mx-auto mb-3" />
            <h3 className="font-bold text-slate-700 text-base">لا توجد أصول مطابقة للبحث</h3>
            <p className="text-xs text-slate-500 mt-1">جرّب تغيير فلاتر التصنيف أو إضافة بند عهدة جديد.</p>
          </div>
        )}
      </div>

      {/* Modal: Add / Edit Asset */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 max-h-[90vh] overflow-y-auto animate-in zoom-in-95 duration-150">
            <h2 className="text-lg font-bold text-slate-900 mb-1">
              {editingAsset ? 'تعديل بيانات العهدة' : 'إضافة بند عهدة جديد'}
            </h2>
            <p className="text-xs text-slate-500 mb-5">
              سجل تفاصيل الجهاز أو الأصل بدقة لحفظ ممتلكات الكنيسة.
            </p>

            {formError && (
              <div className="mb-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
                {formError}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">اسم الأصل أو العهدة *</label>
                <input
                  type="text"
                  required
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="مثال: جهاز عرض بروجكتور قاعة الأنشطة"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">تصنيف الأصل</label>
                  <select
                    value={formCategory}
                    onChange={(e) => setFormCategory(e.target.value as AssetCategory)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-amber-500/20"
                  >
                    {(Object.keys(CATEGORY_MAP) as AssetCategory[]).map((cat) => (
                      <option key={cat} value={cat}>
                        {CATEGORY_MAP[cat].label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">رقم السجل / الباركود</label>
                  <input
                    type="text"
                    value={formInventoryNumber}
                    onChange={(e) => setFormInventoryNumber(e.target.value)}
                    placeholder="AST-..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-mono focus:ring-2 focus:ring-amber-500/20"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">الكمية المسجلة</label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={formQuantity}
                    onChange={(e) => setFormQuantity(Number(e.target.value) || 1)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-amber-500/20"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">الحالة الفنية</label>
                  <select
                    value={formCondition}
                    onChange={(e) => setFormCondition(e.target.value as AssetCondition)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-amber-500/20"
                  >
                    {(Object.keys(CONDITION_MAP) as AssetCondition[]).map((cond) => (
                      <option key={cond} value={cond}>
                        {CONDITION_MAP[cond].label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">مكان التواجد بالكنيسة</label>
                  <input
                    type="text"
                    required
                    value={formLocation}
                    onChange={(e) => setFormLocation(e.target.value)}
                    placeholder="مثال: غرفة التحكم الصوتي"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-amber-500/20"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">الخادم / المسؤول المستلم</label>
                  <input
                    type="text"
                    value={formResponsible}
                    onChange={(e) => setFormResponsible(e.target.value)}
                    placeholder="اسم الخادم المسؤول..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-amber-500/20"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">تكلفة الشراء التقديرية (ج.م)</label>
                <input
                  type="number"
                  min="0"
                  value={formCost}
                  onChange={(e) => setFormCost(e.target.value === '' ? '' : Number(e.target.value))}
                  placeholder="0"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm font-mono focus:ring-2 focus:ring-amber-500/20"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">ملاحظات ومواعيد الصيانة</label>
                <textarea
                  rows={2}
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  placeholder="الرقم التسلسلي للجهاز، المورد، الضمان، أو تعليمات التشغيل..."
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-amber-500/20"
                />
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
                  className="px-5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shadow disabled:opacity-50"
                >
                  {isSubmitting ? 'جاري الحفظ...' : editingAsset ? 'تحديث العهدة' : 'حفظ البند'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Confirm Delete Asset Modal */}
      <ConfirmDeleteModal
        isOpen={Boolean(deleteTarget)}
        safety={deleteTarget?.safety || null}
        isOnline={isOnline}
        onClose={() => setDeleteTarget(null)}
        onConfirmDelete={async () => {
          if (!deleteTarget) return;
          await deleteAsset(deleteTarget.asset.id);
          setFeedback({
            type: 'success',
            text: `تم حذف بند العهدة «${deleteTarget.asset.name}» من قاعدة البيانات بنجاح.`,
          });
        }}
      />
    </div>
  );
};
