import React, { useState } from 'react';
import { useChurch } from '../context/ChurchContext.tsx';
import { ChurchEvent, ChurchEventType, Person } from '../types/church.ts';
import {
  Calendar as CalendarIcon,
  Clock,
  MapPin,
  Plus,
  Search,
  Users,
  CheckCircle2,
  Trash2,
  Edit2,
  UserPlus,
  XCircle,
  FileText,
  Printer,
  Sparkles,
  Flame,
  Tag,
  AlertCircle,
} from 'lucide-react';
import { PersonSelectorModal } from '../components/PersonSelectorModal.tsx';
import { ConfirmDeleteModal } from '../components/ConfirmDeleteModal.tsx';
import { checkSimpleEntityDeleteSafety, DeleteCheckResult } from '../utils/deleteSafetyLogic.ts';

const EVENT_TYPE_MAP: Record<ChurchEventType, { label: string; color: string; badge: string }> = {
  liturgy: { label: 'قداس إلهي', color: 'border-amber-500 bg-amber-500/10 text-amber-800', badge: 'bg-amber-100 text-amber-800 border-amber-300' },
  feast: { label: 'عيد كنسي / نهضة', color: 'border-purple-500 bg-purple-500/10 text-purple-800', badge: 'bg-purple-100 text-purple-800 border-purple-300' },
  retreat: { label: 'مؤتمر / خلوة روحية', color: 'border-sky-500 bg-sky-500/10 text-sky-800', badge: 'bg-sky-100 text-sky-800 border-sky-300' },
  trip: { label: 'رحلة كنسية', color: 'border-emerald-500 bg-emerald-500/10 text-emerald-800', badge: 'bg-emerald-100 text-emerald-800 border-emerald-300' },
  meeting: { label: 'اجتماع / لقاء', color: 'border-blue-500 bg-blue-500/10 text-blue-800', badge: 'bg-blue-100 text-blue-800 border-blue-300' },
  spiritual_day: { label: 'يوم روحي', color: 'border-rose-500 bg-rose-500/10 text-rose-800', badge: 'bg-rose-100 text-rose-800 border-rose-300' },
  other: { label: 'مناسبة أخرى', color: 'border-slate-500 bg-slate-500/10 text-slate-800', badge: 'bg-slate-100 text-slate-800 border-slate-300' },
};

export const EventsCalendarManager: React.FC = () => {
  const { events, saveEvent, deleteEvent, people, currentUser, isOnline } = useChurch();

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedType, setSelectedType] = useState<ChurchEventType | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'upcoming' | 'completed'>('all');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<ChurchEvent | null>(null);
  const [targetEventForRegistration, setTargetEventForRegistration] = useState<ChurchEvent | null>(null);
  const [isPersonSelectorOpen, setIsPersonSelectorOpen] = useState(false);
  const [viewingParticipantsForId, setViewingParticipantsForId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{
    event: ChurchEvent;
    safety: DeleteCheckResult;
  } | null>(null);

  // Form State
  const [formTitle, setFormTitle] = useState('');
  const [formType, setFormType] = useState<ChurchEventType>('liturgy');
  const [formDate, setFormDate] = useState(new Date().toISOString().split('T')[0]);
  const [formStartTime, setFormStartTime] = useState('07:00');
  const [formEndTime, setFormEndTime] = useState('10:00');
  const [formLocation, setFormLocation] = useState('الكنيسة الرئيسية');
  const [formDescription, setFormDescription] = useState('');
  const [formMaxParticipants, setFormMaxParticipants] = useState<number | ''>('');
  const [formStatus, setFormStatus] = useState<'upcoming' | 'ongoing' | 'completed' | 'cancelled'>('upcoming');
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const isAdmin = currentUser?.role === 'admin';

  const openCreateModal = () => {
    setEditingEvent(null);
    setFormTitle('');
    setFormType('liturgy');
    setFormDate(new Date().toISOString().split('T')[0]);
    setFormStartTime('07:00');
    setFormEndTime('10:00');
    setFormLocation('الكنيسة الرئيسية');
    setFormDescription('');
    setFormMaxParticipants('');
    setFormStatus('upcoming');
    setFormError(null);
    setIsModalOpen(true);
  };

  const openEditModal = (ev: ChurchEvent) => {
    setEditingEvent(ev);
    setFormTitle(ev.title);
    setFormType(ev.eventType);
    setFormDate(ev.date);
    setFormStartTime(ev.startTime);
    setFormEndTime(ev.endTime || '');
    setFormLocation(ev.location);
    setFormDescription(ev.description || '');
    setFormMaxParticipants(ev.maxParticipants || '');
    setFormStatus(ev.status);
    setFormError(null);
    setIsModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formTitle.trim()) {
      setFormError('يرجى إدخال اسم المناسبة أو القداس');
      return;
    }

    setIsSubmitting(true);
    try {
      await saveEvent({
        id: editingEvent ? editingEvent.id : undefined,
        title: formTitle.trim(),
        eventType: formType,
        date: formDate,
        startTime: formStartTime,
        endTime: formEndTime.trim() || undefined,
        location: formLocation.trim(),
        description: formDescription.trim() || undefined,
        maxParticipants: formMaxParticipants ? Number(formMaxParticipants) : undefined,
        status: formStatus,
      });
      setIsModalOpen(false);
    } catch (err: any) {
      setFormError(err.message || 'حدث خطأ أثناء حفظ المناسبة');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleOpenDelete = (ev: ChurchEvent) => {
    if (!isAdmin) return;
    setFeedback(null);
    const participantsCount = ev.participantPersonIds?.length || 0;
    const safety = checkSimpleEntityDeleteSafety({
      entityTypeLabel: 'الفعالية / المناسبة',
      targetName: `${ev.title} (${ev.date})`,
      canDeactivate: ev.status !== 'cancelled',
      warnings: [
        participantsCount > 0
          ? `تضم هذه الفعالية ${participantsCount} مشتركًا مسجلاً؛ لن يتم حذف ملفاتهم من السجل المركزي للأفراد، ويمكنك إلغاء الفعالية بدلاً من حذفها.`
          : 'لن يتأثر السجل المركزي للأفراد بحذف هذه الفعالية.',
      ],
    });
    setDeleteTarget({ event: ev, safety });
  };

  const handleRegisterPerson = async (person: Person) => {
    if (!targetEventForRegistration) return;
    const current = targetEventForRegistration.participantPersonIds || [];
    if (current.includes(person.id)) {
      setFeedback({
        type: 'error',
        text: `الشخص «${person.fullName}» مسجل بالفعل في هذه الفعالية.`,
      });
      setIsPersonSelectorOpen(false);
      setTargetEventForRegistration(null);
      return;
    }
    if (targetEventForRegistration.maxParticipants && current.length >= targetEventForRegistration.maxParticipants) {
      setFeedback({
        type: 'error',
        text: 'تم الوصول للحد الأقصى لعدد المشتركين في هذه الفعالية.',
      });
      setIsPersonSelectorOpen(false);
      setTargetEventForRegistration(null);
      return;
    }
    try {
      const updated = [...current, person.id];
      await saveEvent({
        ...targetEventForRegistration,
        participantPersonIds: updated,
      });
      setFeedback({
        type: 'success',
        text: `تم تسجيل «${person.fullName}» في الفعالية بنجاح.`,
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'تعذر تسجيل المشترك.',
      });
    } finally {
      setTargetEventForRegistration(null);
      setIsPersonSelectorOpen(false);
    }
  };

  const handleRemoveParticipant = async (event: ChurchEvent, personId: string) => {
    const updated = (event.participantPersonIds || []).filter((id) => id !== personId);
    await saveEvent({
      ...event,
      participantPersonIds: updated,
    });
  };

  const filteredEvents = events.filter((ev) => {
    const matchesType = selectedType === 'all' || ev.eventType === selectedType;
    const matchesStatus =
      statusFilter === 'all' ||
      (statusFilter === 'upcoming' && (ev.status === 'upcoming' || ev.status === 'ongoing')) ||
      (statusFilter === 'completed' && ev.status === 'completed');
    const matchesSearch =
      !searchQuery.trim() ||
      ev.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      ev.location.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (ev.description && ev.description.toLowerCase().includes(searchQuery.toLowerCase()));
    return matchesType && matchesStatus && matchesSearch;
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
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button type="button" onClick={() => setFeedback(null)} className="text-xs underline">
            إغلاق
          </button>
        </div>
      )}

      {/* Header Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-slate-800 to-indigo-950 border border-slate-800 rounded-2xl p-6 text-white shadow-lg">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center space-x-2 space-x-reverse text-amber-400 text-xs font-semibold mb-1">
              <span>كنيسة السيدة العذراء ورئيس الملائكة ميخائيل بكفر أسعد</span>
              <span>•</span>
              <span>التقويم الكنسي والمناسبات</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold">التقويم الكنسي والمناسبات والنهضات</h1>
            <p className="text-slate-300 text-xs sm:text-sm mt-1 max-w-2xl leading-relaxed">
              جدولة القداسات الإلهية، نهضات الأعياد، تسبحة كيهك، المؤتمرات والخلوات الروحية والرحلات مع تسجيل المشتركين من السجل المركزي.
            </p>
          </div>

          <button
            onClick={openCreateModal}
            className="inline-flex items-center justify-center space-x-2 space-x-reverse px-5 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-sm shadow transition shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>إضافة مناسبة / قداس</span>
          </button>
        </div>

        {/* Quick Metrics */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-6 pt-5 border-t border-slate-700/60">
          <div className="bg-slate-800/60 rounded-xl p-3 border border-slate-700">
            <span className="text-[11px] text-slate-400 block font-medium">إجمالي المناسبات</span>
            <span className="text-xl font-bold text-amber-300">{events.length}</span>
          </div>
          <div className="bg-slate-800/60 rounded-xl p-3 border border-slate-700">
            <span className="text-[11px] text-slate-400 block font-medium">القداسات والنهضات القادمة</span>
            <span className="text-xl font-bold text-emerald-400">
              {events.filter((e) => e.status === 'upcoming').length}
            </span>
          </div>
          <div className="bg-slate-800/60 rounded-xl p-3 border border-slate-700">
            <span className="text-[11px] text-slate-400 block font-medium">المؤتمرات والخلوات</span>
            <span className="text-xl font-bold text-sky-400">
              {events.filter((e) => e.eventType === 'retreat' || e.eventType === 'trip').length}
            </span>
          </div>
          <div className="bg-slate-800/60 rounded-xl p-3 border border-slate-700">
            <span className="text-[11px] text-slate-400 block font-medium">إجمالي المشتركين المسجلين</span>
            <span className="text-xl font-bold text-purple-400">
              {events.reduce((acc, ev) => acc + (ev.participantPersonIds?.length || 0), 0)}
            </span>
          </div>
        </div>
      </div>

      {/* Search and Filters */}
      <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-sm space-y-3">
        <div className="flex flex-col md:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 absolute right-3.5 top-3 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="البحث بعنوان المناسبة، المكان، أو الوصف..."
              className="w-full pl-4 pr-10 py-2 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500"
            />
          </div>

          <div className="flex items-center gap-2">
            <select
              value={selectedType}
              onChange={(e) => setSelectedType(e.target.value as any)}
              className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold focus:ring-2 focus:ring-amber-500/20"
            >
              <option value="all">كل الأنواع</option>
              {(Object.keys(EVENT_TYPE_MAP) as ChurchEventType[]).map((t) => (
                <option key={t} value={t}>
                  {EVENT_TYPE_MAP[t].label}
                </option>
              ))}
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as any)}
              className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold focus:ring-2 focus:ring-amber-500/20"
            >
              <option value="all">كل الحالات</option>
              <option value="upcoming">القادمة والجارية</option>
              <option value="completed">المنتهية</option>
            </select>
          </div>
        </div>
      </div>

      {/* Events Timeline / List */}
      <div className="space-y-4">
        {filteredEvents.map((ev) => {
          const typeInfo = EVENT_TYPE_MAP[ev.eventType] || EVENT_TYPE_MAP.other;
          const participantIds = ev.participantPersonIds || [];
          const participants = participantIds
            .map((id) => people.find((p) => p.id === id))
            .filter(Boolean) as Person[];
          const isViewingParticipants = viewingParticipantsForId === ev.id;

          return (
            <div
              key={ev.id}
              className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden hover:border-slate-300 transition-all p-5"
            >
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="flex items-start space-x-3.5 space-x-reverse">
                  <div className="p-3 rounded-2xl bg-slate-900 text-amber-300 text-center shrink-0 min-w-16">
                    <span className="block text-xs font-semibold text-slate-300">
                      {new Date(ev.date).toLocaleDateString('ar-EG', { month: 'short' })}
                    </span>
                    <span className="block text-2xl font-black">
                      {new Date(ev.date).getDate()}
                    </span>
                    <span className="block text-[10px] text-amber-400">
                      {new Date(ev.date).toLocaleDateString('ar-EG', { weekday: 'short' })}
                    </span>
                  </div>

                  <div>
                    <div className="flex items-center gap-2 flex-wrap mb-1">
                      <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${typeInfo.badge}`}>
                        {typeInfo.label}
                      </span>
                      {ev.status === 'completed' && (
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                          منتهية
                        </span>
                      )}
                      {ev.status === 'cancelled' && (
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-rose-100 text-rose-700">
                          ملغية
                        </span>
                      )}
                    </div>

                    <h3 className="font-bold text-slate-900 text-lg leading-snug">{ev.title}</h3>

                    {ev.description && (
                      <p className="text-xs text-slate-600 mt-1 max-w-2xl leading-relaxed">
                        {ev.description}
                      </p>
                    )}

                    <div className="flex items-center gap-4 mt-2.5 text-xs text-slate-500 flex-wrap">
                      <span className="flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5 text-amber-600" />
                        {ev.startTime} {ev.endTime ? `حتى ${ev.endTime}` : ''}
                      </span>
                      <span className="flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5 text-amber-600" />
                        {ev.location}
                      </span>
                      {ev.maxParticipants && (
                        <span className="flex items-center gap-1 font-semibold text-slate-700">
                          <Users className="w-3.5 h-3.5 text-amber-600" />
                          المشتركون: {participantIds.length} / {ev.maxParticipants}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Actions */}
                <div className="flex items-center space-x-2 space-x-reverse self-end md:self-center shrink-0">
                  <button
                    onClick={() => {
                      setTargetEventForRegistration(ev);
                      setIsPersonSelectorOpen(true);
                    }}
                    className="inline-flex items-center space-x-1.5 space-x-reverse px-3 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs font-bold transition border border-amber-200"
                    title="تسجيل شخص في المناسبة"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>تسجيل مشترك</span>
                  </button>

                  <button
                    onClick={() =>
                      setViewingParticipantsForId(isViewingParticipants ? null : ev.id)
                    }
                    className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition"
                  >
                    كشف الأسماء ({participantIds.length})
                  </button>

                  <button
                    onClick={() => openEditModal(ev)}
                    className="p-2 rounded-xl text-slate-600 hover:bg-slate-100 transition"
                    title="تعديل"
                  >
                    <Edit2 className="w-4 h-4" />
                  </button>

                  {isAdmin && (
                    <button
                      type="button"
                      disabled={!isOnline}
                      onClick={() => handleOpenDelete(ev)}
                      className="p-2 rounded-xl text-rose-600 hover:bg-rose-50 disabled:opacity-40 disabled:cursor-not-allowed transition"
                      title={!isOnline ? 'حذف الفعالية يتطلب اتصالاً بالإنترنت' : 'حذف'}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              {/* Participants Sub-Panel */}
              {isViewingParticipants && (
                <div className="mt-4 pt-4 border-t border-slate-100 bg-slate-50 p-4 rounded-xl space-y-3 animate-in fade-in">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-800">
                      قائمة المشتركين المسجلين في «{ev.title}»
                    </span>
                    <button
                      onClick={() => window.print()}
                      className="text-xs font-semibold text-slate-600 hover:text-slate-900 flex items-center gap-1"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>طباعة الكشف</span>
                    </button>
                  </div>

                  {participants.length === 0 ? (
                    <p className="text-xs text-slate-400 py-3 text-center">
                      لم يتم تسجيل مشتركين بعد. اضغط "تسجيل مشترك" لاختيار شخص من السجل المركزي.
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                      {participants.map((person, idx) => (
                        <div
                          key={person.id}
                          className="flex items-center justify-between bg-white px-3 py-2 rounded-lg border border-slate-200 text-xs"
                        >
                          <div>
                            <div className="font-bold text-slate-900">
                              {idx + 1}. {person.fullName}
                            </div>
                            <div className="text-[10px] text-slate-400">
                              {person.phone || 'بدون هاتف'} • {person.address || 'كفر أسعد'}
                            </div>
                          </div>
                          <button
                            onClick={() => handleRemoveParticipant(ev, person.id)}
                            className="p-1 text-slate-400 hover:text-rose-600"
                            title="إلغاء التسجيل"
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
          );
        })}

        {filteredEvents.length === 0 && (
          <div className="bg-white rounded-2xl p-12 text-center border border-slate-200">
            <CalendarIcon className="w-12 h-12 text-slate-300 mx-auto mb-3" />
            <h3 className="font-bold text-slate-700 text-base">لا توجد مناسبات مطابقة</h3>
            <p className="text-xs text-slate-500 mt-1">جرّب تغيير فلاتر البحث أو إضافة قداس أو مناسبة جديدة.</p>
          </div>
        )}
      </div>

      {/* Modal: Add / Edit Event */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 max-h-[90vh] overflow-y-auto animate-in zoom-in-95 duration-150">
            <h2 className="text-lg font-bold text-slate-900 mb-1">
              {editingEvent ? 'تعديل بيانات المناسبة' : 'إضافة مناسبة / قداس إلهي'}
            </h2>
            <p className="text-xs text-slate-500 mb-5">
              سجل تفاصيل القداس، النهضة، المؤتمر، أو الرحلة الكنسية.
            </p>

            {formError && (
              <div className="mb-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
                {formError}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">عنوان المناسبة / القداس *</label>
                <input
                  type="text"
                  required
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  placeholder="مثال: قداس عيد رئيس الملائكة ميخائيل"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">نوع المناسبة</label>
                  <select
                    value={formType}
                    onChange={(e) => setFormType(e.target.value as ChurchEventType)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-amber-500/20"
                  >
                    {(Object.keys(EVENT_TYPE_MAP) as ChurchEventType[]).map((t) => (
                      <option key={t} value={t}>
                        {EVENT_TYPE_MAP[t].label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">تاريخ الانعقاد</label>
                  <input
                    type="date"
                    required
                    value={formDate}
                    onChange={(e) => setFormDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-amber-500/20"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">وقت البدء</label>
                  <input
                    type="time"
                    required
                    value={formStartTime}
                    onChange={(e) => setFormStartTime(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-amber-500/20"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">وقت الانتهاء (اختياري)</label>
                  <input
                    type="time"
                    value={formEndTime}
                    onChange={(e) => setFormEndTime(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-amber-500/20"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">المكان</label>
                  <input
                    type="text"
                    required
                    value={formLocation}
                    onChange={(e) => setFormLocation(e.target.value)}
                    placeholder="مثال: مذبح السيدة العذراء"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-amber-500/20"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">الحد الأقصى للمشاركين (إن وجد)</label>
                  <input
                    type="number"
                    min="1"
                    value={formMaxParticipants}
                    onChange={(e) => setFormMaxParticipants(e.target.value === '' ? '' : Number(e.target.value))}
                    placeholder="بدون حد أقصى"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-amber-500/20"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">حالة المناسبة</label>
                <select
                  value={formStatus}
                  onChange={(e) => setFormStatus(e.target.value as any)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-amber-500/20"
                >
                  <option value="upcoming">قادمة (مفتوحة)</option>
                  <option value="ongoing">جارية الآن</option>
                  <option value="completed">منتهية</option>
                  <option value="cancelled">ملغية</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">وصف وتفاصيل المناسبة</label>
                <textarea
                  rows={3}
                  value={formDescription}
                  onChange={(e) => setFormDescription(e.target.value)}
                  placeholder="ملاحظات حول البرنامج، المتكلمين، اشتراطات الحضور..."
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
                  {isSubmitting ? 'جاري الحفظ...' : editingEvent ? 'تحديث المناسبة' : 'حفظ المناسبة'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Person Selector Modal */}
      <PersonSelectorModal
        isOpen={isPersonSelectorOpen}
        mode="general"
        onClose={() => {
          setIsPersonSelectorOpen(false);
          setTargetEventForRegistration(null);
        }}
        onSelectPerson={handleRegisterPerson}
        title={`تسجيل مشترك في «${targetEventForRegistration?.title || 'المناسبة'}» من السجل المركزي`}
      />

      {/* Confirm Delete / Cancel Event Modal */}
      <ConfirmDeleteModal
        isOpen={Boolean(deleteTarget)}
        safety={deleteTarget?.safety || null}
        isOnline={isOnline}
        onClose={() => setDeleteTarget(null)}
        deactivateLabel="إلغاء الفعالية (أرشفة) بدل الحذف"
        onDeactivate={async () => {
          if (!deleteTarget) return;
          await saveEvent({ ...deleteTarget.event, status: 'cancelled' });
          setFeedback({
            type: 'success',
            text: `تم تحويل حالة فعالية «${deleteTarget.event.title}» إلى ملغية مع حفظ قائمة المشتركين.`,
          });
        }}
        onConfirmDelete={async () => {
          if (!deleteTarget) return;
          await deleteEvent(deleteTarget.event.id);
          setFeedback({
            type: 'success',
            text: `تم حذف مناسبة «${deleteTarget.event.title}» من قاعدة البيانات بنجاح.`,
          });
        }}
      />
    </div>
  );
};
