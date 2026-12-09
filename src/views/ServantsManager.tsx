import React, { useState } from 'react';
import { useChurch } from '../context/ChurchContext.tsx';
import { ServantJoinRequest, ServantPermissionScope, User, UserRole, Person } from '../types/church.ts';
import {
  UserCog,
  UserPlus,
  ShieldCheck,
  UserCheck,
  Power,
  Edit2,
  Trash2,
  Phone,
  Mail,
  Layers,
  Key,
  X,
  AlertCircle,
  CheckCircle2,
  Loader2,
  SearchCheck,
  Search,
  Link2,
} from 'lucide-react';
import { PersonSelectorModal } from '../components/PersonSelectorModal.tsx';
import { ConfirmDeleteModal } from '../components/ConfirmDeleteModal.tsx';
import { DuplicateServantCleanupModal } from '../components/DuplicateServantCleanupModal.tsx';
import { normalizePhone } from '../utils/churchLogic.ts';
import { checkUserDeleteSafety, DeleteCheckResult } from '../utils/deleteSafetyLogic.ts';
import {
  detectAllEmailDuplicates,
  filterServantsList,
  findEmailDuplicateInUsers,
  isValidServantEmail,
  normalizeServantEmail,
  type ServantEmailFilterMode,
} from '../utils/servantEmailLinking.ts';
import {
  findMatchingServantForJoinRequest,
  formatJoinRequestTimestamp,
  getJoinRequestStatusLabel,
} from '../utils/servantJoinRequestLogic.ts';

export const ServantsManager: React.FC = () => {
  const {
    currentUser,
    users,
    stages,
    classes,
    people,
    students,
    attendanceRecords,
    visitationNotes,
    ministries,
    events,
    tasks,
    financialRecords,
    isOnline,
    servantJoinRequests,
    saveUser,
    savePerson,
    toggleUserStatus,
    deleteUser,
    updateServantJoinRequestStatus,
    deleteServantJoinRequest,
  } = useChurch();

  const [isPersonSelectorOpen, setIsPersonSelectorOpen] = useState(false);
  const [isDuplicateCleanupOpen, setIsDuplicateCleanupOpen] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [activeJoinRequest, setActiveJoinRequest] = useState<ServantJoinRequest | null>(null);
  const [showProcessedJoinRequests, setShowProcessedJoinRequests] = useState(false);
  const [busyJoinRequestId, setBusyJoinRequestId] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [actionErrorMsg, setActionErrorMsg] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{
    user: User;
    safety: DeleteCheckResult;
  } | null>(null);

  const [formData, setFormData] = useState({
    personId: '',
    name: '',
    username: '',
    role: 'servant' as UserRole,
    permissionScope: 'classes_only' as ServantPermissionScope,
    phone: '',
    email: '',
    assignedStageIds: [] as string[],
    assignedClassIds: [] as string[],
    isActive: true,
  });

  const [errorMsg, setErrorMsg] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [filterMode, setFilterMode] = useState<ServantEmailFilterMode>('all');

  const emailDuplicatesMap = React.useMemo(() => detectAllEmailDuplicates(users), [users]);
  const filteredUsers = React.useMemo(
    () => filterServantsList(users, searchTerm, filterMode),
    [users, searchTerm, filterMode]
  );

  // Only admins can manage users
  if (currentUser?.role !== 'admin') {
    return (
      <div className="bg-white rounded-2xl p-10 border border-slate-200 text-center text-right space-y-4">
        <div className="w-14 h-14 mx-auto rounded-full bg-red-100 text-red-600 flex items-center justify-center">
          <AlertCircle className="w-8 h-8" />
        </div>
        <h2 className="text-lg font-bold text-slate-900">
          منطقة محظورة — خاصة بأمين عام الخدمة والمشرفين فقط
        </h2>
        <p className="text-xs text-slate-600 max-w-md mx-auto">
          عفواً، حسابك الحالي مسجل كـ "خادم". لا يمكنك الوصول لإدارة حسابات الخدام وصلاحيات
          المشرفين إلا من خلال تسجيل الدخول بحساب المشرف العام (Admin).
        </p>
      </div>
    );
  }

  // Open search-first Person Selector when adding a servant
  const handleOpenAdd = () => {
    setActiveJoinRequest(null);
    setIsPersonSelectorOpen(true);
  };

  const handleSelectPersonForServant = (person: Person) => {
    setEditingUser(null);
    setErrorMsg('');
    const digits = normalizePhone(person.phone);
    const cleanUsername = digits && digits.length >= 6
      ? `user_${digits.slice(-6)}`
      : `servant_${Math.random().toString(36).substring(2, 6)}`;

    setFormData((prev) => ({
      personId: person.id,
      name: person.fullName,
      username: cleanUsername,
      role: 'servant',
      permissionScope: 'classes_only',
      phone: person.phone || prev.phone || '',
      email: activeJoinRequest?.email || '',
      assignedStageIds: activeJoinRequest ? prev.assignedStageIds : stages.map((s) => s.id),
      assignedClassIds: [],
      isActive: true,
    }));
    setIsModalOpen(true);
  };

  const handleOpenEdit = (
    user: User,
    overrides?: { email?: string; phone?: string; isActive?: boolean; clearJoinRequest?: boolean }
  ) => {
    if (overrides?.clearJoinRequest !== false) {
      setActiveJoinRequest(null);
    }
    setEditingUser(user);
    setFormData({
      personId: user.personId || '',
      name: user.name,
      username: user.username,
      role: user.role,
      permissionScope: user.permissionScope || 'classes_only',
      phone: overrides?.phone ?? (user.phone || ''),
      email: overrides?.email ?? (user.email || ''),
      assignedStageIds: user.assignedStageIds || [],
      assignedClassIds: user.assignedClassIds || [],
      isActive: overrides?.isActive ?? user.isActive,
    });
    setErrorMsg('');
    setIsModalOpen(true);
  };

  const buildUniqueServantUsername = (phone: string, email: string): string => {
    const digits = normalizePhone(phone);
    const emailLocal = (normalizeServantEmail(email).split('@')[0] || '').replace(/[^a-z0-9_]/g, '');
    const base =
      digits.length >= 6
        ? `user_${digits.slice(-6)}`
        : emailLocal
          ? `srv_${emailLocal.slice(0, 12)}`
          : `servant_${Math.random().toString(36).substring(2, 6)}`;
    let candidate = base;
    let suffix = 2;
    while (users.some((u) => u.username.toLowerCase() === candidate.toLowerCase())) {
      candidate = `${base}_${suffix}`;
      suffix += 1;
    }
    return candidate;
  };

  const handleApproveJoinRequest = (req: ServantJoinRequest) => {
    setActionErrorMsg(null);
    const match = findMatchingServantForJoinRequest(req, users, people);
    setActiveJoinRequest(req);

    // 1. Existing user matching Google email -> open Edit modal cleanly (zero duplicates)
    if (match.existingUserByEmail) {
      handleOpenEdit(match.existingUserByEmail, {
        isActive: true,
        phone: match.existingUserByEmail.phone || req.phone,
        clearJoinRequest: false,
      });
      return;
    }

    // 2. Existing user matching phone -> attach Google email & activate existing account
    if (match.existingUserByPhone) {
      handleOpenEdit(match.existingUserByPhone, {
        email: match.existingUserByPhone.email || req.email,
        isActive: true,
        clearJoinRequest: false,
      });
      return;
    }

    // 3. Brand new servant account (linked to matching Person if found by phone)
    setEditingUser(null);
    setErrorMsg('');
    const requestedHint = (req.requestedStageOrService || '').trim().toLowerCase();
    const matchedStages = requestedHint
      ? stages
          .filter((s) => requestedHint.includes((s.name || '').trim().toLowerCase()))
          .map((s) => s.id)
      : [];

    setFormData({
      personId: match.existingPersonByPhone?.id || '',
      name: req.fullName,
      username: buildUniqueServantUsername(req.phone, req.email),
      role: 'servant',
      permissionScope: 'classes_only',
      phone: req.phone,
      email: req.email,
      assignedStageIds: matchedStages,
      assignedClassIds: [],
      isActive: true,
    });
    setIsModalOpen(true);
  };

  const handleRejectJoinRequest = async (req: ServantJoinRequest) => {
    setActionErrorMsg(null);
    setBusyJoinRequestId(req.id);
    try {
      await updateServantJoinRequestStatus({
        requestId: req.id,
        status: 'rejected',
      });
      setSuccessMsg(`تم تسجيل رفض طلب الانضمام المقدم من «${req.fullName}».`);
      setTimeout(() => setSuccessMsg(null), 4000);
    } catch (err: any) {
      setActionErrorMsg(err?.message || 'تعذر تحديث حالة طلب الانضمام.');
    } finally {
      setBusyJoinRequestId(null);
    }
  };

  const handleDeleteJoinRequest = async (req: ServantJoinRequest) => {
    setActionErrorMsg(null);
    setBusyJoinRequestId(req.id);
    try {
      await deleteServantJoinRequest(req.id);
      setSuccessMsg(`تم حذف طلب الانضمام الخاص بـ «${req.fullName}».`);
      setTimeout(() => setSuccessMsg(null), 4000);
    } catch (err: any) {
      setActionErrorMsg(err?.message || 'تعذر حذف طلب الانضمام.');
    } finally {
      setBusyJoinRequestId(null);
    }
  };

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (!formData.name.trim() || !formData.username.trim()) {
      setErrorMsg('يرجى ملء الاسم واسم المستخدم');
      return;
    }

    // Check duplicate username
    const duplicate = users.find(
      (u) =>
        u.username.toLowerCase() === formData.username.trim().toLowerCase() &&
        u.id !== editingUser?.id
    );
    if (duplicate) {
      setErrorMsg('اسم المستخدم هذا مستخدم بالفعل لحساب آخر!');
      return;
    }

    // Validate & enforce email uniqueness BEFORE modifying central person or user doc
    const normalizedEmail = normalizeServantEmail(formData.email);
    if (normalizedEmail) {
      if (!isValidServantEmail(normalizedEmail)) {
        setErrorMsg('صيغة البريد الإلكتروني غير صحيحة (مثال: name@example.com).');
        return;
      }
      const emailConflict = findEmailDuplicateInUsers(users, normalizedEmail, editingUser?.id);
      if (emailConflict.hasDuplicate) {
        setErrorMsg(
          emailConflict.message || 'هذا البريد الإلكتروني مستخدم بالفعل لحساب خادم آخر.'
        );
        return;
      }
    }

    setIsSaving(true);
    try {
      let finalPersonId = formData.personId;

      // Keep central person profile synced if linked
      if (finalPersonId) {
        await savePerson({
          id: finalPersonId,
          fullName: formData.name.trim(),
          phone: formData.phone.trim() || undefined,
        });
      } else {
        // Automatically create central person profile if legacy user has no personId
        const personRes = await savePerson({
          fullName: formData.name.trim(),
          phone: formData.phone.trim() || undefined,
        });
        if (personRes.success && personRes.person) {
          finalPersonId = personRes.person.id;
        }
      }

      const savedUser = await saveUser({
        ...(editingUser ? { id: editingUser.id } : {}),
        personId: finalPersonId || undefined,
        name: formData.name.trim(),
        username: formData.username.trim().toLowerCase(),
        role: formData.role,
        ...(formData.role === 'servant' ? { permissionScope: formData.permissionScope } : {}),
        phone: formData.phone.trim(),
        email: normalizedEmail,
        assignedStageIds: formData.assignedStageIds,
        assignedClassIds: formData.assignedClassIds,
        isActive: formData.isActive,
      });

      if (activeJoinRequest) {
        await updateServantJoinRequestStatus({
          requestId: activeJoinRequest.id,
          status: 'approved',
          approvedUserId: savedUser.id,
        });
        setActiveJoinRequest(null);
      }

      setSuccessMsg(
        editingUser
          ? `تم تحديث بيانات الحساب والملف المركزي (${formData.name}) بنجاح في Cloud Firestore`
          : `تم إضافة وتوثيق ملف الخادم (${formData.name}) وربطه بالسجل المركزي بنجاح!`
      );
      setIsModalOpen(false);
      setTimeout(() => setSuccessMsg(null), 4000);
    } catch (err: any) {
      setErrorMsg(err?.message || 'تعذر حفظ المستخدم في Firestore');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-6 pb-12 text-right">
      {/* Action Error Banner */}
      {actionErrorMsg && (
        <div role="alert" className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-900 text-xs font-bold flex items-center justify-between shadow-sm">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{actionErrorMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionErrorMsg(null)}
            className="text-rose-700 hover:text-rose-900 text-xs"
          >
            إغلاق
          </button>
        </div>
      )}

      {/* Success Notification Banner */}
      {successMsg && (
        <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center justify-between shadow-sm animate-in fade-in">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{successMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setSuccessMsg(null)}
            className="text-emerald-700 hover:text-emerald-900 text-xs"
          >
            إغلاق
          </button>
        </div>
      )}

      {/* Top Banner */}
      <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 flex items-center gap-2">
              <UserCog className="w-6 h-6 text-amber-600" />
              نظام الحسابات والصلاحيات (المشرف والخادم)
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 mt-1">
              إدارة مستخدمي النظام، تفعيل وتعطيل الحسابات، وتحديد صلاحيات كل خادم وفق المراحل
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setIsDuplicateCleanupOpen(true)}
              disabled={!isOnline}
              title={!isOnline ? 'فحص التكرار يتطلب اتصالاً بالإنترنت' : 'أداة فحص ومعاينة تكرار الخدام (مؤقتة للمشرف العام)'}
              className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-45 disabled:cursor-not-allowed text-amber-200 text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all border border-slate-700"
            >
              <SearchCheck className="w-4 h-4 text-amber-400" />
              <span>فحص تكرار الخدام (مؤقت)</span>
            </button>

            <button
              onClick={handleOpenAdd}
              className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all"
            >
              <UserPlus className="w-4 h-4" />
              <span>إضافة وتوثيق خادم جديد</span>
            </button>
          </div>
        </div>

        {/* Informative Workflow Guidance */}
        <div className="mt-4 p-3 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600 leading-relaxed">
          <span className="font-bold text-slate-800">نظام ربط الحسابات بالبريد الإلكتروني:</span> يمكنك تسجيل البريد الإلكتروني لكل خادم من زر التعديل هنا. عند تسجيل دخول الخادم بحساب Google أو بريد مؤكد مطابق لبريده المسجل، يتم ربطه تلقائيًا بملفه المعتمد الموجود مسبقًا مع الحفاظ على مراحله وفصوله وسجلاته التاريخية دون إنشاء حساب مكرر.
        </div>

        {/* Search & Filter Toolbar */}
        <div className="mt-4 pt-4 border-t border-slate-100 flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
          <div className="relative flex-1">
            <input
              type="search"
              aria-label="بحث في قائمة الخدام"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="بحث بالاسم أو اسم الدخول أو الهاتف أو البريد الإلكتروني..."
              className="w-full pl-3 pr-9 py-2 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-amber-500 outline-none bg-slate-50 focus:bg-white"
            />
            <Search className="w-4 h-4 text-slate-400 absolute right-3 top-2.5" />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: `الكل (${users.length})` },
                {
                  id: 'linked',
                  label: `له بريد (${users.filter((u) => Boolean(normalizeServantEmail(u.email))).length})`,
                },
                {
                  id: 'unlinked_email',
                  label: `بدون بريد (${users.filter((u) => !normalizeServantEmail(u.email)).length})`,
                },
                {
                  id: 'pending',
                  label: `بانتظار الاعتماد (${users.filter((u) => !u.isActive).length})`,
                },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterMode(tab.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all border ${
                  filterMode === tab.id
                    ? 'bg-slate-900 text-amber-200 border-slate-900 shadow-sm'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Duplicate Email Conflict Alert Banner */}
      {emailDuplicatesMap.size > 0 && (
        <div
          role="alert"
          className="bg-rose-50 border border-rose-300 rounded-2xl p-4 space-y-2 shadow-sm"
        >
          <div className="flex items-center gap-2 text-rose-950 font-bold text-xs">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>
              تنبيه تعارض بريد إلكتروني: يوجد {emailDuplicatesMap.size} بريد مكرر بين أكثر من ملف، ولن يسمح النظام بالربط التلقائي لهذه الملفات حتى يتم حذف التكرار أو تعديل البريد:
            </span>
          </div>
          <div className="space-y-1 text-[11px] text-rose-900 pr-6">
            {Array.from(emailDuplicatesMap.entries()).map(([dupEmail, list]) => (
              <div key={dupEmail}>
                <span className="font-mono font-bold" dir="ltr">
                  {dupEmail}
                </span>
                {' ← '}
                {list.map((u) => `«${u.name}» (@${u.username}${u.isActive ? '' : ' - معطّل/انتظار'})`).join(' ، ')}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* New Servant Join Requests Section (from Login Modal) */}
      {servantJoinRequests.length > 0 && (() => {
        const pendingRequests = servantJoinRequests.filter((r) => r.status === 'pending');
        const processedRequests = servantJoinRequests.filter((r) => r.status !== 'pending');
        if (pendingRequests.length === 0 && !showProcessedJoinRequests && processedRequests.length === 0) {
          return null;
        }
        return (
          <div className="bg-sky-50/80 border border-sky-200 rounded-2xl p-5 space-y-3 shadow-sm animate-in fade-in">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sky-950 font-bold text-sm">
                <UserPlus className="w-5 h-5 text-sky-700 shrink-0" />
                <span>
                  طلبات انضمام الخدام الجديدة ({pendingRequests.length} قيد المراجعة)
                </span>
              </div>
              <div className="flex items-center gap-2">
                {processedRequests.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowProcessedJoinRequests((prev) => !prev)}
                    className="px-2.5 py-1 rounded-lg bg-white border border-sky-200 text-[11px] font-bold text-sky-800 hover:bg-sky-100"
                  >
                    {showProcessedJoinRequests
                      ? 'إخفاء السجل السابق'
                      : `عرض السجل السابق (${processedRequests.length})`}
                  </button>
                )}
              </div>
            </div>

            {pendingRequests.length === 0 && !showProcessedJoinRequests ? (
              <p className="text-xs text-sky-800">
                لا توجد طلبات انضمام جديدة بانتظار المراجعة حاليًا.
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                {(showProcessedJoinRequests ? servantJoinRequests : pendingRequests).map((req) => {
                  const match = findMatchingServantForJoinRequest(req, users, people);
                  const isBusy = busyJoinRequestId === req.id;
                  const existingAccount = match.existingUserByEmail || match.existingUserByPhone;

                  return (
                    <div
                      key={req.id}
                      className={`bg-white rounded-xl p-4 border shadow-sm space-y-3 ${
                        req.status === 'pending'
                          ? 'border-sky-200'
                          : req.status === 'approved'
                            ? 'border-emerald-200 bg-emerald-50/20'
                            : 'border-slate-200 bg-slate-50/70'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-bold text-slate-900 text-xs">{req.fullName}</div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            تاريخ الطلب: {formatJoinRequestTimestamp(req.createdAt)}
                          </div>
                        </div>
                        <span
                          className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full shrink-0 border ${
                            req.status === 'pending'
                              ? 'bg-amber-50 text-amber-800 border-amber-200'
                              : req.status === 'approved'
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : 'bg-rose-50 text-rose-800 border-rose-200'
                          }`}
                        >
                          {getJoinRequestStatusLabel(req.status)}
                        </span>
                      </div>

                      <div className="space-y-1 text-[11px] text-slate-600">
                        <div className="flex items-center gap-1.5">
                          <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span className="font-mono text-slate-800 truncate" dir="ltr">
                            {req.email}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span className="font-mono" dir="ltr">
                            {req.phone}
                          </span>
                        </div>
                        {req.requestedStageOrService && (
                          <div className="flex items-center gap-1.5">
                            <Layers className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <span>المرحلة / الخدمة: {req.requestedStageOrService}</span>
                          </div>
                        )}
                      </div>

                      {req.status === 'pending' && existingAccount && (
                        <div className="p-2 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-900">
                          يوجد حساب مطابق مسجل مسبقًا باسم «{existingAccount.name}» (@{existingAccount.username}). عند الاعتماد سيتم فتح وتحديث نفس الحساب دون تكرار.
                        </div>
                      )}

                      <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                        {req.status === 'pending' ? (
                          <div className="flex flex-wrap items-center gap-2 w-full justify-end">
                            <button
                              type="button"
                              disabled={!isOnline || isBusy}
                              onClick={() => handleRejectJoinRequest(req)}
                              className="px-3 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold disabled:opacity-50"
                            >
                              رفض الطلب
                            </button>
                            <button
                              type="button"
                              disabled={!isOnline || isBusy}
                              onClick={() => handleApproveJoinRequest(req)}
                              className="px-3.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shadow-sm disabled:opacity-50"
                            >
                              {existingAccount ? 'ربط وتفعيل الحساب الحالي' : 'اعتماد وتعيين الصلاحيات'}
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center justify-end w-full">
                            <button
                              type="button"
                              disabled={!isOnline || isBusy}
                              onClick={() => handleDeleteJoinRequest(req)}
                              className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-rose-100 text-slate-600 hover:text-rose-700 text-[11px] font-bold flex items-center gap-1 disabled:opacity-50"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>حذف الطلب</span>
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })()}

      {/* Pending Approvals Section */}
      {users.some((u) => !u.isActive) && (
        <div className="bg-amber-50/90 border border-amber-300 rounded-2xl p-5 space-y-3 shadow-sm animate-in fade-in">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-amber-950 font-bold text-sm">
              <AlertCircle className="w-5 h-5 text-amber-600 shrink-0" />
              <span>حسابات خدام مسجلة بانتظار الاعتماد والتفعيل ({users.filter((u) => !u.isActive).length})</span>
            </div>
            <span className="text-[11px] text-amber-800 font-semibold">
              تتطلب موافقة المشرف وتعيين الصلاحيات للدخول
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
            {users
              .filter((u) => !u.isActive)
              .map((pendingUser) => (
                <div
                  key={pendingUser.id}
                  className="bg-white rounded-xl p-3.5 border border-amber-200 shadow-sm flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="font-bold text-slate-900 text-xs truncate">
                      {pendingUser.name}
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono truncate">
                      @{pendingUser.username} {pendingUser.email ? `• ${pendingUser.email}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleOpenEdit(pendingUser)}
                      className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shadow-sm transition-all"
                    >
                      تفعيل وتعيين الفصول
                    </button>
                  </div>
                </div>
              ))}
          </div>
        </div>
      )}

      {/* Users Grid */}
      {filteredUsers.length === 0 ? (
        <div className="bg-white rounded-2xl p-10 border border-slate-200 text-center text-xs text-slate-500">
          لا توجد حسابات مطابقة لمعايير البحث أو التصفية الحالية.
        </div>
      ) : (
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {filteredUsers.map((user) => {
          const userStages = stages.filter((s) => user.assignedStageIds?.includes(s.id));
          const normalizedCardEmail = normalizeServantEmail(user.email);

          return (
            <div
              key={user.id}
              className={`bg-white rounded-2xl border p-5 transition-all shadow-sm flex flex-col justify-between ${
                user.isActive
                  ? 'border-slate-200 hover:border-amber-400'
                  : 'border-red-200 bg-red-50/20 opacity-80'
              }`}
            >
              <div>
                <div className="flex items-start justify-between mb-3">
                  <div className="flex items-center space-x-3 space-x-reverse">
                    <div
                      className={`w-11 h-11 rounded-2xl flex items-center justify-center font-bold text-base shrink-0 ${
                        user.role === 'admin'
                          ? 'bg-amber-100 text-amber-800 border border-amber-300'
                          : 'bg-sky-100 text-sky-800 border border-sky-300'
                      }`}
                    >
                      {user.role === 'admin' ? (
                        <ShieldCheck className="w-6 h-6 text-amber-700" />
                      ) : (
                        <UserCheck className="w-6 h-6 text-sky-700" />
                      )}
                    </div>
                    <div>
                      <h2 className="font-bold text-sm text-slate-900">{user.name}</h2>
                      <div className="text-[11px] text-slate-500 font-mono">@{user.username}</div>
                    </div>
                  </div>

                  <span
                    className={`text-[10px] font-bold px-2.5 py-1 rounded-full ${
                      user.role === 'admin'
                        ? 'bg-amber-100 text-amber-900 border border-amber-200'
                        : 'bg-sky-100 text-sky-900 border border-sky-200'
                    }`}
                  >
                    {user.role === 'admin' ? 'مشرف عام (Admin)' : 'خادم معتمد'}
                  </span>
                </div>

                {/* Details */}
                <div className="space-y-1.5 text-xs text-slate-600 mt-4 pt-3 border-t border-slate-100">
                  <div className="flex items-center gap-1.5">
                    <Phone className="w-3.5 h-3.5 text-slate-400" />
                    <span>{user.phone || 'بدون هاتف'}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    {normalizedCardEmail ? (
                      <span className="font-mono text-[11px] text-slate-800 truncate" dir="ltr">
                        {normalizedCardEmail}
                      </span>
                    ) : (
                      <span className="text-[11px] text-slate-400">لا يوجد بريد إلكتروني مسجل</span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 text-[11px]">
                    <Link2 className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                    {!user.isActive ? (
                      <span className="text-rose-700 font-semibold">حساب غير مفعّل / بانتظار الاعتماد</span>
                    ) : normalizedCardEmail && user.authUid ? (
                      <span className="text-emerald-700 font-semibold">مرتبط بحساب دخول فعلي (Firebase Auth)</span>
                    ) : normalizedCardEmail ? (
                      <span className="text-sky-700 font-semibold">جاهز للربط التلقائي عند تسجيل الدخول</span>
                    ) : (
                      <span className="text-amber-700 font-semibold">أضف البريد الإلكتروني لتمكين الربط التلقائي</span>
                    )}
                  </div>

                  <div className="pt-2">
                    <span className="text-[10px] text-slate-400 font-bold block mb-1">
                      المراحل المصرح له بها:
                    </span>
                    <div className="flex flex-wrap gap-1">
                      {user.role === 'admin' ? (
                        <span className="text-[10px] bg-amber-50 text-amber-800 font-semibold px-2 py-0.5 rounded border border-amber-200">
                          جميع المراحل والفصول
                        </span>
                      ) : userStages.length === 0 ? (
                        <span className="text-[10px] text-slate-400">لم تُحدد مراحل</span>
                      ) : (
                        userStages.map((st) => (
                          <span
                            key={st.id}
                            className="text-[10px] bg-slate-100 text-slate-700 px-1.5 py-0.5 rounded"
                          >
                            {st.name}
                          </span>
                        ))
                      )}
                    </div>
                  </div>

                  {user.role === 'servant' && (
                    <div className="pt-2">
                      <span className="text-[10px] text-slate-400 font-bold block mb-1">
                        نطاق إدارة الفصول والحضور:
                      </span>
                      <div className="flex flex-wrap gap-1">
                        {user.permissionScope === 'stage_wide' ? (
                          <span className="text-[10px] bg-amber-50 text-amber-800 border border-amber-200 font-semibold px-2 py-0.5 rounded">
                            إشراف كامل على جميع فصول المراحل المصرح بها
                          </span>
                        ) : user.assignedClassIds && user.assignedClassIds.length > 0 ? (
                          classes
                            .filter((c) => user.assignedClassIds?.includes(c.id))
                            .map((cls) => (
                              <span
                                key={cls.id}
                                className="text-[10px] bg-sky-50 text-sky-800 border border-sky-200 px-1.5 py-0.5 rounded"
                              >
                                {cls.name}
                              </span>
                            ))
                        ) : (
                          <span className="text-[10px] text-rose-700 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded font-semibold">
                            لا توجد فصول مسندة حاليًا
                          </span>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Status and Action Buttons */}
              <div className="mt-5 pt-3 border-t border-slate-100 flex items-center justify-between">
                <button
                  type="button"
                  disabled={!isOnline || user.id === currentUser.id}
                  onClick={async () => {
                    setActionErrorMsg(null);
                    try {
                      await toggleUserStatus(user.id);
                      setSuccessMsg(
                        user.isActive
                          ? `تم تعطيل حساب «${user.name}» بنجاح.`
                          : `تم تفعيل حساب «${user.name}» بنجاح.`
                      );
                      setTimeout(() => setSuccessMsg(null), 4000);
                    } catch (err: any) {
                      setActionErrorMsg(err?.message || 'تعذر تغيير حالة الحساب.');
                    }
                  }}
                  className={`text-xs font-bold px-3 py-1.5 rounded-xl flex items-center gap-1.5 transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                    user.isActive
                      ? 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100 border border-emerald-200'
                      : 'bg-red-100 text-red-800 hover:bg-red-200 border border-red-300'
                  }`}
                  title={
                    !isOnline
                      ? 'تغيير حالة الحساب يتطلب اتصالاً بالإنترنت'
                      : user.id === currentUser.id
                        ? 'لا يمكن تعطيل الحساب الحالي'
                        : user.isActive
                          ? 'انقر لتعطيل الحساب'
                          : 'انقر لتفعيل الحساب'
                  }
                >
                  <Power className="w-3.5 h-3.5" />
                  <span>{user.isActive ? 'الحساب مفعّل' : 'الحساب معطّل'}</span>
                </button>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => handleOpenEdit(user)}
                    className="p-1.5 rounded-lg bg-slate-100 hover:bg-amber-100 text-slate-600 hover:text-amber-700"
                    title="تعديل المستخدم"
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                  </button>

                  {user.id !== currentUser.id && (
                    <button
                      type="button"
                      disabled={!isOnline}
                      onClick={() => {
                        setActionErrorMsg(null);
                        const safety = checkUserDeleteSafety(user, {
                          currentUserId: currentUser.id,
                          attendanceRecords,
                          visitationNotes,
                          classes,
                          students,
                          ministries,
                          events,
                          tasks,
                          financialRecords,
                        });
                        setDeleteTarget({ user, safety });
                      }}
                      className="p-1.5 rounded-lg bg-slate-100 hover:bg-red-100 text-slate-600 hover:text-red-700 disabled:opacity-40 disabled:cursor-not-allowed"
                      title={!isOnline ? 'حذف المستخدم يتطلب اتصالاً بالإنترنت' : 'حذف المستخدم'}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
      )}

      {/* Add / Edit User Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm" role="dialog" aria-modal="true">
          <div className="relative w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden text-right animate-in fade-in zoom-in-95">
            <div className="bg-slate-900 p-4 text-white flex items-center justify-between border-b border-amber-600/30">
              <h2 className="font-bold text-base text-amber-100">
                {editingUser ? `تعديل المستخدم: ${editingUser.name}` : 'إضافة خادم / مشرف جديد'}
              </h2>
              <button
                type="button"
                onClick={() => {
                  setIsModalOpen(false);
                  setActiveJoinRequest(null);
                }}
                className="text-slate-400 hover:text-white"
                aria-label="إغلاق"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveUser} className="p-6 space-y-4 max-h-[82vh] overflow-y-auto">
              {activeJoinRequest && (
                <div className="p-3 rounded-xl bg-sky-50 border border-sky-200 text-sky-900 text-xs space-y-1">
                  <div className="font-bold">
                    اعتماد طلب انضمام: {activeJoinRequest.fullName}
                  </div>
                  {activeJoinRequest.requestedStageOrService && (
                    <div className="text-[11px]">
                      المرحلة / الخدمة المطلوبة: {activeJoinRequest.requestedStageOrService}
                    </div>
                  )}
                </div>
              )}

              {errorMsg && (
                <div className="p-3 rounded-xl bg-red-50 text-red-700 text-xs font-semibold border border-red-200 flex items-center gap-1.5">
                  <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
                  <span>{errorMsg}</span>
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
                    className="text-[11px] font-bold text-indigo-700 hover:underline px-2 py-1 rounded bg-indigo-100/70"
                  >
                    تغيير الربط
                  </button>
                </div>
              ) : (
                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-600 text-xs flex items-center justify-between">
                  <span>غير مرتبط بملف شخصي مركزي بعد.</span>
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
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  الاسم بالكامل <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  placeholder="مثال: أ/ كيرلس صبحي"
                  className="w-full p-2.5 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-amber-500 outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    اسم الدخول <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={formData.username}
                    onChange={(e) => setFormData({ ...formData, username: e.target.value })}
                    placeholder="servant_username"
                    className="w-full p-2.5 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-amber-500 outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    البريد الإلكتروني للربط مع Firebase Auth
                  </label>
                  <input
                    type="email"
                    dir="ltr"
                    value={formData.email}
                    onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                    placeholder="servant@example.com"
                    className="w-full p-2.5 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-amber-500 outline-none font-mono text-left"
                  />
                </div>
              </div>

              {editingUser?.authUid &&
                normalizeServantEmail(editingUser.email) !== normalizeServantEmail(formData.email) && (
                  <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-[11px] text-rose-900 leading-relaxed">
                    <span className="font-bold">تنبيه إلغاء الارتباط:</span> تغيير أو مسح البريد الإلكتروني سيفصل ارتباط حساب الدخول السابق (<span className="font-mono">{editingUser.authUid.slice(0, 8)}...</span>) حتى يعيد الخادم الدخول بالبريد الجديد المؤكد.
                  </div>
                )}

              <div className="p-2.5 rounded-xl bg-amber-50/70 border border-amber-200 text-[11px] text-amber-900 leading-relaxed">
                <span className="font-bold">ملاحظة أمان:</span> يسجل الخادم دخوله بحسابه في Google أو بالبريد المؤكد عبر نافذة الدخول، ويتعرف النظام عليه تلقائيًا من خلال بريده المسجل هنا مع الحفاظ على معرفه الأصلي وكافة فصوله وسجلاته.
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    نوع الصلاحية
                  </label>
                  <select
                    value={formData.role}
                    onChange={(e) =>
                      setFormData({ ...formData, role: e.target.value as UserRole })
                    }
                    className="w-full p-2.5 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-amber-500 outline-none"
                  >
                    <option value="servant">خادم Servant</option>
                    <option value="admin">مشرف عام Admin</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">رقم الهاتف</label>
                  <input
                    type="tel"
                    value={formData.phone}
                    onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                    placeholder="012xxxxxxxx"
                    className="w-full p-2.5 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-amber-500 outline-none"
                  />
                </div>
              </div>

              {/* Stages & Scope permission checkboxes */}
              {formData.role === 'servant' && (
                <>
                  {editingUser &&
                    editingUser.role === 'servant' &&
                    !editingUser.permissionScope &&
                    (editingUser.assignedClassIds?.length || 0) === 0 &&
                    editingUser.assignedStageIds.length > 0 && (
                      <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-300 text-[11px] text-amber-950 leading-relaxed">
                        <span className="font-bold">تحديث أمني للحساب:</span> لم يكن لهذا الحساب نطاق إشراف صريح محفوظ، وأصبحت الفصول الفارغة لا تمنح إشرافًا عامًا تلقائيًا. اختر «إشراف كامل على المرحلة» أدناه إذا كان منوطًا به إدارة كل فصول مراحله.
                      </div>
                    )}

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">
                      المراحل المصرح لهذا الخادم بتسجيل حضورها:
                    </label>
                    <div className="space-y-1.5 p-2 rounded-xl border border-slate-200 bg-slate-50 max-h-36 overflow-y-auto">
                      {stages.map((stage) => {
                        const isChecked = formData.assignedStageIds.includes(stage.id);
                        return (
                          <label
                            key={stage.id}
                            className="flex items-center space-x-2 space-x-reverse text-xs text-slate-800 cursor-pointer p-1 rounded hover:bg-slate-200"
                          >
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setFormData({
                                    ...formData,
                                    assignedStageIds: [...formData.assignedStageIds, stage.id],
                                  });
                                } else {
                                  setFormData({
                                    ...formData,
                                    assignedStageIds: formData.assignedStageIds.filter(
                                      (id) => id !== stage.id
                                    ),
                                  });
                                }
                              }}
                              className="rounded text-amber-600 focus:ring-amber-500"
                            />
                            <span>{stage.name}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">
                      نطاق الصلاحية على الفصول:
                    </label>
                    <div className="grid grid-cols-1 gap-2">
                      <label
                        className={`flex items-start gap-2 p-2.5 rounded-xl border text-xs cursor-pointer transition-colors ${
                          formData.permissionScope === 'classes_only'
                            ? 'bg-sky-50 border-sky-300 text-sky-950'
                            : 'bg-slate-50 border-slate-200 text-slate-700'
                        }`}
                      >
                        <input
                          type="radio"
                          name="permissionScope"
                          checked={formData.permissionScope === 'classes_only'}
                          onChange={() =>
                            setFormData({ ...formData, permissionScope: 'classes_only' })
                          }
                          className="mt-0.5 text-amber-600 focus:ring-amber-500"
                        />
                        <div>
                          <div className="font-bold">صلاحية على فصول محددة فقط</div>
                          <div className="text-[11px] opacity-80">
                            يدير الخادم الفصول المختارة أدناه فقط (وإذا لم يُحدد فصل فلا يملك صلاحية تحضير).
                          </div>
                        </div>
                      </label>

                      <label
                        className={`flex items-start gap-2 p-2.5 rounded-xl border text-xs cursor-pointer transition-colors ${
                          formData.permissionScope === 'stage_wide'
                            ? 'bg-amber-50 border-amber-300 text-amber-950'
                            : 'bg-slate-50 border-slate-200 text-slate-700'
                        }`}
                      >
                        <input
                          type="radio"
                          name="permissionScope"
                          checked={formData.permissionScope === 'stage_wide'}
                          onChange={() =>
                            setFormData({ ...formData, permissionScope: 'stage_wide' })
                          }
                          className="mt-0.5 text-amber-600 focus:ring-amber-500"
                        />
                        <div>
                          <div className="font-bold">إشراف كامل على المرحلة</div>
                          <div className="text-[11px] opacity-80">
                            تصريح صريح لإدارة جميع فصول المراحل المختارة الحالية والمستقبلية.
                          </div>
                        </div>
                      </label>
                    </div>
                  </div>

                  {formData.permissionScope === 'classes_only' ? (
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="block text-xs font-bold text-slate-700">
                          الفصول المسندة لهذا الخادم:
                        </label>
                        <span className="text-[10px] text-slate-500">
                          (عدم اختيار أي فصل يعني بدون صلاحية على الفصول)
                        </span>
                      </div>
                      <div className="space-y-1.5 p-2 rounded-xl border border-slate-200 bg-slate-50 max-h-36 overflow-y-auto">
                        {classes
                          .filter(
                            (c) =>
                              formData.assignedStageIds.length === 0 ||
                              formData.assignedStageIds.includes(c.stageId)
                          )
                          .map((cls) => {
                            const isChecked = formData.assignedClassIds?.includes(cls.id);
                            const stageObj = stages.find((s) => s.id === cls.stageId);
                            return (
                              <label
                                key={cls.id}
                                className="flex items-center space-x-2 space-x-reverse text-xs text-slate-800 cursor-pointer p-1 rounded hover:bg-slate-200"
                              >
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  onChange={(e) => {
                                    if (e.target.checked) {
                                      setFormData({
                                        ...formData,
                                        assignedClassIds: [
                                          ...(formData.assignedClassIds || []),
                                          cls.id,
                                        ],
                                      });
                                    } else {
                                      setFormData({
                                        ...formData,
                                        assignedClassIds: (formData.assignedClassIds || []).filter(
                                          (id) => id !== cls.id
                                        ),
                                      });
                                    }
                                  }}
                                  className="rounded text-amber-600 focus:ring-amber-500"
                                />
                                <span>{cls.name}</span>
                                <span className="text-[10px] text-slate-400">({stageObj?.name})</span>
                              </label>
                            );
                          })}
                      </div>
                    </div>
                  ) : (
                    <div className="p-2.5 rounded-xl bg-amber-50/80 border border-amber-200 text-[11px] text-amber-900">
                      يشمل الإشراف الكامل جميع فصول المراحل المحددة أعلاه تلقائيًا دون التقيد بقائمة فصول فرعية.
                    </div>
                  )}
                </>
              )}

              {/* Active Toggle */}
              <div className="flex items-center space-x-2 space-x-reverse pt-2">
                <input
                  type="checkbox"
                  id="userActiveToggle"
                  checked={formData.isActive}
                  onChange={(e) => setFormData({ ...formData, isActive: e.target.checked })}
                  className="rounded text-amber-600 focus:ring-amber-500"
                />
                <label
                  htmlFor="userActiveToggle"
                  className="text-xs font-bold text-slate-800 cursor-pointer"
                >
                  الحساب مفعل ومصرح له بالدخول للنظام
                </label>
              </div>

              <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsModalOpen(false);
                    setActiveJoinRequest(null);
                  }}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white text-xs font-bold shadow-sm flex items-center gap-1.5"
                >
                  {isSaving ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>جاري الحفظ في Firestore...</span>
                    </>
                  ) : (
                    <span>حفظ الحساب والصلاحيات</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Central Person Selector Modal */}
      <PersonSelectorModal
        isOpen={isPersonSelectorOpen}
        onClose={() => setIsPersonSelectorOpen(false)}
        onSelectPerson={handleSelectPersonForServant}
        mode="servant"
      />

      {/* Confirm Delete / Deactivate Servant Modal */}
      <ConfirmDeleteModal
        isOpen={Boolean(deleteTarget)}
        safety={deleteTarget?.safety || null}
        isOnline={isOnline}
        onClose={() => setDeleteTarget(null)}
        deactivateLabel="تعطيل الحساب بدل الحذف"
        onDeactivate={async () => {
          if (!deleteTarget) return;
          await toggleUserStatus(deleteTarget.user.id);
          setSuccessMsg(`تم تعطيل حساب الخادم «${deleteTarget.user.name}» بنجاح مع الحفاظ على كافة سجلاته المرتبطة.`);
          setTimeout(() => setSuccessMsg(null), 5000);
        }}
        onConfirmDelete={async () => {
          if (!deleteTarget) return;
          await deleteUser(deleteTarget.user.id);
          setSuccessMsg(`تم حذف حساب الخادم «${deleteTarget.user.name}» من قاعدة البيانات بنجاح.`);
          setTimeout(() => setSuccessMsg(null), 4000);
        }}
      />

      {/* Temporary Admin Duplicate Servant Inspection & Cleanup Modal */}
      <DuplicateServantCleanupModal
        isOpen={isDuplicateCleanupOpen}
        onClose={() => setIsDuplicateCleanupOpen(false)}
      />
    </div>
  );
};
