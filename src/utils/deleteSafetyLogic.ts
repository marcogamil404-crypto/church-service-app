import {
  AttendanceRecord,
  ChurchAsset,
  ChurchDocument,
  ChurchEvent,
  ChurchTask,
  ClassRoom,
  Family,
  FamilyMember,
  FinancialRecord,
  Ministry,
  Person,
  Stage,
  Student,
  User,
  VisitationFollowUp,
} from '../types/church.ts';

export type DeleteActionKind = 'permanent' | 'remove_link';

export interface DeleteCheckResult {
  canHardDelete: boolean;
  canDeactivate: boolean;
  targetName: string;
  entityTypeLabel: string;
  actionKind: DeleteActionKind;
  blockingReasons: string[];
  warnings: string[];
}

export function evaluateBaseDeletePermissions(
  currentUser: User | null,
  isOnline: boolean,
  entityTypeLabel: string
): { allowed: boolean; reason?: string } {
  if (!currentUser || !currentUser.isActive) {
    return {
      allowed: false,
      reason: `يجب تسجيل الدخول بحساب معتمد ونشط لتنفيذ حذف ${entityTypeLabel}.`,
    };
  }
  if (currentUser.role !== 'admin') {
    return {
      allowed: false,
      reason: `حذف ${entityTypeLabel} مقتصر على المشرف العام (Admin) فقط لحماية سجلات الكنيسة.`,
    };
  }
  if (!isOnline) {
    return {
      allowed: false,
      reason: `حذف ${entityTypeLabel} غير مسموح بدون اتصال بالإنترنت لمنع تضارب البيانات أو فقدانها.`,
    };
  }
  return { allowed: true };
}

export function checkUserDeleteSafety(
  targetUser: User,
  deps: {
    currentUserId?: string;
    attendanceRecords: AttendanceRecord[];
    visitationNotes: VisitationFollowUp[];
    classes: ClassRoom[];
    students: Student[];
    ministries: Ministry[];
    events: ChurchEvent[];
    tasks: ChurchTask[];
    financialRecords: FinancialRecord[];
  }
): DeleteCheckResult {
  const blockingReasons: string[] = [];
  const warnings: string[] = [
    'حذف سجل المستخدم يزيل وثيقته من قاعدة البيانات فقط ولا يحذف حساب الدخول من Firebase Auth.',
  ];

  if (deps.currentUserId && targetUser.id === deps.currentUserId) {
    blockingReasons.push('لا يمكنك حذف حساب المشرف الذي تستخدمه حاليًا في الجلسة.');
  }

  const attendanceCount = deps.attendanceRecords.filter(
    (r) => r.recordedByServantId === targetUser.id || r.lastModifiedById === targetUser.id
  ).length;
  if (attendanceCount > 0) {
    blockingReasons.push(
      `مسؤول عن تسجيل أو تعديل ${attendanceCount} كشف حضور وغياب؛ حذفه يترك مرجع المسجِّل بدون ملف.`
    );
  }

  const visitationCount = deps.visitationNotes.filter(
    (v) => v.servantId === targetUser.id
  ).length;
  if (visitationCount > 0) {
    blockingReasons.push(
      `مدوِّن لـ ${visitationCount} ملاحظة افتقاد ورعاية؛ يلزم الإبقاء على سجله لتوثيق التاريخ الرعوي.`
    );
  }

  const linkedClasses = deps.classes.filter((c) => (c.servantIds || []).includes(targetUser.id));
  if (linkedClasses.length > 0) {
    blockingReasons.push(
      `مُعيَّن كخادم في ${linkedClasses.length} فصل دراسي (${linkedClasses
        .slice(0, 3)
        .map((c) => c.name)
        .join('، ')}).`
    );
  }

  const linkedStudentsCount = deps.students.filter(
    (s) => s.assignedServantId === targetUser.id
  ).length;
  if (linkedStudentsCount > 0) {
    blockingReasons.push(`مسؤول متابعة عن ${linkedStudentsCount} مخدوم في مدارس الأحد.`);
  }

  const linkedMinistriesCount = deps.ministries.filter((m) =>
    (m.responsibleServantIds || []).includes(targetUser.id)
  ).length;
  if (linkedMinistriesCount > 0) {
    blockingReasons.push(`مسؤول عن ${linkedMinistriesCount} خدمة ونشاط كنسي.`);
  }

  const linkedEventsCount = deps.events.filter(
    (e) => e.organizerServantId === targetUser.id
  ).length;
  if (linkedEventsCount > 0) {
    blockingReasons.push(`منظم لـ ${linkedEventsCount} فعالية/مناسبة في التقويم الكنسي.`);
  }

  const linkedTasksCount = deps.tasks.filter(
    (t) => t.assignedToServantId === targetUser.id
  ).length;
  if (linkedTasksCount > 0) {
    blockingReasons.push(`مُكلَّف بـ ${linkedTasksCount} مهمة إدارية في سجل المهام.`);
  }

  const linkedFinanceCount = deps.financialRecords.filter(
    (f) => f.recordedByUserId === targetUser.id
  ).length;
  if (linkedFinanceCount > 0) {
    blockingReasons.push(`مسجِّل لـ ${linkedFinanceCount} قيد مالي في الخزينة.`);
  }

  if (targetUser.personId) {
    warnings.push('سيبقى الملف المركزي للشخص في قاعدة الأفراد (people) محفوظًا دون حذف.');
  }

  return {
    canHardDelete: blockingReasons.length === 0,
    canDeactivate: targetUser.isActive && targetUser.id !== deps.currentUserId,
    targetName: targetUser.name,
    entityTypeLabel: 'حساب الخادم / المستخدم',
    actionKind: 'permanent',
    blockingReasons,
    warnings,
  };
}

export function checkStageDeleteSafety(
  stage: Stage,
  deps: {
    classes: ClassRoom[];
    students: Student[];
    attendanceRecords: AttendanceRecord[];
    visitationNotes: VisitationFollowUp[];
  }
): DeleteCheckResult {
  const blockingReasons: string[] = [];

  const linkedClasses = deps.classes.filter((c) => c.stageId === stage.id);
  if (linkedClasses.length > 0) {
    blockingReasons.push(
      `تحتوي المرحلة على ${linkedClasses.length} فصل تابع (${linkedClasses
        .slice(0, 3)
        .map((c) => c.name)
        .join('، ')}). يجب نقل الفصول أو حسم وضعها أولاً.`
    );
  }

  const linkedStudentsCount = deps.students.filter((s) => s.stageId === stage.id).length;
  if (linkedStudentsCount > 0) {
    blockingReasons.push(`يوجد ${linkedStudentsCount} مخدوم مسجل تحت هذه المرحلة.`);
  }

  const linkedAttendanceCount = deps.attendanceRecords.filter(
    (a) => a.stageId === stage.id
  ).length;
  if (linkedAttendanceCount > 0) {
    blockingReasons.push(`توجد ${linkedAttendanceCount} كشوف حضور تاريخية مرتبطة بهذه المرحلة.`);
  }

  const linkedVisitationCount = deps.visitationNotes.filter(
    (v) => v.stageId === stage.id
  ).length;
  if (linkedVisitationCount > 0) {
    blockingReasons.push(`توجد ${linkedVisitationCount} ملاحظة افتقاد مرتبطة بهذه المرحلة.`);
  }

  return {
    canHardDelete: blockingReasons.length === 0,
    canDeactivate: stage.isActive !== false,
    targetName: stage.name,
    entityTypeLabel: 'المرحلة',
    actionKind: 'permanent',
    blockingReasons,
    warnings: [
      'لن يتم حذف الفصول أو المخدومين تلقائيًا لتفادي ترك سجلات يتيمة؛ يمكنك تعطيل المرحلة بدلاً من حذفها.',
    ],
  };
}

export function checkClassDeleteSafety(
  cls: ClassRoom,
  deps: {
    students: Student[];
    attendanceRecords: AttendanceRecord[];
    users: User[];
  }
): DeleteCheckResult {
  const blockingReasons: string[] = [];

  const linkedStudentsCount = deps.students.filter((s) => s.classId === cls.id).length;
  if (linkedStudentsCount > 0) {
    blockingReasons.push(
      `يوجد ${linkedStudentsCount} مخدوم مسجل في هذا الفصل؛ يجب نقلهم لفصل آخر قبل الحذف.`
    );
  }

  const linkedAttendanceCount = deps.attendanceRecords.filter(
    (a) => a.classId === cls.id
  ).length;
  if (linkedAttendanceCount > 0) {
    blockingReasons.push(
      `يوجد ${linkedAttendanceCount} كشف حضور تاريخي مسجل على هذا الفصل؛ حذفه يقطع ارتباط الكشوف.`
    );
  }

  const assignedUsersCount = deps.users.filter((u) =>
    (u.assignedClassIds || []).includes(cls.id)
  ).length;
  if (assignedUsersCount > 0) {
    blockingReasons.push(
      `يوجد ${assignedUsersCount} خادم مسند إليه هذا الفصل في صلاحيات حسابه؛ يرجى تعديل إسنادهم أولاً.`
    );
  }

  return {
    canHardDelete: blockingReasons.length === 0,
    canDeactivate: false,
    targetName: cls.name,
    entityTypeLabel: 'الفصل',
    actionKind: 'permanent',
    blockingReasons,
    warnings: [],
  };
}

export function checkStudentDeleteSafety(
  student: Student,
  deps: {
    attendanceRecords: AttendanceRecord[];
    visitationNotes: VisitationFollowUp[];
    families: Family[];
  }
): DeleteCheckResult {
  const blockingReasons: string[] = [];
  const warnings: string[] = [];

  const attendanceCount = deps.attendanceRecords.filter((rec) =>
    (rec.entries || []).some((entry) => entry.studentId === student.id)
  ).length;
  if (attendanceCount > 0) {
    blockingReasons.push(
      `المخدوم مسجل في ${attendanceCount} كشف حضور وغياب؛ حذفه يفقد سجل مواظبته.`
    );
  }

  const visitationCount = deps.visitationNotes.filter(
    (v) => v.studentId === student.id
  ).length;
  if (visitationCount > 0) {
    blockingReasons.push(
      `يمتلك ${visitationCount} سجل افتقاد ومتابعة؛ يوصى بتحويله إلى «غير نشط» بدلاً من الحذف.`
    );
  }

  const linkedFamilies = deps.families.filter((f) =>
    (f.members || []).some((m) => m.studentId === student.id)
  );
  if (linkedFamilies.length > 0) {
    blockingReasons.push(
      `مرتبط في بطاقة أسرة (${linkedFamilies.map((f) => f.familyName).join('، ')}).`
    );
  }

  if (student.personId) {
    warnings.push('لن يتم حذف الملف المركزي للشخص في قاعدة الأفراد (people) عند حذف سجل الطالب.');
  }

  return {
    canHardDelete: blockingReasons.length === 0,
    canDeactivate: student.isActive,
    targetName: student.fullName,
    entityTypeLabel: 'المخدوم',
    actionKind: 'permanent',
    blockingReasons,
    warnings,
  };
}

export function checkPersonDeleteSafety(
  person: Person,
  deps: {
    students: Student[];
    users: User[];
    families: Family[];
    ministries: Ministry[];
    events: ChurchEvent[];
    financialRecords: FinancialRecord[];
    assets: ChurchAsset[];
    tasks: ChurchTask[];
  }
): DeleteCheckResult {
  const blockingReasons: string[] = [];

  const linkedStudents = deps.students.filter((s) => s.personId === person.id);
  if (linkedStudents.length > 0) {
    blockingReasons.push(`مرتبط بملف مخدوم في مدارس الأحد (${linkedStudents.map((s) => s.fullName).join('، ')}).`);
  }

  const linkedUsers = deps.users.filter((u) => u.personId === person.id);
  if (linkedUsers.length > 0) {
    blockingReasons.push(`مرتبط بحساب خادم/مستخدم في النظام (${linkedUsers.map((u) => u.name).join('، ')}).`);
  }

  const linkedFamilies = deps.families.filter((f) =>
    (f.members || []).some((m) => m.personId === person.id)
  );
  if (linkedFamilies.length > 0) {
    blockingReasons.push(
      `مسجل كفرد في ${linkedFamilies.length} أسرة (${linkedFamilies
        .slice(0, 3)
        .map((f) => f.familyName)
        .join('، ')}).`
    );
  }

  const linkedMinistries = deps.ministries.filter((m) =>
    (m.memberPersonIds || []).includes(person.id)
  );
  if (linkedMinistries.length > 0) {
    blockingReasons.push(
      `عضو في ${linkedMinistries.length} خدمة كنسية (${linkedMinistries
        .slice(0, 3)
        .map((m) => m.name)
        .join('، ')}).`
    );
  }

  const linkedEvents = deps.events.filter((e) =>
    (e.participantPersonIds || []).includes(person.id)
  );
  if (linkedEvents.length > 0) {
    blockingReasons.push(`مشارك في ${linkedEvents.length} فعالية/مناسبة.`);
  }

  const linkedFinance = deps.financialRecords.filter(
    (r) => r.donorPersonId === person.id
  );
  if (linkedFinance.length > 0) {
    blockingReasons.push(`مرتبط بـ ${linkedFinance.length} قيد مالي/تبرع في سجل المالية.`);
  }

  const linkedAssets = deps.assets.filter(
    (a) => a.responsiblePersonId === person.id
  );
  if (linkedAssets.length > 0) {
    blockingReasons.push(`مسؤول عن ${linkedAssets.length} بند عهدة في المخزن الكنسي.`);
  }

  const linkedTasks = deps.tasks.filter(
    (t) => t.assignedToPersonId === person.id
  );
  if (linkedTasks.length > 0) {
    blockingReasons.push(`مُسند إليه ${linkedTasks.length} مهمة إدارية.`);
  }

  return {
    canHardDelete: blockingReasons.length === 0,
    canDeactivate: false,
    targetName: person.fullName,
    entityTypeLabel: 'الملف المركزي للشخص',
    actionKind: 'permanent',
    blockingReasons,
    warnings: [],
  };
}

export function checkFamilyDeleteSafety(
  family: Family,
  deps: {
    students: Student[];
  }
): DeleteCheckResult {
  const blockingReasons: string[] = [];
  const warnings: string[] = [
    'حذف بطاقة الأسرة يزيل سجل الأسرة وعضوياتها فقط، ولا يحذف الأفراد من السجل المركزي (people) ولا يحذف المخدومين من مدارس الأحد.',
  ];

  const memberStudentIds = (family.members || [])
    .map((m) => m.studentId)
    .filter((id): id is string => Boolean(id));

  const activeLinkedStudents = deps.students.filter((s) =>
    memberStudentIds.includes(s.id)
  );

  if (activeLinkedStudents.length > 0) {
    blockingReasons.push(
      `تضم الأسرة ${activeLinkedStudents.length} مخدومًا مرتبطين بسجل مدارس الأحد (${activeLinkedStudents
        .slice(0, 3)
        .map((s) => s.fullName)
        .join('، ')}). يرجى فك ارتباطهم أو مراجعتهم داخل بطاقة الأسرة أولاً.`
    );
  }

  const memberCount = (family.members || []).length;
  if (memberCount > 0) {
    warnings.unshift(
      `تحتوي هذه البطاقة على ${memberCount} فرد مسجل بداخلها؛ سيتم إزالة ارتباطهم بهذه الأسرة فقط.`
    );
  }

  return {
    canHardDelete: blockingReasons.length === 0,
    canDeactivate: false,
    targetName: `${family.familyName} (رب الأسرة: ${family.headOfHousehold})`,
    entityTypeLabel: 'بطاقة الأسرة',
    actionKind: 'permanent',
    blockingReasons,
    warnings,
  };
}

export function checkFamilyMemberRemoveSafety(
  member: FamilyMember,
  familyName: string,
  deps: {
    students: Student[];
  }
): DeleteCheckResult {
  const warnings: string[] = [
    'هذا الإجراء يفصل الفرد من بطاقة هذه الأسرة فقط ولا يحذف ملفه المركزي في قاعدة الأفراد (people).',
  ];

  if (member.studentId) {
    const linkedStudent = deps.students.find((s) => s.id === member.studentId);
    if (linkedStudent) {
      warnings.push(
        `المخدوم «${linkedStudent.fullName}» سيبقى مسجلًا في مدارس الأحد بكشوف الحضور والافتقاد ولن يُحذف.`
      );
    }
  }

  return {
    canHardDelete: true,
    canDeactivate: false,
    targetName: `${member.name} (من ${familyName})`,
    entityTypeLabel: 'ارتباط فرد بالأسرة',
    actionKind: 'remove_link',
    blockingReasons: [],
    warnings,
  };
}

export function checkMinistryDeleteSafety(
  ministry: Ministry,
  deps: {
    events: ChurchEvent[];
    documents: ChurchDocument[];
  }
): DeleteCheckResult {
  const blockingReasons: string[] = [];

  const linkedEvents = deps.events.filter((e) => e.ministryId === ministry.id);
  if (linkedEvents.length > 0) {
    blockingReasons.push(
      `ترتبط الخدمة بـ ${linkedEvents.length} فعالية/مناسبة (${linkedEvents
        .slice(0, 2)
        .map((e) => e.title)
        .join('، ')}).`
    );
  }

  const linkedDocs = deps.documents.filter(
    (d) => d.relatedMinistryId === ministry.id
  );
  if (linkedDocs.length > 0) {
    blockingReasons.push(
      `ترتبط الخدمة بـ ${linkedDocs.length} مستند إداري في الأرشيف.`
    );
  }

  return {
    canHardDelete: blockingReasons.length === 0,
    canDeactivate: ministry.isActive,
    targetName: ministry.name,
    entityTypeLabel: 'الخدمة / النشاط',
    actionKind: 'permanent',
    blockingReasons,
    warnings: [
      'لن يتم حذف أي شخص من الأعضاء المسجلين (${ministry.memberPersonIds?.length || 0}) في قاعدة الأفراد المركزية.'
        .replace('${ministry.memberPersonIds?.length || 0}', String(ministry.memberPersonIds?.length || 0)),
    ],
  };
}

export function checkSimpleEntityDeleteSafety(params: {
  targetName: string;
  entityTypeLabel: string;
  canDeactivate?: boolean;
  warnings?: string[];
}): DeleteCheckResult {
  return {
    canHardDelete: true,
    canDeactivate: Boolean(params.canDeactivate),
    targetName: params.targetName,
    entityTypeLabel: params.entityTypeLabel,
    actionKind: 'permanent',
    blockingReasons: [],
    warnings: params.warnings || [],
  };
}
