import React, { useState } from 'react';
import { useChurch } from '../context/ChurchContext.tsx';
import { Ministry, MinistryCategory, Person } from '../types/church.ts';
import {
  Users,
  Plus,
  Search,
  Calendar,
  Clock,
  MapPin,
  CheckCircle,
  XCircle,
  Edit2,
  Trash2,
  UserPlus,
  BookOpen,
  Award,
  Music,
  Heart,
  Flame,
  Shield,
  Layers,
  Sparkles,
  AlertCircle,
} from 'lucide-react';
import { PersonSelectorModal } from '../components/PersonSelectorModal.tsx';
import { ConfirmDeleteModal } from '../components/ConfirmDeleteModal.tsx';
import { checkMinistryDeleteSafety, DeleteCheckResult } from '../utils/deleteSafetyLogic.ts';

const CATEGORY_MAP: Record<
  MinistryCategory,
  { label: string; icon: React.ElementType; color: string }
> = {
  sunday_school: { label: 'مدارس الأحد والنشء', icon: BookOpen, color: 'text-amber-400 bg-amber-500/10 border-amber-500/30' },
  youth: { label: 'اجتماع الشباب', icon: Flame, color: 'text-sky-400 bg-sky-500/10 border-sky-500/30' },
  scouts: { label: 'الكشافة والمرشدات', icon: Shield, color: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/30' },
  choir: { label: 'الألحان والشماسمة', icon: Music, color: 'text-purple-400 bg-purple-500/10 border-purple-500/30' },
  tasbeha: { label: 'التسبحة والطقس', icon: Sparkles, color: 'text-amber-300 bg-amber-400/10 border-amber-400/30' },
  bible_study: { label: 'درس الكتاب', icon: BookOpen, color: 'text-blue-400 bg-blue-500/10 border-blue-500/30' },
  family: { label: 'اجتماع الأسرة', icon: Heart, color: 'text-rose-400 bg-rose-500/10 border-rose-500/30' },
  servant_prep: { label: 'إعداد الخدام', icon: Award, color: 'text-teal-400 bg-teal-500/10 border-teal-500/30' },
  care: { label: 'الرعاية والافتقاد', icon: Heart, color: 'text-red-400 bg-red-500/10 border-red-500/30' },
  other: { label: 'خدمات وأنشطة أخرى', icon: Layers, color: 'text-slate-400 bg-slate-500/10 border-slate-500/30' },
};

export const MinistriesManager: React.FC = () => {
  const {
    ministries,
    events,
    documents,
    saveMinistry,
    deleteMinistry,
    users,
    people,
    currentUser,
    isOnline,
    deviceMode,
  } = useChurch();
  const isSharedOffline = !isOnline && deviceMode === 'shared';

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<MinistryCategory | 'all'>('all');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingMinistry, setEditingMinistry] = useState<Ministry | null>(null);
  const [targetMinistryForMember, setTargetMinistryForMember] = useState<Ministry | null>(null);
  const [isPersonSelectorOpen, setIsPersonSelectorOpen] = useState(false);
  const [activeTabSubView, setActiveTabSubView] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{
    ministry: Ministry;
    safety: DeleteCheckResult;
  } | null>(null);

  // Form State
  const [formName, setFormName] = useState('');
  const [formCategory, setFormCategory] = useState<MinistryCategory>('sunday_school');
  const [formDescription, setFormDescription] = useState('');
  const [formDay, setFormDay] = useState('الجمعة');
  const [formTime, setFormTime] = useState('');
  const [formLocation, setFormLocation] = useState('');
  const [formServants, setFormServants] = useState<string[]>([]);
  const [formIsActive, setFormIsActive] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const isAdmin = currentUser?.role === 'admin';

  const openCreateModal = () => {
    setEditingMinistry(null);
    setFormName('');
    setFormCategory('sunday_school');
    setFormDescription('');
    setFormDay('الجمعة');
    setFormTime('10:00 ص');
    setFormLocation('مبنى الخدمات');
    setFormServants([]);
    setFormIsActive(true);
    setFormError(null);
    setIsModalOpen(true);
  };

  const openEditModal = (min: Ministry) => {
    setEditingMinistry(min);
    setFormName(min.name);
    setFormCategory(min.category);
    setFormDescription(min.description || '');
    setFormDay(min.meetingDay || 'الجمعة');
    setFormTime(min.meetingTime || '');
    setFormLocation(min.location || '');
    setFormServants(min.responsibleServantIds || []);
    setFormIsActive(min.isActive);
    setFormError(null);
    setIsModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formName.trim()) {
      setFormError('يرجى إدخال اسم الخدمة أو النشاط');
      return;
    }

    setIsSubmitting(true);
    try {
      await saveMinistry({
        id: editingMinistry ? editingMinistry.id : undefined,
        name: formName.trim(),
        category: formCategory,
        description: formDescription.trim(),
        meetingDay: formDay,
        meetingTime: formTime.trim(),
        location: formLocation.trim(),
        responsibleServantIds: formServants,
        isActive: formIsActive,
      });
      setIsModalOpen(false);
    } catch (err: any) {
      setFormError(err.message || 'حدث خطأ أثناء حفظ الخدمة');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleOpenDelete = (min: Ministry) => {
    if (!isAdmin) return;
    setFeedback(null);
    const safety = checkMinistryDeleteSafety(min, { events, documents });
    setDeleteTarget({ ministry: min, safety });
  };

  const handleSelectPersonForMinistry = async (person: Person) => {
    if (!targetMinistryForMember) return;
    const currentMembers = targetMinistryForMember.memberPersonIds || [];
    if (currentMembers.includes(person.id)) {
      setFeedback({
        type: 'error',
        text: `الشخص «${person.fullName}» مسجل بالفعل في خدمة «${targetMinistryForMember.name}».`,
      });
      setIsPersonSelectorOpen(false);
      setTargetMinistryForMember(null);
      return;
    }
    try {
      const updatedMembers = [...currentMembers, person.id];
      await saveMinistry({
        ...targetMinistryForMember,
        memberPersonIds: updatedMembers,
      });
      setFeedback({
        type: 'success',
        text: `تم ربط «${person.fullName}» بخدمة «${targetMinistryForMember.name}» بنجاح.`,
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'تعذر إضافة الشخص إلى الخدمة.',
      });
    } finally {
      setTargetMinistryForMember(null);
      setIsPersonSelectorOpen(false);
    }
  };

  const handleRemoveMember = async (ministry: Ministry, personId: string) => {
    const updatedMembers = (ministry.memberPersonIds || []).filter((id) => id !== personId);
    await saveMinistry({
      ...ministry,
      memberPersonIds: updatedMembers,
    });
  };

  const filteredMinistries = ministries.filter((min) => {
    const matchesCategory = selectedCategory === 'all' || min.category === selectedCategory;
    const matchesSearch =
      !searchQuery.trim() ||
      min.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (min.description && min.description.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (min.location && min.location.toLowerCase().includes(searchQuery.toLowerCase()));
    return matchesCategory && matchesSearch;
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

      {/* Top Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 border border-slate-800 rounded-2xl p-6 text-white shadow-lg">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center space-x-2 space-x-reverse text-amber-400 text-xs font-semibold mb-1">
              <span>كنيسة السيدة العذراء ورئيس الملائكة ميخائيل بكفر أسعد</span>
              <span>•</span>
              <span>إ<span>إيبارشية الزقازيق ومنيا القمح</span></span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">قطاعات وأنشطة الكنيسة والخدمات</h1>
            <p className="text-slate-300 text-xs sm:text-sm mt-1 max-w-2xl leading-relaxed">
              إدارة خدمات الكنيسة (مدارس الأحد، الشباب، الكشافة، الألحان، التسبحة، درس الكتاب، اجتماع الأسرة، وإخوة الرب)، مع ربط المخدومين بالسجل المركزي للأشخاص.
            </p>
          </div>

          {isAdmin && (
            <button
              onClick={openCreateModal}
              className="inline-flex items-center justify-center space-x-2 space-x-reverse px-5 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-white font-bold text-sm shadow-md transition-all shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>إضافة قطاع / خدمة جديدة</span>
            </button>
          )}
        </div>

        {/* Stats Row */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-6 pt-5 border-t border-slate-800/80">
          <div className="bg-slate-800/50 rounded-xl p-3 border border-slate-700/50">
            <span className="text-[11px] text-slate-400 block font-medium">إجمالي الخدمات</span>
            <span className="text-xl font-bold text-amber-300">{ministries.length}</span>
          </div>
          <div className="bg-slate-800/50 rounded-xl p-3 border border-slate-700/50">
            <span className="text-[11px] text-slate-400 block font-medium">الخدمات النشطة</span>
            <span className="text-xl font-bold text-emerald-400">
              {ministries.filter((m) => m.isActive).length}
            </span>
          </div>
          <div className="bg-slate-800/50 rounded-xl p-3 border border-slate-700/50">
            <span className="text-[11px] text-slate-400 block font-medium">الخدام المشرفون</span>
            <span className="text-xl font-bold text-sky-400">
              {new Set(ministries.flatMap((m) => m.responsibleServantIds || [])).size}
            </span>
          </div>
          <div className="bg-slate-800/50 rounded-xl p-3 border border-slate-700/50">
            <span className="text-[11px] text-slate-400 block font-medium">المشاركون المربوطون</span>
            <span className="text-xl font-bold text-purple-400">
              {new Set(ministries.flatMap((m) => m.memberPersonIds || [])).size}
            </span>
          </div>
        </div>
      </div>

      {/* Filters and Search Bar */}
      <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-sm space-y-4">
        <div className="flex flex-col md:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 absolute right-3.5 top-3 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="البحث باسم الخدمة، الوصف، أو مكان الانعقاد..."
              className="w-full pl-4 pr-10 py-2 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500"
            />
          </div>

          <div className="flex items-center gap-2 overflow-x-auto pb-1 max-w-full">
            <button
              onClick={() => setSelectedCategory('all')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                selectedCategory === 'all'
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              الكل ({ministries.length})
            </button>
            {(Object.keys(CATEGORY_MAP) as MinistryCategory[]).map((cat) => {
              const count = ministries.filter((m) => m.category === cat).length;
              if (count === 0 && selectedCategory !== cat) return null;
              return (
                <button
                  key={cat}
                  onClick={() => setSelectedCategory(cat)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                    selectedCategory === cat
                      ? 'bg-amber-600 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {CATEGORY_MAP[cat].label} ({count})
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Ministries Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {filteredMinistries.map((min) => {
          const categoryInfo = CATEGORY_MAP[min.category] || CATEGORY_MAP.other;
          const CategoryIcon = categoryInfo.icon;
          const assignedServantNames = (min.responsibleServantIds || [])
            .map(
              (id) =>
                users.find((u) => u.id === id)?.name ||
                (id === currentUser?.id ? currentUser.name : 'خادم مسند')
            )
            .filter(Boolean) as string[];

          const isViewingMembers = activeTabSubView === min.id;
          const memberIds = min.memberPersonIds || [];
          const ministryPeople = memberIds
            .map((id) => people.find((p) => p.id === id))
            .filter(Boolean) as Person[];

          return (
            <div
              key={min.id}
              className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden flex flex-col hover:border-slate-300 transition-all"
            >
              <div className="p-5 flex-1 flex flex-col">
                <div className="flex items-start justify-between gap-3 mb-3">
                  <div className="flex items-center space-x-2.5 space-x-reverse">
                    <div className={`p-2.5 rounded-xl border ${categoryInfo.color}`}>
                      <CategoryIcon className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="font-bold text-slate-900 text-base leading-snug">{min.name}</h3>
                      <span className="text-[11px] font-medium text-slate-500">
                        {categoryInfo.label}
                      </span>
                    </div>
                  </div>

                  <span
                    className={`text-[10px] px-2 py-0.5 rounded-full font-bold border ${
                      min.isActive
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-slate-100 text-slate-600 border-slate-200'
                    }`}
                  >
                    {min.isActive ? 'نشطة' : 'متوقفة'}
                  </span>
                </div>

                <p className="text-xs text-slate-600 leading-relaxed line-clamp-2 mb-4">
                  {min.description || 'لا يوجد وصف مضاف لهذا النشاط.'}
                </p>

                {/* Schedule and Details */}
                <div className="space-y-2 text-xs text-slate-600 mb-4 bg-slate-50 p-3 rounded-xl border border-slate-100">
                  <div className="flex items-center space-x-2 space-x-reverse text-slate-700">
                    <Calendar className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    <span>الموعد: <strong>{min.meetingDay || 'غير محدد'}</strong> {min.meetingTime ? `(${min.meetingTime})` : ''}</span>
                  </div>
                  {min.location && (
                    <div className="flex items-center space-x-2 space-x-reverse text-slate-700">
                      <MapPin className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                      <span>المكان: {min.location}</span>
                    </div>
                  )}
                  <div className="flex items-start space-x-2 space-x-reverse text-slate-700">
                    <Users className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                    <span>
                      الخدام: {assignedServantNames.length > 0 ? assignedServantNames.join('، ') : 'لم يتم تحديد خدام'}
                    </span>
                  </div>
                </div>

                {/* Members Section / Toggle */}
                <div className="mt-auto pt-3 border-t border-slate-100 flex items-center justify-between">
                  <button
                    onClick={() => setActiveTabSubView(isViewingMembers ? null : min.id)}
                    className="text-xs font-bold text-slate-700 hover:text-amber-700 flex items-center gap-1.5"
                  >
                    <Users className="w-3.5 h-3.5 text-slate-500" />
                    <span>المشاركون المسجلون ({memberIds.length})</span>
                  </button>

                  <div className="flex items-center space-x-1.5 space-x-reverse">
                    <button
                      onClick={() => {
                        setTargetMinistryForMember(min);
                        setIsPersonSelectorOpen(true);
                      }}
                      className="p-1.5 rounded-lg text-amber-700 hover:bg-amber-50 transition"
                      title="ربط شخص من السجل المركزي"
                    >
                      <UserPlus className="w-4 h-4" />
                    </button>
                    {isAdmin && (
                      <>
                        <button
                          onClick={() => openEditModal(min)}
                          disabled={isSharedOffline}
                          className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100 disabled:opacity-40 transition"
                          title="تعديل الخدمة"
                        >
                          <Edit2 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenDelete(min)}
                          disabled={!isOnline}
                          className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 disabled:opacity-40 disabled:cursor-not-allowed transition"
                          title={!isOnline ? 'حذف الخدمة يتطلب اتصالاً بالإنترنت' : 'حذف الخدمة'}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {/* Expanded Members Subview */}
                {isViewingMembers && (
                  <div className="mt-3 p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-2 animate-in fade-in duration-150">
                    <div className="flex items-center justify-between text-xs font-semibold text-slate-700 border-b border-slate-200 pb-1.5">
                      <span>الأعضاء المربوطون بالسجل المركزي</span>
                      <button
                        onClick={() => {
                          setTargetMinistryForMember(min);
                          setIsPersonSelectorOpen(true);
                        }}
                        className="text-[11px] text-amber-600 hover:underline flex items-center gap-1"
                      >
                        <UserPlus className="w-3 h-3" />
                        <span>إضافة عضو</span>
                      </button>
                    </div>

                    {ministryPeople.length === 0 ? (
                      <p className="text-xs text-slate-400 py-2 text-center">
                        لا يوجد أعضاء مربوطون حالياً. اضغط "إضافة عضو" للربط من السجل المركزي.
                      </p>
                    ) : (
                      <div className="max-h-40 overflow-y-auto space-y-1.5 pr-1">
                        {ministryPeople.map((person) => (
                          <div
                            key={person.id}
                            className="flex items-center justify-between bg-white px-2.5 py-1.5 rounded-lg border border-slate-100 text-xs"
                          >
                            <div>
                              <div className="font-semibold text-slate-800">{person.fullName}</div>
                              <div className="text-[10px] text-slate-400">
                                {person.phone || 'بدون هاتف'} • {person.address || 'كفر أسعد'}
                              </div>
                            </div>
                            <button
                              onClick={() => handleRemoveMember(min, person.id)}
                              className="text-slate-400 hover:text-rose-600 p-1"
                              title="إزالة من هذه الخدمة"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {filteredMinistries.length === 0 && (
        <div className="bg-white rounded-2xl p-12 text-center border border-slate-200">
          <BookOpen className="w-12 h-12 text-slate-300 mx-auto mb-3" />
          <h3 className="font-bold text-slate-700 text-base">لا توجد خدمات مطابقة للبحث</h3>
          <p className="text-xs text-slate-500 mt-1">جرّب تغيير فلاتر التصنيف أو إضافة قطاع خدمة جديد.</p>
        </div>
      )}

      {/* Modal: Create / Edit Ministry */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 max-h-[90vh] overflow-y-auto animate-in zoom-in-95 duration-150">
            <h2 className="text-lg font-bold text-slate-900 mb-1">
              {editingMinistry ? 'تعديل بيانات الخدمة' : 'إضافة قطاع / خدمة جديدة'}
            </h2>
            <p className="text-xs text-slate-500 mb-5">
              حدد اسم الخدمة وموعد الاجتماع الأسبوعي والخادم المسؤول عنها.
            </p>

            {formError && (
              <div className="mb-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
                {formError}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">اسم الخدمة أو النشاط *</label>
                <input
                  type="text"
                  required
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="مثال: أسرة القديس أثناسيوس لدرس الكتاب"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">تصنيف الخدمة</label>
                  <select
                    value={formCategory}
                    onChange={(e) => setFormCategory(e.target.value as MinistryCategory)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-amber-500/20"
                  >
                    {(Object.keys(CATEGORY_MAP) as MinistryCategory[]).map((cat) => (
                      <option key={cat} value={cat}>
                        {CATEGORY_MAP[cat].label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">يوم الانعقاد الأسبوعي</label>
                  <select
                    value={formDay}
                    onChange={(e) => setFormDay(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-amber-500/20"
                  >
                    {['الجمعة', 'السبت', 'الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس'].map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">توقيت الانعقاد</label>
                  <input
                    type="text"
                    value={formTime}
                    onChange={(e) => setFormTime(e.target.value)}
                    placeholder="مثال: 07:00 م - 09:00 م"
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-amber-500/20"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">مكان الانعقاد بالكنيسة</label>
                  <input
                    type="text"
                    value={formLocation}
                    onChange={(e) => setFormLocation(e.target.value)}
                    placeholder="مثال: قاعة العذراء - الدور الثاني"
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-amber-500/20"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">وصف ورسالة الخدمة</label>
                <textarea
                  rows={3}
                  value={formDescription}
                  onChange={(e) => setFormDescription(e.target.value)}
                  placeholder="أهداف الخدمة والفئة المستهدفة..."
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-amber-500/20"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">الخدام المسؤولون</label>
                <div className="max-h-32 overflow-y-auto border border-slate-200 rounded-xl p-2.5 space-y-1.5 bg-slate-50">
                  {users.map((u) => {
                    const isChecked = formServants.includes(u.id);
                    return (
                      <label
                        key={u.id}
                        className="flex items-center space-x-2 space-x-reverse text-xs text-slate-700 cursor-pointer hover:bg-white p-1 rounded"
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setFormServants([...formServants, u.id]);
                            } else {
                              setFormServants(formServants.filter((id) => id !== u.id));
                            }
                          }}
                          className="rounded text-amber-600 focus:ring-amber-500"
                        />
                        <span>{u.name} ({u.role === 'admin' ? 'مشرف عام' : 'خادم'})</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center space-x-2 space-x-reverse pt-1">
                <input
                  type="checkbox"
                  id="formIsActive"
                  checked={formIsActive}
                  onChange={(e) => setFormIsActive(e.target.checked)}
                  className="rounded text-amber-600 focus:ring-amber-500"
                />
                <label htmlFor="formIsActive" className="text-xs font-semibold text-slate-700 cursor-pointer">
                  الخدمة نشطة ومستمرة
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
                  className="px-5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shadow disabled:opacity-50"
                >
                  {isSubmitting ? 'جاري الحفظ...' : editingMinistry ? 'تحديث الخدمة' : 'حفظ الخدمة'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Person Selector Modal for linking to central Person */}
      <PersonSelectorModal
        isOpen={isPersonSelectorOpen}
        mode="general"
        onClose={() => {
          setIsPersonSelectorOpen(false);
          setTargetMinistryForMember(null);
        }}
        onSelectPerson={handleSelectPersonForMinistry}
        title={`إضافة مشارك إلى «${targetMinistryForMember?.name || 'الخدمة'}» من السجل المركزي`}
      />

      {/* Confirm Delete / Deactivate Ministry Modal */}
      <ConfirmDeleteModal
        isOpen={Boolean(deleteTarget)}
        safety={deleteTarget?.safety || null}
        isOnline={isOnline}
        onClose={() => setDeleteTarget(null)}
        deactivateLabel="إيقاف الخدمة مؤقتًا بدل الحذف"
        onDeactivate={async () => {
          if (!deleteTarget) return;
          const m = deleteTarget.ministry;
          await saveMinistry({ ...m, isActive: false });
          setFeedback({
            type: 'success',
            text: `تم إيقاف خدمة «${m.name}» مع الحفاظ على كافة الفعاليات والمستندات المرتبطة.`,
          });
        }}
        onConfirmDelete={async () => {
          if (!deleteTarget) return;
          const res = await deleteMinistry(deleteTarget.ministry.id);
          setFeedback({
            type: 'success',
            text: res.message || `تم حذف خدمة «${deleteTarget.ministry.name}» بنجاح.`,
          });
        }}
      />
    </div>
  );
};
