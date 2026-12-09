import React, { useState } from 'react';
import { useChurch } from '../context/ChurchContext.tsx';
import { ChurchDocument, ChurchTask, DocumentCategory, TaskPriority, TaskStatus, Person } from '../types/church.ts';
import {
  FileText,
  CheckSquare,
  Plus,
  Search,
  Calendar,
  Clock,
  User,
  AlertCircle,
  CheckCircle2,
  Trash2,
  Edit2,
  FolderOpen,
  BookmarkCheck,
  Check,
  X,
  FileCheck2,
} from 'lucide-react';
import { PersonSelectorModal } from '../components/PersonSelectorModal.tsx';
import { ConfirmDeleteModal } from '../components/ConfirmDeleteModal.tsx';
import { checkSimpleEntityDeleteSafety, DeleteCheckResult } from '../utils/deleteSafetyLogic.ts';

const DOC_CATEGORY_MAP: Record<DocumentCategory, { label: string; color: string }> = {
  minutes: { label: 'محاضر اجتماعات المجلس والخدام', color: 'bg-amber-50 text-amber-800 border-amber-200' },
  regulations: { label: 'لوائح وضوابط تنظيمية', color: 'bg-sky-50 text-sky-800 border-sky-200' },
  administrative: { label: 'مكاتبات ومستندات إدارية', color: 'bg-indigo-50 text-indigo-800 border-indigo-200' },
  official_letter: { label: 'خطابات رسمية مع الإيبارشية', color: 'bg-purple-50 text-purple-800 border-purple-200' },
  certificate: { label: 'شهادات وسجلات معتمدة', color: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  other: { label: 'سجلات أخرى', color: 'bg-slate-50 text-slate-800 border-slate-200' },
};

const TASK_PRIORITY_MAP: Record<TaskPriority, { label: string; color: string }> = {
  urgent: { label: 'عاجل جداً', color: 'bg-rose-100 text-rose-800 border-rose-300' },
  high: { label: 'أولوية مرتفعة', color: 'bg-amber-100 text-amber-800 border-amber-300' },
  medium: { label: 'متوسطة', color: 'bg-sky-100 text-sky-800 border-sky-300' },
  low: { label: 'عادية', color: 'bg-slate-100 text-slate-700 border-slate-300' },
};

const TASK_STATUS_MAP: Record<TaskStatus, { label: string; color: string }> = {
  pending: { label: 'قيد الانتظار', color: 'bg-slate-100 text-slate-700' },
  in_progress: { label: 'جاري التنفيذ', color: 'bg-amber-100 text-amber-800' },
  completed: { label: 'مكتملة بنجاح', color: 'bg-emerald-100 text-emerald-800' },
  cancelled: { label: 'ملغية', color: 'bg-rose-100 text-rose-700' },
};

export const DocumentsManager: React.FC = () => {
  const {
    documents,
    saveDocument,
    deleteDocument,
    tasks,
    saveTask,
    deleteTask,
    currentUser,
    users,
    isOnline,
  } = useChurch();

  const [activeSubTab, setActiveSubTab] = useState<'tasks' | 'documents'>('tasks');
  const [searchQuery, setSearchQuery] = useState('');
  const [isTaskModalOpen, setIsTaskModalOpen] = useState(false);
  const [isDocModalOpen, setIsDocModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<ChurchTask | null>(null);
  const [editingDoc, setEditingDoc] = useState<ChurchDocument | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{
    kind: 'task' | 'document';
    id: string;
    name: string;
    safety: DeleteCheckResult;
  } | null>(null);

  // Task Form State
  const [taskTitle, setTaskTitle] = useState('');
  const [taskDesc, setTaskDesc] = useState('');
  const [taskAssignedName, setTaskAssignedName] = useState('');
  const [taskDueDate, setTaskDueDate] = useState(new Date().toISOString().split('T')[0]);
  const [taskPriority, setTaskPriority] = useState<TaskPriority>('medium');
  const [taskStatus, setTaskStatus] = useState<TaskStatus>('pending');
  const [taskCategory, setTaskCategory] = useState<'liturgy' | 'pastoral' | 'administrative' | 'maintenance' | 'event' | 'other'>('administrative');

  // Doc Form State
  const [docTitle, setDocTitle] = useState('');
  const [docCategory, setDocCategory] = useState<DocumentCategory>('minutes');
  const [docIssueDate, setDocIssueDate] = useState(new Date().toISOString().split('T')[0]);
  const [docRefNumber, setDocRefNumber] = useState('');
  const [docSummary, setDocSummary] = useState('');

  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const isAdmin = currentUser?.role === 'admin';

  // Task Handlers
  const openCreateTask = () => {
    setEditingTask(null);
    setTaskTitle('');
    setTaskDesc('');
    setTaskAssignedName(users[0]?.name || 'خادم الكنيسة');
    setTaskDueDate(new Date().toISOString().split('T')[0]);
    setTaskPriority('medium');
    setTaskStatus('pending');
    setTaskCategory('administrative');
    setFormError(null);
    setIsTaskModalOpen(true);
  };

  const openEditTask = (tsk: ChurchTask) => {
    setEditingTask(tsk);
    setTaskTitle(tsk.title);
    setTaskDesc(tsk.description || '');
    setTaskAssignedName(tsk.assignedToName);
    setTaskDueDate(tsk.dueDate);
    setTaskPriority(tsk.priority);
    setTaskStatus(tsk.status);
    setTaskCategory(tsk.category);
    setFormError(null);
    setIsTaskModalOpen(true);
  };

  const handleTaskSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskTitle.trim()) {
      setFormError('يرجى إدخال عنوان المهمة أو التكليف');
      return;
    }
    setIsSubmitting(true);
    try {
      await saveTask({
        id: editingTask ? editingTask.id : undefined,
        title: taskTitle.trim(),
        description: taskDesc.trim() || undefined,
        assignedToName: taskAssignedName.trim(),
        dueDate: taskDueDate,
        priority: taskPriority,
        status: taskStatus,
        category: taskCategory,
      });
      setIsTaskModalOpen(false);
    } catch (err: any) {
      setFormError(err.message || 'حدث خطأ أثناء حفظ المهمة');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleToggleTaskStatus = async (task: ChurchTask) => {
    const newStatus: TaskStatus = task.status === 'completed' ? 'pending' : 'completed';
    await saveTask({
      ...task,
      status: newStatus,
    });
  };

  // Doc Handlers
  const openCreateDoc = () => {
    setEditingDoc(null);
    setDocTitle('');
    setDocCategory('minutes');
    setDocIssueDate(new Date().toISOString().split('T')[0]);
    setDocRefNumber(`DOC-${Date.now().toString().slice(-4)}`);
    setDocSummary('');
    setFormError(null);
    setIsDocModalOpen(true);
  };

  const openEditDoc = (doc: ChurchDocument) => {
    setEditingDoc(doc);
    setDocTitle(doc.title);
    setDocCategory(doc.category);
    setDocIssueDate(doc.issueDate);
    setDocRefNumber(doc.referenceNumber || '');
    setDocSummary(doc.summary);
    setFormError(null);
    setIsDocModalOpen(true);
  };

  const handleDocSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!docTitle.trim()) {
      setFormError('يرجى إدخال عنوان المستند أو المحضر');
      return;
    }
    setIsSubmitting(true);
    try {
      await saveDocument({
        id: editingDoc ? editingDoc.id : undefined,
        title: docTitle.trim(),
        category: docCategory,
        issueDate: docIssueDate,
        referenceNumber: docRefNumber.trim() || undefined,
        summary: docSummary.trim(),
      });
      setIsDocModalOpen(false);
    } catch (err: any) {
      setFormError(err.message || 'حدث خطأ أثناء حفظ المستند');
    } finally {
      setIsSubmitting(false);
    }
  };

  const filteredTasks = tasks.filter((t) => {
    if (!searchQuery.trim()) return true;
    return (
      t.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      t.assignedToName.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (t.description && t.description.toLowerCase().includes(searchQuery.toLowerCase()))
    );
  });

  const filteredDocs = documents.filter((d) => {
    if (!searchQuery.trim()) return true;
    return (
      d.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (d.referenceNumber && d.referenceNumber.toLowerCase().includes(searchQuery.toLowerCase())) ||
      d.summary.toLowerCase().includes(searchQuery.toLowerCase())
    );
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

      {/* Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 border border-slate-800 rounded-2xl p-6 text-white shadow-lg">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center space-x-2 space-x-reverse text-amber-400 text-xs font-semibold mb-1">
              <span>كنيسة السيدة العذراء ورئيس الملائكة ميخائيل بكفر أسعد</span>
              <span>•</span>
              <span>الأمانة العامة والإدارة</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold">السجلات الإدارية والمهام الكنسية</h1>
            <p className="text-slate-300 text-xs sm:text-sm mt-1 max-w-2xl leading-relaxed">
              إدارة تكليفات الخدام، متابعة خطط الأنشطة والنهضات، وتوثيق محاضر اجتماعات مجلس الكنيسة واللوائح المنظمة.
            </p>
          </div>

          <div className="flex items-center gap-2 self-start md:self-auto shrink-0">
            {activeSubTab === 'tasks' ? (
              <button
                onClick={openCreateTask}
                className="inline-flex items-center justify-center space-x-2 space-x-reverse px-5 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-sm shadow transition"
              >
                <Plus className="w-4 h-4" />
                <span>إضافة مهمة جديدة</span>
              </button>
            ) : (
              <button
                onClick={openCreateDoc}
                className="inline-flex items-center justify-center space-x-2 space-x-reverse px-5 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-sm shadow transition"
              >
                <Plus className="w-4 h-4" />
                <span>إضافة سجل / محضر</span>
              </button>
            )}
          </div>
        </div>

        {/* Tab Buttons */}
        <div className="flex items-center space-x-3 space-x-reverse mt-6 pt-5 border-t border-slate-800">
          <button
            onClick={() => setActiveSubTab('tasks')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition flex items-center gap-2 ${
              activeSubTab === 'tasks'
                ? 'bg-amber-500 text-slate-950 shadow'
                : 'bg-slate-800/80 text-slate-300 hover:bg-slate-800'
            }`}
          >
            <CheckSquare className="w-4 h-4" />
            <span>مهام وتكليفات الخدام ({tasks.length})</span>
          </button>
          <button
            onClick={() => setActiveSubTab('documents')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition flex items-center gap-2 ${
              activeSubTab === 'documents'
                ? 'bg-amber-500 text-slate-950 shadow'
                : 'bg-slate-800/80 text-slate-300 hover:bg-slate-800'
            }`}
          >
            <FolderOpen className="w-4 h-4" />
            <span>محاضر الاجتماعات والأرشيف ({documents.length})</span>
          </button>
        </div>
      </div>

      {/* Search Input */}
      <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-sm">
        <div className="relative">
          <Search className="w-4 h-4 absolute right-3.5 top-3 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={
              activeSubTab === 'tasks'
                ? 'البحث في عنوان المهمة أو اسم الخادم المكلف...'
                : 'البحث في اسم السجل، المحضر، أو رقم المرجع...'
            }
            className="w-full pl-4 pr-10 py-2 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500"
          />
        </div>
      </div>

      {/* View Content */}
      {activeSubTab === 'tasks' ? (
        <div className="space-y-3">
          {filteredTasks.map((t) => {
            const isCompleted = t.status === 'completed';
            const priorityInfo = TASK_PRIORITY_MAP[t.priority] || TASK_PRIORITY_MAP.medium;
            const statusInfo = TASK_STATUS_MAP[t.status] || TASK_STATUS_MAP.pending;

            return (
              <div
                key={t.id}
                className={`bg-white rounded-2xl border p-4 shadow-sm transition flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 ${
                  isCompleted ? 'border-emerald-200 bg-emerald-50/20' : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="flex items-start space-x-3.5 space-x-reverse">
                  <button
                    onClick={() => handleToggleTaskStatus(t)}
                    className={`mt-0.5 p-1 rounded-lg border transition ${
                      isCompleted
                        ? 'bg-emerald-600 border-emerald-600 text-white'
                        : 'border-slate-300 text-transparent hover:border-amber-500'
                    }`}
                    title={isCompleted ? 'تحديد كغير مكتملة' : 'تحديد كمكتملة'}
                  >
                    <Check className="w-4 h-4 stroke-[3]" />
                  </button>

                  <div>
                    <div className="flex items-center gap-2 flex-wrap mb-1">
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${priorityInfo.color}`}>
                        {priorityInfo.label}
                      </span>
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${statusInfo.color}`}>
                        {statusInfo.label}
                      </span>
                    </div>

                    <h3 className={`font-bold text-sm ${isCompleted ? 'line-through text-slate-400' : 'text-slate-900'}`}>
                      {t.title}
                    </h3>

                    {t.description && (
                      <p className="text-xs text-slate-500 mt-1 max-w-xl leading-relaxed">
                        {t.description}
                      </p>
                    )}

                    <div className="flex items-center gap-4 text-[11px] text-slate-400 mt-2">
                      <span className="flex items-center gap-1 font-medium text-slate-600">
                        <User className="w-3.5 h-3.5 text-amber-600" />
                        المكلف: {t.assignedToName}
                      </span>
                      <span className="flex items-center gap-1">
                        <Calendar className="w-3.5 h-3.5 text-slate-400" />
                        تاريخ الإنجاز المطلوب: {t.dueDate}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center space-x-1.5 space-x-reverse self-end sm:self-center">
                  <button
                    onClick={() => openEditTask(t)}
                    className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 transition"
                    title="تعديل المهمة"
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                  </button>
                  {isAdmin && (
                    <button
                      type="button"
                      disabled={!isOnline}
                      onClick={() => {
                        setFeedback(null);
                        const safety = checkSimpleEntityDeleteSafety({
                          entityTypeLabel: 'المهمة الإدارية',
                          targetName: t.title,
                        });
                        setDeleteTarget({ kind: 'task', id: t.id, name: t.title, safety });
                      }}
                      className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 disabled:opacity-40 disabled:cursor-not-allowed transition"
                      title={!isOnline ? 'حذف المهمة يتطلب اتصالاً بالإنترنت' : 'حذف المهمة'}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}

          {filteredTasks.length === 0 && (
            <div className="bg-white rounded-2xl p-12 text-center border border-slate-200">
              <CheckSquare className="w-12 h-12 text-slate-300 mx-auto mb-3" />
              <h3 className="font-bold text-slate-700 text-base">لا توجد مهام مسجلة</h3>
              <p className="text-xs text-slate-500 mt-1">اضغط على زر "إضافة مهمة جديدة" لتكليف أحد الخدام بعمل معين.</p>
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredDocs.map((d) => {
            const catInfo = DOC_CATEGORY_MAP[d.category] || DOC_CATEGORY_MAP.other;

            return (
              <div
                key={d.id}
                className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 hover:border-slate-300 transition flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-start justify-between gap-3 mb-2">
                    <span className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border ${catInfo.color}`}>
                      {catInfo.label}
                    </span>
                    <span className="text-[11px] font-mono text-slate-400">
                      {d.referenceNumber || '—'}
                    </span>
                  </div>

                  <h3 className="font-bold text-slate-900 text-sm leading-snug mb-2">
                    {d.title}
                  </h3>

                  <p className="text-xs text-slate-600 leading-relaxed mb-3">
                    {d.summary}
                  </p>
                </div>

                <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                  <span>الموثق: {d.recordedBy} • {d.issueDate}</span>

                  <div className="flex items-center space-x-1 space-x-reverse">
                    <button
                      onClick={() => openEditDoc(d)}
                      className="p-1 rounded text-slate-500 hover:bg-slate-100"
                      title="تعديل السجل"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>
                    {isAdmin && (
                      <button
                        type="button"
                        disabled={!isOnline}
                        onClick={() => {
                          setFeedback(null);
                          const safety = checkSimpleEntityDeleteSafety({
                            entityTypeLabel: 'المستند / المحضر',
                            targetName: d.title,
                          });
                          setDeleteTarget({ kind: 'document', id: d.id, name: d.title, safety });
                        }}
                        className="p-1 rounded text-rose-500 hover:bg-rose-50 disabled:opacity-40 disabled:cursor-not-allowed"
                        title={!isOnline ? 'حذف المستند يتطلب اتصالاً بالإنترنت' : 'حذف المستند'}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}

          {filteredDocs.length === 0 && (
            <div className="col-span-full bg-white rounded-2xl p-12 text-center border border-slate-200">
              <FileText className="w-12 h-12 text-slate-300 mx-auto mb-3" />
              <h3 className="font-bold text-slate-700 text-base">لا توجد سجلات أو محاضر مسجلة</h3>
              <p className="text-xs text-slate-500 mt-1">اضغط على زر "إضافة سجل / محضر" لتوثيق محضر اجتماع جديد.</p>
            </div>
          )}
        </div>
      )}

      {/* Modal: Add / Edit Task */}
      {isTaskModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 max-h-[90vh] overflow-y-auto animate-in zoom-in-95 duration-150">
            <h2 className="text-lg font-bold text-slate-900 mb-1">
              {editingTask ? 'تعديل المهمة الكنسية' : 'إضافة مهمة / تكليف جديد'}
            </h2>
            <p className="text-xs text-slate-500 mb-5">
              حدد مسؤولية الخادم وموعد الإنجاز والأولوية.
            </p>

            {formError && (
              <div className="mb-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
                {formError}
              </div>
            )}

            <form onSubmit={handleTaskSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">عنوان المهمة أو التكليف *</label>
                <input
                  type="text"
                  required
                  value={taskTitle}
                  onChange={(e) => setTaskTitle(e.target.value)}
                  placeholder="مثال: إعداد أوراق ترانيم نهضة الملاك ميخائيل"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">الخادم المكلف</label>
                  <input
                    type="text"
                    required
                    value={taskAssignedName}
                    onChange={(e) => setTaskAssignedName(e.target.value)}
                    placeholder="اسم الخادم..."
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-amber-500/20"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">تاريخ الإنجاز المطلوب</label>
                  <input
                    type="date"
                    required
                    value={taskDueDate}
                    onChange={(e) => setTaskDueDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-amber-500/20"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">الأولوية</label>
                  <select
                    value={taskPriority}
                    onChange={(e) => setTaskPriority(e.target.value as TaskPriority)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-amber-500/20"
                  >
                    <option value="urgent">عاجل جداً</option>
                    <option value="high">أولوية مرتفعة</option>
                    <option value="medium">متوسطة</option>
                    <option value="low">عادية</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">الحالة</label>
                  <select
                    value={taskStatus}
                    onChange={(e) => setTaskStatus(e.target.value as TaskStatus)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-amber-500/20"
                  >
                    <option value="pending">قيد الانتظار</option>
                    <option value="in_progress">جاري العمل</option>
                    <option value="completed">مكتملة</option>
                    <option value="cancelled">ملغية</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">تفاصيل وملاحظات المهمة</label>
                <textarea
                  rows={3}
                  value={taskDesc}
                  onChange={(e) => setTaskDesc(e.target.value)}
                  placeholder="تعليمات التنفيذ، متطلبات التنسيق..."
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-amber-500/20"
                />
              </div>

              <div className="flex items-center justify-end space-x-2 space-x-reverse pt-4 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsTaskModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-slate-600 hover:bg-slate-100 text-xs font-semibold"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shadow disabled:opacity-50"
                >
                  {isSubmitting ? 'جاري الحفظ...' : editingTask ? 'تحديث المهمة' : 'حفظ المهمة'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Add / Edit Document */}
      {isDocModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 max-h-[90vh] overflow-y-auto animate-in zoom-in-95 duration-150">
            <h2 className="text-lg font-bold text-slate-900 mb-1">
              {editingDoc ? 'تعديل السجل الإداري' : 'إضافة سجل / محضر اجتماع'}
            </h2>
            <p className="text-xs text-slate-500 mb-5">
              أرشفة المحاضر واللوائح الكنسية للرجوع إليها مستقبلاً.
            </p>

            {formError && (
              <div className="mb-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
                {formError}
              </div>
            )}

            <form onSubmit={handleDocSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">عنوان السجل / المحضر *</label>
                <input
                  type="text"
                  required
                  value={docTitle}
                  onChange={(e) => setDocTitle(e.target.value)}
                  placeholder="مثال: محضر اجتماع لجنة الخدام - نوفمبر 2026"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-amber-500/20"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">نوع السجل</label>
                  <select
                    value={docCategory}
                    onChange={(e) => setDocCategory(e.target.value as DocumentCategory)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-amber-500/20"
                  >
                    {(Object.keys(DOC_CATEGORY_MAP) as DocumentCategory[]).map((cat) => (
                      <option key={cat} value={cat}>
                        {DOC_CATEGORY_MAP[cat].label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">رقم المرجع / الصادر</label>
                  <input
                    type="text"
                    value={docRefNumber}
                    onChange={(e) => setDocRefNumber(e.target.value)}
                    placeholder="DOC-..."
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm font-mono focus:ring-2 focus:ring-amber-500/20"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">تاريخ الإصدار / الاجتماع</label>
                <input
                  type="date"
                  required
                  value={docIssueDate}
                  onChange={(e) => setDocIssueDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-amber-500/20"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">ملخص المحضر أو القرارات المتخذة</label>
                <textarea
                  rows={4}
                  required
                  value={docSummary}
                  onChange={(e) => setDocSummary(e.target.value)}
                  placeholder="أبرز التوصيات، الحضور، والقرارات المتفق عليها..."
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-amber-500/20"
                />
              </div>

              <div className="flex items-center justify-end space-x-2 space-x-reverse pt-4 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsDocModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-slate-600 hover:bg-slate-100 text-xs font-semibold"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shadow disabled:opacity-50"
                >
                  {isSubmitting ? 'جاري الحفظ...' : editingDoc ? 'تحديث السجل' : 'حفظ السجل'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Confirm Delete Task / Document Modal */}
      <ConfirmDeleteModal
        isOpen={Boolean(deleteTarget)}
        safety={deleteTarget?.safety || null}
        isOnline={isOnline}
        onClose={() => setDeleteTarget(null)}
        onConfirmDelete={async () => {
          if (!deleteTarget) return;
          if (deleteTarget.kind === 'task') {
            await deleteTask(deleteTarget.id);
            setFeedback({
              type: 'success',
              text: `تم حذف مهمة «${deleteTarget.name}» بنجاح.`,
            });
          } else {
            await deleteDocument(deleteTarget.id);
            setFeedback({
              type: 'success',
              text: `تم حذف المستند «${deleteTarget.name}» بنجاح.`,
            });
          }
        }}
      />
    </div>
  );
};
