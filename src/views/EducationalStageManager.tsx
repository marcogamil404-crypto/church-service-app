import React, { useState, useMemo } from 'react';
import { useChurch } from '../context/ChurchContext.tsx';
import { Person } from '../types/church.ts';
import {
  GraduationCap,
  Search,
  Filter,
  CheckSquare,
  Square,
  AlertTriangle,
  CheckCircle2,
  Save,
  RotateCcw,
  FastForward,
  ChevronRight,
  ChevronLeft,
  X,
  Loader2,
  Calendar,
  Users,
  BookOpen,
  ArrowRight,
  Info,
  Sparkles,
  HelpCircle,
  Clock,
  Briefcase,
  UserCheck,
} from 'lucide-react';
import {
  EDUCATIONAL_STAGES,
  EDUCATIONAL_CATEGORIES,
  inspectPersonEducation,
  advanceEducationalStage,
  matchStageByName,
} from '../utils/educationalStageLogic.ts';
import {
  updatePersonEducationalStage,
  bulkUpdatePeopleEducationalStages,
} from '../services/educationalStageService.ts';

export const EducationalStageManager: React.FC = () => {
  const {
    currentUser,
    people,
    families,
    refreshUpdatedPeopleAndFamilies,
    setActiveTab,
    isOnline,
  } = useChurch();

  // Search & Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [outdatedFilterOnly, setOutdatedFilterOnly] = useState(false);
  const [selectedPeopleIds, setSelectedPeopleIds] = useState<Set<string>>(new Set());

  // Staged pending changes: Map<personId, newStage>
  const [pendingChanges, setPendingChanges] = useState<Map<string, string>>(new Map());

  // Operations state
  const [savingPersonId, setSavingPersonId] = useState<string | null>(null);
  const [isBulkSaving, setIsBulkSaving] = useState(false);
  const [bulkProgress, setBulkProgress] = useState<{ current: number; total: number } | null>(null);
  const [isReviewModalOpen, setIsReviewModalOpen] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Pagination
  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 25;

  // Selected preset for bulk assign
  const [bulkPresetStage, setBulkPresetStage] = useState<string>('');

  // 1. Admin Guard
  if (currentUser?.role !== 'admin') {
    return (
      <div className="bg-white rounded-2xl p-10 border border-slate-200 text-center text-right space-y-4 max-w-2xl mx-auto my-12 shadow-sm">
        <div className="w-16 h-16 bg-amber-50 text-amber-600 rounded-full flex items-center justify-center mx-auto mb-2 border border-amber-200">
          <AlertTriangle className="w-8 h-8" />
        </div>
        <h2 className="text-2xl font-bold text-slate-800">صلاحية محددة للمشرف العام فقط</h2>
        <p className="text-slate-600 leading-relaxed text-sm">
          ميزة مراجعة وتحديث المراحل التعليمية والدراسية مخصصة لحساب المشرف العام (Admin) فقط، نظراً لتأثيرها المباشر على سجلات الأفراد المركزية والعائلات.
        </p>
        <button
          onClick={() => setActiveTab('home')}
          className="px-6 py-2.5 bg-slate-800 text-white rounded-xl text-sm font-medium hover:bg-slate-700 transition"
        >
          العودة للرئيسية
        </button>
      </div>
    );
  }

  // Pre-calculate inspection for all people
  const inspectedPeople = useMemo(() => {
    return people.map((person) => {
      const inspection = inspectPersonEducation(person);
      // Find linked family if any
      const linkedFamily = families.find((f) =>
        f.members?.some((m) => m.personId === person.id)
      );
      return {
        person,
        inspection,
        linkedFamily,
      };
    });
  }, [people, families]);

  // Overall Statistics
  const stats = useMemo(() => {
    let outdatedCount = 0;
    let studentsCount = 0;
    let graduatedCount = 0;
    let workingCount = 0;
    let emptyCount = 0;

    for (const item of inspectedPeople) {
      if (item.inspection.isOutdated) outdatedCount++;
      if (['nursery', 'primary', 'prep', 'sec', 'vocational', 'university'].includes(item.inspection.category)) {
        studentsCount++;
      } else if (item.inspection.category === 'graduated') {
        graduatedCount++;
      } else if (item.inspection.category === 'working') {
        workingCount++;
      }
      if (!item.person.occupation || !item.person.occupation.trim()) {
        emptyCount++;
      }
    }

    return {
      total: inspectedPeople.length,
      outdatedCount,
      studentsCount,
      graduatedCount,
      workingCount,
      emptyCount,
      pendingEditsCount: pendingChanges.size,
    };
  }, [inspectedPeople, pendingChanges]);

  // Filtered list
  const filteredList = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    return inspectedPeople.filter(({ person, inspection }) => {
      // Search query (name or national ID)
      if (q) {
        const matchesName = person.fullName.toLowerCase().includes(q);
        const matchesNatId = person.nationalId && person.nationalId.includes(q);
        const matchesStage = person.occupation && person.occupation.toLowerCase().includes(q);
        if (!matchesName && !matchesNatId && !matchesStage) {
          return false;
        }
      }

      // Outdated only filter
      if (outdatedFilterOnly && !inspection.isOutdated) {
        return false;
      }

      // Category filter
      if (categoryFilter !== 'all') {
        if (categoryFilter === 'outdated') {
          return inspection.isOutdated;
        }
        if (categoryFilter === 'students') {
          return ['nursery', 'primary', 'prep', 'sec', 'vocational', 'university'].includes(inspection.category);
        }
        if (categoryFilter === 'empty') {
          return !person.occupation || !person.occupation.trim();
        }
        if (categoryFilter === 'pending') {
          return pendingChanges.has(person.id);
        }
        if (inspection.category !== categoryFilter) {
          return false;
        }
      }

      return true;
    });
  }, [inspectedPeople, searchQuery, categoryFilter, outdatedFilterOnly, pendingChanges]);

  // Paginated records
  const totalPages = Math.ceil(filteredList.length / pageSize) || 1;
  const paginatedList = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredList.slice(start, start + pageSize);
  }, [filteredList, currentPage, pageSize]);

  // Select/Deselect handlers
  const handleToggleSelectPerson = (id: string) => {
    setSelectedPeopleIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSelectAllFiltered = () => {
    if (selectedPeopleIds.size === filteredList.length) {
      setSelectedPeopleIds(new Set());
    } else {
      setSelectedPeopleIds(new Set(filteredList.map((item) => item.person.id)));
    }
  };

  // Change staging handlers
  const handleStageChange = (personId: string, newStage: string) => {
    setPendingChanges((prev) => {
      const next = new Map(prev);
      const person = people.find((p) => p.id === personId);
      if (person && (person.occupation || '').trim() === newStage.trim()) {
        next.delete(personId); // Reverted back to original
      } else {
        next.set(personId, newStage.trim());
      }
      return next;
    });
  };

  const handleResetPersonChange = (personId: string) => {
    setPendingChanges((prev) => {
      const next = new Map(prev);
      next.delete(personId);
      return next;
    });
  };

  // Quick Advancement for single person
  const handleAdvanceSinglePerson = (person: Person, years: number) => {
    const current = pendingChanges.get(person.id) || person.occupation || '';
    const advanced = advanceEducationalStage(current, years);
    handleStageChange(person.id, advanced);
  };

  // Bulk Advancement for selected people
  const handleBulkAdvanceSelected = (years: number) => {
    if (selectedPeopleIds.size === 0) {
      setFeedbackMsg({ type: 'error', text: 'يرجى تحديد الأفراد المراد ترقيتهم أولاً عبر مربعات التحديد.' });
      return;
    }

    let affectedCount = 0;
    setPendingChanges((prev) => {
      const next = new Map(prev);
      for (const id of selectedPeopleIds) {
        const p = people.find((item) => item.id === id);
        if (p) {
          const current = next.get(id) || p.occupation || '';
          const advanced = advanceEducationalStage(current, years);
          if (advanced !== (p.occupation || '')) {
            next.set(id, advanced);
            affectedCount++;
          }
        }
      }
      return next;
    });

    setFeedbackMsg({
      type: 'success',
      text: `تم اقتراح ترقية (${years > 0 ? `+${years} سنوات` : ''}) لـ ${affectedCount} من الأفراد المحددين. يرجى مراجعة الجدول ثم الضغط على حفظ التعديلات.`,
    });
  };

  // Bulk set stage from preset
  const handleBulkAssignPreset = () => {
    if (!bulkPresetStage) {
      setFeedbackMsg({ type: 'error', text: 'يرجى اختيار المرحلة من القائمة المنسدلة.' });
      return;
    }
    if (selectedPeopleIds.size === 0) {
      setFeedbackMsg({ type: 'error', text: 'يرجى تحديد أفراد عبر مربعات الاختيار أولاً.' });
      return;
    }

    setPendingChanges((prev) => {
      const next = new Map(prev);
      for (const id of selectedPeopleIds) {
        const p = people.find((item) => item.id === id);
        if (p && (p.occupation || '').trim() !== bulkPresetStage.trim()) {
          next.set(id, bulkPresetStage.trim());
        }
      }
      return next;
    });

    setFeedbackMsg({
      type: 'success',
      text: `تم تعيين «${bulkPresetStage}» لـ ${selectedPeopleIds.size} فرداً. راجع البيانات ثم اضغط تأكيد وحفظ.`,
    });
    setBulkPresetStage('');
  };

  // Bulk apply age-based suggestions
  const handleBulkApplySuggestions = () => {
    if (selectedPeopleIds.size === 0) {
      setFeedbackMsg({ type: 'error', text: 'يرجى تحديد أفراد لتطبيق الاقتراحات عليهم.' });
      return;
    }

    let appliedCount = 0;
    setPendingChanges((prev) => {
      const next = new Map(prev);
      for (const id of selectedPeopleIds) {
        const item = inspectedPeople.find((i) => i.person.id === id);
        if (item && item.inspection.suggestedStage) {
          next.set(id, item.inspection.suggestedStage);
          appliedCount++;
        }
      }
      return next;
    });

    setFeedbackMsg({
      type: 'success',
      text: `تم تطبيق الاقتراحات المقدرة حسب العمر لـ ${appliedCount} فرداً. راجع التغييرات بعناية قبل الحفظ.`,
    });
  };

  // Save Single Person Handler
  const handleSaveSinglePerson = async (person: Person) => {
    const newStage = pendingChanges.get(person.id);
    if (!newStage) return;

    setSavingPersonId(person.id);
    setFeedbackMsg(null);

    try {
      const res = await updatePersonEducationalStage(
        person.id,
        newStage,
        person,
        families,
        currentUser
      );

      // Update local state in ChurchContext
      refreshUpdatedPeopleAndFamilies([res.person], res.affectedFamilies);

      // Remove from pending
      setPendingChanges((prev) => {
        const next = new Map(prev);
        next.delete(person.id);
        return next;
      });

      setFeedbackMsg({ type: 'success', text: res.message });
    } catch (err: any) {
      setFeedbackMsg({ type: 'error', text: err.message || 'حدث خطأ أثناء حفظ التحديث.' });
    } finally {
      setSavingPersonId(null);
    }
  };

  // Bulk Save Execution
  const handleExecuteBulkSave = async () => {
    if (pendingChanges.size === 0) {
      setIsReviewModalOpen(false);
      return;
    }

    setIsBulkSaving(true);
    setBulkProgress({ current: 0, total: pendingChanges.size });
    setFeedbackMsg(null);

    const updates = Array.from(pendingChanges.entries()).map(([personId, newStage]) => ({
      personId,
      newStage,
    }));

    try {
      const res = await bulkUpdatePeopleEducationalStages(
        updates,
        people,
        families,
        currentUser,
        {},
        (current, total) => {
          setBulkProgress({ current, total });
        }
      );

      // Synchronize context state with updated people
      refreshUpdatedPeopleAndFamilies(res.updatedPeople, res.updatedFamilies);

      setPendingChanges(new Map());
      setSelectedPeopleIds(new Set());
      setIsReviewModalOpen(false);
      setFeedbackMsg({ type: 'success', text: res.message });
    } catch (err: any) {
      setFeedbackMsg({ type: 'error', text: err.message || 'حدث خطأ أثناء الحفظ المجمع.' });
    } finally {
      setIsBulkSaving(false);
      setBulkProgress(null);
    }
  };

  return (
    <div className="space-y-6 pb-20 font-sans text-right" dir="rtl">
      {/* 1. Header Section */}
      <div className="bg-gradient-to-l from-slate-900 via-indigo-950 to-slate-900 rounded-2xl p-6 sm:p-8 text-white shadow-lg border border-indigo-900/50">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-xl bg-amber-500/20 border border-amber-400/30 flex items-center justify-center text-amber-300">
                <GraduationCap className="w-7 h-7" />
              </div>
              <div>
                <span className="inline-block px-2.5 py-0.5 rounded-full text-xs font-semibold bg-indigo-800/80 text-indigo-200 border border-indigo-700/60 mb-1">
                  أدوات المشرف العام (Admin Only)
                </span>
                <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
                  مراجعة وتحديث المراحل التعليمية للأفراد
                </h1>
              </div>
            </div>
            <p className="text-slate-300 text-sm max-w-3xl leading-relaxed">
              تتيح هذه الشاشة فحص وتصحيح بيانات العمل والدراسة للأفراد المسجلين (مثل ملفات Excel المستوردة التي مضى عليها 3–4 سنوات). يمكنك الترقية الفردية أو الجماعية بمراجعة دقيقة دون أي تعميم آلي عشوائي.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 self-start md:self-auto">
            {pendingChanges.size > 0 && (
              <button
                onClick={() => setIsReviewModalOpen(true)}
                className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-sm flex items-center gap-2 shadow-lg shadow-amber-500/20 transition animate-pulse"
              >
                <Save className="w-4 h-4" />
                <span>مراجعة وحفظ التعديلات ({pendingChanges.size})</span>
              </button>
            )}
            <button
              onClick={() => setActiveTab('families')}
              className="px-4 py-2.5 rounded-xl bg-slate-800/90 hover:bg-slate-700 text-slate-200 text-sm font-medium border border-slate-700 transition flex items-center gap-2"
            >
              <span>سجل العائلات</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* 2. Top Statistic Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 mt-6 pt-6 border-t border-indigo-900/40">
          <div className="bg-slate-800/60 rounded-xl p-3 border border-slate-700/60">
            <span className="text-xs text-slate-400 block mb-1">إجمالي الأفراد</span>
            <span className="text-xl font-bold text-white">{stats.total}</span>
          </div>

          <div className="bg-slate-800/60 rounded-xl p-3 border border-slate-700/60">
            <span className="text-xs text-amber-300 block mb-1">يحتاج مراجعة (قديم)</span>
            <span className="text-xl font-bold text-amber-400">{stats.outdatedCount}</span>
          </div>

          <div className="bg-slate-800/60 rounded-xl p-3 border border-slate-700/60">
            <span className="text-xs text-blue-300 block mb-1">مقيدون بالتعليم</span>
            <span className="text-xl font-bold text-blue-300">{stats.studentsCount}</span>
          </div>

          <div className="bg-slate-800/60 rounded-xl p-3 border border-slate-700/60">
            <span className="text-xs text-purple-300 block mb-1">خريجون</span>
            <span className="text-xl font-bold text-purple-300">{stats.graduatedCount}</span>
          </div>

          <div className="bg-slate-800/60 rounded-xl p-3 border border-slate-700/60">
            <span className="text-xs text-emerald-300 block mb-1">سوق العمل والوظائف</span>
            <span className="text-xl font-bold text-emerald-300">{stats.workingCount}</span>
          </div>

          <div className="bg-amber-950/40 rounded-xl p-3 border border-amber-600/40">
            <span className="text-xs text-amber-200 block mb-1">تعديلات معلقة</span>
            <span className="text-xl font-bold text-amber-300">{stats.pendingEditsCount}</span>
          </div>
        </div>
      </div>

      {/* Offline Notice Banner (Online-Only Admin Operation) */}
      {!isOnline && (
        <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs sm:text-sm font-semibold flex items-center gap-2.5">
          <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
          <span>
            أنت الآن غير متصل بالإنترنت — عمليات حفظ التعديلات الفردية والجماعية على المراحل التعليمية متاحة فقط أثناء الاتصال المباشر بالإنترنت لتفادي تعارض الدفعات.
          </span>
        </div>
      )}

      {/* 3. Feedback Banner */}
      {feedbackMsg && (
        <div
          className={`p-4 rounded-xl flex items-start gap-3 border ${
            feedbackMsg.type === 'success'
              ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
              : 'bg-rose-50 text-rose-900 border-rose-200'
          }`}
        >
          {feedbackMsg.type === 'success' ? (
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
          ) : (
            <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
          )}
          <div className="flex-1 text-sm font-medium">{feedbackMsg.text}</div>
          <button
            onClick={() => setFeedbackMsg(null)}
            className="text-slate-400 hover:text-slate-600 p-1"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 4. Filter & Search Controls */}
      <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm space-y-4">
        <div className="flex flex-col md:flex-row items-center gap-4">
          {/* Search Box */}
          <div className="relative flex-1 w-full">
            <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-3.5" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setCurrentPage(1);
              }}
              placeholder="ابحث بالاسم الكامل أو الرقم القومي أو المرحلة..."
              className="w-full pl-4 pr-10 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute left-3 top-3 text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Outdated Quick Filter */}
          <button
            onClick={() => {
              setOutdatedFilterOnly(!outdatedFilterOnly);
              setCurrentPage(1);
            }}
            className={`px-4 py-2.5 rounded-xl text-sm font-semibold flex items-center gap-2 border transition shrink-0 ${
              outdatedFilterOnly
                ? 'bg-amber-600 text-white border-amber-600 shadow-sm'
                : 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
            }`}
          >
            <Clock className="w-4 h-4" />
            <span>عرض السجلات التي تحتاج مراجعة فقط ({stats.outdatedCount})</span>
          </button>
        </div>

        {/* Category Pills */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1 text-xs font-medium">
          <button
            onClick={() => {
              setCategoryFilter('all');
              setCurrentPage(1);
            }}
            className={`px-3 py-1.5 rounded-lg border transition shrink-0 ${
              categoryFilter === 'all'
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200'
            }`}
          >
            الكل ({inspectedPeople.length})
          </button>

          <button
            onClick={() => {
              setCategoryFilter('students');
              setCurrentPage(1);
            }}
            className={`px-3 py-1.5 rounded-lg border transition shrink-0 ${
              categoryFilter === 'students'
                ? 'bg-indigo-600 text-white border-indigo-600'
                : 'bg-indigo-50 text-indigo-700 border-indigo-200 hover:bg-indigo-100'
            }`}
          >
            الطلاب فقط ({stats.studentsCount})
          </button>

          {EDUCATIONAL_CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              onClick={() => {
                setCategoryFilter(cat.id);
                setCurrentPage(1);
              }}
              className={`px-3 py-1.5 rounded-lg border transition shrink-0 ${
                categoryFilter === cat.id
                  ? 'bg-indigo-600 text-white border-indigo-600 font-bold'
                  : `${cat.color} hover:opacity-90`
              }`}
            >
              {cat.label}
            </button>
          ))}

          <button
            onClick={() => {
              setCategoryFilter('empty');
              setCurrentPage(1);
            }}
            className={`px-3 py-1.5 rounded-lg border transition shrink-0 ${
              categoryFilter === 'empty'
                ? 'bg-rose-600 text-white border-rose-600'
                : 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100'
            }`}
          >
            غير مسجل ({stats.emptyCount})
          </button>

          {pendingChanges.size > 0 && (
            <button
              onClick={() => {
                setCategoryFilter('pending');
                setCurrentPage(1);
              }}
              className={`px-3 py-1.5 rounded-lg border transition shrink-0 ${
                categoryFilter === 'pending'
                  ? 'bg-amber-600 text-white border-amber-600'
                  : 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
              }`}
            >
              معدل غير محفوظ ({pendingChanges.size})
            </button>
          )}
        </div>
      </div>

      {/* 5. Bulk Actions Bar (Sticky/Prominent) */}
      <div className="bg-indigo-50/80 border border-indigo-200 rounded-2xl p-4 shadow-sm flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <button
            onClick={handleSelectAllFiltered}
            className="flex items-center gap-2 px-3 py-2 bg-white rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition"
          >
            {selectedPeopleIds.size === filteredList.length && filteredList.length > 0 ? (
              <CheckSquare className="w-4 h-4 text-indigo-600" />
            ) : (
              <Square className="w-4 h-4 text-slate-400" />
            )}
            <span>
              {selectedPeopleIds.size === filteredList.length && filteredList.length > 0
                ? 'إلغاء تحديد الكل'
                : `تحديد الكل الظاهر (${filteredList.length})`}
            </span>
          </button>

          {selectedPeopleIds.size > 0 && (
            <span className="text-xs font-bold text-indigo-950 bg-indigo-200/80 px-2.5 py-1 rounded-lg">
              تم تحديد {selectedPeopleIds.size} فرداً
            </span>
          )}
        </div>

        {/* Action presets for selected */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-slate-600 hidden sm:inline">إجراءات على المحددين:</span>

          <button
            onClick={() => handleBulkAdvanceSelected(1)}
            disabled={selectedPeopleIds.size === 0}
            className="px-3 py-1.5 bg-white text-indigo-900 border border-indigo-300 rounded-xl text-xs font-bold hover:bg-indigo-100 disabled:opacity-40 disabled:pointer-events-none transition flex items-center gap-1 shadow-2xs"
            title="ترقية المحددين سنة دراسية واحدة للأمام على السلم التعليمي"
          >
            <FastForward className="w-3.5 h-3.5" />
            <span>+1 سنة</span>
          </button>

          <button
            onClick={() => handleBulkAdvanceSelected(2)}
            disabled={selectedPeopleIds.size === 0}
            className="px-3 py-1.5 bg-white text-indigo-900 border border-indigo-300 rounded-xl text-xs font-bold hover:bg-indigo-100 disabled:opacity-40 disabled:pointer-events-none transition flex items-center gap-1 shadow-2xs"
            title="ترقية سنتين"
          >
            <FastForward className="w-3.5 h-3.5" />
            <span>+2 سنة</span>
          </button>

          <button
            onClick={() => handleBulkAdvanceSelected(3)}
            disabled={selectedPeopleIds.size === 0}
            className="px-3 py-1.5 bg-white text-indigo-900 border border-indigo-300 rounded-xl text-xs font-bold hover:bg-indigo-100 disabled:opacity-40 disabled:pointer-events-none transition flex items-center gap-1 shadow-2xs"
            title="ترقية ثلاث سنوات (مثلاً للملفات القديمة بنحو 3 سنوات)"
          >
            <FastForward className="w-3.5 h-3.5" />
            <span>+3 سنوات</span>
          </button>

          <button
            onClick={() => handleBulkAdvanceSelected(4)}
            disabled={selectedPeopleIds.size === 0}
            className="px-3 py-1.5 bg-white text-indigo-900 border border-indigo-300 rounded-xl text-xs font-bold hover:bg-indigo-100 disabled:opacity-40 disabled:pointer-events-none transition flex items-center gap-1 shadow-2xs"
            title="ترقية أربع سنوات"
          >
            <FastForward className="w-3.5 h-3.5" />
            <span>+4 سنوات</span>
          </button>

          {/* Quick preset dropdown */}
          <div className="flex items-center gap-1">
            <select
              value={bulkPresetStage}
              onChange={(e) => setBulkPresetStage(e.target.value)}
              disabled={selectedPeopleIds.size === 0}
              className="bg-white border border-slate-300 rounded-xl px-2.5 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-indigo-500 disabled:opacity-40"
            >
              <option value="">تعيين مرحلة محددة...</option>
              <optgroup label="المرحلة الابتدائية">
                {EDUCATIONAL_STAGES.filter((s) => s.category === 'primary').map((s) => (
                  <option key={s.id} value={s.name}>
                    {s.name}
                  </option>
                ))}
              </optgroup>
              <optgroup label="المرحلة الإعدادية">
                {EDUCATIONAL_STAGES.filter((s) => s.category === 'prep').map((s) => (
                  <option key={s.id} value={s.name}>
                    {s.name}
                  </option>
                ))}
              </optgroup>
              <optgroup label="المرحلة الثانوية">
                {EDUCATIONAL_STAGES.filter((s) => s.category === 'sec').map((s) => (
                  <option key={s.id} value={s.name}>
                    {s.name}
                  </option>
                ))}
              </optgroup>
              <optgroup label="الجامعة والمعاهد">
                {EDUCATIONAL_STAGES.filter((s) => s.category === 'university').map((s) => (
                  <option key={s.id} value={s.name}>
                    {s.name}
                  </option>
                ))}
              </optgroup>
              <optgroup label="خريجون وسوق العمل">
                <option value="خريج (مؤهل عالي)">خريج (مؤهل عالي)</option>
                <option value="دبلوم فني (صنايع / تجارة / زراعة)">دبلوم فني</option>
                <option value="موظف / يعمل">موظف / يعمل</option>
                <option value="أعمال حرة / قطاع خاص">أعمال حرة</option>
                <option value="ربة منزل">ربة منزل</option>
              </optgroup>
            </select>
            <button
              onClick={handleBulkAssignPreset}
              disabled={selectedPeopleIds.size === 0 || !bulkPresetStage}
              className="px-3 py-1.5 bg-indigo-700 text-white rounded-xl text-xs font-semibold hover:bg-indigo-800 disabled:opacity-40 transition"
            >
              تطبيق
            </button>
          </div>

          <button
            onClick={handleBulkApplySuggestions}
            disabled={selectedPeopleIds.size === 0}
            className="px-3 py-1.5 bg-amber-100 text-amber-900 border border-amber-300 rounded-xl text-xs font-bold hover:bg-amber-200 disabled:opacity-40 disabled:pointer-events-none transition flex items-center gap-1 shadow-2xs"
            title="تطبيق المرحلة المقترحة تقريبياً بحسب عمر كل فرد"
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-600" />
            <span>اقتراح العمر</span>
          </button>
        </div>
      </div>

      {/* 6. Main People Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-right text-sm">
            <thead className="bg-slate-50/90 border-b border-slate-200 text-slate-600 text-xs font-semibold">
              <tr>
                <th className="py-3.5 px-4 w-12 text-center">
                  <span className="sr-only">تحديد</span>
                </th>
                <th className="py-3.5 px-4 min-w-[200px]">الاسم الكامل والرقم القومي</th>
                <th className="py-3.5 px-3 min-w-[120px]">العمر والميلاد</th>
                <th className="py-3.5 px-3 min-w-[140px]">الأسرة المسجلة</th>
                <th className="py-3.5 px-4 min-w-[180px]">المرحلة المسجلة الحالية</th>
                <th className="py-3.5 px-4 min-w-[260px]">المرحلة الجديدة المقترحة</th>
                <th className="py-3.5 px-4 w-36 text-center">إجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {paginatedList.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400 text-sm">
                    لا توجد سجلات مطابقة للبحث أو الفلتر المختار.
                  </td>
                </tr>
              ) : (
                paginatedList.map(({ person, inspection, linkedFamily }) => {
                  const isSelected = selectedPeopleIds.has(person.id);
                  const stagedStage = pendingChanges.get(person.id);
                  const isPending = stagedStage !== undefined;
                  const currentDisplayStage = stagedStage !== undefined ? stagedStage : person.occupation || '';
                  const isSavingThis = savingPersonId === person.id;

                  return (
                    <tr
                      key={person.id}
                      className={`transition ${
                        isPending
                          ? 'bg-amber-50/60 hover:bg-amber-50'
                          : isSelected
                          ? 'bg-indigo-50/50 hover:bg-indigo-50'
                          : 'hover:bg-slate-50/80'
                      }`}
                    >
                      {/* Checkbox */}
                      <td className="py-3 px-4 text-center">
                        <button
                          onClick={() => handleToggleSelectPerson(person.id)}
                          className="text-slate-400 hover:text-indigo-600 transition"
                        >
                          {isSelected ? (
                            <CheckSquare className="w-5 h-5 text-indigo-600" />
                          ) : (
                            <Square className="w-5 h-5 text-slate-300" />
                          )}
                        </button>
                      </td>

                      {/* Name & National ID */}
                      <td className="py-3 px-4">
                        <div className="font-bold text-slate-900 leading-snug">{person.fullName}</div>
                        <div className="flex items-center gap-2 mt-1">
                          {person.nationalId ? (
                            <span className="font-mono text-xs px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                              {person.nationalId}
                            </span>
                          ) : (
                            <span className="text-xs text-slate-400">بدون رقم قومي</span>
                          )}
                          {person.phone && (
                            <span className="text-xs text-slate-500 font-mono">{person.phone}</span>
                          )}
                        </div>
                      </td>

                      {/* Age & Birth Date */}
                      <td className="py-3 px-3">
                        {inspection.calculatedAge !== undefined ? (
                          <div className="font-semibold text-slate-800">
                            {inspection.calculatedAge} سنة
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">غير معلوم</span>
                        )}
                        <span className="text-xs text-slate-500 block mt-0.5">
                          {person.dateOfBirth || 'بدون تاريخ ميلاد'}
                        </span>
                      </td>

                      {/* Family link */}
                      <td className="py-3 px-3 text-xs">
                        {linkedFamily ? (
                          <div>
                            <span className="font-semibold text-slate-800 block">
                              {linkedFamily.familyName}
                            </span>
                            <span className="text-slate-500 text-[11px] block">
                              رب الأسرة: {linkedFamily.headOfHousehold}
                            </span>
                          </div>
                        ) : (
                          <span className="text-slate-400">غير مرتبط بأسرة</span>
                        )}
                      </td>

                      {/* Current Recorded Stage */}
                      <td className="py-3 px-4">
                        <div className="space-y-1">
                          {person.occupation ? (
                            <span className="inline-block px-2.5 py-1 rounded-lg text-xs font-semibold bg-slate-100 text-slate-800 border border-slate-200">
                              {person.occupation}
                            </span>
                          ) : (
                            <span className="inline-block px-2.5 py-1 rounded-lg text-xs font-medium bg-rose-50 text-rose-700 border border-rose-200">
                              غير مسجل (فارغ)
                            </span>
                          )}

                          {/* Outdated warning pill if applicable */}
                          {inspection.isOutdated && (
                            <div
                              className="flex items-center gap-1 text-[11px] text-amber-700 bg-amber-50 p-1.5 rounded-lg border border-amber-200 leading-tight"
                              title={inspection.outdatedReason}
                            >
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-600" />
                              <span className="line-clamp-2">{inspection.outdatedReason}</span>
                            </div>
                          )}
                        </div>
                      </td>

                      {/* New Selected Stage (Dropdown + Quick Buttons) */}
                      <td className="py-3 px-4">
                        <div className="space-y-2">
                          <select
                            value={currentDisplayStage}
                            onChange={(e) => handleStageChange(person.id, e.target.value)}
                            className={`w-full text-xs font-medium rounded-xl p-2 border focus:outline-none focus:ring-2 focus:ring-indigo-500 transition ${
                              isPending
                                ? 'bg-amber-50 border-amber-400 text-amber-950 font-bold'
                                : 'bg-white border-slate-300 text-slate-800'
                            }`}
                          >
                            <option value="">-- اختر المرحلة الجديدة --</option>
                            <optgroup label="المرحلة الابتدائية">
                              {EDUCATIONAL_STAGES.filter((s) => s.category === 'primary').map((s) => (
                                <option key={s.id} value={s.name}>
                                  {s.name}
                                </option>
                              ))}
                            </optgroup>
                            <optgroup label="المرحلة الإعدادية">
                              {EDUCATIONAL_STAGES.filter((s) => s.category === 'prep').map((s) => (
                                <option key={s.id} value={s.name}>
                                  {s.name}
                                </option>
                              ))}
                            </optgroup>
                            <optgroup label="المرحلة الثانوية">
                              {EDUCATIONAL_STAGES.filter((s) => s.category === 'sec').map((s) => (
                                <option key={s.id} value={s.name}>
                                  {s.name}
                                </option>
                              ))}
                            </optgroup>
                            <optgroup label="الجامعة والمعاهد">
                              {EDUCATIONAL_STAGES.filter((s) => s.category === 'university').map((s) => (
                                <option key={s.id} value={s.name}>
                                  {s.name}
                                </option>
                              ))}
                            </optgroup>
                            <optgroup label="خريجون ومؤهلات">
                              <option value="خريج (مؤهل عالي)">خريج (مؤهل عالي)</option>
                              <option value="خريج (مؤهل فوق متوسط / دبلوم)">خريج (مؤهل فوق متوسط / دبلوم)</option>
                              <option value="دبلوم فني (صنايع / تجارة / زراعة)">دبلوم فني (صنايع / تجارة / زراعة)</option>
                            </optgroup>
                            <optgroup label="العمل والوظائف">
                              <option value="موظف / يعمل">موظف / يعمل</option>
                              <option value="أعمال حرة / قطاع خاص">أعمال حرة / قطاع خاص</option>
                              <option value="ربة منزل">ربة منزل</option>
                              <option value="بالمعاش / متقاعد">بالمعاش / متقاعد</option>
                            </optgroup>
                            <optgroup label="الحضانة والأطفال">
                              <option value="كي جي 1 (روضة أولى)">كي جي 1 (روضة أولى)</option>
                              <option value="كي جي 2 (روضة ثانية)">كي جي 2 (روضة ثانية)</option>
                              <option value="طفل دون سن التعليم">طفل دون سن التعليم</option>
                            </optgroup>
                          </select>

                          {/* Quick row advance actions */}
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <button
                              onClick={() => handleAdvanceSinglePerson(person, 1)}
                              className="px-2 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold border border-slate-200"
                              title="ترقية سنة دراسية واحدة"
                            >
                              +1 سنة
                            </button>
                            <button
                              onClick={() => handleAdvanceSinglePerson(person, 3)}
                              className="px-2 py-0.5 rounded bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[11px] font-semibold border border-indigo-200"
                              title="ترقية 3 سنوات (معدل تقادم بيانات الإكسيل)"
                            >
                              +3 سنوات
                            </button>
                            {inspection.suggestedStage && (
                              <button
                                onClick={() => handleStageChange(person.id, inspection.suggestedStage!)}
                                className="px-2 py-0.5 rounded bg-amber-100 hover:bg-amber-200 text-amber-900 text-[11px] font-semibold border border-amber-300"
                                title={`اقتراح بحسب العمر: ${inspection.suggestedStage}`}
                              >
                                اقتراح العمر
                              </button>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* Row Actions */}
                      <td className="py-3 px-4 text-center">
                        <div className="flex items-center justify-center gap-1.5">
                          {isPending ? (
                            <>
                              <button
                                onClick={() => handleSaveSinglePerson(person)}
                                disabled={isSavingThis || !isOnline}
                                className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-lg text-xs font-bold transition flex items-center gap-1 shadow-sm"
                                title={!isOnline ? 'الحفظ متاح أثناء الاتصال بالإنترنت فقط' : 'حفظ تعديل هذا الشخص فوراً'}
                              >
                                {isSavingThis ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Save className="w-3.5 h-3.5" />
                                )}
                                <span>حفظ</span>
                              </button>
                              <button
                                onClick={() => handleResetPersonChange(person.id)}
                                disabled={isSavingThis}
                                className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-lg transition"
                                title="تراجع عن التعديل"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                              </button>
                            </>
                          ) : (
                            <span className="text-xs text-slate-400 flex items-center justify-center gap-1">
                              <CheckCircle2 className="w-3.5 h-3.5 text-slate-300" />
                              <span>محفوظ</span>
                            </span>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* 7. Pagination Controls */}
        <div className="p-4 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-600">
          <div>
            عرض {paginatedList.length} من أصل {filteredList.length} فرد (الصفحة {currentPage} من {totalPages})
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              disabled={currentPage === 1}
              className="p-1.5 rounded-lg border border-slate-300 hover:bg-white disabled:opacity-40 disabled:pointer-events-none transition"
            >
              <ChevronRight className="w-4 h-4" />
            </button>

            <span className="font-semibold text-slate-800">
              {currentPage} / {totalPages}
            </span>

            <button
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              disabled={currentPage === totalPages}
              className="p-1.5 rounded-lg border border-slate-300 hover:bg-white disabled:opacity-40 disabled:pointer-events-none transition"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* 8. Modal: Review and Confirm Bulk Updates */}
      {isReviewModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-3xl w-full max-h-[90vh] shadow-2xl flex flex-col overflow-hidden border border-slate-200 animate-in fade-in zoom-in-95">
            {/* Modal Header */}
            <div className="p-6 bg-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-500/20 text-amber-300 flex items-center justify-center">
                  <CheckCircle2 className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-lg font-bold">مراجعة وتأكيد حفظ التعديلات الجماعية</h3>
                  <p className="text-xs text-slate-300">
                    يرجى مراجعة قائمة الأفراد والمراحل التعليمية الجديدة قبل تثبيتها في قاعدة البيانات
                  </p>
                </div>
              </div>
              <button
                onClick={() => !isBulkSaving && setIsReviewModalOpen(false)}
                disabled={isBulkSaving}
                className="text-slate-400 hover:text-white p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body: Changes Diff */}
            <div className="p-6 overflow-y-auto flex-1 space-y-4">
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-900 leading-relaxed flex items-start gap-2">
                <Info className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <span>
                  سيتم تحديث سجلات الأفراد المركزية في كولكشن <code>people</code>، وتحديث بيانات أفراد العائلات التابعين لهم في كولكشن <code>families</code> لضمان تطابق البيانات بالكامل.
                </span>
              </div>

              {bulkProgress && (
                <div className="space-y-1.5 p-3 bg-indigo-50 border border-indigo-200 rounded-xl text-xs text-indigo-900">
                  <div className="flex justify-between font-bold">
                    <span>جاري الحفظ في Firestore...</span>
                    <span>
                      {bulkProgress.current} / {bulkProgress.total}
                    </span>
                  </div>
                  <div className="w-full bg-indigo-200 h-2 rounded-full overflow-hidden">
                    <div
                      className="bg-indigo-600 h-full transition-all duration-200"
                      style={{
                        width: `${Math.round((bulkProgress.current / bulkProgress.total) * 100)}%`,
                      }}
                    />
                  </div>
                </div>
              )}

              <div className="border border-slate-200 rounded-xl overflow-hidden max-h-80 overflow-y-auto">
                <table className="w-full text-right text-xs">
                  <thead className="bg-slate-100 text-slate-600 font-semibold sticky top-0">
                    <tr>
                      <th className="p-2.5">#</th>
                      <th className="p-2.5">اسم الشخص</th>
                      <th className="p-2.5">المرحلة السابقة</th>
                      <th className="p-2.5 text-indigo-700">المرحلة الجديدة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {Array.from(pendingChanges.entries()).map(([personId, newStage], idx) => {
                      const person = people.find((p) => p.id === personId);
                      if (!person) return null;
                      return (
                        <tr key={personId} className="hover:bg-slate-50">
                          <td className="p-2.5 text-slate-400 font-mono">{idx + 1}</td>
                          <td className="p-2.5 font-bold text-slate-800">{person.fullName}</td>
                          <td className="p-2.5 text-slate-500 line-through">
                            {person.occupation || 'غير مسجل'}
                          </td>
                          <td className="p-2.5 font-bold text-emerald-700 bg-emerald-50/50">
                            {newStage}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="p-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between">
              <button
                onClick={() => setIsReviewModalOpen(false)}
                disabled={isBulkSaving}
                className="px-5 py-2.5 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-xl text-sm font-semibold transition"
              >
                إلغاء
              </button>

              <button
                onClick={handleExecuteBulkSave}
                disabled={isBulkSaving || pendingChanges.size === 0 || !isOnline}
                className="px-6 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-sm font-bold flex items-center gap-2 shadow-lg shadow-emerald-600/20 disabled:opacity-50 disabled:cursor-not-allowed transition"
              >
                {isBulkSaving ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>جاري الحفظ...</span>
                  </>
                ) : (
                  <>
                    <Save className="w-4 h-4" />
                    <span>
                      {!isOnline
                        ? 'الحفظ الجماعي يتطلب اتصالاً بالإنترنت'
                        : `تأكيد وحفظ (${pendingChanges.size}) تعديل في قاعدة البيانات`}
                    </span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
