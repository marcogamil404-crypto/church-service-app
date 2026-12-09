import React, { useState, useMemo } from 'react';
import { useChurch } from '../context/ChurchContext.tsx';
import { Person } from '../types/church.ts';
import {
  getAgeFromBirthDate,
  getPersonAssignments,
  normalizeArabicText,
  normalizePhone,
  searchPeopleList,
  canUserViewPerson,
} from '../utils/churchLogic.ts';
import {
  calculateStudentAge,
  normalizeAndValidateNationalId,
  normalizeDigitsToEnglish,
  normalizeEgyptianPhone,
  validateEgyptianPhone,
} from '../utils/dataValidationLogic.ts';
import {
  Search,
  UserCheck,
  UserPlus,
  Users,
  X,
  Phone,
  Calendar,
  MapPin,
  Heart,
  GraduationCap,
  Sparkles,
  AlertCircle,
  CheckCircle2,
  ShieldAlert,
  Loader2,
  Church,
  ChevronLeft,
  Trash2,
} from 'lucide-react';
import { ConfirmDeleteModal } from './ConfirmDeleteModal.tsx';
import { checkPersonDeleteSafety, DeleteCheckResult } from '../utils/deleteSafetyLogic.ts';

export type SelectorMode = 'student' | 'servant' | 'familyMember' | 'general';

interface PersonSelectorModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectPerson: (person: Person) => void;
  mode: SelectorMode;
  targetFamilyId?: string; // If in familyMember mode, to check if already in THIS family
  title?: string;
  subtitle?: string;
}

export const PersonSelectorModal: React.FC<PersonSelectorModalProps> = ({
  isOpen,
  onClose,
  onSelectPerson,
  mode,
  targetFamilyId,
  title,
  subtitle,
}) => {
  const {
    currentUser,
    people,
    students,
    users,
    families,
    stages,
    classes,
    ministries,
    events,
    financialRecords,
    assets,
    tasks,
    isOnline,
    savePerson,
    deletePerson,
  } = useChurch();

  const isAdmin = currentUser?.role === 'admin';
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTab, setActiveTab] = useState<'search' | 'create'>('search');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [isSubmittingNewPerson, setIsSubmittingNewPerson] = useState(false);
  const [personToDelete, setPersonToDelete] = useState<Person | null>(null);

  // New Person Form State
  const [newPersonData, setNewPersonData] = useState<{
    fullName: string;
    gender: 'male' | 'female';
    dateOfBirth: string;
    nationalId: string;
    phone: string;
    secondaryPhone: string;
    address: string;
    area: string;
    confessionFather: string;
    occupation: string;
    notes: string;
    healthNotes: string;
  }>({
    fullName: '',
    gender: 'male',
    dateOfBirth: '2014-01-01',
    nationalId: '',
    phone: '',
    secondaryPhone: '',
    address: 'كفر أسعد',
    area: 'كفر أسعد - البلد',
    confessionFather: 'أبونا ميخائيل',
    occupation: '',
    notes: '',
    healthNotes: '',
  });
  const [newPersonTouched, setNewPersonTouched] = useState<{ nationalId: boolean; phone: boolean }>({
    nationalId: false,
    phone: false,
  });

  const nationalIdValidation = useMemo(
    () => normalizeAndValidateNationalId(newPersonData.nationalId),
    [newPersonData.nationalId]
  );
  const phoneValidation = useMemo(
    () => validateEgyptianPhone(newPersonData.phone, { required: false }),
    [newPersonData.phone]
  );
  const calculatedAgeInfo = useMemo(
    () =>
      calculateStudentAge({
        nationalId: newPersonData.nationalId,
        birthDate: newPersonData.dateOfBirth,
      }),
    [newPersonData.nationalId, newPersonData.dateOfBirth]
  );

  // Filtered search results
  const searchResults = useMemo(() => {
    let baseList = people;
    if (currentUser?.role !== 'admin') {
      baseList = people.filter((p) => canUserViewPerson(currentUser, p, students, families, classes));
    }
    if (!searchQuery.trim()) {
      return baseList.slice(0, 15); // Show first 15 recent by default
    }
    return searchPeopleList(baseList, {
      name: searchQuery,
      phone: searchQuery,
      nationalId: searchQuery,
    });
  }, [people, searchQuery, currentUser, students, families, classes]);

  const personDeleteSafety: DeleteCheckResult | null = useMemo(() => {
    if (!personToDelete) return null;
    return checkPersonDeleteSafety(personToDelete, {
      students,
      users,
      families,
      ministries,
      events,
      financialRecords,
      assets,
      tasks,
    });
  }, [
    personToDelete,
    students,
    users,
    families,
    ministries,
    events,
    financialRecords,
    assets,
    tasks,
  ]);

  const handleConfirmDeletePerson = async () => {
    if (!personToDelete) return;
    const res = await deletePerson(personToDelete.id);
    setPersonToDelete(null);
    setErrorMsg(null);
    setSuccessMsg(res.message);
    setTimeout(() => setSuccessMsg(null), 4000);
  };

  if (!isOpen) return null;

  // Handle selecting an existing person
  const handleSelect = (person: Person) => {
    const assignments = getPersonAssignments(
      person.id,
      students,
      users,
      families,
      stages,
      classes
    );

    // Prevent duplicate student registration
    if (mode === 'student' && assignments.student) {
      setErrorMsg(
        `تنبيه: «${person.fullName}» مسجل بالفعل كطالب في مدارس الأحد (${assignments.student.stageName} - ${assignments.student.className}). لا يمكن تكرار تسجيل نفس الشخص.`
      );
      return;
    }

    // Prevent duplicate servant registration
    if (mode === 'servant' && assignments.servant) {
      setErrorMsg(
        `تنبيه: «${person.fullName}» مسجل بالفعل كـ ${assignments.servant.roleLabel} في النظام.`
      );
      return;
    }

    // Check if already in the target family
    if (mode === 'familyMember' && targetFamilyId) {
      const alreadyInFam = assignments.familyMemberships.some(
        (fm) => fm.family.id === targetFamilyId
      );
      if (alreadyInFam) {
        setErrorMsg(
          `تنبيه: «${person.fullName}» مسجل بالفعل كفرد في هذه الأسرة.`
        );
        return;
      }
    }

    setErrorMsg(null);
    onSelectPerson(person);
    onClose();
  };

  // Handle creating a new central person
  const handleCreateNewPerson = async (e: React.FormEvent) => {
    e.preventDefault();
    setNewPersonTouched({ nationalId: true, phone: true });
    if (!newPersonData.fullName.trim()) {
      setErrorMsg('يرجى كتابة الاسم بالكامل رباعي.');
      return;
    }

    if (!nationalIdValidation.isEmpty && !nationalIdValidation.isValid) {
      setErrorMsg(
        nationalIdValidation.error || 'الرقم القومي لازم يكون 14 رقم وفيه تاريخ ميلاد صحيح'
      );
      return;
    }

    if (!phoneValidation.isValid) {
      setErrorMsg(
        phoneValidation.error || 'رقم التليفون لازم 11 رقم ويبدأ بـ 010 أو 011 أو 012 أو 015'
      );
      return;
    }

    const cleanNatId = nationalIdValidation.isEmpty ? '' : nationalIdValidation.normalized;
    const cleanPhone = phoneValidation.normalized;

    setIsSubmittingNewPerson(true);
    setErrorMsg(null);

    try {
      const res = await savePerson({
        fullName: newPersonData.fullName.trim(),
        gender: newPersonData.gender,
        dateOfBirth: newPersonData.dateOfBirth.trim() || undefined,
        nationalId: cleanNatId || undefined,
        phone: cleanPhone || undefined,
        secondaryPhone: newPersonData.secondaryPhone.trim() || undefined,
        address: newPersonData.address.trim() || undefined,
        area: newPersonData.area.trim() || undefined,
        confessionFather: newPersonData.confessionFather.trim() || undefined,
        occupation: newPersonData.occupation.trim() || undefined,
        notes: newPersonData.notes.trim() || undefined,
        healthNotes: newPersonData.healthNotes.trim() || undefined,
      });

      if (res.success && res.person) {
        onSelectPerson(res.person);
        onClose();
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'حدث خطأ أثناء حفظ بيانات الشخص الجديد.');
    } finally {
      setIsSubmittingNewPerson(false);
    }
  };

  const getModeTitle = () => {
    if (title) return title;
    switch (mode) {
      case 'student':
        return 'إضافة مخدوم جديد — اختيار من قاعدة الأفراد';
      case 'servant':
        return 'إضافة خادم جديد — اختيار من قاعدة الأفراد';
      case 'familyMember':
        return 'إضافة فرد للأسرة — اختيار من قاعدة الأفراد';
      default:
        return 'البحث في قاعدة الأفراد المركزية';
    }
  };

  const getModeSubtitle = () => {
    if (subtitle) return subtitle;
    switch (mode) {
      case 'student':
        return 'ابحث أولاً للتأكد من عدم تسجيل الشخص سابقاً، أو اختر شخصاً قائماً لتعيينه كطالب.';
      case 'servant':
        return 'اختر الشخص من سجل الأفراد لتوثيق حسابه وتعيين مراحل وفصول خدمته.';
      case 'familyMember':
        return 'اربط الفرد بملفه المركزي لتفادي تكرار بياناته مع مدارس الأحد والخدمة.';
      default:
        return 'قاعدة بيانات واحدة موحدة لجميع أبناء وخدام الكنيسة.';
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/75 backdrop-blur-sm animate-in fade-in"
      role="dialog"
      aria-modal="true"
      dir="rtl"
    >
      <div className="relative w-full max-w-2xl bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[90vh]">
        {/* Modal Header */}
        <div className="bg-gradient-to-r from-slate-900 via-slate-850 to-slate-900 p-5 text-white flex items-center justify-between border-b border-amber-600/30">
          <div className="flex items-center space-x-3 space-x-reverse">
            <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-400">
              <Users className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-amber-100 flex items-center gap-2">
                {getModeTitle()}
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">{getModeSubtitle()}</p>
            </div>
          </div>
          <button
            onClick={onClose}
            type="button"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
            aria-label="إغلاق"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="flex border-b border-slate-200 bg-slate-50 px-4 pt-3">
          <button
            type="button"
            onClick={() => {
              setActiveTab('search');
              setErrorMsg(null);
            }}
            className={`flex items-center gap-2 pb-3 px-4 font-bold text-xs sm:text-sm border-b-2 transition ${
              activeTab === 'search'
                ? 'border-amber-600 text-amber-900'
                : 'border-transparent text-slate-500 hover:text-slate-700'
            }`}
          >
            <Search className="w-4 h-4" />
            <span>البحث في قاعدة الأفراد ({people.length})</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('create');
              setErrorMsg(null);
            }}
            className={`flex items-center gap-2 pb-3 px-4 font-bold text-xs sm:text-sm border-b-2 transition ${
              activeTab === 'create'
                ? 'border-amber-600 text-amber-900'
                : 'border-transparent text-slate-500 hover:text-slate-700'
            }`}
          >
            <UserPlus className="w-4 h-4" />
            <span>تسجيل شخص جديد في القاعدة</span>
          </button>
        </div>

        {/* Success notification */}
        {successMsg && (
          <div
            role="alert"
            className="m-4 mb-0 bg-emerald-50 border border-emerald-200 text-emerald-900 px-4 py-3 rounded-xl text-xs sm:text-sm flex items-start gap-2.5 shadow-sm"
          >
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
            <div className="flex-1">
              <span className="font-semibold">{successMsg}</span>
            </div>
            <button
              type="button"
              onClick={() => setSuccessMsg(null)}
              className="text-emerald-700 hover:text-emerald-900 text-xs font-bold"
            >
              إغلاق
            </button>
          </div>
        )}

        {/* Error notification */}
        {errorMsg && (
          <div className="m-4 mb-0 bg-red-50 border border-red-200 text-red-900 px-4 py-3 rounded-xl text-xs sm:text-sm flex items-start gap-2.5 shadow-sm">
            <AlertCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
            <div className="flex-1">
              <span className="font-semibold">{errorMsg}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              className="text-red-600 hover:text-red-800 text-xs font-bold"
            >
              إغلاق
            </button>
          </div>
        )}

        {/* Tab 1: Search Existing People */}
        {activeTab === 'search' && (
          <div className="p-4 sm:p-5 flex-1 overflow-y-auto space-y-4">
            {/* Search Box */}
            <div className="relative">
              <Search className="absolute right-3.5 top-3.5 w-5 h-5 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="ابحث بالاسم (مثال: مينا، مريم) أو رقم الهاتف أو الرقم القومي..."
                className="w-full pl-4 pr-11 py-3 text-sm rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-amber-500 bg-slate-50/50"
                autoFocus
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute left-3 top-3 text-slate-400 hover:text-slate-600 p-0.5"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {/* Results count & Quick Filter Hint */}
            <div className="flex items-center justify-between text-xs text-slate-500 px-1">
              <span>
                {searchQuery.trim()
                  ? `نتائج البحث المطابقة: ${searchResults.length} شخص`
                  : `أحدث الأفراد المسجلين (${searchResults.length} من أصل ${people.length})`}
              </span>
              <span className="text-[11px] text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full border border-amber-200">
                قاعدة موحدة للأفراد
              </span>
            </div>

            {/* Results List */}
            {searchResults.length === 0 ? (
              <div className="text-center py-10 bg-slate-50 rounded-xl border border-dashed border-slate-200 p-6 space-y-3">
                <div className="w-12 h-12 mx-auto rounded-full bg-slate-200 text-slate-500 flex items-center justify-center">
                  <Search className="w-6 h-6" />
                </div>
                <h4 className="font-bold text-slate-700 text-sm">
                  لم يتم العثور على أي شخص يطابق «{searchQuery}»
                </h4>
                <p className="text-xs text-slate-500 max-w-sm mx-auto">
                  إذا كان هذا الشخص غير مسجل بعد في كشوفات الكنيسة، يمكنك تسجيل ملفه المركزي الآن.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setNewPersonData((prev) => ({
                      ...prev,
                      fullName: searchQuery.trim(),
                    }));
                    setActiveTab('create');
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold transition shadow-sm"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>تسجيل «{searchQuery.trim()}» كشخص جديد</span>
                </button>
              </div>
            ) : (
              <div className="divide-y divide-slate-100 max-h-[50vh] overflow-y-auto rounded-xl border border-slate-200 bg-white">
                {searchResults.map((person) => {
                  const assignments = getPersonAssignments(
                    person.id,
                    students,
                    users,
                    families,
                    stages,
                    classes
                  );

                  const isCurrentModeDisabled =
                    (mode === 'student' && Boolean(assignments.student)) ||
                    (mode === 'servant' && Boolean(assignments.servant));

                  return (
                    <div
                      key={person.id}
                      className={`p-3.5 transition hover:bg-amber-50/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                        isCurrentModeDisabled ? 'opacity-70 bg-slate-50/50' : ''
                      }`}
                    >
                      <div className="space-y-1.5 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-slate-900 text-sm">
                            {person.fullName}
                          </span>
                          {person.nationalId && (
                            <span className="bg-slate-100 text-slate-800 text-[11px] font-mono px-2 py-0.5 rounded-md border border-slate-200">
                              الرقم القومي: {person.nationalId}
                            </span>
                          )}
                          <span
                            className={`text-[10px] px-2 py-0.5 rounded-full font-semibold ${
                              person.gender === 'female'
                                ? 'bg-pink-100 text-pink-700'
                                : 'bg-blue-100 text-blue-700'
                            }`}
                          >
                            {person.gender === 'female' ? 'أنثى' : 'ذكر'}
                          </span>
                          {person.dateOfBirth && (
                            <span className="text-[11px] text-slate-500 flex items-center gap-1">
                              <Calendar className="w-3 h-3 text-slate-400" />
                              {getAgeFromBirthDate(person.dateOfBirth)} سنة
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-3 text-xs text-slate-600 flex-wrap">
                          {person.phone && (
                            <span className="flex items-center gap-1" dir="ltr">
                              <Phone className="w-3 h-3 text-slate-400" />
                              {person.phone}
                            </span>
                          )}
                          {person.address && (
                            <span className="flex items-center gap-1 text-slate-500">
                              <MapPin className="w-3 h-3 text-slate-400" />
                              {person.address}
                            </span>
                          )}
                          {person.confessionFather && (
                            <span className="text-slate-500">
                              أب الاعتراف: {person.confessionFather}
                            </span>
                          )}
                        </div>

                        {/* Current roles & assignments badges */}
                        <div className="flex items-center gap-1.5 flex-wrap pt-1">
                          {assignments.student && (
                            <span className="inline-flex items-center gap-1 text-[11px] bg-emerald-50 text-emerald-800 border border-emerald-200 px-2 py-0.5 rounded-md font-semibold">
                              <GraduationCap className="w-3 h-3" />
                              طالب: {assignments.student.stageName} (
                              {assignments.student.className})
                            </span>
                          )}

                          {assignments.servant && (
                            <span className="inline-flex items-center gap-1 text-[11px] bg-blue-50 text-blue-800 border border-blue-200 px-2 py-0.5 rounded-md font-semibold">
                              <Church className="w-3 h-3" />
                              {assignments.servant.roleLabel}
                            </span>
                          )}

                          {assignments.familyMemberships.map((fm, idx) => (
                            <span
                              key={idx}
                              className="inline-flex items-center gap-1 text-[11px] bg-amber-50 text-amber-800 border border-amber-200 px-2 py-0.5 rounded-md font-medium"
                            >
                              <Heart className="w-3 h-3" />
                              {fm.relationshipLabel} بأسرة {fm.family.familyName}
                            </span>
                          ))}

                          {!assignments.student &&
                            !assignments.servant &&
                            assignments.familyMemberships.length === 0 && (
                              <span className="text-[11px] text-slate-400 italic">
                                شخص مسجل دون ارتباطات خدمية حالية
                              </span>
                            )}
                        </div>
                      </div>

                      {/* Select & Admin Delete Actions */}
                      <div className="shrink-0 flex items-center gap-1.5">
                        {isCurrentModeDisabled ? (
                          <span className="text-xs text-amber-800 bg-amber-100/70 border border-amber-300 px-2.5 py-1.5 rounded-lg font-semibold inline-block">
                            مسجل بالفعل
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleSelect(person)}
                            className="flex items-center gap-1 px-3.5 py-1.5 bg-slate-900 hover:bg-amber-600 text-white rounded-xl text-xs font-bold transition shadow-sm"
                          >
                            <UserCheck className="w-3.5 h-3.5" />
                            <span>اختيار هذا الشخص</span>
                          </button>
                        )}
                        {isAdmin && (
                          <button
                            type="button"
                            disabled={!isOnline}
                            onClick={() => {
                              setErrorMsg(null);
                              setPersonToDelete(person);
                            }}
                            className="p-2 rounded-xl bg-rose-50 hover:bg-rose-100 disabled:opacity-40 disabled:cursor-not-allowed text-rose-600 border border-rose-200/70 transition"
                            title={
                              !isOnline
                                ? 'حذف الملف المركزي متاح فقط أثناء الاتصال بالإنترنت'
                                : 'حذف الملف المركزي للشخص (صلاحية المشرف العام فقط)'
                            }
                            aria-label={`حذف الملف المركزي لـ ${person.fullName}`}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Tab 2: Create New Central Person */}
        {activeTab === 'create' && (
          <form
            onSubmit={handleCreateNewPerson}
            className="p-4 sm:p-5 flex-1 overflow-y-auto space-y-4"
          >
            <div className="bg-amber-50 border border-amber-200 p-3 rounded-xl text-xs text-amber-900 leading-relaxed">
              💡 <strong>تنبيه:</strong> سيتم تسجيل هذا الشخص في قاعدة الأفراد المركزية
              للكنيسة، وسيتاح ربطه مستقبلاً بأي خدمة (مدارس الأحد، الخدام، الأسر) بدون
              تكرار.
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
              {/* Full Name */}
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  الاسم الرباعي <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={newPersonData.fullName}
                  onChange={(e) =>
                    setNewPersonData({ ...newPersonData, fullName: e.target.value })
                  }
                  placeholder="مثال: بيشوي عماد فرج الله عازر"
                  className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 focus:ring-2 focus:ring-amber-500"
                />
              </div>

              {/* Gender */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">النوع</label>
                <div className="flex gap-4 p-2 bg-slate-50 rounded-xl border border-slate-200">
                  <label className="flex items-center gap-1.5 text-xs font-semibold cursor-pointer">
                    <input
                      type="radio"
                      name="gender"
                      value="male"
                      checked={newPersonData.gender === 'male'}
                      onChange={() => setNewPersonData({ ...newPersonData, gender: 'male' })}
                      className="text-amber-600"
                    />
                    <span>ذكر</span>
                  </label>
                  <label className="flex items-center gap-1.5 text-xs font-semibold cursor-pointer">
                    <input
                      type="radio"
                      name="gender"
                      value="female"
                      checked={newPersonData.gender === 'female'}
                      onChange={() =>
                        setNewPersonData({ ...newPersonData, gender: 'female' })
                      }
                      className="text-amber-600"
                    />
                    <span>أنثى</span>
                  </label>
                </div>
              </div>

              {/* Date of Birth */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  تاريخ الميلاد
                </label>
                <input
                  type="date"
                  value={newPersonData.dateOfBirth}
                  onChange={(e) =>
                    setNewPersonData({ ...newPersonData, dateOfBirth: e.target.value })
                  }
                  className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 focus:ring-2 focus:ring-amber-500"
                />
              </div>

              {/* Read-only Calculated Age */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  العمر المحسوب تلقائياً (للقراءة فقط)
                </label>
                <input
                  type="text"
                  readOnly
                  value={
                    calculatedAgeInfo.age !== null
                      ? `${calculatedAgeInfo.age} سنة (${
                          calculatedAgeInfo.birthDateSource === 'nationalId'
                            ? 'من الرقم القومي'
                            : 'من تاريخ الميلاد'
                        })`
                      : 'غير محدد'
                  }
                  className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 bg-slate-100 text-slate-700 font-semibold cursor-not-allowed"
                />
              </div>

              {/* National ID */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  الرقم القومي (14 رقماً - اختياري)
                </label>
                <input
                  type="text"
                  maxLength={20}
                  value={newPersonData.nationalId}
                  onChange={(e) => {
                    const val = normalizeDigitsToEnglish(e.target.value).replace(/\s+/g, '');
                    setNewPersonData({ ...newPersonData, nationalId: val });
                  }}
                  onBlur={() => setNewPersonTouched((p) => ({ ...p, nationalId: true }))}
                  placeholder="29801011600123"
                  className={`w-full px-3 py-2 text-sm rounded-xl border focus:ring-2 text-left font-mono ${
                    !nationalIdValidation.isEmpty &&
                    !nationalIdValidation.isValid &&
                    (newPersonTouched.nationalId || newPersonData.nationalId.length >= 14)
                      ? 'border-red-400 bg-red-50/40 focus:ring-red-500'
                      : 'border-slate-300 focus:ring-amber-500'
                  }`}
                  dir="ltr"
                />
                <div className="flex items-center justify-between text-[11px] text-slate-500 mt-1">
                  <span>اختياري — يجب أن يكون 14 رقماً صالحاً عند إدخاله</span>
                  <span
                    className={`font-mono ${
                      nationalIdValidation.normalized.length === 14 && nationalIdValidation.isValid
                        ? 'text-emerald-600 font-bold'
                        : 'text-slate-400'
                    }`}
                  >
                    {nationalIdValidation.normalized.length} / 14
                  </span>
                </div>
                {!nationalIdValidation.isEmpty &&
                  !nationalIdValidation.isValid &&
                  (newPersonTouched.nationalId || newPersonData.nationalId.length >= 14) && (
                    <p className="mt-1 text-[11px] font-semibold text-red-600" role="alert">
                      {nationalIdValidation.error}
                    </p>
                  )}
              </div>

              {/* Phone */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  رقم الهاتف الأساسي
                </label>
                <input
                  type="tel"
                  value={newPersonData.phone}
                  onChange={(e) =>
                    setNewPersonData({
                      ...newPersonData,
                      phone: normalizeDigitsToEnglish(e.target.value).replace(/\s+/g, ''),
                    })
                  }
                  onBlur={() => {
                    setNewPersonTouched((p) => ({ ...p, phone: true }));
                    setNewPersonData((prev) => ({
                      ...prev,
                      phone: normalizeEgyptianPhone(prev.phone),
                    }));
                  }}
                  placeholder="010xxxxxxxx"
                  className={`w-full px-3 py-2 text-sm rounded-xl border focus:ring-2 text-left font-mono ${
                    !phoneValidation.isValid && newPersonTouched.phone
                      ? 'border-red-400 bg-red-50/40 focus:ring-red-500'
                      : 'border-slate-300 focus:ring-amber-500'
                  }`}
                  dir="ltr"
                />
                {!phoneValidation.isValid && newPersonTouched.phone && (
                  <p className="mt-1 text-[11px] font-semibold text-red-600" role="alert">
                    {phoneValidation.error}
                  </p>
                )}
              </div>

              {/* Address */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">العنوان</label>
                <input
                  type="text"
                  value={newPersonData.address}
                  onChange={(e) =>
                    setNewPersonData({ ...newPersonData, address: e.target.value })
                  }
                  placeholder="كفر أسعد"
                  className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 focus:ring-2 focus:ring-amber-500"
                />
              </div>

              {/* Area */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">المنطقة</label>
                <input
                  type="text"
                  value={newPersonData.area}
                  onChange={(e) =>
                    setNewPersonData({ ...newPersonData, area: e.target.value })
                  }
                  placeholder="كفر أسعد - البلد"
                  className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 focus:ring-2 focus:ring-amber-500"
                />
              </div>

              {/* Confession Father */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  أب الاعتراف
                </label>
                <input
                  type="text"
                  value={newPersonData.confessionFather}
                  onChange={(e) =>
                    setNewPersonData({
                      ...newPersonData,
                      confessionFather: e.target.value,
                    })
                  }
                  placeholder="أبونا ميخائيل"
                  className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 focus:ring-2 focus:ring-amber-500"
                />
              </div>

              {/* Occupation */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  المهنة / الدراسة
                </label>
                <input
                  type="text"
                  value={newPersonData.occupation}
                  onChange={(e) =>
                    setNewPersonData({ ...newPersonData, occupation: e.target.value })
                  }
                  placeholder="طالب / مهندس / محاسب..."
                  className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 focus:ring-2 focus:ring-amber-500"
                />
              </div>

              {/* Notes */}
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  ملاحظات عامة
                </label>
                <textarea
                  rows={2}
                  value={newPersonData.notes}
                  onChange={(e) =>
                    setNewPersonData({ ...newPersonData, notes: e.target.value })
                  }
                  className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 focus:ring-2 focus:ring-amber-500"
                  placeholder="أي بيانات خاصة أو افتقادية..."
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setActiveTab('search')}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 transition"
              >
                رجوع للبحث
              </button>
              <button
                type="submit"
                disabled={isSubmittingNewPerson}
                className="flex items-center gap-1.5 px-5 py-2.5 bg-gradient-to-r from-amber-600 to-amber-700 hover:from-amber-500 hover:to-amber-600 text-white rounded-xl text-xs sm:text-sm font-bold shadow-md transition disabled:opacity-50"
              >
                {isSubmittingNewPerson ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>جاري الحفظ...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4" />
                    <span>حفظ واعتماد هذا الشخص</span>
                  </>
                )}
              </button>
            </div>
          </form>
        )}

        {/* Modal Footer */}
        <div className="p-3 bg-slate-50 border-t border-slate-200 text-xs text-slate-500 flex items-center justify-between">
          <span>سجل أفراد كنيسة العذراء والملاك كفر أسعد</span>
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1 bg-white hover:bg-slate-200 border border-slate-300 rounded-lg text-slate-700 font-semibold"
          >
            إلغاء
          </button>
        </div>
      </div>

      {/* Central Person Delete Safety Modal (Admin Only) */}
      <ConfirmDeleteModal
        isOpen={Boolean(personToDelete)}
        safety={personDeleteSafety}
        isOnline={isOnline}
        onClose={() => setPersonToDelete(null)}
        onConfirmDelete={handleConfirmDeletePerson}
        confirmLabel="نعم، احذف الملف المركزي"
      />
    </div>
  );
};
