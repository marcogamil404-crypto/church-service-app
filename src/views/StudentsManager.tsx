import React, { useState, useEffect, useMemo } from 'react';
import { useChurch } from '../context/ChurchContext.tsx';
import { Student, TransferRecord, Person } from '../types/church.ts';
import {
  calculateStudentAttendanceMetrics,
  getAgeFromBirthDate,
  canUserManage,
  canUserTransferStudent,
  canUserViewStudent,
} from '../utils/churchLogic.ts';
import {
  calculateStudentAge,
  checkStageAgeMatch,
  normalizeAndValidateNationalId,
  normalizeDigitsToEnglish,
  normalizeEgyptianPhone,
  STAGE_AGE_WARNING_MSG,
  validateEgyptianPhone,
} from '../utils/dataValidationLogic.ts';
import {
  Users,
  Search,
  Filter,
  UserPlus,
  ArrowRightLeft,
  Eye,
  EyeOff,
  Edit2,
  Trash2,
  Phone,
  Calendar,
  MapPin,
  Heart,
  UserCheck,
  CheckCircle,
  XCircle,
  History,
  ShieldAlert,
  X,
  FileSpreadsheet,
  AlertCircle,
  Loader2,
  RefreshCw,
  GraduationCap,
} from 'lucide-react';
import { PersonSelectorModal } from '../components/PersonSelectorModal.tsx';
import { ConfirmDeleteModal } from '../components/ConfirmDeleteModal.tsx';
import { checkStudentDeleteSafety, DeleteCheckResult } from '../utils/deleteSafetyLogic.ts';

export const StudentsManager: React.FC = () => {
  const {
    currentUser,
    stages,
    classes,
    students,
    users,
    people,
    attendanceRecords,
    visitationNotes,
    families,
    saveStudent,
    savePerson,
    toggleStudentStatus,
    deleteStudent,
    transferStudentHandler,
    syncLegacyEntitiesWithPeople,
    setActiveTab,
    requestedEditStudentId,
    clearRequestedEditStudent,
    isOnline,
    deviceMode,
  } = useChurch();
  const isSharedOffline = !isOnline && deviceMode === 'shared';

  // Filters & Search
  const [searchQuery, setSearchQuery] = useState('');
  const [stageFilter, setStageFilter] = useState<string>('all');
  const [classFilter, setClassFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [hideSensitiveData, setHideSensitiveData] = useState<boolean>(
    currentUser?.role !== 'admin'
  );

  // Modals state
  const [isPersonSelectorOpen, setIsPersonSelectorOpen] = useState(false);
  const [isAddEditModalOpen, setIsAddEditModalOpen] = useState(false);
  const [editingStudent, setEditingStudent] = useState<Student | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [isSyncingLegacy, setIsSyncingLegacy] = useState<boolean>(false);
  const [successBanner, setSuccessBanner] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{
    student: Student;
    safety: DeleteCheckResult;
  } | null>(null);

  const [isTransferModalOpen, setIsTransferModalOpen] = useState(false);
  const [transferringStudent, setTransferringStudent] = useState<Student | null>(null);
  const [targetStageId, setTargetStageId] = useState<string>('');
  const [targetClassId, setTargetClassId] = useState<string>('');
  const [transferReason, setTransferReason] = useState<string>('');

  const [viewingProfileStudent, setViewingProfileStudent] = useState<Student | null>(null);
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [touchedFields, setTouchedFields] = useState<{
    nationalId: boolean;
    parentPhone: boolean;
    phone: boolean;
  }>({ nationalId: false, parentPhone: false, phone: false });

  // Form fields for Add/Edit
  const [formData, setFormData] = useState({
    personId: '',
    fullName: '',
    gender: 'male' as 'male' | 'female',
    birthDate: '2014-01-01',
    nationalId: '',
    phone: '',
    parentName: '',
    parentPhone: '',
    parentJob: '',
    address: 'كفر أسعد',
    stageId: '',
    classId: '',
    assignedServantId: '',
    confessionFather: 'أبونا ميخائيل',
    notes: '',
    healthNotes: '',
    isActive: true,
  });

  // Live validation, age calculation, and stage-age check
  const nationalIdValidation = useMemo(
    () => normalizeAndValidateNationalId(formData.nationalId),
    [formData.nationalId]
  );
  const parentPhoneValidation = useMemo(
    () => validateEgyptianPhone(formData.parentPhone, { required: true }),
    [formData.parentPhone]
  );
  const studentPhoneValidation = useMemo(
    () => validateEgyptianPhone(formData.phone, { required: false }),
    [formData.phone]
  );
  const calculatedAgeInfo = useMemo(
    () =>
      calculateStudentAge({
        nationalId: formData.nationalId,
        birthDate: formData.birthDate,
      }),
    [formData.nationalId, formData.birthDate]
  );
  const stageAgeMatch = useMemo(
    () =>
      checkStageAgeMatch({
        age: calculatedAgeInfo.age,
        stageId: formData.stageId,
        stages,
      }),
    [calculatedAgeInfo.age, formData.stageId, stages]
  );

  // Filter logic
  const filteredStudents = students.filter((student) => {
    if (!canUserViewStudent(currentUser, student, classes)) return false;
    if (stageFilter !== 'all' && student.stageId !== stageFilter) return false;
    if (classFilter !== 'all' && student.classId !== classFilter) return false;
    if (statusFilter === 'active' && !student.isActive) return false;
    if (statusFilter === 'inactive' && student.isActive) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const matchName = student.fullName.toLowerCase().includes(q);
      const matchParent = student.parentName.toLowerCase().includes(q);
      const matchPhone = student.parentPhone.includes(q) || (student.phone && student.phone.includes(q));
      if (!matchName && !matchParent && !matchPhone) return false;
    }
    return true;
  });

  // Open Add Modal via Person Selector first
  const handleOpenAdd = () => {
    setIsPersonSelectorOpen(true);
  };

  // Called when a person is selected or created in PersonSelectorModal
  const handleSelectPersonForStudent = (person: Person) => {
    setEditingStudent(null);
    setSaveError(null);
    setSubmitAttempted(false);
    setTouchedFields({ nationalId: false, parentPhone: false, phone: false });
    const defaultStage = stages[0]?.id || '';
    const defaultClass = classes.find((c) => c.stageId === defaultStage)?.id || '';
    setFormData({
      personId: person.id,
      fullName: person.fullName,
      gender: person.gender || 'male',
      birthDate: person.dateOfBirth || '2014-01-01',
      nationalId: normalizeDigitsToEnglish(person.nationalId || ''),
      phone: normalizeEgyptianPhone(person.phone || ''),
      parentName: '',
      parentPhone: normalizeEgyptianPhone(person.secondaryPhone || person.phone || ''),
      parentJob: '',
      address: person.address || 'كفر أسعد',
      stageId: defaultStage,
      classId: defaultClass,
      assignedServantId: currentUser?.id || '',
      confessionFather: person.confessionFather || 'أبونا ميخائيل',
      notes: person.notes || '',
      healthNotes: person.healthNotes || '',
      isActive: true,
    });
    setIsAddEditModalOpen(true);
  };

  // Open Edit Modal
  const handleOpenEdit = (student: Student) => {
    setEditingStudent(student);
    setSaveError(null);
    setSubmitAttempted(false);
    setTouchedFields({ nationalId: false, parentPhone: false, phone: false });
    setFormData({
      personId: student.personId || '',
      fullName: student.fullName,
      gender: student.gender,
      birthDate: student.birthDate || '',
      nationalId: normalizeDigitsToEnglish(student.nationalId || ''),
      phone: normalizeEgyptianPhone(student.phone || ''),
      parentName: student.parentName,
      parentPhone: normalizeEgyptianPhone(student.parentPhone || ''),
      parentJob: student.parentJob || '',
      address: student.address,
      stageId: student.stageId,
      classId: student.classId,
      assignedServantId: student.assignedServantId || '',
      confessionFather: student.confessionFather || 'أبونا ميخائيل',
      notes: student.notes || '',
      healthNotes: student.healthNotes || '',
      isActive: student.isActive !== undefined ? student.isActive : true,
    });
    setIsAddEditModalOpen(true);
  };

  // Open Edit Modal automatically when navigated from Reports ("بيانات ناقصة أو غير صحيحة")
  useEffect(() => {
    if (!requestedEditStudentId) return;
    const target = students.find((s) => s.id === requestedEditStudentId);
    if (target) {
      handleOpenEdit(target);
      clearRequestedEditStudent();
    }
  }, [requestedEditStudentId, students, clearRequestedEditStudent]);

  // Save Student (Add / Update) with central person sync and Firestore feedback
  const handleSaveStudentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitAttempted(true);
    setTouchedFields({ nationalId: true, parentPhone: true, phone: true });
    if (!formData.fullName.trim()) return;

    if (!nationalIdValidation.isEmpty && !nationalIdValidation.isValid) {
      setSaveError(nationalIdValidation.error || 'الرقم القومي لازم يكون 14 رقم وفيه تاريخ ميلاد صحيح');
      return;
    }

    if (!parentPhoneValidation.isValid) {
      setSaveError(parentPhoneValidation.error || 'رقم التليفون لازم 11 رقم ويبدأ بـ 010 أو 011 أو 012 أو 015');
      return;
    }

    if (!studentPhoneValidation.isValid) {
      setSaveError(studentPhoneValidation.error || 'رقم التليفون لازم 11 رقم ويبدأ بـ 010 أو 011 أو 012 أو 015');
      return;
    }

    const normalizedNationalId = nationalIdValidation.isEmpty ? '' : nationalIdValidation.normalized;
    const normalizedParentPhone = parentPhoneValidation.normalized;
    const normalizedStudentPhone = studentPhoneValidation.normalized;

    if (
      normalizedParentPhone !== formData.parentPhone ||
      normalizedStudentPhone !== formData.phone ||
      normalizedNationalId !== formData.nationalId
    ) {
      setFormData((prev) => ({
        ...prev,
        nationalId: normalizedNationalId,
        parentPhone: normalizedParentPhone,
        phone: normalizedStudentPhone,
      }));
    }

    setSaveError(null);
    setIsSaving(true);

    try {
      let finalPersonId = formData.personId;

      // Keep central person profile synchronized with personal fields
      if (finalPersonId) {
        await savePerson({
          id: finalPersonId,
          fullName: formData.fullName.trim(),
          gender: formData.gender,
          dateOfBirth: formData.birthDate,
          phone: normalizedStudentPhone || undefined,
          nationalId: normalizedNationalId,
          address: formData.address.trim() || undefined,
          confessionFather: formData.confessionFather.trim() || undefined,
          notes: formData.notes.trim() || undefined,
          healthNotes: formData.healthNotes.trim() || undefined,
        });
      } else {
        // Automatically create and link a central person if not linked yet
        const personRes = await savePerson({
          fullName: formData.fullName.trim(),
          gender: formData.gender,
          dateOfBirth: formData.birthDate,
          phone: normalizedStudentPhone || undefined,
          nationalId: normalizedNationalId || undefined,
          address: formData.address.trim() || undefined,
          confessionFather: formData.confessionFather.trim() || undefined,
          notes: formData.notes.trim() || undefined,
          healthNotes: formData.healthNotes.trim() || undefined,
        });
        if (personRes.success && personRes.person) {
          finalPersonId = personRes.person.id;
        }
      }

      await saveStudent({
        ...(editingStudent ? { id: editingStudent.id } : {}),
        personId: finalPersonId || undefined,
        fullName: formData.fullName,
        gender: formData.gender,
        birthDate: formData.birthDate,
        nationalId: normalizedNationalId,
        phone: normalizedStudentPhone,
        parentName: formData.parentName,
        parentPhone: normalizedParentPhone,
        parentJob: formData.parentJob,
        address: formData.address,
        stageId: formData.stageId,
        classId: formData.classId,
        assignedServantId: formData.assignedServantId,
        confessionFather: formData.confessionFather,
        notes: formData.notes,
        healthNotes: formData.healthNotes,
        isActive: formData.isActive,
      });

      setIsAddEditModalOpen(false);
      setSuccessBanner(
        editingStudent
          ? 'تم تحديث بيانات المخدوم والملف الشخصي المركزي بنجاح!'
          : 'تم حفظ وتعيين المخدوم الجديد في قاعدة البيانات بنجاح!'
      );
      setTimeout(() => setSuccessBanner(null), 4000);
    } catch (err: any) {
      console.error('Save student failed:', err);
      let message = 'تعذر حفظ بيانات المخدوم في Cloud Firestore.';
      try {
        const parsed = JSON.parse(err.message);
        if (parsed.error?.includes('permission-denied') || parsed.error?.includes('Missing or insufficient permissions')) {
          message = 'خطأ في الصلاحيات (Permission Denied): ليس لديك صلاحية حفظ المخدومين في Firestore. يرجى تسجيل الدخول بحساب خادم نشط.';
        } else if (parsed.error) {
          message = `خطأ Firestore: ${parsed.error}`;
        }
      } catch {
        if (err.message) message = err.message;
      }
      setSaveError(message);
    } finally {
      setIsSaving(false);
    }
  };

  // Reconcile and Sync legacy students with central people
  const handleSyncLegacy = async () => {
    setIsSyncingLegacy(true);
    setSaveError(null);
    try {
      const res = await syncLegacyEntitiesWithPeople();
      if (res.failedCount > 0) {
        setSaveError(
          `تمت المزامنة جزئياً: تم إنشاء ${res.createdCount} ملف شخصي وربط ${res.linkedCount} سجل، وتعذر مزامنة ${res.failedCount} سجل (${res.warnings.slice(0, 3).join(' | ')}).`
        );
      } else {
        setSuccessBanner(
          `تمت المزامنة بنجاح: تم إنشاء ${res.createdCount} ملف شخصي مركزي وربط ${res.linkedCount} سجل كنسي بدون أي تكرار!`
        );
        setTimeout(() => setSuccessBanner(null), 5000);
      }
    } catch (err: any) {
      setSaveError(err.message || 'فشلت المزامنة الشاملة للأفراد.');
    } finally {
      setIsSyncingLegacy(false);
    }
  };

  // Open Transfer Modal
  const handleOpenTransfer = (student: Student) => {
    setTransferringStudent(student);
    setTargetStageId(student.stageId);
    setTargetClassId(student.classId);
    setTransferReason('ترقية سنوية إلى المرحلة التالية');
    setIsTransferModalOpen(true);
  };

  // Execute Transfer
  const handleExecuteTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!transferringStudent || !targetStageId || !targetClassId) return;

    // Validate transfer authorization for both source and target
    const transferCheck = canUserTransferStudent(
      currentUser,
      transferringStudent.stageId,
      transferringStudent.classId,
      targetStageId,
      targetClassId
    );
    if (!transferCheck.allowed) {
      setSaveError(transferCheck.reason || 'ليس لديك صلاحية نقل هذا المخدوم');
      setIsTransferModalOpen(false);
      return;
    }

    try {
      await transferStudentHandler(
        transferringStudent.id,
        targetStageId,
        targetClassId,
        transferReason
      );
      setSuccessBanner(`تم نقل المخدوم (${transferringStudent.fullName}) بنجاح وتوثيق ذلك في Cloud Firestore.`);
      setIsTransferModalOpen(false);
      setTransferringStudent(null);
      setTimeout(() => setSuccessBanner(null), 4000);
    } catch (err: any) {
      setSaveError(err?.message || 'تعذر نقل المخدوم وتحديث السجل في Firestore');
    }
  };

  // Mask phone numbers for privacy
  const formatPhone = (phone?: string) => {
    if (!phone) return '-';
    if (!hideSensitiveData) return phone;
    // Mask middle digits: 012****567
    if (phone.length >= 8) {
      return phone.substring(0, 3) + '****' + phone.substring(phone.length - 3);
    }
    return '••••••••';
  };

  // Export to CSV
  const handleExportCSV = () => {
    const headers = ['الاسم', 'المرحلة', 'الفصل', 'النوع', 'تاريخ الميلاد', 'العمر', 'ولي الأمر', 'هاتف ولي الأمر', 'العنوان'];
    const rows = filteredStudents.map((s) => {
      const stageName = stages.find((st) => st.id === s.stageId)?.name || '';
      const className = classes.find((cl) => cl.id === s.classId)?.name || '';
      return [
        `"${s.fullName}"`,
        `"${stageName}"`,
        `"${className}"`,
        s.gender === 'male' ? 'ذكر' : 'أنثى',
        s.birthDate,
        getAgeFromBirthDate(s.birthDate),
        `"${s.parentName}"`,
        `"${s.parentPhone}"`,
        `"${s.address}"`,
      ];
    });

    const csvContent = '\uFEFF' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `طلاب_كنيسة_العذراء_والملاك_${new Date().toISOString().split('T')[0]}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

        return (
    <div className="space-y-6">
      {/* Main-view Error Banner */}
      {!isAddEditModalOpen && saveError && (
        <div role="alert" className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-900 text-xs font-bold flex items-center justify-between shadow-sm">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{saveError}</span>
          </div>
          <button
            type="button"
            onClick={() => setSaveError(null)}
            className="text-rose-700 hover:text-rose-900 text-xs"
          >
            إغلاق
          </button>
        </div>
      )}

{/* Success Notification Banner */}
      {successBanner && (
        <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center justify-between shadow-sm animate-in fade-in">
          <div className="flex items-center gap-2">
            <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{successBanner}</span>
          </div>
          <button
            onClick={() => setSuccessBanner(null)}
            className="text-emerald-600 hover:text-emerald-800 text-xs"
          >
            إغلاق
          </button>
        </div>
      )}

      {/* Top Banner */}
      <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm text-right">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 flex items-center gap-2">
              <Users className="w-6 h-6 text-amber-600" />
              سجل المخدومين والطلاب
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 mt-1">
              إدارة بيانات الطلاب، الخادم المسؤول، ونقل المخدومين بين الفصول مع حفظ السجل التاريخي
            </p>
          </div>

          <div className="flex items-center gap-2 self-stretch sm:self-auto">
            {currentUser?.role === 'admin' && (
              <>
                <button
                  type="button"
                  onClick={() => setActiveTab('education_review')}
                  className="px-3.5 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-bold flex items-center gap-1.5 transition-colors"
                  title="مراجعة وتحديث المراحل التعليمية للأفراد والطلاب"
                >
                  <GraduationCap className="w-4 h-4 text-indigo-600" />
                  <span>تحديث المراحل التعليمية</span>
                </button>

                <button
                  type="button"
                  onClick={handleSyncLegacy}
                  disabled={isSyncingLegacy || !isOnline}
                  className="px-3.5 py-2 rounded-xl bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200 text-xs font-bold flex items-center gap-1.5 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                  title={!isOnline ? 'مزامنة الأفراد متاحة فقط أثناء الاتصال بالإنترنت' : 'مزامنة تلقائية للسجلات القديمة وربطها بقاعدة البيانات المركزية الموحدة'}
                >
                  {isSyncingLegacy ? (
                    <Loader2 className="w-4 h-4 animate-spin text-purple-600" />
                  ) : (
                    <RefreshCw className="w-4 h-4 text-purple-600" />
                  )}
                  <span>مزامنة الأفراد</span>
                </button>
              </>
            )}

            <button
              onClick={handleExportCSV}
              className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold flex items-center gap-1.5 transition-colors"
            >
              <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
              <span>تصدير Excel (CSV)</span>
            </button>

            <button
              onClick={handleOpenAdd}
              className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all"
            >
              <UserPlus className="w-4 h-4" />
              <span>إضافة مخدوم جديد</span>
            </button>
          </div>
        </div>

        {/* Filter and Search Bar */}
        <div className="mt-5 pt-4 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {/* Search */}
          <div className="relative">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="بحث بالاسم، ولي الأمر، أو الهاتف..."
              className="w-full pl-3 pr-9 py-2 rounded-xl border border-slate-200 text-xs bg-slate-50 focus:bg-white focus:ring-2 focus:ring-amber-500 outline-none"
            />
            <Search className="w-4 h-4 text-slate-400 absolute right-3 top-2.5" />
          </div>

          {/* Stage Filter */}
          <div>
            <select
              value={stageFilter}
              onChange={(e) => {
                setStageFilter(e.target.value);
                setClassFilter('all');
              }}
              className="w-full p-2 rounded-xl border border-slate-200 text-xs bg-slate-50 focus:bg-white focus:ring-2 focus:ring-amber-500 outline-none"
            >
              <option value="all">جميع المراحل الدراسية</option>
              {stages.map((st) => (
                <option key={st.id} value={st.id}>
                  {st.name}
                </option>
              ))}
            </select>
          </div>

          {/* Class Filter */}
          <div>
            <select
              value={classFilter}
              onChange={(e) => setClassFilter(e.target.value)}
              className="w-full p-2 rounded-xl border border-slate-200 text-xs bg-slate-50 focus:bg-white focus:ring-2 focus:ring-amber-500 outline-none"
            >
              <option value="all">جميع الفصول</option>
              {classes
                .filter((c) => stageFilter === 'all' || c.stageId === stageFilter)
                .map((cls) => (
                  <option key={cls.id} value={cls.id}>
                    {cls.name}
                  </option>
                ))}
            </select>
          </div>

          {/* Status Filter */}
          <div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'inactive')}
              className="w-full p-2 rounded-xl border border-slate-200 text-xs bg-slate-50 focus:bg-white focus:ring-2 focus:ring-amber-500 outline-none"
            >
              <option value="all">جميع الحالات (نشط وغير نشط)</option>
              <option value="active">النشطون فقط</option>
              <option value="inactive">غير النشطين / المنقطعين</option>
            </select>
          </div>

          {/* Privacy Toggle */}
          <div className="flex items-center justify-between px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50">
            <span className="text-xs text-slate-600 font-medium">حجب أرقام الهواتف:</span>
            <button
              type="button"
              onClick={() => setHideSensitiveData(!hideSensitiveData)}
              className={`p-1.5 rounded-lg text-xs font-bold flex items-center gap-1 transition-colors ${
                hideSensitiveData
                  ? 'bg-amber-100 text-amber-800'
                  : 'bg-slate-200 text-slate-700'
              }`}
              title="حماية الخصوصية ومنع كشف أرقام الأطفال الحساسة"
            >
              {hideSensitiveData ? (
                <>
                  <EyeOff className="w-3.5 h-3.5" />
                  <span>محجوبة</span>
                </>
              ) : (
                <>
                  <Eye className="w-3.5 h-3.5" />
                  <span>ظاهرة</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Students Table / Grid */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden text-right">
        {filteredStudents.length === 0 ? (
          <div className="p-12 text-center text-slate-500 space-y-2">
            <Users className="w-10 h-10 mx-auto text-slate-300" />
            <p className="text-sm font-semibold text-slate-700">لا يوجد مخدومين يطابقون خيارات البحث</p>
            <p className="text-xs text-slate-400">جرب تغيير المرحلة أو الفصل أو حالة النشاط</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold">
                  <th className="p-3.5">#</th>
                  <th className="p-3.5">اسم المخدوم</th>
                  <th className="p-3.5">المرحلة والفصل</th>
                  <th className="p-3.5">العمر</th>
                  <th className="p-3.5">الخادم المسؤول</th>
                  <th className="p-3.5">بيانات التواصل</th>
                  <th className="p-3.5">الحالة</th>
                  <th className="p-3.5">نسبة الحضور</th>
                  <th className="p-3.5 text-center">الإجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredStudents.map((student, idx) => {
                  const stageObj = stages.find((s) => s.id === student.stageId);
                  const classObj = classes.find((c) => c.id === student.classId);
                  const servantObj = users.find((u) => u.id === student.assignedServantId);
                  const metrics = calculateStudentAttendanceMetrics(student.id, attendanceRecords);
                  const canManage = canUserManage(currentUser, student.stageId, student.classId);

                  return (
                    <tr key={student.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="p-3.5 text-slate-400 font-semibold">{idx + 1}</td>
                      <td className="p-3.5">
                        <div className="font-bold text-slate-900 text-sm flex items-center gap-2 flex-wrap">
                          <span>{student.fullName}</span>
                          {student.nationalId && (
                            <span className="bg-slate-100 text-slate-700 text-[10px] font-mono px-1.5 py-0.5 rounded border border-slate-200" dir="ltr">
                              {student.nationalId}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {student.confessionFather ? `أب الاعتراف: ${student.confessionFather}` : ''}
                        </div>
                      </td>
                      <td className="p-3.5">
                        <div className="font-semibold text-slate-800">
                          {classObj?.name || 'فصل غير محدد'}
                        </div>
                        <div className="text-[10px] text-slate-500">{stageObj?.name}</div>
                      </td>
                      <td className="p-3.5 font-medium text-slate-700 whitespace-nowrap">
                        {getAgeFromBirthDate(student.birthDate)} سنة
                      </td>
                      <td className="p-3.5">
                        <div className="font-semibold text-slate-800">
                          {student.assignedServantName || servantObj?.name || 'غير معين'}
                        </div>
                      </td>
                      <td className="p-3.5">
                        <div className="text-slate-800 font-mono font-medium">
                          {formatPhone(student.parentPhone)}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          ولي الأمر: {student.parentName}
                        </div>
                      </td>
                      <td className="p-3.5">
                        <button
                          type="button"
                          disabled={!canManage}
                          onClick={async () => {
                            if (!canManage) return;
                            try {
                              await toggleStudentStatus(student.id);
                              setSuccessBanner(
                                student.isActive
                                  ? `تم تحويل حالة ${student.fullName} إلى غير نشط`
                                  : `تم تفعيل حالة ${student.fullName} بنجاح`
                              );
                            } catch (err: any) {
                              setSaveError(err?.message || 'تعذر تغيير الحالة');
                            }
                          }}
                          className={`px-2.5 py-1 rounded-full text-[10px] font-bold border transition-all flex items-center gap-1.5 ${
                            !canManage
                              ? 'opacity-60 cursor-not-allowed bg-slate-100 text-slate-500 border-slate-200'
                              : student.isActive
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                              : 'bg-rose-50 text-rose-800 border-rose-200 hover:bg-rose-100'
                          }`}
                          title={
                            canManage
                              ? 'انقر للتبديل بين نشط وغير نشط وتحديث الحالة في Cloud Firestore'
                              : 'ليس لديك صلاحية تعديل حالة هذا المخدوم (خارج فصولك المسندة)'
                          }
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              student.isActive ? 'bg-emerald-500' : 'bg-rose-500'
                            }`}
                          />
                          <span>{student.isActive ? 'نشط' : 'غير نشط'}</span>
                        </button>
                      </td>
                      <td className="p-3.5">
                        <div className="flex items-center gap-2">
                          <span
                            className={`font-bold px-2 py-0.5 rounded-full text-[10px] ${
                              metrics.attendancePercentage >= 75
                                ? 'bg-emerald-100 text-emerald-800'
                                : metrics.attendancePercentage >= 50
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-rose-100 text-rose-800'
                            }`}
                          >
                            {metrics.attendancePercentage}%
                          </span>
                          <span className="text-[10px] text-slate-500">
                            ({metrics.attendedMeetings}/{metrics.totalMeetings})
                          </span>
                        </div>
                      </td>
                      <td className="p-3.5 text-center">
                        <div className="flex items-center justify-center gap-1.5">
                          {/* View Profile */}
                          <button
                            type="button"
                            onClick={() => setViewingProfileStudent(student)}
                            title="الملف الشخصي وسجل الحضور"
                            className="p-1.5 rounded-lg bg-sky-50 text-sky-700 hover:bg-sky-100 font-semibold text-xs"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>

                          {/* Transfer Class (Authorized servants & admins only) */}
                          {canManage && (
                            <button
                              type="button"
                              onClick={() => handleOpenTransfer(student)}
                              title="نقل المخدوم لفصل آخر مع الاحتفاظ بالسجل"
                              className="p-1.5 rounded-lg bg-purple-50 text-purple-700 hover:bg-purple-100 font-semibold text-xs flex items-center gap-1"
                            >
                              <ArrowRightLeft className="w-3.5 h-3.5" />
                              <span>نقل</span>
                            </button>
                          )}

                          {/* Edit (Authorized servants & admins only) */}
                          {canManage && (
                            <button
                              type="button"
                              onClick={() => handleOpenEdit(student)}
                              title="تعديل البيانات"
                              className="p-1.5 rounded-lg bg-amber-50 text-amber-700 hover:bg-amber-100"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                          )}

                          {/* Delete (Admin only, online only) */}
                          {currentUser?.role === 'admin' && (
                            <button
                              type="button"
                              disabled={!isOnline}
                              onClick={() => {
                                setSaveError(null);
                                const safety = checkStudentDeleteSafety(student, {
                                  attendanceRecords,
                                  visitationNotes,
                                  families,
                                });
                                setDeleteTarget({ student, safety });
                              }}
                              title={!isOnline ? 'الحذف يتطلب اتصالاً بالإنترنت' : 'حذف المخدوم'}
                              className="p-1.5 rounded-lg bg-red-50 text-red-600 hover:bg-red-100 disabled:opacity-40 disabled:cursor-not-allowed"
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
        )}
      </div>

      {/* ADD / EDIT STUDENT MODAL */}
      {isAddEditModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm" role="dialog" aria-modal="true">
          <div className="relative w-full max-w-2xl bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden text-right max-h-[90vh] flex flex-col animate-in fade-in zoom-in-95">
            <div className="bg-slate-900 p-4 text-white flex items-center justify-between border-b border-amber-600/30">
              <h2 className="font-bold text-base text-amber-100">
                {editingStudent ? `تعديل بيانات: ${editingStudent.fullName}` : 'إضافة مخدوم جديد'}
              </h2>
              <button
                onClick={() => setIsAddEditModalOpen(false)}
                className="text-slate-400 hover:text-white"
                aria-label="إغلاق"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveStudentSubmit} className="p-6 overflow-y-auto space-y-4">
              {/* Error Alert Display */}
              {saveError && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-semibold flex items-start gap-2 animate-in fade-in">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                  <span>{saveError}</span>
                </div>
              )}

              {/* Unauthenticated / Inactive warning */}
              {!currentUser && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                  <span>تنبيه: أنت غير مسجل الدخول، يرجى تسجيل الدخول أولاً بحساب خادم معتمد لحفظ المخدوم في Cloud Firestore.</span>
                </div>
              )}

              {/* Central Person Link Status Banner */}
              {formData.personId ? (
                <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-900 text-xs flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <UserCheck className="w-4 h-4 text-indigo-600 shrink-0" />
                    <div>
                      <span className="font-bold">مرتبط بالملف المركزي للأفراد:</span>
                      <span className="text-[11px] text-indigo-700 mr-2 font-mono">
                        (كود: {formData.personId.substring(0, 10)}...)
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
                  <span>غير مرتبط بملف مركزي محدد (سيتم إنشاؤه وتوثيقه تلقائياً عند الحفظ).</span>
                  <button
                    type="button"
                    onClick={() => setIsPersonSelectorOpen(true)}
                    className="text-[11px] font-bold text-amber-700 hover:underline px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200"
                  >
                    اختيار من قاعدة الأفراد
                  </button>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    اسم المخدوم ثلاثي أو رباعي <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={formData.fullName}
                    onChange={(e) => setFormData({ ...formData, fullName: e.target.value })}
                    placeholder="مثال: كيرلس هاني وجيه سلامة"
                    className="w-full p-2.5 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-amber-500 outline-none"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label htmlFor="student-national-id" className="block text-xs font-bold text-slate-700">
                      الرقم القومي (14 رقماً - اختياري)
                    </label>
                    <span
                      className={`text-[11px] font-mono ${
                        nationalIdValidation.normalized.length === 14 && nationalIdValidation.isValid
                          ? 'text-emerald-600 font-bold'
                          : 'text-slate-400'
                      }`}
                    >
                      {nationalIdValidation.normalized.length} / 14
                    </span>
                  </div>
                  <input
                    id="student-national-id"
                    type="text"
                    maxLength={20}
                    dir="ltr"
                    value={formData.nationalId}
                    onChange={(e) => {
                      const val = normalizeDigitsToEnglish(e.target.value).replace(/\s+/g, '');
                      setFormData({ ...formData, nationalId: val });
                    }}
                    onBlur={() => setTouchedFields((prev) => ({ ...prev, nationalId: true }))}
                    placeholder="29901011600123"
                    className={`w-full p-2.5 rounded-xl border text-xs font-mono focus:ring-2 outline-none tracking-wider ${
                      !nationalIdValidation.isEmpty &&
                      !nationalIdValidation.isValid &&
                      (submitAttempted || touchedFields.nationalId || formData.nationalId.length >= 14)
                        ? 'border-red-400 bg-red-50/40 focus:ring-red-500'
                        : 'border-slate-300 focus:ring-amber-500'
                    }`}
                  />
                  {!nationalIdValidation.isEmpty &&
                    !nationalIdValidation.isValid &&
                    (submitAttempted || touchedFields.nationalId || formData.nationalId.length >= 14) && (
                      <p className="mt-1 text-[11px] font-semibold text-red-600" role="alert">
                        {nationalIdValidation.error}
                      </p>
                    )}
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">النوع</label>
                  <select
                    value={formData.gender}
                    onChange={(e) =>
                      setFormData({ ...formData, gender: e.target.value as 'male' | 'female' })
                    }
                    className="w-full p-2.5 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-amber-500 outline-none"
                  >
                    <option value="male">ذكر (ولد)</option>
                    <option value="female">أنثى (بنت)</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="student-birth-date" className="block text-xs font-bold text-slate-700 mb-1">
                    تاريخ الميلاد
                  </label>
                  <input
                    id="student-birth-date"
                    type="date"
                    value={formData.birthDate}
                    onChange={(e) => setFormData({ ...formData, birthDate: e.target.value })}
                    className="w-full p-2.5 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-amber-500 outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="student-calculated-age" className="block text-xs font-bold text-slate-700 mb-1">
                    العمر المحسوب تلقائياً (للقراءة فقط)
                  </label>
                  <input
                    id="student-calculated-age"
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
                    className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-100 text-slate-700 text-xs font-semibold cursor-not-allowed outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="student-phone" className="block text-xs font-bold text-slate-700 mb-1">
                    هاتف المخدوم (إن وجد)
                  </label>
                  <input
                    id="student-phone"
                    type="tel"
                    dir="ltr"
                    value={formData.phone}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        phone: normalizeDigitsToEnglish(e.target.value).replace(/\s+/g, ''),
                      })
                    }
                    onBlur={() => {
                      setTouchedFields((prev) => ({ ...prev, phone: true }));
                      setFormData((prev) => ({
                        ...prev,
                        phone: normalizeEgyptianPhone(prev.phone),
                      }));
                    }}
                    placeholder="012xxxxxxxx"
                    className={`w-full p-2.5 rounded-xl border text-xs font-mono focus:ring-2 outline-none ${
                      !studentPhoneValidation.isValid && (submitAttempted || touchedFields.phone)
                        ? 'border-red-400 bg-red-50/40 focus:ring-red-500'
                        : 'border-slate-300 focus:ring-amber-500'
                    }`}
                  />
                  {!studentPhoneValidation.isValid && (submitAttempted || touchedFields.phone) && (
                    <p className="mt-1 text-[11px] font-semibold text-red-600" role="alert">
                      {studentPhoneValidation.error}
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    اسم ولي الأمر <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={formData.parentName}
                    onChange={(e) => setFormData({ ...formData, parentName: e.target.value })}
                    placeholder="اسم الأب أو الأم"
                    className="w-full p-2.5 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-amber-500 outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="student-parent-phone" className="block text-xs font-bold text-slate-700 mb-1">
                    هاتف ولي الأمر (ضروري للطوارئ) <span className="text-red-500">*</span>
                  </label>
                  <input
                    id="student-parent-phone"
                    type="tel"
                    required
                    dir="ltr"
                    value={formData.parentPhone}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        parentPhone: normalizeDigitsToEnglish(e.target.value).replace(/\s+/g, ''),
                      })
                    }
                    onBlur={() => {
                      setTouchedFields((prev) => ({ ...prev, parentPhone: true }));
                      setFormData((prev) => ({
                        ...prev,
                        parentPhone: normalizeEgyptianPhone(prev.parentPhone),
                      }));
                    }}
                    placeholder="010xxxxxxxx"
                    className={`w-full p-2.5 rounded-xl border text-xs font-mono focus:ring-2 outline-none ${
                      !parentPhoneValidation.isValid && (submitAttempted || touchedFields.parentPhone)
                        ? 'border-red-400 bg-red-50/40 focus:ring-red-500'
                        : 'border-slate-300 focus:ring-amber-500'
                    }`}
                  />
                  {!parentPhoneValidation.isValid && (submitAttempted || touchedFields.parentPhone) && (
                    <p className="mt-1 text-[11px] font-semibold text-red-600" role="alert">
                      {parentPhoneValidation.error}
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">المرحلة</label>
                  <select
                    value={formData.stageId}
                    onChange={(e) => {
                      const newStageId = e.target.value;
                      const stageClasses = classes.filter((c) => c.stageId === newStageId);
                      setFormData({
                        ...formData,
                        stageId: newStageId,
                        classId: stageClasses[0]?.id || '',
                      });
                    }}
                    className="w-full p-2.5 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-amber-500 outline-none"
                  >
                    {stages.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">الفصل</label>
                  <select
                    value={formData.classId}
                    onChange={(e) => setFormData({ ...formData, classId: e.target.value })}
                    className="w-full p-2.5 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-amber-500 outline-none"
                  >
                    {classes
                      .filter((c) => c.stageId === formData.stageId)
                      .map((cls) => (
                        <option key={cls.id} value={cls.id}>
                          {cls.name}
                        </option>
                      ))}
                  </select>
                </div>

                {stageAgeMatch.isMismatch && (
                  <div
                    role="status"
                    className="sm:col-span-2 p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs font-semibold flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                      <span>{STAGE_AGE_WARNING_MSG}</span>
                    </div>
                    {stageAgeMatch.stageRange && (
                      <span className="text-[11px] text-amber-700">
                        النطاق المعتاد للمرحلة: {stageAgeMatch.stageRange.label}
                      </span>
                    )}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    الخادم المسؤول عن متابعته
                  </label>
                  <select
                    value={formData.assignedServantId}
                    onChange={(e) =>
                      setFormData({ ...formData, assignedServantId: e.target.value })
                    }
                    className="w-full p-2.5 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-amber-500 outline-none"
                  >
                    <option value="">بدون تعيين خادم محدد</option>
                    {formData.assignedServantId &&
                      !users.some((u) => u.id === formData.assignedServantId && u.isActive) && (
                        <option value={formData.assignedServantId}>
                          {editingStudent?.assignedServantName || 'الخادم المعين حالياً'}
                        </option>
                      )}
                    {users
                      .filter((u) => u.isActive)
                      .map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.name} ({u.role === 'admin' ? 'مشرف' : 'خادم'})
                        </option>
                      ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    أب الاعتراف
                  </label>
                  <input
                    type="text"
                    value={formData.confessionFather}
                    onChange={(e) =>
                      setFormData({ ...formData, confessionFather: e.target.value })
                    }
                    placeholder="مثال: أبونا ميخائيل"
                    className="w-full p-2.5 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-amber-500 outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  العنوان بالتفصيل بكفر أسعد
                </label>
                <input
                  type="text"
                  value={formData.address}
                  onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                  placeholder="شارع كذا - بجوار..."
                  className="w-full p-2.5 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-amber-500 outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  ملاحظات رعوية أو صحية خاصة
                </label>
                <textarea
                  rows={2}
                  value={formData.notes}
                  onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                  placeholder="أي ملاحظات تفيد الخادم في الخدمة والافتقاد..."
                  className="w-full p-2.5 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-amber-500 outline-none"
                />
              </div>

              {/* Student Status Toggle */}
              <div className="flex items-center gap-2 p-3.5 rounded-xl border border-slate-200 bg-slate-50">
                <input
                  type="checkbox"
                  id="studentIsActiveCheck"
                  checked={formData.isActive}
                  onChange={(e) => setFormData({ ...formData, isActive: e.target.checked })}
                  className="w-4 h-4 text-amber-600 rounded focus:ring-amber-500 cursor-pointer"
                />
                <label
                  htmlFor="studentIsActiveCheck"
                  className="text-xs font-bold text-slate-800 cursor-pointer select-none"
                >
                  حالة المخدوم: نشط ومنتظم في الكنيسة (إلغاء التحديد يحوّل المخدوم إلى منقطع / غير نشط)
                </label>
              </div>

              <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsAddEditModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={isSaving || isSharedOffline}
                  className="px-5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-bold shadow-sm"
                >
                  {isSharedOffline ? 'متاح عند الاتصال فقط' : isSaving ? 'جاري الحفظ...' : 'حفظ البيانات'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* TRANSFER STUDENT MODAL */}
      {isTransferModalOpen && transferringStudent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm" role="dialog" aria-modal="true">
          <div className="relative w-full max-w-lg bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden text-right animate-in fade-in zoom-in-95">
            <div className="bg-purple-900 p-4 text-white flex items-center justify-between border-b border-purple-700">
              <div className="flex items-center gap-2">
                <ArrowRightLeft className="w-5 h-5 text-purple-300" />
                <h2 className="font-bold text-base text-purple-100">
                  نقل المخدوم: {transferringStudent.fullName}
                </h2>
              </div>
              <button
                onClick={() => setIsTransferModalOpen(false)}
                className="text-purple-300 hover:text-white"
                aria-label="إغلاق"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleExecuteTransfer} className="p-6 space-y-4">
              <div className="p-3 rounded-xl bg-purple-50 text-purple-900 text-xs leading-relaxed border border-purple-200">
                سيتم نقل المخدوم إلى الفصل الجديد مع الاحتفاظ التام بكامل كشوف وسجلات حضوره السابقة
                دون أي ضياع للبيانات، وسيتم تدوين هذا النقل في سجل ترقياته.
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  المرحلة الجديدة المراد النقل إليها
                </label>
                <select
                  value={targetStageId}
                  onChange={(e) => {
                    const stId = e.target.value;
                    setTargetStageId(stId);
                    const targetCls = classes.find((c) => c.stageId === stId);
                    setTargetClassId(targetCls?.id || '');
                  }}
                  className="w-full p-2.5 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-purple-500 outline-none"
                >
                  {stages.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  الفصل الجديد المراد النقل إليه
                </label>
                <select
                  value={targetClassId}
                  onChange={(e) => setTargetClassId(e.target.value)}
                  className="w-full p-2.5 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-purple-500 outline-none"
                >
                  {classes
                    .filter((c) => c.stageId === targetStageId)
                    .map((cls) => (
                      <option key={cls.id} value={cls.id}>
                        {cls.name}
                      </option>
                    ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">سبب النقل</label>
                <input
                  type="text"
                  required
                  value={transferReason}
                  onChange={(e) => setTransferReason(e.target.value)}
                  placeholder="مثال: ترقية سنوية بعد اجتياز الصف الدراسي"
                  className="w-full p-2.5 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-purple-500 outline-none"
                />
              </div>

              <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsTransferModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-purple-700 hover:bg-purple-800 text-white text-xs font-bold shadow-sm"
                >
                  تأكيد النقل والترقية
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* STUDENT PROFILE & ATTENDANCE HISTORY DRAWER */}
      {viewingProfileStudent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm" role="dialog" aria-modal="true">
          <div className="relative w-full max-w-2xl bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden text-right max-h-[90vh] flex flex-col animate-in fade-in zoom-in-95">
            <div className="bg-slate-900 p-4 text-white flex items-center justify-between border-b border-amber-600/30">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-full bg-amber-500/20 text-amber-300 flex items-center justify-center font-bold text-xs">
                  {viewingProfileStudent.fullName.charAt(0)}
                </div>
                <div>
                  <h2 className="font-bold text-base text-amber-100">
                    ملف المخدوم: {viewingProfileStudent.fullName}
                  </h2>
                  <p className="text-[11px] text-slate-400">
                    كنيسة العذراء والملاك كفر أسعد
                  </p>
                </div>
              </div>
              <button
                onClick={() => setViewingProfileStudent(null)}
                className="text-slate-400 hover:text-white"
                aria-label="إغلاق الملف"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-6">
              {/* Basic Info Cards */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-[10px] text-slate-400 font-bold block">العمر</span>
                  <span className="text-sm font-bold text-slate-800">
                    {getAgeFromBirthDate(viewingProfileStudent.birthDate)} سنة
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-[10px] text-slate-400 font-bold block">المرحلة الحالية</span>
                  <span className="text-xs font-bold text-slate-800">
                    {stages.find((s) => s.id === viewingProfileStudent.stageId)?.name || 'مرحلة غير محددة'}
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-[10px] text-slate-400 font-bold block">الفصل الحالي</span>
                  <span className="text-xs font-bold text-slate-800">
                    {classes.find((c) => c.id === viewingProfileStudent.classId)?.name || 'فصل غير محدد'}
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-[10px] text-slate-400 font-bold block">أب الاعتراف</span>
                  <span className="text-xs font-bold text-slate-800">
                    {viewingProfileStudent.confessionFather || 'غير محدد'}
                  </span>
                </div>
              </div>

              {/* Status and Active Toggle in Profile */}
              <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-slate-700">حالة المخدوم في الخدمة:</span>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${
                      viewingProfileStudent.isActive
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-rose-100 text-rose-800'
                    }`}
                  >
                    {viewingProfileStudent.isActive ? 'نشط ومنتظم' : 'غير نشط / منقطع'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await toggleStudentStatus(viewingProfileStudent.id);
                      setViewingProfileStudent({
                        ...viewingProfileStudent,
                        isActive: !viewingProfileStudent.isActive,
                      });
                      setSuccessBanner('تم تعديل حالة المخدوم وحفظها في Cloud Firestore بنجاح');
                    } catch (e: any) {
                      setSaveError(e?.message || 'تعذر تعديل الحالة');
                    }
                  }}
                  className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-xs font-bold text-slate-700 transition-colors"
                >
                  {viewingProfileStudent.isActive ? 'تحويل إلى غير نشط' : 'تفعيل المخدوم الآن'}
                </button>
              </div>

              {/* Attendance metrics */}
              {(() => {
                const metrics = calculateStudentAttendanceMetrics(
                  viewingProfileStudent.id,
                  attendanceRecords
                );
                return (
                  <div className="p-4 rounded-xl bg-gradient-to-r from-amber-50 to-orange-50 border border-amber-200">
                    <h3 className="text-xs font-bold text-amber-900 mb-2">
                      إحصائيات المواظبة والحضور
                    </h3>
                    <div className="grid grid-cols-3 gap-3 text-center">
                      <div className="bg-white p-2.5 rounded-lg border border-amber-200">
                        <div className="text-[10px] text-slate-500">إجمالي الاجتماعات</div>
                        <div className="text-base font-bold text-slate-900">
                          {metrics.totalMeetings}
                        </div>
                      </div>
                      <div className="bg-white p-2.5 rounded-lg border border-amber-200">
                        <div className="text-[10px] text-slate-500">الاجتماعات التي حضرها</div>
                        <div className="text-base font-bold text-emerald-600">
                          {metrics.attendedMeetings}
                        </div>
                      </div>
                      <div className="bg-white p-2.5 rounded-lg border border-amber-200">
                        <div className="text-[10px] text-slate-500">نسبة الالتزام</div>
                        <div className="text-base font-bold text-amber-700">
                          {metrics.attendancePercentage}%
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* Transfer History Log */}
              <div>
                <h3 className="text-xs font-bold text-slate-800 mb-2 flex items-center gap-1.5">
                  <History className="w-4 h-4 text-purple-600" />
                  سجل التنقلات والترقيات بين الفصول ({viewingProfileStudent.statusHistory?.length || 0})
                </h3>
                {!viewingProfileStudent.statusHistory ||
                viewingProfileStudent.statusHistory.length === 0 ? (
                  <p className="text-xs text-slate-500 bg-slate-50 p-3 rounded-xl border border-slate-200">
                    المخدوم مسجل مباشرة في فصله الحالي ولم يسبق له النقل.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {viewingProfileStudent.statusHistory.map((tr) => {
                      const fromStageLabel =
                        stages.find((s) => s.id === tr.fromStageId)?.name || tr.fromStageName;
                      const fromClassLabel =
                        classes.find((c) => c.id === tr.fromClassId)?.name || tr.fromClassName;
                      const toStageLabel =
                        stages.find((s) => s.id === tr.toStageId)?.name || tr.toStageName;
                      const toClassLabel =
                        classes.find((c) => c.id === tr.toClassId)?.name || tr.toClassName;

                      return (
                        <div
                          key={tr.id}
                          className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1"
                        >
                          <div className="flex items-center justify-between font-bold text-slate-800">
                            <span>{tr.reason}</span>
                            <span className="text-[10px] text-slate-400 font-normal">{tr.date}</span>
                          </div>
                          {(fromClassLabel || toClassLabel) && (
                            <div className="text-[11px] text-slate-600">
                              من: <strong>{fromClassLabel || fromStageLabel || 'غير محدد'}</strong> ⟵ إلى:{' '}
                              <strong>{toClassLabel || toStageLabel || 'غير محدد'}</strong>
                            </div>
                          )}
                          <div className="text-slate-600 text-[11px]">
                            تم النقل بواسطة: <strong className="text-slate-800">{tr.transferredByServantName}</strong>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Contact Details */}
              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-1.5 text-xs text-slate-700">
                <div className="font-bold text-slate-900 mb-1">بيانات التواصل والسكن:</div>
                <div>ولي الأمر: {viewingProfileStudent.parentName} ({viewingProfileStudent.parentJob || 'غير مدون'})</div>
                <div>هاتف ولي الأمر: <span className="font-mono">{viewingProfileStudent.parentPhone}</span></div>
                {viewingProfileStudent.phone && (
                  <div>هاتف المخدوم: <span className="font-mono">{viewingProfileStudent.phone}</span></div>
                )}
                <div>العنوان: {viewingProfileStudent.address}</div>
                {viewingProfileStudent.notes && (
                  <div className="pt-2 text-slate-600 italic">ملاحظات: {viewingProfileStudent.notes}</div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
      {/* Central Person Selector Modal */}
      <PersonSelectorModal
        isOpen={isPersonSelectorOpen}
        onClose={() => setIsPersonSelectorOpen(false)}
        onSelectPerson={handleSelectPersonForStudent}
        mode="student"
      />

      {/* Confirm Delete / Deactivate Student Modal */}
      <ConfirmDeleteModal
        isOpen={Boolean(deleteTarget)}
        safety={deleteTarget?.safety || null}
        isOnline={isOnline}
        onClose={() => setDeleteTarget(null)}
        deactivateLabel="تحويل إلى غير نشط بدل الحذف"
        onDeactivate={async () => {
          if (!deleteTarget) return;
          await toggleStudentStatus(deleteTarget.student.id);
          setSuccessBanner(
            `تم تحويل المخدوم «${deleteTarget.student.fullName}» إلى غير نشط مع الحفاظ على كامل سجلات حضوره وافتقاده.`
          );
          setTimeout(() => setSuccessBanner(null), 5000);
        }}
        onConfirmDelete={async () => {
          if (!deleteTarget) return;
          await deleteStudent(deleteTarget.student.id);
          setSuccessBanner(
            `تم حذف المخدوم «${deleteTarget.student.fullName}» بنجاح من النظام وCloud Firestore.`
          );
          setTimeout(() => setSuccessBanner(null), 4000);
        }}
      />
    </div>
  );
};
