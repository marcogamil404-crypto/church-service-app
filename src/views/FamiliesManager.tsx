import React, { useState, useMemo } from 'react';
import { useChurch } from '../context/ChurchContext.tsx';
import { Family, FamilyMember, FamilyRelationship, Person } from '../types/church.ts';
import {
  calculateFamilyStats,
  FAMILY_RELATIONSHIP_LABELS,
  getAgeFromBirthDate,
  getFamilyRelationshipArabicLabel,
  canUserViewFamily,
  sortFamiliesInExcelOrder,
} from '../utils/churchLogic.ts';
import {
  calculateStudentAge,
  normalizeAndValidateNationalId,
  normalizeDigitsToEnglish,
  normalizeEgyptianPhone,
  validateEgyptianPhone,
} from '../utils/dataValidationLogic.ts';
import {
  Heart,
  Users,
  Search,
  Plus,
  Edit2,
  Trash2,
  Phone,
  MapPin,
  Calendar,
  Briefcase,
  Church,
  Printer,
  X,
  CheckCircle,
  AlertCircle,
  ShieldAlert,
  GraduationCap,
  Sparkles,
  Link as LinkIcon,
  Filter,
  UserPlus,
  UserCheck,
  Eye,
  Info,
  FileSpreadsheet,
} from 'lucide-react';
import { CopticCross } from '../components/CopticCross.tsx';
import { PersonSelectorModal } from '../components/PersonSelectorModal.tsx';
import { ExcelFamilyImportModal } from '../components/ExcelFamilyImportModal.tsx';
import { ConfirmDeleteModal } from '../components/ConfirmDeleteModal.tsx';
import {
  checkFamilyDeleteSafety,
  checkFamilyMemberRemoveSafety,
  DeleteCheckResult,
} from '../utils/deleteSafetyLogic.ts';

export const FamiliesManager: React.FC = () => {
  const {
    currentUser,
    families,
    students,
    stages,
    classes,
    people,
    saveFamily,
    deleteFamily,
    addFamilyMember,
    updateFamilyMember,
    removeFamilyMember,
    savePerson,
    clearAllFamiliesAndPeople,
    setActiveTab,
    isOnline,
    deviceMode,
  } = useChurch();

  const isAdmin = currentUser?.role === 'admin';
  const isSharedOffline = !isOnline && deviceMode === 'shared';

  // Search & Filter
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedAreaFilter, setSelectedAreaFilter] = useState<string>('all');

  // Modals
  const [isExcelImportOpen, setIsExcelImportOpen] = useState(false);
  const [isPersonSelectorOpen, setIsPersonSelectorOpen] = useState(false);
  const [isFamilyModalOpen, setIsFamilyModalOpen] = useState(false);
  const [editingFamily, setEditingFamily] = useState<Family | null>(null);

  const [viewingFamily, setViewingFamily] = useState<Family | null>(null);

  const [isMemberModalOpen, setIsMemberModalOpen] = useState(false);
  const [targetFamilyIdForMember, setTargetFamilyIdForMember] = useState<string | null>(null);
  const [editingMember, setEditingMember] = useState<FamilyMember | null>(null);

  const [familyToDelete, setFamilyToDelete] = useState<Family | null>(null);
  const [memberToDelete, setMemberToDelete] = useState<{ familyId: string; member: FamilyMember } | null>(null);

  // Clear existing data modal state
  const [isClearDataDialogOpen, setIsClearDataDialogOpen] = useState(false);
  const [isClearingData, setIsClearingData] = useState(false);
  const [clearDataError, setClearDataError] = useState<string | null>(null);

  // Status banners & feedback
  const [formError, setFormError] = useState<string | null>(null);
  const [pageError, setPageError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const activeViewingFamily = useMemo(() => {
    if (!viewingFamily) return null;
    return families.find((f) => f.id === viewingFamily.id) || viewingFamily;
  }, [viewingFamily, families]);

  const familyDeleteSafety: DeleteCheckResult | null = useMemo(() => {
    if (!familyToDelete) return null;
    return checkFamilyDeleteSafety(familyToDelete, { students });
  }, [familyToDelete, students]);

  const memberDeleteSafety: DeleteCheckResult | null = useMemo(() => {
    if (!memberToDelete) return null;
    const fam = families.find((f) => f.id === memberToDelete.familyId);
    return checkFamilyMemberRemoveSafety(
      memberToDelete.member,
      fam ? `عائلة ${fam.familyName}` : 'الأسرة',
      { students }
    );
  }, [memberToDelete, families, students]);

  // Family Form State
  const [familyFormData, setFamilyFormData] = useState({
    familyName: '',
    headOfHousehold: '',
    phone: '',
    secondaryPhone: '',
    address: 'كفر أسعد',
    area: 'كفر أسعد - البلد',
    confessionFather: 'أبونا ميخائيل',
    notes: '',
  });

  // Member Form State
  const [memberFormData, setMemberFormData] = useState<{
    personId: string;
    name: string;
    nationalId: string;
    relationship: FamilyRelationship;
    customRelationship: string;
    gender: 'male' | 'female';
    birthDate: string;
    phone: string;
    occupation: string;
    confessionFather: string;
    notes: string;
    studentId: string;
  }>({
    personId: '',
    name: '',
    nationalId: '',
    relationship: 'son',
    customRelationship: '',
    gender: 'male',
    birthDate: '',
    phone: '',
    occupation: '',
    confessionFather: 'أبونا ميخائيل',
    notes: '',
    studentId: '',
  });

  // Extract distinct areas for filtering
  const distinctAreas = useMemo(() => {
    const areas = new Set<string>();
    families.forEach((f) => {
      if (f.area?.trim()) {
        areas.add(f.area.trim());
      }
    });
    return Array.from(areas).sort();
  }, [families]);

  // Summary statistics
  const stats = useMemo(() => calculateFamilyStats(families), [families]);

  // Filtered families list (strictly sorted by Excel order: Inside Kafr first, then Church Care outside Kafr)
  const filteredFamilies = useMemo(() => {
    const list = families.filter((family) => {
      // Scope filter: Non-admin servants only see families belonging to their permitted service group
      if (!isAdmin) {
        if (!canUserViewFamily(currentUser, family, students, classes)) {
          return false;
        }
      }

      // Area filter
      if (selectedAreaFilter !== 'all' && family.area?.trim() !== selectedAreaFilter) {
        return false;
      }

      // Search query across family name, head of household, phone, address, area, and member names
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchFamilyName = family.familyName.toLowerCase().includes(q);
        const matchHead = family.headOfHousehold.toLowerCase().includes(q);
        const matchPhone =
          family.phone.includes(q) || (family.secondaryPhone && family.secondaryPhone.includes(q));
        const matchAddress = family.address.toLowerCase().includes(q);
        const matchArea = family.area ? family.area.toLowerCase().includes(q) : false;
        const matchMember = (family.members || []).some(
          (m) =>
            m.name.toLowerCase().includes(q) ||
            (m.phone && m.phone.includes(q)) ||
            (m.occupation && m.occupation.toLowerCase().includes(q))
        );

        if (!matchFamilyName && !matchHead && !matchPhone && !matchAddress && !matchArea && !matchMember) {
          return false;
        }
      }

      return true;
    });

    return sortFamiliesInExcelOrder(list);
  }, [families, selectedAreaFilter, searchQuery, isAdmin, currentUser, students, classes]);

  // Open Add Family Modal
  const handleOpenAddFamily = () => {
    setEditingFamily(null);
    setFormError(null);
    setFamilyFormData({
      familyName: '',
      headOfHousehold: '',
      phone: '',
      secondaryPhone: '',
      address: 'كفر أسعد',
      area: 'كفر أسعد - البلد',
      confessionFather: 'أبونا ميخائيل',
      notes: '',
    });
    setIsFamilyModalOpen(true);
  };

  // Open Edit Family Modal
  const handleOpenEditFamily = (family: Family) => {
    setEditingFamily(family);
    setFormError(null);
    setFamilyFormData({
      familyName: family.familyName,
      headOfHousehold: family.headOfHousehold,
      phone: family.phone,
      secondaryPhone: family.secondaryPhone || '',
      address: family.address,
      area: family.area || '',
      confessionFather: family.confessionFather || '',
      notes: family.notes || '',
    });
    setIsFamilyModalOpen(true);
  };

  // Submit Family Form
  const handleSubmitFamily = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const normalizedMainPhone = normalizeEgyptianPhone(familyFormData.phone);
    const mainPhoneCheck = validateEgyptianPhone(normalizedMainPhone, { required: true });
    const isUnchangedLegacyPhone =
      Boolean(editingFamily) &&
      familyFormData.phone.trim() === (editingFamily?.phone || '').trim();
    if (!isUnchangedLegacyPhone && !mainPhoneCheck.isValid) {
      setFormError(mainPhoneCheck.error || 'رقم التليفون لازم 11 رقم ويبدأ بـ 010 أو 011 أو 012 أو 015');
      return;
    }

    const normalizedSecPhone = normalizeEgyptianPhone(familyFormData.secondaryPhone);
    const secPhoneCheck = validateEgyptianPhone(normalizedSecPhone, { required: false });
    if (!secPhoneCheck.isValid) {
      setFormError(secPhoneCheck.error || 'رقم التليفون لازم 11 رقم ويبدأ بـ 010 أو 011 أو 012 أو 015');
      return;
    }

    setIsSubmitting(true);

    try {
      const res = await saveFamily({
        ...(editingFamily ? { id: editingFamily.id } : {}),
        familyName: familyFormData.familyName,
        headOfHousehold: familyFormData.headOfHousehold,
        phone: isUnchangedLegacyPhone ? familyFormData.phone : mainPhoneCheck.normalized,
        secondaryPhone: secPhoneCheck.normalized || undefined,
        address: familyFormData.address,
        area: familyFormData.area || undefined,
        confessionFather: familyFormData.confessionFather || undefined,
        notes: familyFormData.notes || undefined,
        members: editingFamily ? editingFamily.members : [],
      });

      if (!res.success) {
        setFormError(res.message);
        setIsSubmitting(false);
        return;
      }

      setIsFamilyModalOpen(false);
      setSuccessMessage(res.message);
      setPageError(null);
      setTimeout(() => setSuccessMessage(null), 4000);
    } catch (err: any) {
      setFormError(err.message || 'حدث خطأ أثناء حفظ بيانات الأسرة.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Confirm and Execute Delete Family (throws back to ConfirmDeleteModal on failure)
  const handleConfirmDeleteFamily = async () => {
    if (!familyToDelete) return;
    const res = await deleteFamily(familyToDelete.id);
    if (viewingFamily?.id === familyToDelete.id) {
      setViewingFamily(null);
    }
    setFamilyToDelete(null);
    setPageError(null);
    setSuccessMessage(res.message);
    setTimeout(() => setSuccessMessage(null), 4000);
  };

  // Open search-first Central Person Selector when adding a member
  const handleOpenAddMember = (familyId: string) => {
    setTargetFamilyIdForMember(familyId);
    setEditingMember(null);
    setFormError(null);
    setIsPersonSelectorOpen(true);
  };

  // Clear existing families and people from Firestore
  const handleClearAllData = async () => {
    setIsClearingData(true);
    setClearDataError(null);
    try {
      const res = await clearAllFamiliesAndPeople();
      setSuccessMessage(`تم بنجاح مسح ${res.deletedFamilies} أسرة و ${res.deletedPeople} فرداً من قاعدة بيانات Firestore.`);
      setIsClearDataDialogOpen(false);
      setTimeout(() => setSuccessMessage(null), 5000);
    } catch (err: any) {
      setClearDataError(err.message || 'حدث خطأ أثناء مسح البيانات.');
    } finally {
      setIsClearingData(false);
    }
  };

  const handleSelectPersonForMember = (person: Person) => {
    setFormError(null);
    // Auto-detect if this person is already a Sunday School student
    const matchedStudent = students.find(
      (s) =>
        (s.personId && s.personId === person.id) ||
        (s.nationalId && person.nationalId && s.nationalId.trim() === person.nationalId.trim()) ||
        (s.fullName && person.fullName && s.fullName.trim() === person.fullName.trim())
    );

    setMemberFormData({
      personId: person.id,
      name: person.fullName,
      nationalId: person.nationalId || '',
      relationship: person.gender === 'female' ? 'daughter' : 'son',
      customRelationship: '',
      gender: person.gender || 'male',
      birthDate: person.dateOfBirth || '',
      phone: person.phone || '',
      occupation: person.occupation || '',
      confessionFather: person.confessionFather || 'أبونا ميخائيل',
      notes: person.notes || '',
      studentId: matchedStudent ? matchedStudent.id : '',
    });
    setIsMemberModalOpen(true);
  };

  // Open Edit Member Modal
  const handleOpenEditMember = (familyId: string, member: FamilyMember) => {
    setTargetFamilyIdForMember(familyId);
    setEditingMember(member);
    setFormError(null);
    const matchedPerson = member.personId ? people.find((p) => p.id === member.personId) : null;
    setMemberFormData({
      personId: member.personId || '',
      name: member.name,
      nationalId: member.nationalId || (matchedPerson ? matchedPerson.nationalId : '') || '',
      relationship: member.relationship,
      customRelationship: member.customRelationship || '',
      gender: member.gender,
      birthDate: member.birthDate || '',
      phone: member.phone || '',
      occupation: member.occupation || '',
      confessionFather: member.confessionFather || 'أبونا ميخائيل',
      notes: member.notes || '',
      studentId: member.studentId || '',
    });
    setIsMemberModalOpen(true);
  };

  // Submit Member Form
  const handleSubmitMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetFamilyIdForMember) return;
    if (!memberFormData.name.trim()) {
      setFormError('يرجى كتابة اسم فرد الأسرة.');
      return;
    }

    const nidValidation = normalizeAndValidateNationalId(memberFormData.nationalId);
    if (!nidValidation.isEmpty && !nidValidation.isValid) {
      setFormError(nidValidation.error || 'الرقم القومي لازم يكون 14 رقم وفيه تاريخ ميلاد صحيح');
      return;
    }

    const memberPhoneCheck = validateEgyptianPhone(memberFormData.phone, { required: false });
    if (!memberPhoneCheck.isValid) {
      setFormError(memberPhoneCheck.error || 'رقم التليفون لازم 11 رقم ويبدأ بـ 010 أو 011 أو 012 أو 015');
      return;
    }

    const cleanNatId = nidValidation.isEmpty ? '' : nidValidation.normalized;
    const cleanPhone = memberPhoneCheck.normalized;

    setFormError(null);
    setIsSubmitting(true);

    try {
      let finalPersonId = memberFormData.personId;

      // Keep central person profile synchronized with member data
      if (finalPersonId) {
        await savePerson({
          id: finalPersonId,
          fullName: memberFormData.name.trim(),
          nationalId: cleanNatId,
          gender: memberFormData.gender,
          dateOfBirth: memberFormData.birthDate || undefined,
          phone: cleanPhone || undefined,
          occupation: memberFormData.occupation.trim() || undefined,
          confessionFather: memberFormData.confessionFather.trim() || undefined,
          notes: memberFormData.notes.trim() || undefined,
        });
      } else {
        // Automatically create central person profile for legacy member
        const personRes = await savePerson({
          fullName: memberFormData.name.trim(),
          nationalId: cleanNatId || undefined,
          gender: memberFormData.gender,
          dateOfBirth: memberFormData.birthDate || undefined,
          phone: cleanPhone || undefined,
          occupation: memberFormData.occupation.trim() || undefined,
          confessionFather: memberFormData.confessionFather.trim() || undefined,
          notes: memberFormData.notes.trim() || undefined,
        });
        if (personRes.success && personRes.person) {
          finalPersonId = personRes.person.id;
        }
      }

      const memberPayload: Omit<FamilyMember, 'id'> = {
        personId: finalPersonId || undefined,
        name: memberFormData.name,
        nationalId: cleanNatId || undefined,
        relationship: memberFormData.relationship,
        customRelationship:
          memberFormData.relationship === 'other' ? memberFormData.customRelationship : undefined,
        gender: memberFormData.gender,
        birthDate: memberFormData.birthDate || undefined,
        phone: cleanPhone || undefined,
        occupation: memberFormData.occupation || undefined,
        confessionFather: memberFormData.confessionFather || undefined,
        notes: memberFormData.notes || undefined,
        studentId: memberFormData.studentId || undefined,
      };

      if (editingMember) {
        await updateFamilyMember(targetFamilyIdForMember, editingMember.id, memberPayload);
        setSuccessMessage('تم تحديث بيانات فرد الأسرة والملف المركزي بنجاح.');
      } else {
        await addFamilyMember(targetFamilyIdForMember, memberPayload);
        setSuccessMessage('تمت إضافة فرد جديد إلى الأسرة وربطه بالسجل المركزي بنجاح.');
      }

      setIsMemberModalOpen(false);
      setPageError(null);
      setTimeout(() => setSuccessMessage(null), 4000);
    } catch (err: any) {
      setFormError(err.message || 'حدث خطأ أثناء حفظ بيانات الفرد.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Confirm and Execute Remove Member (throws back to ConfirmDeleteModal on failure)
  const handleConfirmRemoveMember = async () => {
    if (!memberToDelete) return;
    await removeFamilyMember(memberToDelete.familyId, memberToDelete.member.id);
    setMemberToDelete(null);
    setPageError(null);
    setSuccessMessage('تم فصل فرد الأسرة من البطاقة بنجاح (مع الإبقاء على ملفه المركزي).');
    setTimeout(() => setSuccessMessage(null), 4000);
  };

  // Print function
  const handlePrint = () => {
    window.print();
  };

  // Helper to find linked student details
  const getLinkedStudentInfo = (studentId?: string) => {
    if (!studentId) return null;
    const student = students.find((s) => s.id === studentId);
    if (!student) return null;
    const stage = stages.find((st) => st.id === student.stageId);
    const cls = classes.find((c) => c.id === student.classId);
    return {
      student,
      stageName: stage?.name || 'مرحلة غير محددة',
      className: cls?.name || 'فصل غير محدد',
    };
  };

  return (
    <div className="space-y-6 pb-12 font-sans" dir="rtl">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-slate-850 to-slate-900 rounded-2xl p-6 text-white shadow-lg border border-slate-800 relative overflow-hidden">
        <div className="absolute top-0 left-0 w-64 h-64 bg-amber-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center space-x-3 space-x-reverse">
            <div className="p-3 bg-amber-500/10 border border-amber-500/20 rounded-xl text-amber-400">
              <Heart className="w-8 h-8" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-xl sm:text-2xl font-bold text-white">سجل العائلات والأسر</h1>
                <span className="bg-amber-500/20 text-amber-300 text-xs px-2.5 py-0.5 rounded-full font-semibold border border-amber-500/30">
                  كنيسة كفر أسعد
                </span>
              </div>
              <p className="text-sm text-slate-300 mt-1">
                حصر شامل لبيانات أسر الكنيسة، أرباب الأسر، الأبناء، والروابط بمدارس الأحد والافتقاد
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={() => setIsExcelImportOpen(true)}
              disabled={!isOnline}
              type="button"
              className="flex items-center gap-1.5 px-3.5 py-2.5 bg-indigo-900/70 hover:bg-indigo-800 disabled:opacity-45 disabled:cursor-not-allowed text-indigo-100 rounded-xl text-xs sm:text-sm font-semibold transition border border-indigo-700/60 shadow-sm"
              title={!isOnline ? 'الاستيراد الجماعي من Excel متاح فقط أثناء الاتصال بالإنترنت' : 'استيراد دفتر الأسر من ملف Excel مع المعاينة والتحقق'}
            >
              <FileSpreadsheet className="w-4 h-4 text-emerald-400" />
              <span>استيراد من Excel</span>
            </button>

            <button
              onClick={handlePrint}
              type="button"
              className="flex items-center gap-1.5 px-3.5 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs sm:text-sm font-semibold transition border border-slate-700 shadow-sm"
              title="طباعة كشف الأسر الحالية"
            >
              <Printer className="w-4 h-4 text-amber-400" />
              <span>طباعة الكشف</span>
            </button>

            {isAdmin && (
              <button
                onClick={() => setActiveTab('education_review')}
                type="button"
                className="flex items-center gap-1.5 px-3.5 py-2.5 bg-indigo-950/70 hover:bg-indigo-900/90 text-indigo-200 rounded-xl text-xs sm:text-sm font-semibold transition border border-indigo-700/60 shadow-sm"
                title="مراجعة وتحديث المراحل التعليمية والدراسية لجميع الأفراد"
              >
                <GraduationCap className="w-4 h-4 text-amber-300" />
                <span>تحديث المراحل التعليمية</span>
              </button>
            )}

            {isAdmin && (
              <button
                onClick={() => {
                  setClearDataError(null);
                  setIsClearDataDialogOpen(true);
                }}
                disabled={!isOnline}
                type="button"
                className="flex items-center gap-1.5 px-3.5 py-2.5 bg-rose-950/60 hover:bg-rose-900/80 disabled:opacity-45 disabled:cursor-not-allowed text-rose-200 rounded-xl text-xs sm:text-sm font-semibold transition border border-rose-800/60 shadow-sm"
                title={!isOnline ? 'مسح كافة السجلات يتطلب اتصالاً بالإنترنت' : 'مسح كافة سجلات الأسر والأفراد من قاعدة بيانات Firestore'}
              >
                <Trash2 className="w-4 h-4 text-rose-400" />
                <span>مسح البيانات</span>
              </button>
            )}

            <button
              onClick={handleOpenAddFamily}
              disabled={isSharedOffline}
              type="button"
              title={isSharedOffline ? 'وضع الجهاز المشترك بدون إنترنت: متاح للاطلاع فقط' : undefined}
              className="flex items-center gap-1.5 px-4 py-2.5 bg-gradient-to-r from-amber-600 to-amber-700 hover:from-amber-500 hover:to-amber-600 disabled:opacity-45 disabled:cursor-not-allowed text-white rounded-xl text-xs sm:text-sm font-bold shadow-md shadow-amber-900/40 transition transform active:scale-95"
            >
              <Plus className="w-4 h-4" />
              <span>إضافة أسرة جديدة</span>
            </button>
          </div>
        </div>
      </div>

      {/* Cloud Firestore Persistence Status Banner */}
      <div className="bg-slate-850 border border-slate-750 rounded-xl p-4 text-slate-300 text-xs sm:text-sm flex items-start gap-3 shadow-sm">
        <Info className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <p className="font-semibold text-slate-200">
            حالة التخزين السحابي والتزامن اللحظي (Cloud Firestore):
          </p>
          <p className="text-slate-400 leading-relaxed">
            تم ربط إدارة الأسر بقاعدة بيانات <code className="text-amber-300 bg-slate-900 px-1 py-0.5 rounded">Cloud Firestore</code> مع تفعيل الاشتراك اللحظي والمزامنة المباشرة. تُحفظ وتُحذف السجلات سحابياً بصورة فورية مع تدقيق صلاحيات الخدام والمشرف العام. يُنصح أيضاً بالاحتفاظ بنسخ احتياطية دورية عبر زر <code className="text-amber-300 bg-slate-900 px-1 py-0.5 rounded">تصدير النسخة الاحتياطية</code>.
          </p>
        </div>
      </div>

      {/* Success Notification */}
      {successMessage && (
        <div
          role="alert"
          className="bg-emerald-50 border border-emerald-300 text-emerald-900 px-4 py-3 rounded-xl flex items-center justify-between shadow-sm animate-in fade-in"
        >
          <div className="flex items-center gap-2">
            <CheckCircle className="w-5 h-5 text-emerald-600 shrink-0" />
            <span className="font-semibold text-sm">{successMessage}</span>
          </div>
          <button
            onClick={() => setSuccessMessage(null)}
            className="text-emerald-700 hover:text-emerald-900 p-1"
            aria-label="إغلاق التنبيه"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Page Error Notification */}
      {pageError && (
        <div
          role="alert"
          className="bg-rose-50 border border-rose-300 text-rose-900 px-4 py-3 rounded-xl flex items-center justify-between shadow-sm animate-in fade-in"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="w-5 h-5 text-rose-600 shrink-0" />
            <span className="font-semibold text-sm">{pageError}</span>
          </div>
          <button
            onClick={() => setPageError(null)}
            className="text-rose-700 hover:text-rose-900 p-1"
            aria-label="إغلاق تنبيه الخطأ"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Summary Statistics Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white rounded-xl p-4 border border-slate-200 shadow-xs flex items-center justify-between">
          <div>
            <div className="text-xs text-slate-500 font-medium">إجمالي الأسر</div>
            <div className="text-2xl font-bold text-slate-900 mt-1">{stats.totalFamilies}</div>
            <div className="text-[11px] text-slate-400 mt-0.5">أسرة مسجلة</div>
          </div>
          <div className="p-3 bg-amber-50 text-amber-600 rounded-xl">
            <Heart className="w-6 h-6" />
          </div>
        </div>

        <div className="bg-white rounded-xl p-4 border border-slate-200 shadow-xs flex items-center justify-between">
          <div>
            <div className="text-xs text-slate-500 font-medium">إجمالي أفراد الأسر</div>
            <div className="text-2xl font-bold text-slate-900 mt-1">{stats.totalMembers}</div>
            <div className="text-[11px] text-slate-400 mt-0.5">فرد ومخدوم</div>
          </div>
          <div className="p-3 bg-blue-50 text-blue-600 rounded-xl">
            <Users className="w-6 h-6" />
          </div>
        </div>

        <div className="bg-white rounded-xl p-4 border border-slate-200 shadow-xs flex items-center justify-between">
          <div>
            <div className="text-xs text-slate-500 font-medium">أعضاء مسجل تاريخ ميلادهم</div>
            <div className="text-2xl font-bold text-slate-900 mt-1">{stats.membersWithBirthDate}</div>
            <div className="text-[11px] text-slate-400 mt-0.5">
              {stats.totalMembers > 0
                ? `${Math.round((stats.membersWithBirthDate / stats.totalMembers) * 100)}% من الأفراد`
                : '0%'}
            </div>
          </div>
          <div className="p-3 bg-emerald-50 text-emerald-600 rounded-xl">
            <Calendar className="w-6 h-6" />
          </div>
        </div>

        <div className="bg-white rounded-xl p-4 border border-slate-200 shadow-xs flex items-center justify-between">
          <div>
            <div className="text-xs text-slate-500 font-medium">المناطق السكنية</div>
            <div className="text-2xl font-bold text-slate-900 mt-1">{stats.areasCount}</div>
            <div className="text-[11px] text-slate-400 mt-0.5">مناطق موزعة</div>
          </div>
          <div className="p-3 bg-purple-50 text-purple-600 rounded-xl">
            <MapPin className="w-6 h-6" />
          </div>
        </div>
      </div>

      {/* Search & Area Filter Bar */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="بحث باسم العائلة، رب الأسرة، اسم الفرد، الهاتف، العنوان، المنطقة..."
            className="w-full pr-10 pl-4 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500 focus:bg-white transition"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery('')}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Filter className="w-4 h-4 text-slate-400 shrink-0" />
          <span className="text-xs text-slate-500 font-medium whitespace-nowrap">المنطقة:</span>
          <select
            value={selectedAreaFilter}
            onChange={(e) => setSelectedAreaFilter(e.target.value)}
            className="text-xs sm:text-sm bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-slate-700 focus:outline-none focus:ring-2 focus:ring-amber-500"
          >
            <option value="all">كل المناطق ({families.length})</option>
            {distinctAreas.map((area) => (
              <option key={area} value={area}>
                {area}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Families List / Table */}
      {filteredFamilies.length === 0 ? (
        <div className="bg-white rounded-xl p-12 text-center border border-slate-200 shadow-xs">
          <div className="w-16 h-16 mx-auto mb-4 bg-amber-50 rounded-full flex items-center justify-center text-amber-600">
            <Heart className="w-8 h-8" />
          </div>
          <h3 className="text-lg font-bold text-slate-800 mb-1">
            {searchQuery || selectedAreaFilter !== 'all'
              ? 'لم يتم العثور على أسر مطابقة للبحث'
              : 'لا توجد أسر مسجلة حالياً'}
          </h3>
          <p className="text-sm text-slate-500 max-w-md mx-auto mb-6">
            {searchQuery || selectedAreaFilter !== 'all'
              ? 'جرّب تعديل كلمات البحث أو اختيار «كل المناطق» لعرض جميع الأسر.'
              : 'ابدأ بتسجيل أول أسرة في كنيسة كفر أسعد لإدارة أفرادها وربطهم بمدارس الأحد والافتقاد.'}
          </p>
          <button
            onClick={handleOpenAddFamily}
            type="button"
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-sm font-semibold transition"
          >
            <Plus className="w-4 h-4 text-amber-400" />
            <span>تسجيل أسرة جديدة</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredFamilies.map((family) => {
            const memberCount = (family.members || []).length;
            const linkedStudentsCount = (family.members || []).filter((m) => m.studentId).length;

            return (
              <div
                key={family.id}
                className="bg-white rounded-xl border border-slate-200 hover:border-amber-400/60 transition shadow-xs hover:shadow-md flex flex-col overflow-hidden group"
              >
                {/* Card Header */}
                <div className="p-4 bg-slate-50/70 border-b border-slate-100 flex items-start justify-between gap-2">
                  <div className="flex items-center space-x-2.5 space-x-reverse min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-600 flex items-center justify-center font-bold text-sm shrink-0">
                      <Heart className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <h4 className="font-bold text-slate-900 text-base truncate group-hover:text-amber-700 transition">
                        عائلة {family.familyName}
                      </h4>
                      <p className="text-xs text-slate-500 truncate">
                        رب الأسرة: <span className="text-slate-800 font-semibold">{family.headOfHousehold}</span>
                      </p>
                    </div>
                  </div>

                  <span className="bg-slate-100 text-slate-600 text-xs px-2.5 py-1 rounded-full font-semibold border border-slate-200 shrink-0">
                    {memberCount} {memberCount === 1 ? 'فرد' : 'أفراد'}
                  </span>
                </div>

                {/* Card Body */}
                <div className="p-4 space-y-2.5 text-xs text-slate-600 flex-1">
                  <div className="flex items-center gap-2">
                    <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span className="font-mono text-slate-800 font-medium" dir="ltr">
                      {family.phone}
                    </span>
                    {family.secondaryPhone && (
                      <span className="text-slate-400 font-mono text-[11px]" dir="ltr">
                        • {family.secondaryPhone}
                      </span>
                    )}
                  </div>

                  <div className="flex items-start gap-2">
                    <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                    <span className="line-clamp-1">
                      {family.address} {family.area ? `(${family.area})` : ''}
                    </span>
                  </div>

                  {family.confessionFather && (
                    <div className="flex items-center gap-2 text-slate-500">
                      <Church className="w-3.5 h-3.5 text-amber-600/80 shrink-0" />
                      <span>أب الاعتراف: {family.confessionFather}</span>
                    </div>
                  )}

                  {/* Members badges preview */}
                  {memberCount > 0 && (
                    <div className="pt-2 border-t border-slate-100">
                      <div className="text-[11px] text-slate-400 mb-1.5 font-medium">أفراد الأسرة:</div>
                      <div className="flex flex-wrap gap-1">
                        {family.members.slice(0, 4).map((m) => {
                          const mNatId = m.nationalId || (m.personId ? people.find((p) => p.id === m.personId)?.nationalId : undefined);
                          return (
                            <span
                              key={m.id}
                              className="bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] px-2 py-0.5 rounded-md flex items-center gap-1"
                            >
                              <span>{m.name}</span>
                              {mNatId && (
                                <span className="font-mono text-[10px] text-slate-500" dir="ltr">
                                  [{mNatId}]
                                </span>
                              )}
                              <span className="text-slate-400">
                                ({getFamilyRelationshipArabicLabel(m.relationship, m.customRelationship)})
                              </span>
                            </span>
                          );
                        })}
                        {memberCount > 4 && (
                          <span className="text-[10px] text-slate-400 px-1 py-0.5 font-medium">
                            +{memberCount - 4} آخرين
                          </span>
                        )}
                      </div>
                    </div>
                  )}

                  {linkedStudentsCount > 0 && (
                    <div className="flex items-center gap-1 text-[11px] text-amber-700 bg-amber-50/80 px-2.5 py-1 rounded-md border border-amber-200/50">
                      <GraduationCap className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                      <span>
                        {linkedStudentsCount}{' '}
                        {linkedStudentsCount === 1 ? 'مخدوم مرتبط بمدارس الأحد' : 'مخدومين مرتبطين بمدارس الأحد'}
                      </span>
                    </div>
                  )}
                </div>

                {/* Card Actions Footer */}
                <div className="p-3 bg-slate-50/50 border-t border-slate-100 flex items-center justify-between gap-1 text-xs">
                  <button
                    onClick={() => setViewingFamily(family)}
                    type="button"
                    className="flex-1 flex items-center justify-center gap-1.5 py-1.5 px-3 bg-white hover:bg-slate-100 text-slate-700 font-semibold rounded-lg border border-slate-200 transition"
                  >
                    <Eye className="w-3.5 h-3.5 text-slate-500" />
                    <span>التفاصيل والأفراد</span>
                  </button>

                  <button
                    onClick={() => handleOpenAddMember(family.id)}
                    type="button"
                    className="p-1.5 bg-amber-50 hover:bg-amber-100 text-amber-700 rounded-lg transition"
                    title="إضافة فرد جديد للأسرة"
                  >
                    <UserPlus className="w-4 h-4" />
                  </button>

                  <button
                    onClick={() => handleOpenEditFamily(family)}
                    type="button"
                    className="p-1.5 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-lg transition"
                    title="تعديل بيانات الأسرة"
                  >
                    <Edit2 className="w-4 h-4" />
                  </button>

                  {isAdmin && (
                    <button
                      onClick={() => setFamilyToDelete(family)}
                      disabled={!isOnline}
                      type="button"
                      className="p-1.5 bg-rose-50 hover:bg-rose-100 disabled:opacity-40 disabled:cursor-not-allowed text-rose-600 rounded-lg transition"
                      title={!isOnline ? 'حذف الأسرة يتطلب اتصالاً بالإنترنت' : 'حذف الأسرة (صلاحية المشرف العام فقط)'}
                      aria-label={`حذف أسرة ${family.familyName}`}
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

      {/* ================= MODAL: Add / Edit Family ================= */}
      {isFamilyModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs animate-in fade-in"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-2xl max-w-lg w-full shadow-2xl border border-slate-200 overflow-hidden max-h-[90vh] flex flex-col">
            <div className="p-5 bg-gradient-to-r from-slate-900 to-slate-800 text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-amber-500/20 text-amber-400 rounded-lg border border-amber-500/30">
                  <Heart className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-base">
                    {editingFamily ? 'تعديل بيانات الأسرة' : 'تسجيل أسرة كنسية جديدة'}
                  </h3>
                  <p className="text-xs text-slate-300">
                    كنيسة السيدة العذراء والملاك ميخائيل بكفر أسعد
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsFamilyModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-white rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitFamily} className="p-6 space-y-4 overflow-y-auto flex-1 text-sm">
              {formError && (
                <div className="p-3 bg-rose-50 border border-rose-200 text-rose-800 rounded-lg text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
                  <span>{formError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    اسم العائلة / اللقب <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={familyFormData.familyName}
                    onChange={(e) =>
                      setFamilyFormData((p) => ({ ...p, familyName: e.target.value }))
                    }
                    placeholder="مثال: جميل، ميخائيل، أسعد..."
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg focus:ring-2 focus:ring-amber-500 focus:bg-white text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    اسم رب الأسرة <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={familyFormData.headOfHousehold}
                    onChange={(e) =>
                      setFamilyFormData((p) => ({ ...p, headOfHousehold: e.target.value }))
                    }
                    placeholder="مثال: ماركو جميل حنا"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg focus:ring-2 focus:ring-amber-500 focus:bg-white text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    رقم الهاتف الأساسي <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="tel"
                    required
                    value={familyFormData.phone}
                    onChange={(e) =>
                      setFamilyFormData((p) => ({
                        ...p,
                        phone: normalizeDigitsToEnglish(e.target.value).replace(/\s+/g, ''),
                      }))
                    }
                    onBlur={() =>
                      setFamilyFormData((p) => ({
                        ...p,
                        phone: normalizeEgyptianPhone(p.phone),
                      }))
                    }
                    placeholder="مثال: 01223456789"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg focus:ring-2 focus:ring-amber-500 focus:bg-white text-sm font-mono"
                    dir="ltr"
                  />
                  {familyFormData.phone &&
                    !(Boolean(editingFamily) && familyFormData.phone.trim() === (editingFamily?.phone || '').trim()) &&
                    !validateEgyptianPhone(familyFormData.phone, { required: true }).isValid && (
                      <p className="mt-1 text-[11px] font-semibold text-red-600">
                        {validateEgyptianPhone(familyFormData.phone, { required: true }).error}
                      </p>
                    )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    رقم هاتف إضافي (اختياري)
                  </label>
                  <input
                    type="tel"
                    value={familyFormData.secondaryPhone}
                    onChange={(e) =>
                      setFamilyFormData((p) => ({
                        ...p,
                        secondaryPhone: normalizeDigitsToEnglish(e.target.value).replace(/\s+/g, ''),
                      }))
                    }
                    onBlur={() =>
                      setFamilyFormData((p) => ({
                        ...p,
                        secondaryPhone: normalizeEgyptianPhone(p.secondaryPhone),
                      }))
                    }
                    placeholder="مثال: 01012345678"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg focus:ring-2 focus:ring-amber-500 focus:bg-white text-sm font-mono"
                    dir="ltr"
                  />
                  {familyFormData.secondaryPhone &&
                    !validateEgyptianPhone(familyFormData.secondaryPhone, { required: false }).isValid && (
                      <p className="mt-1 text-[11px] font-semibold text-red-600">
                        {validateEgyptianPhone(familyFormData.secondaryPhone, { required: false }).error}
                      </p>
                    )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    المنطقة السكنية (اختياري)
                  </label>
                  <input
                    type="text"
                    value={familyFormData.area}
                    onChange={(e) => setFamilyFormData((p) => ({ ...p, area: e.target.value }))}
                    placeholder="مثال: كفر أسعد - البحر، المحلة، القرية..."
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg focus:ring-2 focus:ring-amber-500 focus:bg-white text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    أب الاعتراف (اختياري)
                  </label>
                  <input
                    type="text"
                    value={familyFormData.confessionFather}
                    onChange={(e) =>
                      setFamilyFormData((p) => ({ ...p, confessionFather: e.target.value }))
                    }
                    placeholder="مثال: أبونا ميخائيل"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg focus:ring-2 focus:ring-amber-500 focus:bg-white text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  العنوان بالتفصيل <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={familyFormData.address}
                  onChange={(e) => setFamilyFormData((p) => ({ ...p, address: e.target.value }))}
                  placeholder="الشارع، العلامة المميزة، رقم المنزل..."
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg focus:ring-2 focus:ring-amber-500 focus:bg-white text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  ملاحظات كنسية / رعوية (اختياري)
                </label>
                <textarea
                  rows={2}
                  value={familyFormData.notes}
                  onChange={(e) => setFamilyFormData((p) => ({ ...p, notes: e.target.value }))}
                  placeholder="ملاحظات حول ظروف الأسرة أو مواعيد الزيارة المفضلة..."
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg focus:ring-2 focus:ring-amber-500 focus:bg-white text-sm"
                />
              </div>

              <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsFamilyModalOpen(false)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold transition"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-5 py-2 bg-gradient-to-r from-amber-600 to-amber-700 hover:from-amber-500 hover:to-amber-600 text-white rounded-lg text-xs font-bold transition shadow-sm disabled:opacity-50"
                >
                  {isSubmitting ? 'جاري الحفظ...' : editingFamily ? 'تحديث البيانات' : 'حفظ الأسرة'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= MODAL: Family Details & Members List ================= */}
      {activeViewingFamily && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/70 backdrop-blur-xs animate-in fade-in"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-2xl max-w-3xl w-full shadow-2xl border border-slate-200 overflow-hidden max-h-[92vh] flex flex-col">
            {/* Modal Header */}
            <div className="p-5 bg-gradient-to-r from-slate-900 via-slate-850 to-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="p-2.5 bg-amber-500/20 text-amber-400 rounded-xl border border-amber-500/30">
                  <Heart className="w-6 h-6" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="font-bold text-lg text-white">عائلة {activeViewingFamily.familyName}</h3>
                    <span className="text-xs bg-amber-500/20 text-amber-300 px-2 py-0.5 rounded-full border border-amber-500/30">
                      كفر أسعد
                    </span>
                  </div>
                  <p className="text-xs text-slate-300">
                    رب الأسرة: <span className="font-semibold text-white">{activeViewingFamily.headOfHousehold}</span>
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={handlePrint}
                  type="button"
                  className="p-2 text-slate-300 hover:text-white bg-slate-800 rounded-lg hover:bg-slate-700 transition"
                  title="طباعة بطاقة الأسرة"
                >
                  <Printer className="w-4 h-4 text-amber-400" />
                </button>
                <button
                  onClick={() => setViewingFamily(null)}
                  className="p-2 text-slate-400 hover:text-white rounded-lg"
                  aria-label="إغلاق تفاصيل الأسرة"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Modal Content */}
            <div className="p-6 space-y-6 overflow-y-auto flex-1 text-sm">
              {/* Quick Info Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 p-4 bg-slate-50 rounded-xl border border-slate-200 text-xs">
                <div>
                  <span className="text-slate-400 block mb-0.5">الهاتف الأساسي:</span>
                  <span className="font-semibold text-slate-800 font-mono" dir="ltr">
                    {activeViewingFamily.phone}
                  </span>
                </div>
                {activeViewingFamily.secondaryPhone && (
                  <div>
                    <span className="text-slate-400 block mb-0.5">الهاتف الإضافي:</span>
                    <span className="font-semibold text-slate-800 font-mono" dir="ltr">
                      {activeViewingFamily.secondaryPhone}
                    </span>
                  </div>
                )}
                <div>
                  <span className="text-slate-400 block mb-0.5">المنطقة / الحي:</span>
                  <span className="font-semibold text-slate-800">
                    {activeViewingFamily.area || 'غير محدد'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block mb-0.5">أب الاعتراف:</span>
                  <span className="font-semibold text-slate-800">
                    {activeViewingFamily.confessionFather || 'أبونا ميخائيل'}
                  </span>
                </div>
                <div className="sm:col-span-2 md:col-span-4 mt-1 pt-2 border-t border-slate-200">
                  <span className="text-slate-400 block mb-0.5">العنوان بالتفصيل:</span>
                  <span className="font-semibold text-slate-800">{activeViewingFamily.address}</span>
                </div>
                {activeViewingFamily.notes && (
                  <div className="sm:col-span-2 md:col-span-4 pt-1">
                    <span className="text-slate-400 block mb-0.5">ملاحظات رعوية:</span>
                    <span className="text-slate-700 italic">{activeViewingFamily.notes}</span>
                  </div>
                )}
              </div>

              {/* Members Section Header */}
              <div className="flex items-center justify-between pt-2">
                <div className="flex items-center gap-2">
                  <Users className="w-5 h-5 text-amber-600" />
                  <h4 className="font-bold text-slate-900 text-base">
                    أفراد الأسرة ({(activeViewingFamily.members || []).length})
                  </h4>
                </div>
                <button
                  onClick={() => handleOpenAddMember(activeViewingFamily.id)}
                  disabled={isSharedOffline}
                  type="button"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-amber-50 hover:bg-amber-100 disabled:opacity-45 disabled:cursor-not-allowed text-amber-800 text-xs font-bold rounded-lg border border-amber-300 transition"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>إضافة فرد للأسرة</span>
                </button>
              </div>

              {/* Members List */}
              {(!activeViewingFamily.members || activeViewingFamily.members.length === 0) ? (
                <div className="p-8 text-center bg-slate-50 rounded-xl border border-dashed border-slate-300 text-slate-500">
                  <Users className="w-8 h-8 mx-auto text-slate-300 mb-2" />
                  <p className="font-semibold text-sm">لم يتم تسجيل أفراد لهذه الأسرة بعد</p>
                  <p className="text-xs text-slate-400 mt-1">
                    أضف الزوجة، الأبناء، والجدود لربطهم وتحديد أعمارهم ومدارس الأحد
                  </p>
                  <button
                    onClick={() => handleOpenAddMember(activeViewingFamily.id)}
                    disabled={isSharedOffline}
                    type="button"
                    className="mt-3 px-4 py-2 bg-slate-800 hover:bg-slate-700 disabled:opacity-45 text-white rounded-lg text-xs font-semibold"
                  >
                    إضافة أول فرد
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  {activeViewingFamily.members.map((member) => {
                    const age = member.birthDate ? getAgeFromBirthDate(member.birthDate) : null;
                    const linked = getLinkedStudentInfo(member.studentId);

                    return (
                      <div
                        key={member.id}
                        className="bg-white p-4 rounded-xl border border-slate-200 hover:border-slate-300 transition shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="space-y-1.5 min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-bold text-slate-900 text-sm">{member.name}</span>
                            {(member.nationalId || (member.personId && people.find((p) => p.id === member.personId)?.nationalId)) && (
                              <span
                                className="bg-slate-100 text-slate-800 text-[11px] font-mono px-2 py-0.5 rounded-md border border-slate-200"
                                dir="ltr"
                              >
                                الرقم القومي: {member.nationalId || people.find((p) => p.id === member.personId)?.nationalId}
                              </span>
                            )}
                            <span className="bg-amber-100 text-amber-900 text-[11px] font-semibold px-2 py-0.5 rounded-md">
                              {getFamilyRelationshipArabicLabel(
                                member.relationship,
                                member.customRelationship
                              )}
                            </span>
                            <span className="text-[11px] text-slate-500 bg-slate-100 px-2 py-0.5 rounded-md">
                              {member.gender === 'male' ? 'ذكر' : 'أنثى'}
                            </span>
                            {age !== null && (
                              <span className="text-[11px] text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md font-semibold border border-emerald-200">
                                {age} {age === 1 ? 'سنة' : 'سنوات'}
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                            {member.birthDate && (
                              <span className="flex items-center gap-1">
                                <Calendar className="w-3 h-3 text-slate-400" />
                                <span>الميلاد: {member.birthDate}</span>
                              </span>
                            )}
                            {member.phone && (
                              <span className="flex items-center gap-1 font-mono" dir="ltr">
                                <Phone className="w-3 h-3 text-slate-400" />
                                <span>{member.phone}</span>
                              </span>
                            )}
                            {member.occupation && (
                              <span className="flex items-center gap-1">
                                <Briefcase className="w-3 h-3 text-slate-400" />
                                <span>{member.occupation}</span>
                              </span>
                            )}
                          </div>

                          {/* Linked Sunday School Student details */}
                          {linked && (
                            <div className="flex items-center gap-1.5 text-xs text-blue-800 bg-blue-50/80 px-2.5 py-1 rounded-md border border-blue-200/60 mt-1">
                              <GraduationCap className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                              <span>
                                مخدوم في مدارس الأحد:{' '}
                                <strong className="font-semibold text-blue-900">
                                  {linked.student.fullName}
                                </strong>{' '}
                                ({linked.stageName} - {linked.className})
                              </span>
                            </div>
                          )}

                          {member.notes && (
                            <p className="text-xs text-slate-600 italic bg-slate-50 p-1.5 rounded">
                              ملاحظات: {member.notes}
                            </p>
                          )}
                        </div>

                        {/* Member Action buttons */}
                        <div className="flex items-center gap-1 shrink-0 self-end sm:self-center">
                          <button
                            onClick={() => handleOpenEditMember(activeViewingFamily.id, member)}
                            disabled={isSharedOffline}
                            type="button"
                            className="p-1.5 bg-slate-100 hover:bg-slate-200 disabled:opacity-40 text-slate-600 rounded-lg transition"
                            title="تعديل بيانات الفرد"
                            aria-label={`تعديل بيانات ${member.name}`}
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() =>
                              setMemberToDelete({ familyId: activeViewingFamily.id, member })
                            }
                            disabled={isSharedOffline}
                            type="button"
                            className="p-1.5 bg-rose-50 hover:bg-rose-100 disabled:opacity-40 text-rose-600 rounded-lg transition"
                            title={isSharedOffline ? 'وضع الجهاز المشترك بدون إنترنت: متاح للاطلاع فقط' : 'فصل الفرد من بطاقة الأسرة'}
                            aria-label={`فصل ${member.name} من الأسرة`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="p-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs">
              <span className="text-slate-500">
                تاريخ التسجيل: {activeViewingFamily.createdAt || 'غير محدد'}
                {activeViewingFamily.updatedAt ? ` • آخر تعديل: ${activeViewingFamily.updatedAt}` : ''}
              </span>
              <button
                type="button"
                onClick={() => setViewingFamily(null)}
                className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-white rounded-lg font-semibold transition"
              >
                إغلاق
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL: Add / Edit Family Member ================= */}
      {isMemberModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs animate-in fade-in"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-2xl max-w-lg w-full shadow-2xl border border-slate-200 overflow-hidden max-h-[90vh] flex flex-col">
            <div className="p-5 bg-gradient-to-r from-slate-900 to-slate-800 text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-amber-500/20 text-amber-400 rounded-lg border border-amber-500/30">
                  <UserPlus className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-base">
                    {editingMember ? 'تعديل بيانات فرد الأسرة' : 'إضافة فرد جديد للأسرة'}
                  </h3>
                  <p className="text-xs text-slate-300">
                    كنيسة السيدة العذراء والملاك ميخائيل - كفر أسعد
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsMemberModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-white rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitMember} className="p-6 space-y-4 overflow-y-auto flex-1 text-sm">
              {formError && (
                <div className="p-3 bg-rose-50 border border-rose-200 text-rose-800 rounded-lg text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
                  <span>{formError}</span>
                </div>
              )}

              {/* Central Person Link Status Banner */}
              {memberFormData.personId ? (
                <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-900 text-xs flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <UserCheck className="w-4 h-4 text-indigo-600 shrink-0" />
                    <div>
                      <span className="font-bold">مرتبط بالملف المركزي للأفراد:</span>
                      <span className="text-[11px] text-indigo-700 mr-2 font-mono">
                        (كود: {memberFormData.personId.substring(0, 10)}...)
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsPersonSelectorOpen(true)}
                    className="text-[11px] font-bold text-indigo-700 hover:underline px-2.5 py-1 rounded-lg bg-indigo-100/70"
                  >
                    تغيير أو اختيار فرد آخر
                  </button>
                </div>
              ) : (
                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-600 text-xs flex items-center justify-between">
                  <span>غير مرتبط بملف مركزي محدد (سيتم ربطه وتوثيقه تلقائياً عند الحفظ).</span>
                  <button
                    type="button"
                    onClick={() => setIsPersonSelectorOpen(true)}
                    className="text-[11px] font-bold text-amber-700 hover:underline px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200"
                  >
                    اختيار من قاعدة الأفراد
                  </button>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  الاسم بالكامل <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={memberFormData.name}
                  onChange={(e) => setMemberFormData((p) => ({ ...p, name: e.target.value }))}
                  placeholder="مثال: يوسف ماركو جميل"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg focus:ring-2 focus:ring-amber-500 focus:bg-white text-sm"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-semibold text-slate-700">
                    الرقم القومي (14 رقماً - اختياري)
                  </label>
                  <span
                    className={`text-[11px] font-mono ${
                      normalizeAndValidateNationalId(memberFormData.nationalId).isValid &&
                      memberFormData.nationalId.length === 14
                        ? 'text-emerald-600 font-bold'
                        : 'text-slate-400'
                    }`}
                  >
                    {normalizeDigitsToEnglish(memberFormData.nationalId).length} / 14
                  </span>
                </div>
                <input
                  type="text"
                  maxLength={20}
                  dir="ltr"
                  value={memberFormData.nationalId}
                  onChange={(e) =>
                    setMemberFormData((p) => ({
                      ...p,
                      nationalId: normalizeDigitsToEnglish(e.target.value).replace(/\s+/g, ''),
                    }))
                  }
                  placeholder="29901011600123"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg focus:ring-2 focus:ring-amber-500 focus:bg-white text-sm font-mono tracking-wider"
                />
                {memberFormData.nationalId &&
                  !normalizeAndValidateNationalId(memberFormData.nationalId).isValid && (
                    <p className="mt-1 text-[11px] font-semibold text-red-600">
                      {normalizeAndValidateNationalId(memberFormData.nationalId).error}
                    </p>
                  )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    صلة القرابة <span className="text-rose-500">*</span>
                  </label>
                  <select
                    value={memberFormData.relationship}
                    onChange={(e) =>
                      setMemberFormData((p) => ({
                        ...p,
                        relationship: e.target.value as FamilyRelationship,
                      }))
                    }
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg focus:ring-2 focus:ring-amber-500 focus:bg-white text-sm"
                  >
                    <option value="father">أب (رب الأسرة)</option>
                    <option value="mother">أم</option>
                    <option value="son">ابن</option>
                    <option value="daughter">ابنة</option>
                    <option value="grandfather">جد</option>
                    <option value="grandmother">جدة</option>
                    <option value="brother">أخ</option>
                    <option value="sister">أخت</option>
                    <option value="uncle">عم / خال</option>
                    <option value="aunt">عمة / خالة</option>
                    <option value="other">صلة أخرى (تحديد يدوي)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    النوع <span className="text-rose-500">*</span>
                  </label>
                  <div className="flex items-center gap-4 py-2">
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="radio"
                        name="gender"
                        value="male"
                        checked={memberFormData.gender === 'male'}
                        onChange={() => setMemberFormData((p) => ({ ...p, gender: 'male' }))}
                        className="text-amber-600 focus:ring-amber-500"
                      />
                      <span>ذكر</span>
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="radio"
                        name="gender"
                        value="female"
                        checked={memberFormData.gender === 'female'}
                        onChange={() => setMemberFormData((p) => ({ ...p, gender: 'female' }))}
                        className="text-amber-600 focus:ring-amber-500"
                      />
                      <span>أنثى</span>
                    </label>
                  </div>
                </div>
              </div>

              {/* Custom Relationship input if "other" is selected */}
              {memberFormData.relationship === 'other' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    تحديد صلة القرابة الأخرى <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={memberFormData.customRelationship}
                    onChange={(e) =>
                      setMemberFormData((p) => ({ ...p, customRelationship: e.target.value }))
                    }
                    placeholder="مثال: ابن أخ، زوجة ابن، حفيد..."
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg focus:ring-2 focus:ring-amber-500 focus:bg-white text-sm"
                  />
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    تاريخ الميلاد
                  </label>
                  <input
                    type="date"
                    value={memberFormData.birthDate}
                    onChange={(e) =>
                      setMemberFormData((p) => ({ ...p, birthDate: e.target.value }))
                    }
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg focus:ring-2 focus:ring-amber-500 focus:bg-white text-sm font-mono"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    العمر التلقائي (للقراءة فقط)
                  </label>
                  <input
                    type="text"
                    readOnly
                    value={(() => {
                      const info = calculateStudentAge({
                        nationalId: memberFormData.nationalId,
                        birthDate: memberFormData.birthDate,
                      });
                      return info.age !== null ? `${info.age} سنة` : 'غير محدد';
                    })()}
                    className="w-full px-3 py-2 bg-slate-100 border border-slate-200 rounded-lg text-sm font-semibold text-slate-700 cursor-not-allowed"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    رقم الهاتف الخاص بالفرد
                  </label>
                  <input
                    type="tel"
                    value={memberFormData.phone}
                    onChange={(e) =>
                      setMemberFormData((p) => ({
                        ...p,
                        phone: normalizeDigitsToEnglish(e.target.value).replace(/\s+/g, ''),
                      }))
                    }
                    onBlur={() =>
                      setMemberFormData((p) => ({
                        ...p,
                        phone: normalizeEgyptianPhone(p.phone),
                      }))
                    }
                    placeholder="مثال: 01234567890"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg focus:ring-2 focus:ring-amber-500 focus:bg-white text-sm font-mono"
                    dir="ltr"
                  />
                  {memberFormData.phone &&
                    !validateEgyptianPhone(memberFormData.phone, { required: false }).isValid && (
                      <p className="mt-1 text-[11px] font-semibold text-red-600">
                        {validateEgyptianPhone(memberFormData.phone, { required: false }).error}
                      </p>
                    )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    المهنة / الصف الدراسي
                  </label>
                  <input
                    type="text"
                    value={memberFormData.occupation}
                    onChange={(e) =>
                      setMemberFormData((p) => ({ ...p, occupation: e.target.value }))
                    }
                    placeholder="مثال: مهندس، طالب بالصف الرابع..."
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg focus:ring-2 focus:ring-amber-500 focus:bg-white text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    أب الاعتراف الخاص
                  </label>
                  <input
                    type="text"
                    value={memberFormData.confessionFather}
                    onChange={(e) =>
                      setMemberFormData((p) => ({ ...p, confessionFather: e.target.value }))
                    }
                    placeholder="مثال: أبونا ميخائيل"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg focus:ring-2 focus:ring-amber-500 focus:bg-white text-sm"
                  />
                </div>
              </div>

              {/* Optional linking to Sunday School student */}
              <div className="p-3 bg-blue-50/70 border border-blue-200 rounded-xl space-y-2">
                <div className="flex items-center gap-2">
                  <LinkIcon className="w-4 h-4 text-blue-600" />
                  <label className="block text-xs font-bold text-blue-900">
                    ربط اختياري بسجل مخدوم في مدارس الأحد
                  </label>
                </div>
                <p className="text-[11px] text-blue-700 leading-relaxed">
                  إذا كان هذا الفرد مسجلاً بالفعل في مدارس الأحد، يمكنك ربطه لعرض مرحلته وفصله دون إنشاء سجل مكرر أو تعديل بياناته.
                </p>
                <select
                  value={memberFormData.studentId}
                  onChange={(e) =>
                    setMemberFormData((p) => ({ ...p, studentId: e.target.value }))
                  }
                  className="w-full px-3 py-2 bg-white border border-blue-300 rounded-lg focus:ring-2 focus:ring-blue-500 text-xs sm:text-sm text-slate-800"
                >
                  <option value="">-- بدون ربط بمدارس الأحد --</option>
                  {students.map((st) => {
                    const stg = stages.find((s) => s.id === st.stageId);
                    const cls = classes.find((c) => c.id === st.classId);
                    return (
                      <option key={st.id} value={st.id}>
                        {st.fullName} ({stg?.name || 'مرحلة'} - {cls?.name || 'فصل'})
                      </option>
                    );
                  })}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  ملاحظات خاصة بالفرد (اختياري)
                </label>
                <input
                  type="text"
                  value={memberFormData.notes}
                  onChange={(e) => setMemberFormData((p) => ({ ...p, notes: e.target.value }))}
                  placeholder="ملاحظات صحية، روحية، أو دراسية..."
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg focus:ring-2 focus:ring-amber-500 focus:bg-white text-sm"
                />
              </div>

              <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsMemberModalOpen(false)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold transition"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-5 py-2 bg-gradient-to-r from-amber-600 to-amber-700 hover:from-amber-500 hover:to-amber-600 text-white rounded-lg text-xs font-bold transition shadow-sm disabled:opacity-50"
                >
                  {isSubmitting ? 'جاري الحفظ...' : editingMember ? 'تحديث الفرد' : 'إضافة الفرد'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= MODAL: Confirm Delete Family (Admin Only) ================= */}
      <ConfirmDeleteModal
        isOpen={Boolean(familyToDelete)}
        safety={familyDeleteSafety}
        isOnline={isOnline}
        onClose={() => setFamilyToDelete(null)}
        onConfirmDelete={handleConfirmDeleteFamily}
        confirmLabel="نعم، احذف بطاقة الأسرة"
      />

      {/* ================= MODAL: Confirm Remove Member ================= */}
      <ConfirmDeleteModal
        isOpen={Boolean(memberToDelete)}
        safety={memberDeleteSafety}
        isOnline={isOnline}
        onClose={() => setMemberToDelete(null)}
        onConfirmDelete={handleConfirmRemoveMember}
        confirmLabel="نعم، إزالة الفرد من البطاقة"
      />

      {/* ================= MODAL: Confirm Clear All Families & People (Admin Only) ================= */}
      {isClearDataDialogOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-xs animate-in fade-in"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-rose-200 text-center space-y-4">
            <div className="w-14 h-14 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center mx-auto shadow-inner">
              <ShieldAlert className="w-8 h-8" />
            </div>

            <div className="space-y-2">
              <h3 className="font-bold text-lg text-slate-900">مسح كافة بيانات الأسر والأفراد</h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                هل أنت متأكد من رغبتك في حذف جميع المستندات في مجموعتي{' '}
                <code className="text-rose-700 bg-rose-50 px-1 py-0.5 rounded font-mono font-bold">families</code>{' '}
                و{' '}
                <code className="text-rose-700 bg-rose-50 px-1 py-0.5 rounded font-mono font-bold">people</code>{' '}
                بشكل نهائي من Cloud Firestore؟
              </p>
              <div className="p-3 bg-amber-50 rounded-xl border border-amber-200 text-amber-900 text-xs text-right">
                <p className="font-semibold mb-1">البيانات الحالية التي سيتم مسحها:</p>
                <ul className="list-disc list-inside space-y-0.5 text-slate-700">
                  <li>إجمالي الأسر المسجلة: <strong>{families.length}</strong> أسرة</li>
                  <li>إجمالي الأفراد المسجلين: <strong>{people.length}</strong> فرداً</li>
                </ul>
              </div>
              <p className="text-xs text-rose-600 font-semibold">
                تحذير: هذه العملية لا يمكن التراجع عنها.
              </p>
            </div>

            {clearDataError && (
              <div
                role="alert"
                className="p-3 bg-rose-50 border border-rose-300 text-rose-900 rounded-xl text-xs font-semibold flex items-start gap-2 text-right"
              >
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-600 mt-0.5" />
                <span>{clearDataError}</span>
              </div>
            )}

            <div className="flex items-center justify-center gap-3 pt-2">
              <button
                type="button"
                disabled={isClearingData}
                onClick={() => {
                  setClearDataError(null);
                  setIsClearDataDialogOpen(false);
                }}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold transition disabled:opacity-50"
              >
                إلغاء وتراجع
              </button>
              <button
                type="button"
                disabled={isClearingData || !isOnline}
                onClick={handleClearAllData}
                className="px-5 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-bold transition shadow-sm disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1.5"
              >
                {isClearingData ? (
                  <>
                    <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    <span>جاري المسح...</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="w-4 h-4" />
                    <span>{!isOnline ? 'متاح عند الاتصال بالإنترنت فقط' : 'تأكيد مسح كافة السجلات'}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= PRINT-ONLY SHEET ================= */}
      <div className="hidden print-only p-6 font-sans text-slate-900 bg-white" dir="rtl">
        <div className="text-center border-b-2 border-slate-800 pb-4 mb-6">
          <div className="text-sm font-semibold text-slate-600">إيبارشية الزقازيق ومنيا القمح</div>          <h2 className="text-xl font-bold text-slate-900">
            كنيسة السيدة العذراء والملاك ميخائيل - كفر أسعد
          </h2>
          <div className="text-base font-semibold text-slate-700 mt-1">
            كشف بيانات العائلات والأسر
          </div>
          <div className="text-xs text-slate-500 mt-1">
            تاريخ الطباعة: {new Date().toLocaleDateString('ar-EG')} • إجمالي الأسر: {filteredFamilies.length}
          </div>
        </div>

        <table className="w-full text-xs border border-slate-300 border-collapse">
          <thead>
            <tr className="bg-slate-100 text-slate-800">
              <th className="border border-slate-300 p-2 text-right">#</th>
              <th className="border border-slate-300 p-2 text-right">العائلة</th>
              <th className="border border-slate-300 p-2 text-right">رب الأسرة</th>
              <th className="border border-slate-300 p-2 text-right">الهاتف</th>
              <th className="border border-slate-300 p-2 text-right">العنوان والمنطقة</th>
              <th className="border border-slate-300 p-2 text-right">أب الاعتراف</th>
              <th className="border border-slate-300 p-2 text-right">الأفراد المسجلين</th>
            </tr>
          </thead>
          <tbody>
            {filteredFamilies.map((f, idx) => (
              <tr key={f.id} className="border-b border-slate-200">
                <td className="border border-slate-300 p-2 text-center font-bold">{idx + 1}</td>
                <td className="border border-slate-300 p-2 font-bold">{f.familyName}</td>
                <td className="border border-slate-300 p-2">{f.headOfHousehold}</td>
                <td className="border border-slate-300 p-2 font-mono" dir="ltr">{f.phone}</td>
                <td className="border border-slate-300 p-2">
                  {f.address} {f.area ? `(${f.area})` : ''}
                </td>
                <td className="border border-slate-300 p-2">{f.confessionFather || 'أبونا ميخائيل'}</td>
                <td className="border border-slate-300 p-2">
                  {(f.members || [])
                    .map(
                      (m) =>
                        `${m.name} (${getFamilyRelationshipArabicLabel(m.relationship, m.customRelationship)})`
                    )
                    .join('، ') || 'لا يوجد'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="mt-8 flex justify-between items-center text-xs text-slate-600 border-t pt-4">
          <div>أمين الخدمة: .................................</div>
          <div>كاهن الكنيسة: القس ميخائيل ...................</div>
          <div>ختم الكنيسة</div>
        </div>
      </div>

      {/* Central Person Selector Modal */}
      <PersonSelectorModal
        isOpen={isPersonSelectorOpen}
        onClose={() => setIsPersonSelectorOpen(false)}
        onSelectPerson={handleSelectPersonForMember}
        mode="familyMember"
        targetFamilyId={targetFamilyIdForMember || undefined}
      />

      {/* Excel Family Import Preview Modal */}
      <ExcelFamilyImportModal
        isOpen={isExcelImportOpen}
        onClose={() => setIsExcelImportOpen(false)}
      />
    </div>
  );
};
