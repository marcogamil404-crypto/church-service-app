import type {
  AttendanceRecord,
  ClassRoom,
  ServantPermissionScope,
  Stage,
  Student,
  TransferRecord,
  User,
  VisitationFollowUp,
} from '../types/church.ts';
import { evaluateStudentDataIssues } from './dataValidationLogic.ts';

export const SAFE_ATOMIC_BATCH_LIMIT = 450;

export interface LinkedServantInfo {
  user: User;
  fromAssignedClassIds: boolean;
  fromClassServantIds: boolean;
}

export interface ClassTargetOption {
  cls: ClassRoom;
  stageName: string;
}

export interface ClassDeletionAnalysis {
  targetClass: ClassRoom;
  parentStage?: Stage;
  students: Student[];
  activeStudentCount: number;
  inactiveStudentCount: number;
  assignedServants: LinkedServantInfo[];
  attendanceRecords: AttendanceRecord[];
  visitationNotes: VisitationFollowUp[];
  transferHistoryRefCount: number;
  availableTargetClasses: ClassTargetOption[];
}

export interface StageChildClassSummary {
  cls: ClassRoom;
  students: Student[];
  activeStudentCount: number;
  inactiveStudentCount: number;
  assignedServants: LinkedServantInfo[];
  attendanceRecords: AttendanceRecord[];
}

export interface StageDeletionAnalysis {
  targetStage: Stage;
  childClasses: StageChildClassSummary[];
  allStageStudents: Student[];
  activeStudentCount: number;
  inactiveStudentCount: number;
  directUnclassedStudents: Student[];
  assignedStageUsers: User[];
  attendanceRecords: AttendanceRecord[];
  visitationNotes: VisitationFollowUp[];
  transferHistoryRefCount: number;
  availableTargetStages: Stage[];
  availableExternalTargetClasses: ClassTargetOption[];
}

export interface ServantClassAction {
  action: 'reassign_to_class' | 'remove_assignment';
  targetClassId?: string;
}

export interface ClassDeleteResolutionPlan {
  classId: string;
  studentTargets: Record<string, string>;
  servantActions: Record<string, ServantClassAction>;
}

export type StageChildClassAction =
  | {
      action: 'move_to_stage';
      targetStageId: string;
    }
  | {
      action: 'delete_class';
      studentTargets: Record<string, string>;
      servantActions: Record<string, ServantClassAction>;
    };

export interface StageServantAction {
  action: 'reassign_to_stage' | 'remove_assignment';
  targetStageId?: string;
}

export interface StageDeleteResolutionPlan {
  stageId: string;
  classActions: Record<string, StageChildClassAction>;
  directStudentTargets: Record<string, string>;
  servantActions: Record<string, StageServantAction>;
}

export interface DeletionPlanValidation {
  valid: boolean;
  errors: string[];
  unresolvedStepsCount: number;
}

export interface StageClassDeleteMutations {
  updatedStages: Stage[];
  updatedClasses: ClassRoom[];
  updatedStudents: Student[];
  statusHistoryOnlyStudentIds?: string[];
  updatedUsers: User[];
  updatedAttendanceRecords: AttendanceRecord[];
  updatedVisitationNotes: VisitationFollowUp[];
  deletedClassIds: string[];
  deletedStageIds: string[];
}

export interface StageClassDeleteBatchAnalysis {
  preparatorySnapshotCount: number;
  atomicStructuralCount: number;
  totalCount: number;
  exceedsAtomicLimit: boolean;
  atomicLimit: number;
}

export interface SplitStageClassDeleteMutations {
  preparatoryAttendanceRecords: AttendanceRecord[];
  preparatoryVisitationNotes: VisitationFollowUp[];
  preparatoryStudents: Student[];
  atomicStages: Stage[];
  atomicClasses: ClassRoom[];
  atomicStudents: Student[];
  atomicUsers: User[];
  deletedClassIds: string[];
  deletedStageIds: string[];
  analysis: StageClassDeleteBatchAnalysis;
}

export function splitStageClassDeleteMutations(
  mutations: StageClassDeleteMutations
): SplitStageClassDeleteMutations {
  const historyOnlyIds = new Set(mutations.statusHistoryOnlyStudentIds || []);
  const preparatoryStudents: Student[] = [];
  const atomicStudents: Student[] = [];

  for (const st of mutations.updatedStudents) {
    if (historyOnlyIds.has(st.id)) {
      preparatoryStudents.push(st);
    } else {
      atomicStudents.push(st);
    }
  }

  const preparatorySnapshotCount =
    mutations.updatedAttendanceRecords.length +
    mutations.updatedVisitationNotes.length +
    preparatoryStudents.length;

  const atomicStructuralCount =
    mutations.updatedStages.length +
    mutations.updatedClasses.length +
    atomicStudents.length +
    mutations.updatedUsers.length +
    mutations.deletedClassIds.length +
    mutations.deletedStageIds.length;

  return {
    preparatoryAttendanceRecords: mutations.updatedAttendanceRecords,
    preparatoryVisitationNotes: mutations.updatedVisitationNotes,
    preparatoryStudents,
    atomicStages: mutations.updatedStages,
    atomicClasses: mutations.updatedClasses,
    atomicStudents,
    atomicUsers: mutations.updatedUsers,
    deletedClassIds: mutations.deletedClassIds,
    deletedStageIds: mutations.deletedStageIds,
    analysis: {
      preparatorySnapshotCount,
      atomicStructuralCount,
      totalCount: preparatorySnapshotCount + atomicStructuralCount,
      exceedsAtomicLimit: atomicStructuralCount > SAFE_ATOMIC_BATCH_LIMIT,
      atomicLimit: SAFE_ATOMIC_BATCH_LIMIT,
    },
  };
}

export interface DeletePlanBatchHandle<TRef> {
  update: (ref: TRef, data: Record<string, any>) => void;
  delete: (ref: TRef) => void;
  commit: () => Promise<void>;
}

function stripUndefinedDeep<T>(data: T): T {
  if (data === null || data === undefined) return data;
  if (Array.isArray(data)) {
    return data.map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (typeof data === 'object' && !(data instanceof Date)) {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(data)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return data;
}

/**
 * Pure two-phase executor for stage/class deletions (testable without Firebase SDK):
 * - Pre-flight check: aborts BEFORE any writes if atomic structural operations > 450.
 * - Phase 1 (Preparatory): idempotent historical snapshot enrichment (attendance_records,
 *   visitation_notes, and statusHistory-only updates on unmoved students) via partial updates.
 * - Phase 2 (Atomic): ALL structural moves, permission updates, and stage/class deletes
 *   executed together inside ONE single atomic writeBatch (<= 450 operations).
 */
export async function executeStageClassDeletePlanWithBatchRunner<TRef>(
  mutations: StageClassDeleteMutations,
  createBatch: () => DeletePlanBatchHandle<NoInfer<TRef>>,
  getRef: (collectionName: string, docId: string) => TRef
): Promise<void> {
  const split = splitStageClassDeleteMutations(mutations);
  if (split.analysis.totalCount === 0) return;

  if (split.analysis.exceedsAtomicLimit) {
    const err = new Error(
      `يتطلب تنفيذ هذا الحذف ${split.analysis.atomicStructuralCount} عملية هيكلية مترابطة، وهو ما يتجاوز الحد الآمن للدفعة الذرية الواحدة (${SAFE_ATOMIC_BATCH_LIMIT} عملية) ولا يمكن تقسيمه لضمان عدم تلف أو تجزئة البيانات. يرجى أولًا نقل جزء من المخدومين أو الفصول على دفعات أصغر ثم إعادة تنفيذ الحذف.`
    );
    (err as any).isAtomicLimitExceeded = true;
    throw err;
  }

  type PartialUpdateOp = { ref: TRef; data: Record<string, any> };
  const preparatoryOps: PartialUpdateOp[] = [];

  for (const rec of split.preparatoryAttendanceRecords) {
    const patch = stripUndefinedDeep({
      ...(rec.stageName !== undefined ? { stageName: rec.stageName } : {}),
      ...(rec.className !== undefined ? { className: rec.className } : {}),
    });
    if (Object.keys(patch).length > 0) {
      preparatoryOps.push({ ref: getRef('attendance_records', rec.id), data: patch });
    }
  }
  for (const note of split.preparatoryVisitationNotes) {
    const patch = stripUndefinedDeep({
      ...(note.stageName !== undefined ? { stageName: note.stageName } : {}),
      ...(note.className !== undefined ? { className: note.className } : {}),
    });
    if (Object.keys(patch).length > 0) {
      preparatoryOps.push({ ref: getRef('visitation_notes', note.id), data: patch });
    }
  }
  for (const student of split.preparatoryStudents) {
    preparatoryOps.push({
      ref: getRef('students', student.id),
      data: stripUndefinedDeep({
        statusHistory: student.statusHistory,
      }),
    });
  }

  const atomicUpdateOps: PartialUpdateOp[] = [];
  const atomicDeleteRefs: TRef[] = [];

  for (const stg of split.atomicStages) {
    atomicUpdateOps.push({
      ref: getRef('stages', stg.id),
      data: stripUndefinedDeep(stg),
    });
  }
  for (const cls of split.atomicClasses) {
    atomicUpdateOps.push({
      ref: getRef('classes', cls.id),
      data: stripUndefinedDeep({
        stageId: cls.stageId,
        servantIds: cls.servantIds || [],
        servantNames: cls.servantNames || {},
      }),
    });
  }
  for (const student of split.atomicStudents) {
    atomicUpdateOps.push({
      ref: getRef('students', student.id),
      data: stripUndefinedDeep({
        stageId: student.stageId,
        classId: student.classId,
        statusHistory: student.statusHistory,
        ...(student.dataIssues !== undefined ? { dataIssues: student.dataIssues } : {}),
      }),
    });
  }
  for (const user of split.atomicUsers) {
    atomicUpdateOps.push({
      ref: getRef('users', user.id),
      data: stripUndefinedDeep({
        assignedStageIds: user.assignedStageIds || [],
        assignedClassIds: user.assignedClassIds || [],
        ...(user.permissionScope !== undefined ? { permissionScope: user.permissionScope } : {}),
      }),
    });
  }
  for (const clsId of split.deletedClassIds) {
    atomicDeleteRefs.push(getRef('classes', clsId));
  }
  for (const stageId of split.deletedStageIds) {
    atomicDeleteRefs.push(getRef('stages', stageId));
  }

  // Phase 1: Preparatory idempotent snapshot enrichment (chunked safely <= 400)
  const PREP_CHUNK_SIZE = 400;
  for (let i = 0; i < preparatoryOps.length; i += PREP_CHUNK_SIZE) {
    const chunk = preparatoryOps.slice(i, i + PREP_CHUNK_SIZE);
    const prepBatch = createBatch();
    for (const op of chunk) {
      prepBatch.update(op.ref, op.data);
    }
    await prepBatch.commit();
  }

  // Phase 2: Single atomic writeBatch for ALL structural moves, permission updates, and deletions
  if (atomicUpdateOps.length + atomicDeleteRefs.length > 0) {
    const atomicBatch = createBatch();
    for (const op of atomicUpdateOps) {
      atomicBatch.update(op.ref, op.data);
    }
    for (const ref of atomicDeleteRefs) {
      atomicBatch.delete(ref);
    }
    await atomicBatch.commit();
  }
}

function resolveServantPermissionScopeAfterDeletion(user: User): ServantPermissionScope {
  if (user.role === 'admin') return 'stage_wide';
  return user.permissionScope === 'stage_wide' ? 'stage_wide' : 'classes_only';
}

function uniqueIds(ids: Array<string | undefined | null>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of ids) {
    if (id && !seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

function sortStudentsActiveFirst(list: Student[]): Student[] {
  return [...list].sort((a, b) => {
    if (Boolean(a.isActive) !== Boolean(b.isActive)) {
      return a.isActive ? -1 : 1;
    }
    return (a.fullName || '').localeCompare(b.fullName || '', 'ar');
  });
}

function collectClassServants(cls: ClassRoom, users: User[]): LinkedServantInfo[] {
  const userMap = new Map(users.map((u) => [u.id, u]));
  const result = new Map<string, LinkedServantInfo>();

  for (const user of users) {
    const hasClassPerm = (user.assignedClassIds || []).includes(cls.id);
    const inServantIds = (cls.servantIds || []).includes(user.id);
    if (hasClassPerm || inServantIds) {
      result.set(user.id, {
        user,
        fromAssignedClassIds: hasClassPerm,
        fromClassServantIds: inServantIds,
      });
    }
  }

  for (const servantId of cls.servantIds || []) {
    if (!result.has(servantId) && userMap.has(servantId)) {
      result.set(servantId, {
        user: userMap.get(servantId)!,
        fromAssignedClassIds: false,
        fromClassServantIds: true,
      });
    }
  }

  return Array.from(result.values()).sort((a, b) => {
    if (Boolean(a.user.isActive) !== Boolean(b.user.isActive)) {
      return a.user.isActive ? -1 : 1;
    }
    return (a.user.name || '').localeCompare(b.user.name || '', 'ar');
  });
}

export function analyzeClassDeletionDependencies(
  targetClass: ClassRoom,
  deps: {
    stages: Stage[];
    classes: ClassRoom[];
    students: Student[];
    users: User[];
    attendanceRecords: AttendanceRecord[];
    visitationNotes: VisitationFollowUp[];
  }
): ClassDeletionAnalysis {
  const stageMap = new Map(deps.stages.map((s) => [s.id, s]));
  const parentStage = stageMap.get(targetClass.stageId);

  const classStudents = sortStudentsActiveFirst(
    deps.students.filter((s) => s.classId === targetClass.id)
  );
  const activeStudentCount = classStudents.filter((s) => s.isActive).length;
  const inactiveStudentCount = classStudents.length - activeStudentCount;
  const studentIdsInClass = new Set(classStudents.map((s) => s.id));

  const assignedServants = collectClassServants(targetClass, deps.users);

  const attendanceRecords = deps.attendanceRecords.filter(
    (r) => r.classId === targetClass.id
  );

  const visitationNotes = deps.visitationNotes.filter(
    (v) => v.classId === targetClass.id || studentIdsInClass.has(v.studentId)
  );

  let transferHistoryRefCount = 0;
  for (const st of deps.students) {
    for (const tr of st.statusHistory || []) {
      if (tr.fromClassId === targetClass.id || tr.toClassId === targetClass.id) {
        transferHistoryRefCount++;
      }
    }
  }

  const availableTargetClasses: ClassTargetOption[] = deps.classes
    .filter((c) => c.id !== targetClass.id)
    .map((cls) => ({
      cls,
      stageName: stageMap.get(cls.stageId)?.name || 'مرحلة غير محددة',
    }));

  return {
    targetClass,
    parentStage,
    students: classStudents,
    activeStudentCount,
    inactiveStudentCount,
    assignedServants,
    attendanceRecords,
    visitationNotes,
    transferHistoryRefCount,
    availableTargetClasses,
  };
}

export function analyzeStageDeletionDependencies(
  targetStage: Stage,
  deps: {
    stages: Stage[];
    classes: ClassRoom[];
    students: Student[];
    users: User[];
    attendanceRecords: AttendanceRecord[];
    visitationNotes: VisitationFollowUp[];
  }
): StageDeletionAnalysis {
  const stageMap = new Map(deps.stages.map((s) => [s.id, s]));
  const stageClasses = deps.classes.filter((c) => c.stageId === targetStage.id);
  const childClassIds = new Set(stageClasses.map((c) => c.id));

  const childClasses: StageChildClassSummary[] = stageClasses.map((cls) => {
    const classStudents = sortStudentsActiveFirst(
      deps.students.filter((s) => s.classId === cls.id)
    );
    const activeCount = classStudents.filter((s) => s.isActive).length;
    return {
      cls,
      students: classStudents,
      activeStudentCount: activeCount,
      inactiveStudentCount: classStudents.length - activeCount,
      assignedServants: collectClassServants(cls, deps.users),
      attendanceRecords: deps.attendanceRecords.filter((r) => r.classId === cls.id),
    };
  });

  const stageStudentMap = new Map<string, Student>();
  for (const s of deps.students) {
    if (s.stageId === targetStage.id || childClassIds.has(s.classId)) {
      stageStudentMap.set(s.id, s);
    }
  }
  const allStageStudents = sortStudentsActiveFirst(Array.from(stageStudentMap.values()));
  const activeStudentCount = allStageStudents.filter((s) => s.isActive).length;
  const inactiveStudentCount = allStageStudents.length - activeStudentCount;

  const directUnclassedStudents = allStageStudents.filter(
    (s) => !childClassIds.has(s.classId)
  );

  const assignedStageUsers = deps.users
    .filter((u) => (u.assignedStageIds || []).includes(targetStage.id))
    .sort((a, b) => {
      if (Boolean(a.isActive) !== Boolean(b.isActive)) {
        return a.isActive ? -1 : 1;
      }
      return (a.name || '').localeCompare(b.name || '', 'ar');
    });

  const attendanceRecords = deps.attendanceRecords.filter(
    (r) => r.stageId === targetStage.id || childClassIds.has(r.classId)
  );

  const visitationNotes = deps.visitationNotes.filter(
    (v) =>
      v.stageId === targetStage.id ||
      stageStudentMap.has(v.studentId) ||
      (v.classId ? childClassIds.has(v.classId) : false)
  );

  let transferHistoryRefCount = 0;
  for (const st of deps.students) {
    for (const tr of st.statusHistory || []) {
      if (
        tr.fromStageId === targetStage.id ||
        tr.toStageId === targetStage.id ||
        childClassIds.has(tr.fromClassId) ||
        childClassIds.has(tr.toClassId)
      ) {
        transferHistoryRefCount++;
      }
    }
  }

  const availableTargetStages = deps.stages.filter((s) => s.id !== targetStage.id);
  const availableExternalTargetClasses: ClassTargetOption[] = deps.classes
    .filter((c) => c.stageId !== targetStage.id)
    .map((cls) => ({
      cls,
      stageName: stageMap.get(cls.stageId)?.name || 'مرحلة غير محددة',
    }));

  return {
    targetStage,
    childClasses,
    allStageStudents,
    activeStudentCount,
    inactiveStudentCount,
    directUnclassedStudents,
    assignedStageUsers,
    attendanceRecords,
    visitationNotes,
    transferHistoryRefCount,
    availableTargetStages,
    availableExternalTargetClasses,
  };
}

export function createInitialClassDeletePlan(
  analysis: ClassDeletionAnalysis
): ClassDeleteResolutionPlan {
  const studentTargets: Record<string, string> = {};
  const servantActions: Record<string, ServantClassAction> = {};
  return {
    classId: analysis.targetClass.id,
    studentTargets,
    servantActions,
  };
}

export function createInitialStageDeletePlan(
  analysis: StageDeletionAnalysis
): StageDeleteResolutionPlan {
  return {
    stageId: analysis.targetStage.id,
    classActions: {},
    directStudentTargets: {},
    servantActions: {},
  };
}

export function validateClassDeletePlan(
  analysis: ClassDeletionAnalysis,
  plan: ClassDeleteResolutionPlan,
  allClasses: ClassRoom[]
): DeletionPlanValidation {
  const errors: string[] = [];
  let unresolvedStepsCount = 0;
  const validTargetIds = new Set(
    allClasses.filter((c) => c.id !== analysis.targetClass.id).map((c) => c.id)
  );

  if (analysis.students.length > 0 && validTargetIds.size === 0) {
    errors.push('لا يوجد أي فصل بديل في النظام لنقل المخدومين إليه؛ يرجى إضافة فصل بديل أولاً.');
    unresolvedStepsCount++;
  } else {
    const missingStudentMoves = analysis.students.filter((s) => {
      const targetId = plan.studentTargets[s.id];
      return !targetId || !validTargetIds.has(targetId);
    });
    if (missingStudentMoves.length > 0) {
      errors.push(
        `لم يتم تحديد فصل وجهة صالح لنقل ${missingStudentMoves.length} مخدوم من هذا الفصل.`
      );
      unresolvedStepsCount += missingStudentMoves.length;
    }
  }

  const classMap = new Map(allClasses.map((c) => [c.id, c]));

  for (const servantInfo of analysis.assignedServants) {
    const action = plan.servantActions[servantInfo.user.id];
    if (!action) {
      errors.push(`لم يتم تحديد إجراء للخادم «${servantInfo.user.name}».`);
      unresolvedStepsCount++;
      continue;
    }
    if (action.action === 'reassign_to_class') {
      if (!action.targetClassId || !validTargetIds.has(action.targetClassId)) {
        errors.push(
          `يرجى اختيار فصل بديل صالح لإعادة إسناد الخادم «${servantInfo.user.name}».`
        );
        unresolvedStepsCount++;
      } else if (
        servantInfo.user.role !== 'admin' &&
        servantInfo.user.permissionScope === 'stage_wide'
      ) {
        const targetCls = classMap.get(action.targetClassId);
        const permittedStageIds = new Set(servantInfo.user.assignedStageIds || []);
        if (!targetCls || !permittedStageIds.has(targetCls.stageId)) {
          errors.push(
            `لا يمكن إعادة إسناد الخادم «${servantInfo.user.name}» (صلاحية إشراف كامل على مرحلة) إلى فصل «${targetCls?.name || ''}» في مرحلة أخرى دون منحه صلاحية المرحلة أو تحويل نطاقه إلى فصول محددة (classes_only)؛ يرجى اختيار «إزالة إسناد هذا الفصل» أو اختيار فصل داخل مرحلة يشرف عليها حاليًا، أو تعديل صلاحيات الخادم صراحةً من إدارة الخدام.`
          );
          unresolvedStepsCount++;
        }
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    unresolvedStepsCount,
  };
}

export function getSurvivingClassTargetsForStagePlan(
  analysis: StageDeletionAnalysis,
  plan: StageDeleteResolutionPlan,
  allClasses: ClassRoom[],
  allStages: Stage[]
): ClassTargetOption[] {
  const stageMap = new Map(allStages.map((s) => [s.id, s]));
  const options: ClassTargetOption[] = [];

  for (const cls of allClasses) {
    if (cls.stageId !== analysis.targetStage.id) {
      options.push({
        cls,
        stageName: stageMap.get(cls.stageId)?.name || 'مرحلة غير محددة',
      });
      continue;
    }

    const childAction = plan.classActions[cls.id];
    if (
      childAction?.action === 'move_to_stage' &&
      childAction.targetStageId &&
      childAction.targetStageId !== analysis.targetStage.id &&
      stageMap.has(childAction.targetStageId)
    ) {
      options.push({
        cls,
        stageName: `${stageMap.get(childAction.targetStageId)!.name} (منقول)`,
      });
    }
  }

  return options;
}

export function validateStageDeletePlan(
  analysis: StageDeletionAnalysis,
  plan: StageDeleteResolutionPlan,
  allClasses: ClassRoom[],
  allStages: Stage[]
): DeletionPlanValidation {
  const errors: string[] = [];
  let unresolvedStepsCount = 0;

  const validTargetStageIds = new Set(
    allStages.filter((s) => s.id !== analysis.targetStage.id).map((s) => s.id)
  );
  const survivingClassIds = new Set(
    getSurvivingClassTargetsForStagePlan(analysis, plan, allClasses, allStages).map(
      (opt) => opt.cls.id
    )
  );

  const survivingOptionMap = new Map(
    getSurvivingClassTargetsForStagePlan(analysis, plan, allClasses, allStages).map(
      (opt) => [opt.cls.id, opt]
    )
  );
  const getPostPlanStageWideIdsForUser = (user: User): Set<string> => {
    const allowed = new Set(
      (user.assignedStageIds || []).filter((sid) => sid !== analysis.targetStage.id)
    );
    const stageAction = plan.servantActions[user.id];
    if (
      stageAction?.action === 'reassign_to_stage' &&
      stageAction.targetStageId &&
      validTargetStageIds.has(stageAction.targetStageId)
    ) {
      allowed.add(stageAction.targetStageId);
    }
    return allowed;
  };

  for (const child of analysis.childClasses) {
    const classAction = plan.classActions[child.cls.id];
    if (!classAction) {
      errors.push(`لم يتم تحديد مصير الفصل التابع «${child.cls.name}» (نقل أم حذف).`);
      unresolvedStepsCount++;
      continue;
    }

    if (classAction.action === 'move_to_stage') {
      if (!classAction.targetStageId || !validTargetStageIds.has(classAction.targetStageId)) {
        errors.push(`يرجى اختيار مرحلة بديلة صالحة لنقل فصل «${child.cls.name}».`);
        unresolvedStepsCount++;
      }
    } else if (classAction.action === 'delete_class') {
      if (child.students.length > 0 && survivingClassIds.size === 0) {
        errors.push(
          `لا يوجد أي فصل بديل متاح خارج المرحلة لنقل مخدومي فصل «${child.cls.name}».`
        );
        unresolvedStepsCount++;
      } else {
        const unresolvedStudents = child.students.filter((s) => {
          const targetId = classAction.studentTargets[s.id];
          return !targetId || targetId === child.cls.id || !survivingClassIds.has(targetId);
        });
        if (unresolvedStudents.length > 0) {
          errors.push(
            `فصل «${child.cls.name}» المحدد للحذف ما زال يحتوي على ${unresolvedStudents.length} مخدوم بدون فصل وجهة صالح.`
          );
          unresolvedStepsCount += unresolvedStudents.length;
        }
      }

      for (const servantInfo of child.assignedServants) {
        const sAction = classAction.servantActions[servantInfo.user.id];
        if (!sAction) {
          errors.push(
            `يرجى تحديد إجراء للخادم «${servantInfo.user.name}» في فصل «${child.cls.name}».`
          );
          unresolvedStepsCount++;
        } else if (sAction.action === 'reassign_to_class') {
          if (
            !sAction.targetClassId ||
            sAction.targetClassId === child.cls.id ||
            !survivingClassIds.has(sAction.targetClassId)
          ) {
            errors.push(
              `يرجى اختيار فصل وجهة صالح للخادم «${servantInfo.user.name}» في فصل «${child.cls.name}».`
            );
            unresolvedStepsCount++;
          } else if (
            servantInfo.user.role !== 'admin' &&
            servantInfo.user.permissionScope === 'stage_wide'
          ) {
            const targetOpt = survivingOptionMap.get(sAction.targetClassId);
            const targetChildAction = targetOpt ? plan.classActions[targetOpt.cls.id] : undefined;
            const resolvedTargetStageId =
              targetChildAction?.action === 'move_to_stage' && targetChildAction.targetStageId
                ? targetChildAction.targetStageId
                : targetOpt?.cls.stageId || '';
            const postStageWideIds = getPostPlanStageWideIdsForUser(servantInfo.user);
            if (!resolvedTargetStageId || !postStageWideIds.has(resolvedTargetStageId)) {
              errors.push(
                `لا يمكن إعادة إسناد الخادم «${servantInfo.user.name}» (صلاحية إشراف كامل على مرحلة) إلى فصل «${targetOpt?.cls.name || ''}» في مرحلة غير مصرح له بإدارتها؛ يرجى اختيار «إزالة إسناد الفصل فقط»، أو اختيار إعادة إسناده للمرحلة البديلة صراحةً في خطوة صلاحيات المرحلة، أو تعديل نطاق حسابه من إدارة الخدام.`
              );
              unresolvedStepsCount++;
            }
          }
        }
      }
    }
  }

  if (analysis.directUnclassedStudents.length > 0) {
    if (survivingClassIds.size === 0) {
      errors.push(
        `يوجد ${analysis.directUnclassedStudents.length} مخدوم مرتبطين مباشرة بالمرحلة ولا يوجد فصل بديل لنقلهم.`
      );
      unresolvedStepsCount += analysis.directUnclassedStudents.length;
    } else {
      const missingDirect = analysis.directUnclassedStudents.filter((s) => {
        const targetId = plan.directStudentTargets[s.id];
        return !targetId || !survivingClassIds.has(targetId);
      });
      if (missingDirect.length > 0) {
        errors.push(
          `لم يتم اختيار فصل بديل لـ ${missingDirect.length} مخدوم مرتبطين مباشرة بالمرحلة بدون فصل.`
        );
        unresolvedStepsCount += missingDirect.length;
      }
    }
  }

  for (const user of analysis.assignedStageUsers) {
    const sAction = plan.servantActions[user.id];
    if (!sAction) {
      errors.push(`يرجى تحديد إجراء لصلاحية المرحلة للخادم «${user.name}».`);
      unresolvedStepsCount++;
    } else if (sAction.action === 'reassign_to_stage') {
      if (!sAction.targetStageId || !validTargetStageIds.has(sAction.targetStageId)) {
        errors.push(`يرجى اختيار مرحلة بديلة صالحة للخادم «${user.name}».`);
        unresolvedStepsCount++;
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    unresolvedStepsCount,
  };
}

function enrichStudentStatusHistoryNames(
  history: TransferRecord[] | undefined,
  deletedStageIds: Set<string>,
  deletedClassIds: Set<string>,
  stageNameMap: Map<string, string>,
  classNameMap: Map<string, string>
): { history: TransferRecord[]; changed: boolean } {
  if (!history || history.length === 0) {
    return { history: [], changed: false };
  }
  let changed = false;
  const next = history.map((tr) => {
    const patch: Partial<TransferRecord> = {};
    if (
      (deletedStageIds.has(tr.fromStageId) || stageNameMap.has(tr.fromStageId)) &&
      !tr.fromStageName &&
      stageNameMap.get(tr.fromStageId)
    ) {
      patch.fromStageName = stageNameMap.get(tr.fromStageId);
    }
    if (
      (deletedStageIds.has(tr.toStageId) || stageNameMap.has(tr.toStageId)) &&
      !tr.toStageName &&
      stageNameMap.get(tr.toStageId)
    ) {
      patch.toStageName = stageNameMap.get(tr.toStageId);
    }
    if (
      (deletedClassIds.has(tr.fromClassId) || classNameMap.has(tr.fromClassId)) &&
      !tr.fromClassName &&
      classNameMap.get(tr.fromClassId)
    ) {
      patch.fromClassName = classNameMap.get(tr.fromClassId);
    }
    if (
      (deletedClassIds.has(tr.toClassId) || classNameMap.has(tr.toClassId)) &&
      !tr.toClassName &&
      classNameMap.get(tr.toClassId)
    ) {
      patch.toClassName = classNameMap.get(tr.toClassId);
    }
    if (Object.keys(patch).length > 0) {
      changed = true;
      return { ...tr, ...patch };
    }
    return tr;
  });
  return { history: next, changed };
}

export function buildClassDeleteMutations(params: {
  targetClass: ClassRoom;
  plan: ClassDeleteResolutionPlan;
  stages: Stage[];
  classes: ClassRoom[];
  students: Student[];
  users: User[];
  attendanceRecords: AttendanceRecord[];
  visitationNotes: VisitationFollowUp[];
  performedByName: string;
  nowIso?: string;
}): StageClassDeleteMutations {
  const analysis = analyzeClassDeletionDependencies(params.targetClass, params);
  const validation = validateClassDeletePlan(analysis, params.plan, params.classes);
  if (!validation.valid) {
    throw new Error(validation.errors[0] || 'خطة معالجة ارتباطات الفصل غير مكتملة.');
  }

  const nowDate = (params.nowIso || new Date().toISOString()).split('T')[0];
  const stageMap = new Map(params.stages.map((s) => [s.id, s]));
  const classMap = new Map(params.classes.map((c) => [c.id, c]));
  const stageNameMap = new Map(params.stages.map((s) => [s.id, s.name]));
  const classNameMap = new Map(params.classes.map((c) => [c.id, c.name]));
  const deletedClassIds = new Set([params.targetClass.id]);
  const deletedStageIds = new Set<string>();

  const updatedStudentsMap = new Map<string, Student>();
  const updatedClassesMap = new Map<string, ClassRoom>();
  const updatedUsersMap = new Map<string, User>();
  const updatedAttendanceMap = new Map<string, AttendanceRecord>();
  const updatedVisitationMap = new Map<string, VisitationFollowUp>();

  const statusHistoryOnlyStudentIds: string[] = [];

  // 1. Preserve historical attendance records (NEVER delete; freeze non-empty stageName + className)
  for (const rec of analysis.attendanceRecords) {
    const resolvedStageName = rec.stageName || stageNameMap.get(rec.stageId) || analysis.parentStage?.name || '';
    const resolvedClassName = rec.className || classNameMap.get(rec.classId) || params.targetClass.name || '';
    const needsStageName = Boolean(resolvedStageName) && rec.stageName !== resolvedStageName;
    const needsClassName = Boolean(resolvedClassName) && rec.className !== resolvedClassName;
    if (needsStageName || needsClassName) {
      updatedAttendanceMap.set(rec.id, {
        ...rec,
        ...(resolvedStageName ? { stageName: resolvedStageName } : {}),
        ...(resolvedClassName ? { className: resolvedClassName } : {}),
      });
    }
  }

  // 2. Preserve historical visitation notes WITHOUT fabricating or overwriting classId/className
  for (const note of analysis.visitationNotes) {
    const inferredStageIdFromNoteClass =
      !note.stageId && note.classId ? classMap.get(note.classId)?.stageId : undefined;
    const resolvedStageName =
      note.stageName ||
      (note.stageId ? stageNameMap.get(note.stageId) : undefined) ||
      (inferredStageIdFromNoteClass ? stageNameMap.get(inferredStageIdFromNoteClass) : undefined);
    const resolvedClassName = note.classId
      ? note.className || classNameMap.get(note.classId)
      : note.className;

    if (
      (resolvedStageName && note.stageName !== resolvedStageName) ||
      (resolvedClassName && note.className !== resolvedClassName)
    ) {
      updatedVisitationMap.set(note.id, {
        ...note,
        ...(resolvedStageName ? { stageName: resolvedStageName } : {}),
        ...(resolvedClassName ? { className: resolvedClassName } : {}),
      });
    }
  }

  // 3. Transfer all students in the deleted class without duplicating records or changing IDs
  for (const student of analysis.students) {
    const targetClassId = params.plan.studentTargets[student.id];
    const targetClass = classMap.get(targetClassId)!;
    const targetStage = stageMap.get(targetClass.stageId);
    const enriched = enrichStudentStatusHistoryNames(
      student.statusHistory,
      deletedStageIds,
      deletedClassIds,
      stageNameMap,
      classNameMap
    );

    const existingHistoryIds = new Set(enriched.history.map((h) => h.id));
    const baseTransferId = `tr_clsdel_${nowDate}_${params.targetClass.id}_${student.id}`
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .slice(0, 120);
    let transferId = baseTransferId;
    let suffix = 2;
    while (existingHistoryIds.has(transferId)) {
      transferId = `${baseTransferId.slice(0, 118)}_${suffix++}`.slice(0, 128);
    }

    const transferEntry: TransferRecord = {
      id: transferId,
      date: nowDate,
      fromStageId: student.stageId,
      fromStageName: stageNameMap.get(student.stageId) || analysis.parentStage?.name,
      fromClassId: student.classId,
      fromClassName: params.targetClass.name,
      toStageId: targetClass.stageId,
      toStageName: targetStage?.name,
      toClassId: targetClass.id,
      toClassName: targetClass.name,
      reason: `نقل تلقائي قبل حذف فصل «${params.targetClass.name}»`,
      transferredByServantName: params.performedByName || 'المشرف العام',
    };

    const movedStudent: Student = {
      ...student,
      stageId: targetClass.stageId,
      classId: targetClass.id,
      statusHistory: [...enriched.history, transferEntry],
    };
    updatedStudentsMap.set(student.id, {
      ...movedStudent,
      dataIssues: evaluateStudentDataIssues(movedStudent, params.stages),
    });
  }

  // 4. Preserve deleted class/stage labels in any other student's historical statusHistory
  for (const st of params.students) {
    if (updatedStudentsMap.has(st.id)) continue;
    const enriched = enrichStudentStatusHistoryNames(
      st.statusHistory,
      deletedStageIds,
      deletedClassIds,
      stageNameMap,
      classNameMap
    );
    if (enriched.changed) {
      updatedStudentsMap.set(st.id, {
        ...st,
        statusHistory: enriched.history,
      });
      statusHistoryOnlyStudentIds.push(st.id);
    }
  }

  // 5. Reassign or unassign servants cleanly while keeping all other permissions intact
  // CRITICAL: Never allow empty assignedClassIds to escalate into stage_wide access
  for (const servantInfo of analysis.assignedServants) {
    const user = servantInfo.user;
    const action = params.plan.servantActions[user.id];
    const remainingClassIds = (user.assignedClassIds || []).filter(
      (cid) => cid !== params.targetClass.id
    );
    let nextClassIds = remainingClassIds;
    let nextStageIds = [...(user.assignedStageIds || [])];
    const nextScope = resolveServantPermissionScopeAfterDeletion(user);

    if (action.action === 'reassign_to_class' && action.targetClassId) {
      const targetClass = updatedClassesMap.get(action.targetClassId) || classMap.get(action.targetClassId);
      if (targetClass) {
        nextClassIds = uniqueIds([...remainingClassIds, targetClass.id]);
        // Only classes_only servants need targetClass.stageId added for student queries;
        // NEVER expand assignedStageIds on a stage_wide servant from single-class reassignment.
        if (targetClass.stageId && user.role !== 'admin' && user.permissionScope !== 'stage_wide') {
          nextStageIds = uniqueIds([...nextStageIds, targetClass.stageId]);
        }

        const nextServantIds = uniqueIds([...(targetClass.servantIds || []), user.id]);
        const nextServantNames = {
          ...(targetClass.servantNames || {}),
          [user.id]: user.name,
        };
        updatedClassesMap.set(targetClass.id, {
          ...targetClass,
          servantIds: nextServantIds,
          servantNames: nextServantNames,
        });
      }
    }

    updatedUsersMap.set(user.id, {
      ...user,
      assignedClassIds: nextClassIds,
      assignedStageIds: nextStageIds,
      ...(user.role !== 'admin' ? { permissionScope: nextScope } : {}),
    });
  }

  return {
    updatedStages: [],
    updatedClasses: Array.from(updatedClassesMap.values()),
    updatedStudents: Array.from(updatedStudentsMap.values()),
    statusHistoryOnlyStudentIds,
    updatedUsers: Array.from(updatedUsersMap.values()),
    updatedAttendanceRecords: Array.from(updatedAttendanceMap.values()),
    updatedVisitationNotes: Array.from(updatedVisitationMap.values()),
    deletedClassIds: [params.targetClass.id],
    deletedStageIds: [],
  };
}

export function buildStageDeleteMutations(params: {
  targetStage: Stage;
  plan: StageDeleteResolutionPlan;
  stages: Stage[];
  classes: ClassRoom[];
  students: Student[];
  users: User[];
  attendanceRecords: AttendanceRecord[];
  visitationNotes: VisitationFollowUp[];
  performedByName: string;
  nowIso?: string;
}): StageClassDeleteMutations {
  const analysis = analyzeStageDeletionDependencies(params.targetStage, params);
  const validation = validateStageDeletePlan(
    analysis,
    params.plan,
    params.classes,
    params.stages
  );
  if (!validation.valid) {
    throw new Error(validation.errors[0] || 'خطة معالجة ارتباطات المرحلة غير مكتملة.');
  }

  const nowDate = (params.nowIso || new Date().toISOString()).split('T')[0];
  const stageMap = new Map(params.stages.map((s) => [s.id, s]));
  const baseClassMap = new Map(params.classes.map((c) => [c.id, c]));
  const stageNameMap = new Map(params.stages.map((s) => [s.id, s.name]));
  const classNameMap = new Map(params.classes.map((c) => [c.id, c.name]));

  const deletedStageIds = new Set([params.targetStage.id]);
  const deletedClassIds = new Set<string>();
  const movedClassStageMap = new Map<string, string>();

  for (const child of analysis.childClasses) {
    const action = params.plan.classActions[child.cls.id];
    if (action.action === 'delete_class') {
      deletedClassIds.add(child.cls.id);
    } else if (action.action === 'move_to_stage') {
      movedClassStageMap.set(child.cls.id, action.targetStageId);
    }
  }

  const updatedClassesMap = new Map<string, ClassRoom>();
  const getMutableClass = (classId: string): ClassRoom | undefined =>
    updatedClassesMap.get(classId) || baseClassMap.get(classId);

  // Apply stageId updates for moved child classes first
  for (const [classId, targetStageId] of movedClassStageMap.entries()) {
    const cls = baseClassMap.get(classId);
    if (cls) {
      updatedClassesMap.set(classId, {
        ...cls,
        stageId: targetStageId,
      });
    }
  }

  const updatedStudentsMap = new Map<string, Student>();
  const updatedUsersMap = new Map<string, User>(
    params.users.map((u) => [u.id, u])
  );
  const touchedUserIds = new Set<string>();
  const updatedAttendanceMap = new Map<string, AttendanceRecord>();
  const updatedVisitationMap = new Map<string, VisitationFollowUp>();
  const statusHistoryOnlyStudentIds: string[] = [];

  // 1. Preserve ALL historical attendance records linked to the stage or its child classes
  for (const rec of analysis.attendanceRecords) {
    const resolvedStageName =
      rec.stageName || stageNameMap.get(rec.stageId) || params.targetStage.name || '';
    const resolvedClassName =
      rec.className || classNameMap.get(rec.classId) || '';
    const needsStageName = Boolean(resolvedStageName) && rec.stageName !== resolvedStageName;
    const needsClassName = Boolean(resolvedClassName) && rec.className !== resolvedClassName;
    if (needsStageName || needsClassName) {
      updatedAttendanceMap.set(rec.id, {
        ...rec,
        ...(resolvedStageName ? { stageName: resolvedStageName } : {}),
        ...(resolvedClassName ? { className: resolvedClassName } : {}),
      });
    }
  }

  // 2. Preserve ALL historical visitation notes WITHOUT fabricating classId/className from current student class
  for (const note of analysis.visitationNotes) {
    const inferredStageIdFromNoteClass =
      !note.stageId && note.classId ? baseClassMap.get(note.classId)?.stageId : undefined;
    const resolvedStageName =
      note.stageName ||
      (note.stageId ? stageNameMap.get(note.stageId) : undefined) ||
      (inferredStageIdFromNoteClass ? stageNameMap.get(inferredStageIdFromNoteClass) : undefined);
    const resolvedClassName = note.classId
      ? note.className || classNameMap.get(note.classId)
      : note.className;

    if (
      (resolvedStageName && note.stageName !== resolvedStageName) ||
      (resolvedClassName && note.className !== resolvedClassName)
    ) {
      updatedVisitationMap.set(note.id, {
        ...note,
        ...(resolvedStageName ? { stageName: resolvedStageName } : {}),
        ...(resolvedClassName ? { className: resolvedClassName } : {}),
      });
    }
  }

  // Helper to record class transfer on student without touching student ID or duplicating records
  const applyStudentMove = (
    student: Student,
    targetStageId: string,
    targetClassId: string,
    reason: string
  ) => {
    const enriched = enrichStudentStatusHistoryNames(
      student.statusHistory,
      deletedStageIds,
      deletedClassIds,
      stageNameMap,
      classNameMap
    );
    const existingHistoryIds = new Set(enriched.history.map((h) => h.id));
    const baseTransferId = `tr_stgdel_${nowDate}_${params.targetStage.id}_${student.classId || 'direct'}_${student.id}`
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .slice(0, 120);
    let transferId = baseTransferId;
    let suffix = 2;
    while (existingHistoryIds.has(transferId)) {
      transferId = `${baseTransferId.slice(0, 118)}_${suffix++}`.slice(0, 128);
    }

    const transferEntry: TransferRecord = {
      id: transferId,
      date: nowDate,
      fromStageId: student.stageId,
      fromStageName: stageNameMap.get(student.stageId) || params.targetStage.name,
      fromClassId: student.classId,
      fromClassName: classNameMap.get(student.classId) || '',
      toStageId: targetStageId,
      toStageName: stageNameMap.get(targetStageId) || '',
      toClassId: targetClassId,
      toClassName: classNameMap.get(targetClassId) || '',
      reason,
      transferredByServantName: params.performedByName || 'المشرف العام',
    };
    const movedStudent: Student = {
      ...student,
      stageId: targetStageId,
      classId: targetClassId,
      statusHistory: [...enriched.history, transferEntry],
    };
    updatedStudentsMap.set(student.id, {
      ...movedStudent,
      dataIssues: evaluateStudentDataIssues(movedStudent, params.stages),
    });
  };

  // 3. Process child classes: move_to_stage vs delete_class
  for (const child of analysis.childClasses) {
    const classAction = params.plan.classActions[child.cls.id];

    if (classAction.action === 'move_to_stage') {
      const targetStage = stageMap.get(classAction.targetStageId)!;
      for (const student of child.students) {
        applyStudentMove(
          student,
          targetStage.id,
          child.cls.id,
          `نقل فصل «${child.cls.name}» من مرحلة «${params.targetStage.name}» إلى «${targetStage.name}»`
        );
      }
      for (const servantInfo of child.assignedServants) {
        const currentUserDoc = updatedUsersMap.get(servantInfo.user.id) || servantInfo.user;
        // CRITICAL: Never add targetStage.id to assignedStageIds for admin or stage_wide accounts
        // solely because a single child class moved; stage_wide grants come ONLY from explicit Step 3 stage actions.
        if (currentUserDoc.role === 'admin' || currentUserDoc.permissionScope === 'stage_wide') {
          continue;
        }
        const nextStageIds = uniqueIds([...(currentUserDoc.assignedStageIds || []), targetStage.id]);
        updatedUsersMap.set(currentUserDoc.id, {
          ...currentUserDoc,
          assignedStageIds: nextStageIds,
          permissionScope: resolveServantPermissionScopeAfterDeletion(currentUserDoc),
        });
        touchedUserIds.add(currentUserDoc.id);
      }
      continue;
    }

    // delete_class branch
    for (const student of child.students) {
      const targetClassId = classAction.studentTargets[student.id];
      const targetClass = getMutableClass(targetClassId)!;
      const targetStageId = movedClassStageMap.get(targetClass.id) || targetClass.stageId;
      applyStudentMove(
        student,
        targetStageId,
        targetClass.id,
        `نقل تلقائي قبل حذف فصل «${child.cls.name}» ومرحلة «${params.targetStage.name}»`
      );
    }

    for (const servantInfo of child.assignedServants) {
      const user = updatedUsersMap.get(servantInfo.user.id)!;
      const sAction = classAction.servantActions[user.id];
      const nextClassIds = (user.assignedClassIds || []).filter((cid) => cid !== child.cls.id);
      let finalClassIds = nextClassIds;
      let finalStageIds = [...(user.assignedStageIds || [])];

      if (sAction.action === 'reassign_to_class' && sAction.targetClassId) {
        const targetClass = getMutableClass(sAction.targetClassId);
        if (targetClass) {
          const targetStageId = movedClassStageMap.get(targetClass.id) || targetClass.stageId;
          finalClassIds = uniqueIds([...nextClassIds, targetClass.id]);
          if (targetStageId && user.role !== 'admin' && user.permissionScope !== 'stage_wide') {
            finalStageIds = uniqueIds([...finalStageIds, targetStageId]);
          }
          updatedClassesMap.set(targetClass.id, {
            ...targetClass,
            servantIds: uniqueIds([...(targetClass.servantIds || []), user.id]),
            servantNames: {
              ...(targetClass.servantNames || {}),
              [user.id]: user.name,
            },
          });
        }
      }

      const nextScope = resolveServantPermissionScopeAfterDeletion(user);
      updatedUsersMap.set(user.id, {
        ...user,
        assignedClassIds: finalClassIds,
        assignedStageIds: finalStageIds,
        ...(user.role !== 'admin' ? { permissionScope: nextScope } : {}),
      });
      touchedUserIds.add(user.id);
    }
  }

  // 4. Process direct unclassed students linked to targetStage
  for (const student of analysis.directUnclassedStudents) {
    if (updatedStudentsMap.has(student.id)) continue;
    const targetClassId = params.plan.directStudentTargets[student.id];
    const targetClass = getMutableClass(targetClassId)!;
    const targetStageId = movedClassStageMap.get(targetClass.id) || targetClass.stageId;
    applyStudentMove(
      student,
      targetStageId,
      targetClass.id,
      `نقل تلقائي قبل حذف مرحلة «${params.targetStage.name}»`
    );
  }

  // 5. Enrich remaining students' statusHistory with deleted stage/class names
  for (const st of params.students) {
    if (updatedStudentsMap.has(st.id)) continue;
    const enriched = enrichStudentStatusHistoryNames(
      st.statusHistory,
      deletedStageIds,
      deletedClassIds,
      stageNameMap,
      classNameMap
    );
    if (enriched.changed) {
      updatedStudentsMap.set(st.id, {
        ...st,
        statusHistory: enriched.history,
      });
      statusHistoryOnlyStudentIds.push(st.id);
    }
  }

  // 6. Process stage-level servant permissions (remove deleted stageId + apply reassign/remove)
  for (const stageUser of analysis.assignedStageUsers) {
    const current = updatedUsersMap.get(stageUser.id) || stageUser;
    const sAction = params.plan.servantActions[stageUser.id];
    const remainingStages = (current.assignedStageIds || []).filter(
      (sid) => sid !== params.targetStage.id
    );
    const nextStageIds =
      sAction?.action === 'reassign_to_stage' && sAction.targetStageId
        ? uniqueIds([...remainingStages, sAction.targetStageId])
        : remainingStages;
    const nextScope = resolveServantPermissionScopeAfterDeletion(current);

    updatedUsersMap.set(current.id, {
      ...current,
      assignedStageIds: nextStageIds,
      ...(current.role !== 'admin' ? { permissionScope: nextScope } : {}),
    });
    touchedUserIds.add(current.id);
  }

  return {
    updatedStages: [],
    updatedClasses: Array.from(updatedClassesMap.values()),
    updatedStudents: Array.from(updatedStudentsMap.values()),
    statusHistoryOnlyStudentIds,
    updatedUsers: Array.from(touchedUserIds).map((id) => updatedUsersMap.get(id)!),
    updatedAttendanceRecords: Array.from(updatedAttendanceMap.values()),
    updatedVisitationNotes: Array.from(updatedVisitationMap.values()),
    deletedClassIds: Array.from(deletedClassIds),
    deletedStageIds: [params.targetStage.id],
  };
}
