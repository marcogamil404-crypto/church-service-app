import React, { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';
import {
  AttendanceEntry,
  AttendanceRecord,
  ClassRoom,
  Family,
  FamilyMember,
  Person,
  Stage,
  Student,
  User,
  VisitationFollowUp,
  Ministry,
  ChurchEvent,
  FinancialRecord,
  ChurchAsset,
  ChurchDocument,
  ChurchTask,
  ServantJoinRequest,
  ServantJoinRequestStatus,
  ServantPermissionScope,
} from '../types/church.ts';
import {
  INITIAL_MINISTRIES,
  INITIAL_EVENTS,
  INITIAL_FINANCIAL_RECORDS,
  INITIAL_ASSETS,
  INITIAL_DOCUMENTS,
  INITIAL_TASKS,
} from '../data/initialData.ts';
import {
  buildAttendanceRecordId,
  checkDuplicateFamily,
  checkDuplicatePerson,
  getFamilyServiceGroups,
  getPersonServiceGroups,
  normalizeArabicText,
  normalizePhone,
  normalizeServiceGroups,
  sortFamiliesInExcelOrder,
  sortPeopleLocally,
  transferStudent,
  canUserManage,
  canUserTransferStudent,
  getServiceGroupForStage,
  getServantServiceGroups,
} from '../utils/churchLogic.ts';
import {
  checkClassDeleteSafety,
  checkFamilyDeleteSafety,
  checkMinistryDeleteSafety,
  checkPersonDeleteSafety,
  checkStageDeleteSafety,
  checkStudentDeleteSafety,
  checkUserDeleteSafety,
} from '../utils/deleteSafetyLogic.ts';
import {
  buildClassDeleteMutations,
  buildStageDeleteMutations,
  type ClassDeleteResolutionPlan,
  type StageClassDeleteMutations,
  type StageDeleteResolutionPlan,
} from '../utils/stageClassDeletionLogic.ts';
import {
  evaluateStudentDataIssues,
  NATIONAL_ID_ERROR_MSG,
  normalizeAndValidateNationalId,
  normalizeDigitsToEnglish,
  normalizeEgyptianPhone,
  normalizeImportedEgyptianMobile,
  PARENT_PHONE_ERROR_MSG,
  prepareStudentPayloadForSave,
  sanitizePersonForFirestoreSave,
  validateEgyptianPhone,
} from '../utils/dataValidationLogic.ts';
import {
  type BackupRestoreResult,
  executeNonDestructiveBackupRestore,
} from '../utils/backupLogic.ts';
import {
  ACTIVE_DEVICE_MODE,
  auth,
  loginWithGoogle,
  resolveGoogleRedirectResultOnce,
  loginWithEmail,
  registerWithEmail,
  resendVerificationEmail,
  reloadCurrentAuthUser,
  logoutUser,
  testFirestoreConnection,
  wipeFirestoreLocalPersistence,
} from '../services/firebase.ts';
import { onAuthStateChanged, User as FirebaseUser } from 'firebase/auth';
import {
  clearRedirectAttempt,
  hasRecentRedirectAttempt,
  isEmbeddedIframeContext,
  mapGoogleAuthErrorToArabic,
  markRedirectAttempt,
} from '../utils/authRedirectLogic.ts';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  BOOTSTRAPPED_ADMIN_UID,
  findEmailDuplicateInUsers,
  isValidServantEmail,
  normalizeServantEmail,
  resolveServantAccountLinkingPlan,
} from '../utils/servantEmailLinking.ts';
import { canManageJoinRequests } from '../utils/servantJoinRequestLogic.ts';
import {
  type DeviceMode,
  type LegacyStorageAuditSummary,
  SHARED_IDLE_TIMEOUT_MS,
  evaluateAccountSwitch,
  evaluateOfflineTtl,
} from '../utils/deviceSessionLogic.ts';
import {
  confirmDeviceModeSelection,
  coordinateTabsBeforeWipe,
  finalizeCacheWipeResult,
  getLocalCacheState,
  getOfflineTtlState,
  hasAnyLegacyStorageKeys,
  inspectAndCleanLegacyStorageKeys,
  markCacheActive,
  markCacheWipePending,
  postSessionBroadcast,
  readRawLegacyStoragePayload,
  recordServerVerifiedTtl,
  clearOfflineTtlState,
  subscribeSessionBroadcast,
  updateMaxSeenTimestamp,
} from '../services/deviceSession.ts';
import {
  canWriteInDeviceMode,
  evaluateLogoutWithOutbox,
  guardSensitiveOfflineOperation,
  type OutboxConflictResolutionStrategy,
  type OutboxItem,
} from '../utils/offlineOutboxLogic.ts';
import {
  clearOutboxForUid,
  enqueueOfflineOutboxEdit,
  exportOutboxBackupJson,
  flushOfflineOutbox,
  loadOutboxForUid,
  resolveOutboxConflictItem,
} from '../services/offlineOutboxService.ts';
import {
  bindServantAuthLinkInFirestore,
  clearServantAuthBindingInFirestore,
  deleteAttendanceRecordFromFirestore,
  deleteClassFromFirestore,
  deleteFamilyFromFirestore,
  deletePersonFromFirestore,
  clearAllFamiliesAndPeopleFromFirestore,
  deleteStageFromFirestore,
  executeStageClassDeletePlanInFirestore,
  deleteStudentFromFirestore,
  deleteUserFromFirestore,
  findUsersByVerifiedEmailFromServer,
  getUserProfileFromServer,
  resolveCachedUserProfileForUid,
  resolveOnlineUserProfileForServer,
  saveAttendanceRecordToFirestore,
  saveClassToFirestore,
  saveFamilyToFirestore,
  savePersonToFirestore,
  saveStageToFirestore,
  saveStudentToFirestore,
  saveUserToFirestore,
  updateServantLoginMetadataInFirestore,
  subscribeToAttendance,
  subscribeToClasses,
  subscribeToFamilies,
  subscribeToPeople,
  subscribeToStages,
  subscribeToStudents,
  subscribeToUsers,
  subscribeToVisitation,
  ScopedQueryOptions,
  saveVisitationNoteToFirestore,
  deleteVisitationNoteFromFirestore,
  subscribeToMinistries,
  subscribeToEvents,
  subscribeToFinances,
  subscribeToAssets,
  subscribeToDocuments,
  subscribeToTasks,
  saveMinistryToFirestore,
  deleteMinistryFromFirestore,
  saveEventToFirestore,
  deleteEventFromFirestore,
  saveFinancialRecordToFirestore,
  deleteFinancialRecordFromFirestore,
  saveAssetToFirestore,
  deleteAssetFromFirestore,
  saveDocumentToFirestore,
  deleteDocumentFromFirestore,
  saveTaskToFirestore,
  deleteTaskFromFirestore,
  subscribeToServantJoinRequests,
  updateServantJoinRequestStatusInFirestore,
  deleteServantJoinRequestFromFirestore,
} from '../services/churchFirestore.ts';

export type ActiveTab =
  | 'home'
  | 'attendance'
  | 'students'
  | 'stages'
  | 'servants'
  | 'followup'
  | 'reports'
  | 'families'
  | 'ministries'
  | 'events'
  | 'finances'
  | 'inventory'
  | 'documents'
  | 'education_review';

interface ChurchContextType {
  currentUser: User | null;
  users: User[];
  people: Person[];
  stages: Stage[];
  classes: ClassRoom[];
  students: Student[];
  attendanceRecords: AttendanceRecord[];
  visitationNotes: VisitationFollowUp[];
  families: Family[];
  ministries: Ministry[];
  events: ChurchEvent[];
  financialRecords: FinancialRecord[];
  assets: ChurchAsset[];
  documents: ChurchDocument[];
  tasks: ChurchTask[];
  activeTab: ActiveTab;
  setActiveTab: (tab: ActiveTab) => void;
  selectedStageFilter: string | 'all';
  setSelectedStageFilter: (stageId: string | 'all') => void;
  requestedEditStudentId: string | null;
  openStudentForEdit: (studentId: string) => void;
  clearRequestedEditStudent: () => void;
  // Real Firebase Auth state
  authLoading: boolean;
  authError: string | null;
  setAuthError: (err: string | null) => void;
  isFirebaseConnected: boolean;
  isOnline: boolean;
  firebaseAuthUser: FirebaseUser | null;
  isSyncingToCloud: boolean;
  // Step 2.1: Device mode, strict local wipe & offline session status
  deviceMode: DeviceMode;
  wipeBlockedError: string | null;
  offlineLockState: {
    reason: 'expired' | 'clock_rollback' | 'missing' | 'uid_mismatch' | 'offline_unavailable';
    message: string;
  } | null;
  legacyStorageAudit: LegacyStorageAuditSummary | null;
  retryPendingWipe: () => Promise<boolean>;
  retryOnlineVerification: () => Promise<void>;
  switchDeviceMode: (targetMode: DeviceMode) => Promise<void>;
  switchAccountSafely: () => Promise<boolean>;
  exportLegacyStorageSnapshot: () => string;
  dismissLegacyStorageAudit: () => void;
  // Step 2.4: Offline Outbox & Conflict Resolution
  outboxItems: OutboxItem<any>[];
  isSyncingOutbox: boolean;
  lastOutboxSyncMessage: string | null;
  isOutboxModalOpen: boolean;
  setIsOutboxModalOpen: (open: boolean) => void;
  pendingLogoutAction: { type: 'logout' | 'switch_account' | 'switch_device'; targetMode?: DeviceMode } | null;
  cancelPendingLogoutAction: () => void;
  confirmDiscardOutboxAndProceed: () => Promise<void>;
  exportUnsyncedOutboxJson: () => string;
  syncOutboxNow: () => Promise<void>;
  resolveOutboxConflict: (
    itemId: string,
    strategy: OutboxConflictResolutionStrategy,
    overrideRefs?: { stageId: string; classId: string }
  ) => Promise<{ resolved: boolean; error?: string }>;
  // Auth actions
  signInWithGoogleHandler: () => Promise<void>;
  signInWithEmailHandler: (email: string, pass: string) => Promise<void>;
  signUpWithEmailHandler: (email: string, pass: string, name: string) => Promise<void>;
  resendEmailVerificationHandler: () => Promise<void>;
  recheckEmailVerificationHandler: () => Promise<boolean>;
  logout: () => Promise<void>;
  seedToCloudFirestore: () => Promise<{ success: boolean; message: string }>;
  // User management & join requests (Admin only)
  servantJoinRequests: ServantJoinRequest[];
  saveUser: (user: Partial<User> & { id?: string }) => Promise<User>;
  toggleUserStatus: (userId: string) => Promise<void>;
  deleteUser: (userId: string) => Promise<void>;
  updateServantJoinRequestStatus: (params: {
    requestId: string;
    status: ServantJoinRequestStatus;
    approvedUserId?: string;
    adminNotes?: string;
  }) => Promise<void>;
  deleteServantJoinRequest: (requestId: string) => Promise<void>;
  // Stage & Class management
  saveStage: (stage: Partial<Stage> & { id?: string }) => Promise<void>;
  deleteStage: (stageId: string) => Promise<void>;
  deleteStageWithResolution: (plan: StageDeleteResolutionPlan) => Promise<StageClassDeleteMutations>;
  saveClass: (cls: Partial<ClassRoom> & { id?: string }) => Promise<void>;
  deleteClass: (classId: string) => Promise<void>;
  deleteClassWithResolution: (plan: ClassDeleteResolutionPlan) => Promise<StageClassDeleteMutations>;
  // Student management
  saveStudent: (student: Partial<Student> & { id?: string }) => Promise<void>;
  toggleStudentStatus: (studentId: string) => Promise<void>;
  deleteStudent: (studentId: string) => Promise<void>;
  transferStudentHandler: (
    studentId: string,
    toStageId: string,
    toClassId: string,
    reason?: string
  ) => Promise<void>;
  refreshUpdatedStudents: (updatedStudents: Student[]) => void;
  // Attendance management
  saveAttendanceRecord: (record: AttendanceRecord) => Promise<{ success: boolean; message: string }>;
  deleteAttendanceRecord: (recordId: string) => Promise<void>;
  // Visitation management
  addVisitationNote: (note: Omit<VisitationFollowUp, 'id'>) => Promise<void>;
  deleteVisitationNote: (noteId: string) => Promise<void>;
  // Family management
  saveFamily: (family: Partial<Family> & { id?: string }) => Promise<{ success: boolean; message: string; familyId?: string }>;
  deleteFamily: (familyId: string) => Promise<{ success: boolean; message: string }>;
  addFamilyMember: (familyId: string, member: Omit<FamilyMember, 'id'>) => Promise<void>;
  updateFamilyMember: (familyId: string, memberId: string, member: Partial<FamilyMember>) => Promise<void>;
  removeFamilyMember: (familyId: string, memberId: string) => Promise<void>;
  refreshImportedFamiliesAndPeople: (newFamilies: Family[], newPeople: Person[]) => void;
  refreshUpdatedPeopleAndFamilies: (updatedPeople: Person[], updatedFamilies: Family[]) => void;
  clearAllFamiliesAndPeople: () => Promise<{ deletedFamilies: number; deletedPeople: number }>;
  // People central management
  savePerson: (
    person: Partial<Person> & { id?: string; fullName: string }
  ) => Promise<{ success: boolean; person: Person; message: string }>;
  deletePerson: (personId: string) => Promise<{ success: boolean; message: string }>;
  syncLegacyEntitiesWithPeople: () => Promise<{
    createdCount: number;
    linkedCount: number;
    failedCount: number;
    warnings: string[];
  }>;
  // Ministry actions
  saveMinistry: (ministry: Partial<Ministry> & { id?: string; name: string }) => Promise<{ success: boolean; message: string }>;
  deleteMinistry: (ministryId: string) => Promise<{ success: boolean; message: string }>;
  // Event actions
  saveEvent: (event: Partial<ChurchEvent> & { id?: string; title: string }) => Promise<{ success: boolean; message: string }>;
  deleteEvent: (eventId: string) => Promise<{ success: boolean; message: string }>;
  // Financial actions
  saveFinancialRecord: (record: Partial<FinancialRecord> & { id?: string; amount: number; description: string }) => Promise<{ success: boolean; message: string }>;
  deleteFinancialRecord: (recordId: string) => Promise<{ success: boolean; message: string }>;
  // Asset actions
  saveAsset: (asset: Partial<ChurchAsset> & { id?: string; name: string }) => Promise<{ success: boolean; message: string }>;
  deleteAsset: (assetId: string) => Promise<{ success: boolean; message: string }>;
  // Document actions
  saveDocument: (document: Partial<ChurchDocument> & { id?: string; title: string }) => Promise<{ success: boolean; message: string }>;
  deleteDocument: (documentId: string) => Promise<{ success: boolean; message: string }>;
  // Task actions
  saveTask: (task: Partial<ChurchTask> & { id?: string; title: string }) => Promise<{ success: boolean; message: string }>;
  deleteTask: (taskId: string) => Promise<{ success: boolean; message: string }>;
  // Utilities
  resetToDefaultData: () => void;
  exportDatabaseBackup: () => string;
  importDatabaseBackup: (jsonContent: string) => Promise<BackupRestoreResult>;
}

const ChurchContext = createContext<ChurchContextType | undefined>(undefined);

export const ChurchProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [activeTab, setActiveTab] = useState<ActiveTab>('home');
  const [selectedStageFilter, setSelectedStageFilter] = useState<string | 'all'>('all');
  const [requestedEditStudentId, setRequestedEditStudentId] = useState<string | null>(null);

  const openStudentForEdit = useCallback((studentId: string) => {
    setRequestedEditStudentId(studentId);
    setActiveTab('students');
  }, []);

  const clearRequestedEditStudent = useCallback(() => {
    setRequestedEditStudentId(null);
  }, []);

  // Firebase Auth & Network states
  const [authLoading, setAuthLoading] = useState<boolean>(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean' ? navigator.onLine : true
  );
  const [isFirebaseConnected, setIsFirebaseConnected] = useState<boolean>(false);
  const [firebaseAuthUser, setFirebaseAuthUser] = useState<FirebaseUser | null>(null);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [isSyncingToCloud, setIsSyncingToCloud] = useState<boolean>(false);
  const [wipeBlockedError, setWipeBlockedError] = useState<string | null>(() => {
    const cs = getLocalCacheState();
    return cs.status === 'wipe_pending'
      ? cs.lastError || 'يلزم إتمام مسح الكاش المحلي قبل فتح أي حساب جديد.'
      : null;
  });
  const [offlineLockState, setOfflineLockState] = useState<{
    reason: 'expired' | 'clock_rollback' | 'missing' | 'uid_mismatch' | 'offline_unavailable';
    message: string;
  } | null>(null);
  const [legacyStorageAudit, setLegacyStorageAudit] = useState<LegacyStorageAuditSummary | null>(null);

  // Offline Outbox & Conflict Resolution State
  const [outboxItems, setOutboxItems] = useState<OutboxItem<any>[]>([]);
  const [isSyncingOutbox, setIsSyncingOutbox] = useState<boolean>(false);
  const [lastOutboxSyncMessage, setLastOutboxSyncMessage] = useState<string | null>(null);
  const [isOutboxModalOpen, setIsOutboxModalOpen] = useState<boolean>(false);
  const [pendingLogoutAction, setPendingLogoutAction] = useState<{
    type: 'logout' | 'switch_account' | 'switch_device';
    targetMode?: DeviceMode;
  } | null>(null);

  // Centralized list of active Firestore unsubscribe handlers so wipe can close every listener first
  const activeUnsubsRef = useRef<Array<() => void>>([]);
  const legacyAuditedRef = useRef<boolean>(false);
  const isTerminatedRef = useRef<boolean>(false);
  const handledRedirectOutcomeRef = useRef<boolean>(false);
  const [authResolutionTick, setAuthResolutionTick] = useState<number>(0);

  // Core Data States (clean RAM state — never preloaded from unencrypted kafrasad_* localStorage mirrors)
  const [users, setUsers] = useState<User[]>([]);
  const [stages, setStages] = useState<Stage[]>([]);
  const [classes, setClasses] = useState<ClassRoom[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [attendanceRecords, setAttendanceRecords] = useState<AttendanceRecord[]>([]);
  const [visitationNotes, setVisitationNotes] = useState<VisitationFollowUp[]>([]);

  // Families state
  const [families, setFamilies] = useState<Family[]>([]);
  // People central state
  const [people, setPeople] = useState<Person[]>([]);
  // Ministries state
  const [ministries, setMinistries] = useState<Ministry[]>(INITIAL_MINISTRIES);
  // Events state
  const [events, setEvents] = useState<ChurchEvent[]>(INITIAL_EVENTS);
  // Finances state (restricted to Admin)
  const [financialRecords, setFinancialRecords] = useState<FinancialRecord[]>(INITIAL_FINANCIAL_RECORDS);
  // Assets state
  const [assets, setAssets] = useState<ChurchAsset[]>(INITIAL_ASSETS);
  // Documents state
  const [documents, setDocuments] = useState<ChurchDocument[]>(INITIAL_DOCUMENTS);
  // Tasks state
  const [tasks, setTasks] = useState<ChurchTask[]>(INITIAL_TASKS);
  // Servant Join Requests (Admin only)
  const [servantJoinRequests, setServantJoinRequests] = useState<ServantJoinRequest[]>([]);

  const stopAllSubscriptions = useCallback(() => {
    const list = activeUnsubsRef.current;
    activeUnsubsRef.current = [];
    for (const unsub of list) {
      try {
        unsub();
      } catch {
        // ignore unsubscribe error
      }
    }
  }, []);

  const clearInMemoryChurchState = useCallback(() => {
    setCurrentUser(null);
    setUsers([]);
    setStages([]);
    setClasses([]);
    setStudents([]);
    setAttendanceRecords([]);
    setVisitationNotes([]);
    setFamilies([]);
    setPeople([]);
    setMinistries([]);
    setEvents([]);
    setFinancialRecords([]);
    setAssets([]);
    setDocuments([]);
    setTasks([]);
    setServantJoinRequests([]);
  }, []);

  /**
   * Executes strict fail-closed local cache wipe:
   * 1) Marks wipe_pending
   * 2) Stops all active Firestore listeners and clears in-memory React state
   * 3) Coordinates other open tabs to stop & terminate
   * 4) Signs out of Firebase Auth
   * 5) Terminates Firestore & calls clearIndexedDbPersistence(db)
   * 6) Marks clean ONLY if clearIndexedDbPersistence succeeded; otherwise keeps wipe_pending
   */
  const executeStrictLocalWipe = useCallback(
    async (options?: { ownerUid?: string | null; reason?: string; skipSignOut?: boolean }): Promise<boolean> => {
      const currentState = getLocalCacheState();
      const targetOwnerUid =
        options?.ownerUid !== undefined ? options.ownerUid : currentState.ownerUid;

      markCacheWipePending(targetOwnerUid, options?.reason);
      stopAllSubscriptions();
      clearInMemoryChurchState();
      clearOfflineTtlState();

      await coordinateTabsBeforeWipe(450);

      if (!options?.skipSignOut) {
        try {
          await logoutUser();
        } catch (err) {
          console.warn('SignOut notice during wipe:', err);
        }
      }

      if (ACTIVE_DEVICE_MODE === 'personal' || currentState.ownerUid || currentState.status !== 'clean') {
        isTerminatedRef.current = true;
        const wipeRes = await wipeFirestoreLocalPersistence();
        const nextState = finalizeCacheWipeResult(wipeRes.success, wipeRes.errorMessage);
        if (!wipeRes.success) {
          setWipeBlockedError(
            nextState.lastError ||
              'تعذر مسح الكاش المحلي لوجود تبويب آخر مفتوح. أغلق التبويبات الأخرى وأعد المحاولة.'
          );
          return false;
        }
      } else {
        finalizeCacheWipeResult(true);
      }

      setWipeBlockedError(null);
      return true;
    },
    [clearInMemoryChurchState, stopAllSubscriptions]
  );

  // Listen for cross-tab wipe coordination requests
  useEffect(() => {
    const unsubBroadcast = subscribeSessionBroadcast(async (msg) => {
      if (msg.type === 'PREPARE_WIPE_AND_TERMINATE') {
        stopAllSubscriptions();
        clearInMemoryChurchState();
        isTerminatedRef.current = true;
        try {
          const { terminate } = await import('firebase/firestore');
          const { db } = await import('../services/firebase.ts');
          await terminate(db);
        } catch {
          // ignore if already terminated
        }
        postSessionBroadcast({ type: 'WIPE_ACK', requestId: msg.requestId });
        window.location.reload();
      } else if (msg.type === 'FORCE_LOCK_RELOAD') {
        stopAllSubscriptions();
        clearInMemoryChurchState();
        window.location.reload();
      }
    });
    return unsubBroadcast;
  }, [clearInMemoryChurchState, stopAllSubscriptions]);

  // Test Firestore Connection on Boot & track online/offline status reactively
  useEffect(() => {
    testFirestoreConnection().then((connected) => {
      setIsFirebaseConnected(connected);
    });

    const handleOnline = () => {
      setIsOnline(true);
      testFirestoreConnection().then((connected) => {
        setIsFirebaseConnected(connected);
      });
    };
    const handleOffline = () => {
      setIsOnline(false);
      setIsFirebaseConnected(false);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Main Firebase Auth State Listener (waits for single getRedirectResult resolution first)
  useEffect(() => {
    let effectActive = true;
    let authUnsubscribe: (() => void) | null = null;
    setAuthLoading(true);

    (async () => {
      const redirectOutcome = await resolveGoogleRedirectResultOnce();
      if (!effectActive) return;

      if (!handledRedirectOutcomeRef.current) {
        handledRedirectOutcomeRef.current = true;
        const hadPendingRedirect = hasRecentRedirectAttempt();
        clearRedirectAttempt();

        if (redirectOutcome.error) {
          const hostname =
            typeof window !== 'undefined' ? window.location.hostname : undefined;
          setAuthError(mapGoogleAuthErrorToArabic(redirectOutcome.error, hostname));
        } else if (
          hadPendingRedirect &&
          !redirectOutcome.user &&
          !auth.currentUser
        ) {
          setAuthError(
            'لم تكتمل المصادقة بحساب Google بعد العودة من التحويل. يرجى التأكد من فتح التطبيق في نافذة متصفح مستقلة وإتمام اختيار الحساب.'
          );
        }
      }

      authUnsubscribe = onAuthStateChanged(auth, async (fbUser) => {
        stopAllSubscriptions();
        setFirebaseAuthUser(fbUser);

        if (!fbUser) {
          clearInMemoryChurchState();
          setOfflineLockState(null);
          setAuthLoading(false);
          return;
        }

      // Check fail-closed wipe_pending / cross-account cache isolation BEFORE attaching any listener
      const cacheCheck = evaluateAccountSwitch(
        getLocalCacheState(),
        ACTIVE_DEVICE_MODE,
        fbUser.uid
      );
      if (!cacheCheck.allowed) {
        const wiped = await executeStrictLocalWipe({
          reason:
            cacheCheck.reason === 'different_account'
              ? 'تم اكتشاف بيانات محلية تخص حساب خادم مختلف، يلزم مسحها أولًا.'
              : 'توجد عملية مسح كاش محلي غير مكتملة (wipe_pending).',
        });
        setAuthLoading(false);
        if (wiped) {
          setAuthError('تم مسح بيانات الجلسة السابقة بنجاح. يرجى تسجيل الدخول بالحساب الجديد.');
          window.location.reload();
        }
        return;
      }

      // Operational TTL check on personal devices when offline (never claims to prevent client tampering)
      if (ACTIVE_DEVICE_MODE === 'personal' && !navigator.onLine) {
        const ttlCheck = evaluateOfflineTtl(getOfflineTtlState(), fbUser.uid, Date.now());
        if (!ttlCheck.valid) {
          clearInMemoryChurchState();
          setOfflineLockState({
            reason: ttlCheck.reason || 'expired',
            message:
              ttlCheck.reason === 'clock_rollback'
                ? 'تم رصد اختلاف غير متسق في توقيت الجهاز. يرجى الاتصال بالإنترنت لإعادة التحقق من الجلسة.'
                : 'انتهت مدة الجلسة التشغيلية بدون إنترنت (7 أيام) أو لم يتم التحقق من هذا الحساب بعد. يرجى الاتصال بالإنترنت للتحقق.',
          });
          setAuthLoading(false);
          return;
        }
        updateMaxSeenTimestamp(fbUser.uid, Date.now());
      }

      setIsFirebaseConnected(navigator.onLine);
      const normalizedAuthEmail = normalizeServantEmail(fbUser.email);
      const isBootstrappedAdmin =
        fbUser.uid === BOOTSTRAPPED_ADMIN_UID ||
        (normalizedAuthEmail === BOOTSTRAPPED_ADMIN_EMAIL && fbUser.emailVerified === true);

      try {
        let effectiveUser: User | null = null;
        let usedOfflineFallback = !navigator.onLine;

        if (navigator.onLine) {
          // Online authoritative verification & verified-email linking resolution
          const serverState = await resolveOnlineUserProfileForServer(fbUser.uid);
          const emailLookup =
            serverState.backendReachable &&
            !isBootstrappedAdmin &&
            fbUser.emailVerified &&
            normalizedAuthEmail
              ? await findUsersByVerifiedEmailFromServer(normalizedAuthEmail)
              : { backendReachable: serverState.backendReachable, users: [] as User[] };

          if (!serverState.backendReachable || !emailLookup.backendReachable) {
            usedOfflineFallback = true;
            setIsFirebaseConnected(false);
          } else {
            const plan = resolveServantAccountLinkingPlan({
              authUid: fbUser.uid,
              authEmail: fbUser.email,
              emailVerified: fbUser.emailVerified,
              directUserDoc: serverState.directUserDoc,
              authLinkDoc: serverState.authLinkDoc,
              linkedTargetDoc: serverState.linkedTargetDoc,
              emailMatchedDocs: emailLookup.users,
            });

          if (plan.action === 'error_unverified_email') {
            clearInMemoryChurchState();
            setAuthError(plan.message);
            setAuthLoading(false);
            return;
          }

          if (plan.action === 'error_conflict') {
            clearInMemoryChurchState();
            setAuthError(plan.message);
            await logoutUser();
            setAuthLoading(false);
            return;
          }

          if (plan.action === 'error_stale_link') {
            clearInMemoryChurchState();
            setAuthError(plan.message);
            await executeStrictLocalWipe({ ownerUid: fbUser.uid });
            setAuthLoading(false);
            return;
          }

          if (plan.action === 'error_disabled') {
            clearInMemoryChurchState();
            setAuthError(plan.message);
            await executeStrictLocalWipe({ ownerUid: fbUser.uid });
            setAuthLoading(false);
            return;
          }

          if (plan.action === 'bootstrap_admin') {
            const todayStr = new Date().toISOString().split('T')[0];
            const adminProfile: User = {
              id: fbUser.uid,
              name: fbUser.displayName || 'أمين عام الخدمة (ماركو جميل)',
              username: normalizedAuthEmail.split('@')[0] || 'admin_marco',
              role: 'admin',
              phone: fbUser.phoneNumber || '',
              email: normalizedAuthEmail,
              authUid: fbUser.uid,
              emailVerifiedAt: fbUser.emailVerified ? new Date().toISOString() : undefined,
              assignedStageIds: [],
              isActive: true,
              avatar: fbUser.photoURL || undefined,
              createdAt: todayStr,
              lastLogin: todayStr,
            };
            setCurrentUser(adminProfile);
            effectiveUser = adminProfile;
            setAuthError(null);
            setOfflineLockState(null);
            try {
              await saveUserToFirestore(adminProfile);
            } catch (saveErr) {
              console.warn('Initial admin profile Firestore save deferred:', saveErr);
            }
            recordServerVerifiedTtl(fbUser.uid, Date.now());
          } else if (plan.action === 'error_unregistered') {
            // Never auto-create /users/{uid} accounts for unregistered Google sign-ins.
            clearInMemoryChurchState();
            setAuthError(plan.message);
            await logoutUser();
            setAuthLoading(false);
            return;
          } else if (plan.action === 'login_linked') {
            const todayStr = new Date().toISOString().split('T')[0];
            const verifiedAt =
              plan.targetProfile.emailVerifiedAt ||
              (fbUser.emailVerified ? new Date().toISOString() : undefined);

            await bindServantAuthLinkInFirestore({
              authUid: fbUser.uid,
              userId: plan.targetProfile.id,
              needsAuthLinkWrite: plan.needsAuthLinkWrite,
              needsUserBindWrite: plan.needsUserBindWrite,
              lastLogin: todayStr,
              emailVerifiedAt: verifiedAt,
              avatar: fbUser.photoURL || plan.targetProfile.avatar,
            });

            const linkedProfile: User = {
              ...plan.targetProfile,
              authUid: fbUser.uid,
              emailVerifiedAt: verifiedAt,
              role: plan.targetProfile.role || 'servant',
              isActive: true,
              lastLogin: todayStr,
              avatar: fbUser.photoURL || plan.targetProfile.avatar,
            };
            setCurrentUser(linkedProfile);
            effectiveUser = linkedProfile;
            setAuthError(null);
            setOfflineLockState(null);
            recordServerVerifiedTtl(fbUser.uid, Date.now());
          } else if (plan.action === 'login_direct') {
            const todayStr = new Date().toISOString().split('T')[0];
            const verifiedAt =
              plan.targetProfile.emailVerifiedAt ||
              (fbUser.emailVerified ? new Date().toISOString() : undefined);
            const activeProfile: User = {
              ...plan.targetProfile,
              role: plan.isAdminBootstrap ? 'admin' : (plan.targetProfile.role || 'servant'),
              email: normalizeServantEmail(plan.targetProfile.email || fbUser.email),
              authUid: fbUser.uid,
              emailVerifiedAt: verifiedAt,
              isActive: true,
              lastLogin: todayStr,
              avatar: fbUser.photoURL || plan.targetProfile.avatar,
            };
            setCurrentUser(activeProfile);
            effectiveUser = activeProfile;
            setAuthError(null);
            setOfflineLockState(null);

            if (plan.isAdminBootstrap) {
              saveUserToFirestore(activeProfile).catch(console.error);
            } else {
              updateServantLoginMetadataInFirestore({
                userId: activeProfile.id,
                lastLogin: todayStr,
                emailVerifiedAt: verifiedAt,
                avatar: fbUser.photoURL || undefined,
                authUid: fbUser.uid,
              }).catch(console.error);
            }
            recordServerVerifiedTtl(fbUser.uid, Date.now());
          }
          }
        }

        if (usedOfflineFallback) {
          if (ACTIVE_DEVICE_MODE === 'personal') {
            const ttlCheck = evaluateOfflineTtl(getOfflineTtlState(), fbUser.uid, Date.now());
            if (!ttlCheck.valid) {
              clearInMemoryChurchState();
              setOfflineLockState({
                reason: ttlCheck.reason || 'expired',
                message:
                  ttlCheck.reason === 'clock_rollback'
                    ? 'تم رصد اختلاف غير متسق في توقيت الجهاز. يرجى الاتصال بالإنترنت لإعادة التحقق من الجلسة.'
                    : 'تعذر التحقق من خادم Cloud Firestore وانتهت مدة الجلسة التشغيلية بدون إنترنت. يرجى التحقق من الشبكة ثم إعادة المحاولة.',
              });
              setAuthLoading(false);
              return;
            }
          }

          // Offline / backend-unreachable fallback: resolve from local cache on personal devices
          const lookup =
            ACTIVE_DEVICE_MODE === 'personal'
              ? await resolveCachedUserProfileForUid(fbUser.uid)
              : { status: 'offline_unavailable' as const, error: new Error('shared_no_cache') };

          if (lookup.status === 'offline_unavailable' || lookup.status === 'not_found') {
            clearInMemoryChurchState();
            setOfflineLockState({
              reason: 'offline_unavailable',
              message: !navigator.onLine
                ? 'الجهاز غير متصل بالإنترنت ولا توجد نسخة محلية موثقة لبيانات حسابك على هذا الجهاز. يرجى الاتصال بالإنترنت ثم إعادة المحاولة.'
                : 'تعذر الوصول إلى خادم Cloud Firestore خلال المهلة المحددة، ولا توجد نسخة محلية موثقة لبيانات حسابك. يرجى التحقق من اتصال الشبكة ثم الضغط على «إعادة التحقق عبر الإنترنت».',
            });
            setAuthLoading(false);
            return;
          }

          const profile = lookup.profile;
          if (!profile.isActive && !isBootstrappedAdmin) {
            setCurrentUser(null);
            setAuthError('هذا الحساب معطّل أو بانتظار تفعيل المشرف العام. يرجى مراجعة أمين الخدمة لتفعيل الحساب.');
            await executeStrictLocalWipe({ ownerUid: fbUser.uid });
            setAuthLoading(false);
            return;
          }

          if (profile.id !== fbUser.uid && profile.authUid && profile.authUid !== fbUser.uid) {
            clearInMemoryChurchState();
            setOfflineLockState({
              reason: 'uid_mismatch',
              message:
                'تم رصد تغيير في ربط هذا الحساب بحساب دخول آخر. يرجى الاتصال بالإنترنت لإعادة التحقق.',
            });
            setAuthLoading(false);
            return;
          }

          const activeProfile: User = {
            ...profile,
            role: isBootstrappedAdmin ? 'admin' : (profile.role || 'servant'),
            isActive: true,
            lastLogin: new Date().toISOString().split('T')[0],
          };
          setCurrentUser(activeProfile);
          effectiveUser = activeProfile;
          setAuthError(null);
          setOfflineLockState(null);
        }

        if (ACTIVE_DEVICE_MODE === 'personal' && effectiveUser) {
          markCacheActive(fbUser.uid);
        }

        // Verify resolved user document ID from server when online (handles both direct & linked accounts)
        if (navigator.onLine && effectiveUser && !isBootstrappedAdmin) {
          getUserProfileFromServer(effectiveUser.id)
            .then(async (serverRes) => {
              if (
                serverRes.status === 'found' &&
                (!serverRes.profile.isActive ||
                  (effectiveUser &&
                    effectiveUser.id !== fbUser.uid &&
                    serverRes.profile.authUid !== fbUser.uid))
              ) {
                setAuthError('تم تعطيل هذا الحساب أو إلغاء ربطه من قِبل المشرف العام.');
                await executeStrictLocalWipe({ ownerUid: fbUser.uid });
              } else if (serverRes.status === 'found' && serverRes.profile.isActive) {
                recordServerVerifiedTtl(fbUser.uid, Date.now());
              }
            })
            .catch(() => {
              // ignore transient server check failure
            });
        }

        // Load per-UID offline outbox on personal devices
        if (ACTIVE_DEVICE_MODE === 'personal' && effectiveUser) {
          setOutboxItems(loadOutboxForUid(effectiveUser.id));
        } else {
          setOutboxItems([]);
        }

        // Build scoped query parameters strictly matching Firestore Security Rules
        const userScope: ScopedQueryOptions = {
          userRole: effectiveUser?.role,
          permissionScope: effectiveUser?.permissionScope,
          assignedClassIds: effectiveUser?.assignedClassIds || [],
          assignedStageIds: effectiveUser?.assignedStageIds || [],
          assignedServiceGroups:
            effectiveUser?.assignedServiceGroups || getServantServiceGroups(effectiveUser, classes),
          userId: effectiveUser?.id,
        };

        const isAdminUser = effectiveUser?.role === 'admin';

        // Attach live Firestore subscriptions and register every unsubscribe handle for strict cleanup
        const unsubs: Array<() => void> = [];

        unsubs.push(
          subscribeToStages(
            (cloudStages) => setStages(cloudStages),
            (err) => console.warn('Stages sync error:', err)
          )
        );
        unsubs.push(
          subscribeToClasses(
            (cloudClasses) => setClasses(cloudClasses),
            (err) => console.warn('Classes sync error:', err)
          )
        );
        unsubs.push(
          subscribeToStudents(
            userScope,
            (cloudStudents) => {
              const pendingOutbox = effectiveUser
                ? loadOutboxForUid(effectiveUser.id).filter((i) => i.collection === 'students')
                : [];
              if (pendingOutbox.length === 0) {
                setStudents(cloudStudents);
                return;
              }
              const byId = new Map<string, Student>(cloudStudents.map((s) => [s.id, s]));
              for (const obx of pendingOutbox) {
                if (obx.payload && obx.docId) {
                  byId.set(obx.docId, obx.payload as Student);
                }
              }
              setStudents(Array.from(byId.values()));
            },
            (err) => console.warn('Students sync error:', err)
          )
        );
        unsubs.push(
          subscribeToAttendance(
            userScope,
            (cloudRecords) => {
              const pendingOutbox = effectiveUser
                ? loadOutboxForUid(effectiveUser.id).filter((i) => i.collection === 'attendance_records')
                : [];
              if (pendingOutbox.length === 0) {
                setAttendanceRecords(cloudRecords);
                return;
              }
              const byId = new Map<string, AttendanceRecord>(cloudRecords.map((r) => [r.id, r]));
              for (const obx of pendingOutbox) {
                if (obx.payload && obx.docId) {
                  byId.set(obx.docId, obx.payload as AttendanceRecord);
                }
              }
              const mergedAttendance = Array.from(byId.values()).sort(
                (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
              );
              setAttendanceRecords(mergedAttendance);
            },
            (err) => console.warn('Attendance sync error:', err)
          )
        );
        unsubs.push(
          subscribeToVisitation(
            userScope,
            (cloudNotes) => {
              const pendingOutbox = effectiveUser
                ? loadOutboxForUid(effectiveUser.id).filter((i) => i.collection === 'visitation_notes')
                : [];
              if (pendingOutbox.length === 0) {
                setVisitationNotes(cloudNotes);
                return;
              }
              const byId = new Map<string, VisitationFollowUp>(cloudNotes.map((n) => [n.id, n]));
              for (const obx of pendingOutbox) {
                if (obx.payload && obx.docId) {
                  byId.set(obx.docId, obx.payload as VisitationFollowUp);
                }
              }
              setVisitationNotes(Array.from(byId.values()));
            },
            (err) => console.warn('Visitation sync error:', err)
          )
        );

        // /users & /servant_join_requests contain PII (emails/phones): subscribe ONLY for Admin.
        // Non-admin servants retain ONLY their own profile in `users` state.
        if (isAdminUser) {
          unsubs.push(
            subscribeToUsers(
              (cloudUsers) => setUsers(cloudUsers),
              (err) => console.warn('Users sync error:', err)
            )
          );
          unsubs.push(
            subscribeToServantJoinRequests(
              (cloudRequests) => setServantJoinRequests(cloudRequests),
              (err) => console.warn('Servant join requests sync error:', err)
            )
          );
        } else {
          setUsers(effectiveUser ? [effectiveUser] : []);
          setServantJoinRequests([]);
        }

        // Scoped families & people queries matching firestore.rules serviceGroups isolation
        unsubs.push(
          subscribeToFamilies(
            userScope,
            (cloudFamilies) => {
              const pendingOutbox = effectiveUser
                ? loadOutboxForUid(effectiveUser.id).filter((i) => i.collection === 'families')
                : [];
              if (pendingOutbox.length === 0) {
                setFamilies(sortFamiliesInExcelOrder(cloudFamilies));
                return;
              }
              const byId = new Map<string, Family>(cloudFamilies.map((f) => [f.id, f]));
              for (const obx of pendingOutbox) {
                if (obx.payload && obx.docId) {
                  byId.set(obx.docId, obx.payload as Family);
                }
              }
              setFamilies(sortFamiliesInExcelOrder(Array.from(byId.values())));
            },
            (err) => console.warn('Families sync error:', err)
          )
        );
        unsubs.push(
          subscribeToPeople(
            userScope,
            (cloudPeople) => {
              const pendingOutbox = effectiveUser
                ? loadOutboxForUid(effectiveUser.id).filter((i) => i.collection === 'people')
                : [];
              if (pendingOutbox.length === 0) {
                setPeople(sortPeopleLocally(cloudPeople));
                return;
              }
              const byId = new Map<string, Person>(cloudPeople.map((p) => [p.id, p]));
              for (const obx of pendingOutbox) {
                if (obx.payload && obx.docId) {
                  byId.set(obx.docId, obx.payload as Person);
                }
              }
              setPeople(sortPeopleLocally(Array.from(byId.values())));
            },
            (err) => console.warn('People sync error:', err)
          )
        );
        unsubs.push(
          subscribeToMinistries(
            (cloudMinistries) => {
              if (cloudMinistries.length > 0) {
                setMinistries(cloudMinistries);
              }
            },
            (err) => console.warn('Ministries sync notice:', err)
          )
        );
        unsubs.push(
          subscribeToEvents(
            (cloudEvents) => {
              if (cloudEvents.length > 0) {
                setEvents(cloudEvents);
              }
            },
            (err) => console.warn('Events sync notice:', err)
          )
        );

        // /financial_records is Admin-only per firestore.rules
        if (isAdminUser) {
          unsubs.push(
            subscribeToFinances(
              (cloudFinances) => {
                if (cloudFinances.length > 0) {
                  setFinancialRecords(cloudFinances);
                }
              },
              (err) => console.warn('Finances sync notice:', err)
            )
          );
        } else {
          setFinancialRecords([]);
        }

        unsubs.push(
          subscribeToAssets(
            (cloudAssets) => {
              if (cloudAssets.length > 0) {
                setAssets(cloudAssets);
              }
            },
            (err) => console.warn('Assets sync notice:', err)
          )
        );
        unsubs.push(
          subscribeToDocuments(
            (cloudDocs) => {
              if (cloudDocs.length > 0) {
                setDocuments(cloudDocs);
              }
            },
            (err) => console.warn('Documents sync notice:', err)
          )
        );
        unsubs.push(
          subscribeToTasks(
            (cloudTasks) => {
              if (cloudTasks.length > 0) {
                setTasks(cloudTasks);
              }
            },
            (err) => console.warn('Tasks sync notice:', err)
          )
        );

        activeUnsubsRef.current = unsubs;
      } catch (err) {
        console.error('Error synchronizing user session with Firestore:', err);
        setAuthError('حدث خطأ أثناء تحميل بيانات الحساب من Firebase.');
      } finally {
        setAuthLoading(false);
      }
      });
    })();

    return () => {
      effectActive = false;
      if (authUnsubscribe) {
        authUnsubscribe();
      }
      stopAllSubscriptions();
    };
  }, [clearInMemoryChurchState, executeStrictLocalWipe, stopAllSubscriptions, authResolutionTick]);

  // Safe audit & cleanup for any legacy kafrasad_* localStorage mirrors ONLY after online Firestore snapshots load.
  // Never deletes any record ID not confirmed present in Firestore.
  useEffect(() => {
    if (
      legacyAuditedRef.current ||
      !currentUser ||
      !navigator.onLine ||
      !hasAnyLegacyStorageKeys()
    ) {
      return;
    }

    // Wait until Firestore snapshots have populated at least one core collection before comparing
    if (stages.length === 0 && classes.length === 0 && students.length === 0) {
      return;
    }

    legacyAuditedRef.current = true;
    const summary = inspectAndCleanLegacyStorageKeys({
      stages: new Set(stages.map((s) => s.id)),
      classes: new Set(classes.map((c) => c.id)),
      students: new Set(students.map((s) => s.id)),
      attendanceRecords: new Set(attendanceRecords.map((a) => a.id)),
      visitationNotes: new Set(visitationNotes.map((v) => v.id)),
    });

    if (!summary.allSafeToRemove) {
      setLegacyStorageAudit(summary);
    }
  }, [currentUser, stages, classes, students, attendanceRecords, visitationNotes]);

  // Google Sign-in Handler (Redirect flow)
  const signInWithGoogleHandler = async () => {
    const cacheCheck = evaluateAccountSwitch(getLocalCacheState(), ACTIVE_DEVICE_MODE, null);
    if (!cacheCheck.allowed) {
      setAuthError('يجب إتمام مسح الكاش المحلي أولًا قبل تسجيل الدخول.');
      throw new Error('wipe_pending');
    }

    if (isEmbeddedIframeContext()) {
      setAuthError(
        'بيئة المعاينة الحالية تعمل داخل إطار (iframe)، وتمنع Google إكمال التحويل المباشر داخل الإطار. يرجى فتح التطبيق في نافذة متصفح مستقلة عبر الزر الموجود في نافذة الدخول.'
      );
      throw new Error('iframe_redirect_blocked');
    }

    setAuthError(null);
    markRedirectAttempt();
    try {
      await loginWithGoogle();
    } catch (error: any) {
      clearRedirectAttempt();
      console.error('Google Sign-In Redirect failed:', error);
      const hostname =
        typeof window !== 'undefined' ? window.location.hostname : undefined;
      setAuthError(mapGoogleAuthErrorToArabic(error, hostname));
      throw error;
    }
  };

  // Email Sign-in
  const signInWithEmailHandler = async (email: string, pass: string) => {
    const cacheCheck = evaluateAccountSwitch(getLocalCacheState(), ACTIVE_DEVICE_MODE, null);
    if (!cacheCheck.allowed) {
      setAuthError('يجب إتمام مسح الكاش المحلي أولًا قبل تسجيل الدخول.');
      throw new Error('wipe_pending');
    }
    setAuthError(null);
    try {
      await loginWithEmail(email, pass);
    } catch (error: any) {
      console.error('Email login failed', error);
      if (error?.code === 'auth/user-not-found' || error?.code === 'auth/wrong-password' || error?.code === 'auth/invalid-credential') {
        setAuthError('البريد الإلكتروني أو كلمة المرور غير صحيحة.');
      } else {
        setAuthError('تعذر تسجيل الدخول. يرجى التأكد من تفعيل Email/Password في Firebase Console.');
      }
      throw error;
    }
  };

  // Email Sign-up
  const signUpWithEmailHandler = async (email: string, pass: string, name: string) => {
    const cacheCheck = evaluateAccountSwitch(getLocalCacheState(), ACTIVE_DEVICE_MODE, null);
    if (!cacheCheck.allowed) {
      setAuthError('يجب إتمام مسح الكاش المحلي أولًا قبل إنشاء حساب جديد.');
      throw new Error('wipe_pending');
    }
    setAuthError(null);
    try {
      await registerWithEmail(email, pass, name);
    } catch (error: any) {
      console.error('Email sign-up failed', error);
      if (error?.code === 'auth/email-already-in-use') {
        setAuthError('هذا البريد الإلكتروني مسجل بالفعل.');
      } else if (error?.code === 'auth/weak-password') {
        setAuthError('كلمة المرور ضعيفة. يجب أن تتكون من 6 أحرف على الأقل.');
      } else {
        setAuthError('تعذر إنشاء الحساب عبر البريد الإلكتروني.');
      }
      throw error;
    }
  };

  const resendEmailVerificationHandler = async () => {
    try {
      await resendVerificationEmail();
    } catch (error: any) {
      if (error?.code === 'auth/too-many-requests') {
        throw new Error('تم إرسال عدة رسائل تحقق مؤخرًا. يرجى الانتظار قليلاً ثم إعادة المحاولة.');
      }
      throw new Error(error?.message || 'تعذر إعادة إرسال رابط تأكيد البريد الإلكتروني.');
    }
  };

  const recheckEmailVerificationHandler = async (): Promise<boolean> => {
    const refreshed = await reloadCurrentAuthUser();
    if (refreshed && refreshed.emailVerified) {
      setAuthError(null);
      setAuthResolutionTick((t) => t + 1);
      return true;
    }
    return false;
  };

  // Sync Offline Outbox cleanly with 3-way conflict detection
  const syncOutboxNow = useCallback(async () => {
    if (!currentUser || ACTIVE_DEVICE_MODE !== 'personal') return;
    const current = loadOutboxForUid(currentUser.id);
    if (current.length === 0) {
      setOutboxItems([]);
      return;
    }
    if (!navigator.onLine) {
      setLastOutboxSyncMessage('الجهاز غير متصل بالإنترنت حاليًا — ستتم المزامنة فور عودة الاتصال.');
      return;
    }

    setIsSyncingOutbox(true);
    try {
      const summary = await flushOfflineOutbox({
        uid: currentUser.id,
        deviceMode: ACTIVE_DEVICE_MODE,
        stages,
      });

      if (summary.revokedAccount) {
        clearOutboxForUid(currentUser.id);
        setOutboxItems([]);
        setAuthError('تم تعطيل الحساب أو سحب صلاحياته على السيرفر.');
        await executeStrictLocalWipe({ ownerUid: currentUser.id });
        return;
      }

      setOutboxItems(summary.remainingItems);
      setLastOutboxSyncMessage(summary.message);
      if (summary.conflictCount > 0) {
        setIsOutboxModalOpen(true);
      }
    } finally {
      setIsSyncingOutbox(false);
    }
  }, [currentUser, executeStrictLocalWipe, stages]);

  // Auto-flush Outbox whenever browser returns online on personal devices
  useEffect(() => {
    if (isOnline && currentUser && ACTIVE_DEVICE_MODE === 'personal') {
      const queued = loadOutboxForUid(currentUser.id);
      if (queued.length > 0) {
        syncOutboxNow().catch(console.error);
      }
    }
  }, [isOnline, currentUser, syncOutboxNow]);

  const resolveOutboxConflict = async (
    itemId: string,
    strategy: OutboxConflictResolutionStrategy,
    overrideRefs?: { stageId: string; classId: string }
  ): Promise<{ resolved: boolean; error?: string }> => {
    if (!currentUser) return { resolved: false, error: 'يجب تسجيل الدخول أولاً.' };
    setIsSyncingOutbox(true);
    try {
      const res = await resolveOutboxConflictItem({
        uid: currentUser.id,
        itemId,
        strategy,
        overrideRefs,
        stages,
      });
      setOutboxItems(res.remainingItems);
      if (res.resolved) {
        setLastOutboxSyncMessage('تم حل التضارب ومزامنة التعديل بنجاح.');
      }
      return { resolved: res.resolved, error: res.error };
    } finally {
      setIsSyncingOutbox(false);
    }
  };

  const performActualLogout = useCallback(async () => {
    if (currentUser?.id) {
      clearOutboxForUid(currentUser.id);
      setOutboxItems([]);
    }
    setPendingLogoutAction(null);
    setActiveTab('home');
    setAuthError(null);
    setOfflineLockState(null);
    const wiped = await executeStrictLocalWipe();
    if (wiped && ACTIVE_DEVICE_MODE === 'personal' && isTerminatedRef.current) {
      window.location.reload();
    }
  }, [currentUser?.id, executeStrictLocalWipe]);

  // Real Sign-out protecting unsynced Outbox edits first
  const logout = useCallback(async () => {
    if (currentUser && ACTIVE_DEVICE_MODE === 'personal') {
      const currentOutbox = loadOutboxForUid(currentUser.id);
      const check = evaluateLogoutWithOutbox(currentOutbox);
      if (check.hasUnsynced) {
        setOutboxItems(currentOutbox);
        setPendingLogoutAction({ type: 'logout' });
        setIsOutboxModalOpen(true);
        return;
      }
    }
    await performActualLogout();
  }, [currentUser, performActualLogout]);

  // Enforce inactivity logout on shared devices (20 minutes)
  useEffect(() => {
    if (ACTIVE_DEVICE_MODE !== 'shared' || !currentUser) return;

    let idleTimer: number;
    const resetIdleTimer = () => {
      window.clearTimeout(idleTimer);
      idleTimer = window.setTimeout(() => {
        performActualLogout().catch(console.error);
      }, SHARED_IDLE_TIMEOUT_MS);
    };

    const eventsList: Array<keyof WindowEventMap> = ['mousedown', 'keydown', 'touchstart', 'scroll'];
    eventsList.forEach((ev) => window.addEventListener(ev, resetIdleTimer, { passive: true }));
    resetIdleTimer();

    return () => {
      window.clearTimeout(idleTimer);
      eventsList.forEach((ev) => window.removeEventListener(ev, resetIdleTimer));
    };
  }, [currentUser, performActualLogout]);

  const retryPendingWipe = async (): Promise<boolean> => {
    const wiped = await executeStrictLocalWipe({ skipSignOut: !auth.currentUser });
    if (wiped) {
      window.location.reload();
    }
    return wiped;
  };

  const retryOnlineVerification = async (): Promise<void> => {
    if (!navigator.onLine) {
      setAuthError('لا يزال الجهاز غير متصل بالإنترنت.');
      return;
    }
    const uid = auth.currentUser?.uid;
    if (!uid) {
      setOfflineLockState(null);
      return;
    }
    try {
      const serverState = await resolveOnlineUserProfileForServer(uid);
      if (!serverState.backendReachable) {
        setIsFirebaseConnected(false);
        setAuthError('تعذر الوصول إلى خادم Cloud Firestore حاليًا. يرجى التحقق من اتصال الإنترنت ثم إعادة المحاولة.');
        return;
      }
      setIsFirebaseConnected(true);
      const resolvedProfile = serverState.linkedTargetDoc || serverState.directUserDoc;
      if (
        resolvedProfile &&
        resolvedProfile.isActive &&
        (resolvedProfile.id === uid || resolvedProfile.authUid === uid)
      ) {
        recordServerVerifiedTtl(uid, Date.now());
        window.location.reload();
      } else if (resolvedProfile && !resolvedProfile.isActive) {
        setAuthError('تم تعطيل هذا الحساب من قِبل المشرف العام.');
        await executeStrictLocalWipe({ ownerUid: uid });
      } else if (serverState.authLinkDoc && !serverState.linkedTargetDoc) {
        setAuthError('تم تعديل البريد الإلكتروني أو إلغاء ربط هذا الحساب من قِبل المشرف العام.');
        await executeStrictLocalWipe({ ownerUid: uid });
      } else {
        setAuthError('ملف الحساب غير موجود على السحابة.');
        await executeStrictLocalWipe({ ownerUid: uid });
      }
    } catch {
      setAuthError('تعذر الوصول إلى السيرفر حاليًا. يرجى التحقق من اتصال الإنترنت.');
    }
  };

  const switchDeviceMode = async (targetMode: DeviceMode): Promise<void> => {
    if (currentUser && ACTIVE_DEVICE_MODE === 'personal') {
      const currentOutbox = loadOutboxForUid(currentUser.id);
      if (evaluateLogoutWithOutbox(currentOutbox).hasUnsynced) {
        setOutboxItems(currentOutbox);
        setPendingLogoutAction({ type: 'switch_device', targetMode });
        setIsOutboxModalOpen(true);
        return;
      }
    }
    const wiped = await executeStrictLocalWipe();
    if (!wiped) {
      return;
    }
    confirmDeviceModeSelection(targetMode);
    window.location.reload();
  };

  const switchAccountSafely = async (): Promise<boolean> => {
    if (currentUser && ACTIVE_DEVICE_MODE === 'personal') {
      const currentOutbox = loadOutboxForUid(currentUser.id);
      if (evaluateLogoutWithOutbox(currentOutbox).hasUnsynced) {
        setOutboxItems(currentOutbox);
        setPendingLogoutAction({ type: 'switch_account' });
        setIsOutboxModalOpen(true);
        return false;
      }
    }
    const wiped = await executeStrictLocalWipe();
    if (!wiped) {
      return false;
    }
    if (isTerminatedRef.current) {
      window.location.reload();
    }
    return true;
  };

  const cancelPendingLogoutAction = () => {
    setPendingLogoutAction(null);
  };

  const confirmDiscardOutboxAndProceed = async () => {
    const action = pendingLogoutAction;
    if (currentUser?.id) {
      clearOutboxForUid(currentUser.id);
      setOutboxItems([]);
    }
    setPendingLogoutAction(null);
    setIsOutboxModalOpen(false);
    if (action?.type === 'switch_device' && action.targetMode) {
      const wiped = await executeStrictLocalWipe();
      if (wiped) {
        confirmDeviceModeSelection(action.targetMode);
        window.location.reload();
      }
      return;
    }
    await performActualLogout();
  };

  const exportUnsyncedOutboxJson = () => {
    return exportOutboxBackupJson(outboxItems, currentUser?.name);
  };

  const exportLegacyStorageSnapshot = (): string => {
    return JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        source: 'legacy_kafrasad_localStorage',
        data: readRawLegacyStoragePayload(),
      },
      null,
      2
    );
  };

  const dismissLegacyStorageAudit = () => {
    setLegacyStorageAudit(null);
  };

 // Cloud seeding disabled to protect existing Firebase data.
const seedToCloudFirestore = async (): Promise<{
  success: boolean;
  message: string;
}> => {
  setIsSyncingToCloud(false);

  return {
    success: false,
    message: 'تم إيقاف المزامنة مؤقتًا لحماية بيانات Firebase من رفع البيانات التجريبية.',
  };
};

  const isNetworkOnlineNow = (): boolean =>
    isOnline && (typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean' ? navigator.onLine : true);

  const isRetryableOfflineWriteError = (err: unknown): boolean => {
    const code =
      err && typeof err === 'object' && 'code' in err
        ? String((err as { code?: unknown }).code).toLowerCase()
        : '';
    if (code === 'unavailable' || code === 'failed-precondition' || code === 'deadline-exceeded') {
      return true;
    }
    const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
    return msg.includes('offline') || msg.includes('network') || msg.includes('unavailable');
  };

  const executeOutboxAwareWrite = async <T extends Record<string, any>>(params: {
    collection: Parameters<typeof enqueueOfflineOutboxEdit>[0]['collection'];
    docId: string;
    operationType: Parameters<typeof enqueueOfflineOutboxEdit>[0]['operationType'];
    operationMode?: Parameters<typeof enqueueOfflineOutboxEdit>[0]['operationMode'];
    label: string;
    payload: T;
    baseRecord?: T;
    baseTimestamp?: string;
    firestoreWrite: () => Promise<void>;
  }): Promise<{ queuedOffline: boolean }> => {
    const onlineNow = isNetworkOnlineNow();
    const writeCheck = canWriteInDeviceMode(ACTIVE_DEVICE_MODE, onlineNow, currentUser);
    if (!writeCheck.allowed) {
      throw new Error(writeCheck.reason || 'غير مسموح بالتعديل في هذا الوضع بدون إنترنت.');
    }

    if (!onlineNow && ACTIVE_DEVICE_MODE === 'personal' && currentUser) {
      const nextOutbox = enqueueOfflineOutboxEdit({
        uid: currentUser.id,
        deviceMode: ACTIVE_DEVICE_MODE,
        collection: params.collection,
        docId: params.docId,
        operationType: params.operationType,
        operationMode: params.operationMode,
        label: params.label,
        payload: params.payload,
        baseRecord: params.baseRecord,
        baseTimestamp: params.baseTimestamp,
      });
      setOutboxItems(nextOutbox);
      return { queuedOffline: true };
    }

    try {
      await params.firestoreWrite();
      return { queuedOffline: false };
    } catch (err) {
      if (ACTIVE_DEVICE_MODE === 'personal' && currentUser && isRetryableOfflineWriteError(err)) {
        const nextOutbox = enqueueOfflineOutboxEdit({
          uid: currentUser.id,
          deviceMode: ACTIVE_DEVICE_MODE,
          collection: params.collection,
          docId: params.docId,
          operationType: params.operationType,
          operationMode: params.operationMode,
          label: params.label,
          payload: params.payload,
          baseRecord: params.baseRecord,
          baseTimestamp: params.baseTimestamp,
        });
        setOutboxItems(nextOutbox);
        return { queuedOffline: true };
      }
      throw err;
    }
  };

  // User management (Admin only, Online only)
  const saveUser = async (userData: Partial<User> & { id?: string }) => {
    const guard = guardSensitiveOfflineOperation('user_manage', currentUser, isNetworkOnlineNow());
    if (!guard.allowed) {
      throw new Error(guard.reason || 'غير مصرح بإدارة الحسابات بدون اتصال بالإنترنت.');
    }

    const existing = userData.id ? users.find((u) => u.id === userData.id) : undefined;
    const rawEmail = userData.email !== undefined ? userData.email : existing?.email;
    const normalizedEmail = normalizeServantEmail(rawEmail);

    if (normalizedEmail) {
      if (!isValidServantEmail(normalizedEmail)) {
        throw new Error('صيغة البريد الإلكتروني غير صحيحة (مثال: name@example.com).');
      }
      const emailConflict = findEmailDuplicateInUsers(users, normalizedEmail, userData.id);
      if (emailConflict.hasDuplicate) {
        throw new Error(emailConflict.message || 'البريد الإلكتروني مسجل بالفعل لحساب آخر.');
      }
    }

    const existingEmail = normalizeServantEmail(existing?.email);
    const emailChanged = Boolean(existing && existingEmail !== normalizedEmail);
    const previousAuthUid = existing?.authUid;

    const resolvedRole = userData.role || existing?.role || 'servant';
    const resolvedPermissionScope: ServantPermissionScope | undefined =
      resolvedRole === 'servant'
        ? userData.permissionScope || existing?.permissionScope || 'classes_only'
        : undefined;

    let savedUser: User;
    if (userData.id) {
      savedUser = {
        ...existing,
        ...userData,
        personId: userData.personId || existing?.personId,
        name: (userData.name || existing?.name || 'خادم').trim(),
        username: (userData.username || existing?.username || '').trim().toLowerCase(),
        phone: (userData.phone || existing?.phone || '').trim(),
        email: normalizedEmail,
        role: resolvedRole,
        assignedStageIds: userData.assignedStageIds || existing?.assignedStageIds || [],
        assignedClassIds: userData.assignedClassIds || existing?.assignedClassIds || [],
        isActive: userData.isActive !== undefined ? userData.isActive : (existing?.isActive ?? false),
        ...(resolvedPermissionScope ? { permissionScope: resolvedPermissionScope } : {}),
        ...(emailChanged ? { authUid: '', emailVerifiedAt: '' } : {}),
      } as User;
      if (resolvedRole !== 'servant') {
        delete (savedUser as any).permissionScope;
      }
      delete (savedUser as any).password;
    } else {
      savedUser = {
        id: `u_${Date.now()}`,
        personId: userData.personId,
        name: (userData.name || 'خادم جديد').trim(),
        username: (userData.username || `servant_${Math.floor(Math.random() * 1000)}`).trim().toLowerCase(),
        role: resolvedRole,
        phone: (userData.phone || '').trim(),
        email: normalizedEmail,
        assignedStageIds: userData.assignedStageIds || [],
        assignedClassIds: userData.assignedClassIds || [],
        ...(resolvedPermissionScope ? { permissionScope: resolvedPermissionScope } : {}),
        isActive: userData.isActive !== undefined ? userData.isActive : false,
        createdAt: new Date().toISOString().split('T')[0],
      };
      delete (savedUser as any).password;
    }

    await saveUserToFirestore(savedUser);
    if (emailChanged && previousAuthUid && existing?.id) {
      await clearServantAuthBindingInFirestore(existing.id, previousAuthUid);
    }

    setUsers((prev) => {
      const exists = prev.some((u) => u.id === savedUser.id);
      return exists ? prev.map((u) => (u.id === savedUser.id ? savedUser : u)) : [...prev, savedUser];
    });
    if (currentUser?.id === savedUser.id) {
      setCurrentUser(savedUser);
    }
    return savedUser;
  };

  const updateServantJoinRequestStatus = async (params: {
    requestId: string;
    status: ServantJoinRequestStatus;
    approvedUserId?: string;
    adminNotes?: string;
  }) => {
    const guard = guardSensitiveOfflineOperation('user_manage', currentUser, isNetworkOnlineNow());
    if (!guard.allowed || !canManageJoinRequests(currentUser)) {
      throw new Error(guard.reason || 'غير مصرح بإدارة طلبات الانضمام.');
    }
    await updateServantJoinRequestStatusInFirestore({
      requestId: params.requestId,
      status: params.status,
      reviewedBy: currentUser!.id,
      approvedUserId: params.approvedUserId,
      adminNotes: params.adminNotes,
    });
  };

  const deleteServantJoinRequest = async (requestId: string) => {
    const guard = guardSensitiveOfflineOperation('user_manage', currentUser, isNetworkOnlineNow());
    if (!guard.allowed || !canManageJoinRequests(currentUser)) {
      throw new Error(guard.reason || 'غير مصرح بحذف طلبات الانضمام.');
    }
    await deleteServantJoinRequestFromFirestore(requestId);
  };

  const toggleUserStatus = async (userId: string) => {
    const guard = guardSensitiveOfflineOperation('user_manage', currentUser, isNetworkOnlineNow());
    if (!guard.allowed) {
      throw new Error(guard.reason || 'غير مصرح بتفعيل أو تعطيل الحسابات بدون إنترنت.');
    }
    if (currentUser?.id === userId) {
      throw new Error('لا يمكنك تعطيل حساب المشرف الحالي الذي تستخدمه في الجلسة.');
    }
    const user = users.find((u) => u.id === userId);
    if (!user) return;
    const updated: User = { ...user, isActive: !user.isActive };
    await saveUserToFirestore(updated);
    setUsers((prev) => prev.map((u) => (u.id === userId ? updated : u)));
  };

  const deleteUser = async (userId: string) => {
    const guard = guardSensitiveOfflineOperation('delete_record', currentUser, isNetworkOnlineNow());
    if (!guard.allowed) {
      throw new Error(guard.reason || 'غير مصرح بحذف الحسابات بدون إنترنت.');
    }
    const targetUser = users.find((u) => u.id === userId);
    if (targetUser) {
      const safety = checkUserDeleteSafety(targetUser, {
        currentUserId: currentUser?.id,
        attendanceRecords,
        visitationNotes,
        classes,
        students,
        ministries,
        events,
        tasks,
        financialRecords,
      });
      if (!safety.canHardDelete) {
        throw new Error(safety.blockingReasons[0] || 'لا يمكن حذف المستخدم لوجود سجلات مرتبطة به.');
      }
    } else if (currentUser?.id === userId) {
      throw new Error('لا يمكنك حذف حساب المشرف الذي تستخدمه حاليًا.');
    }
    await deleteUserFromFirestore(userId, targetUser?.authUid);
    setUsers((prev) => prev.filter((u) => u.id !== userId));
  };

  // Stage & Class management (Admin only, Online only)
  const saveStage = async (stageData: Partial<Stage> & { id?: string }) => {
    const guard = guardSensitiveOfflineOperation('stage_manage', currentUser, isNetworkOnlineNow());
    if (!guard.allowed) {
      throw new Error(guard.reason || 'غير مصرح بإدارة المراحل بدون اتصال بالإنترنت.');
    }

    let savedStage: Stage;
    if (stageData.id) {
      savedStage = { ...stages.find((s) => s.id === stageData.id), ...stageData } as Stage;
      await saveStageToFirestore(savedStage);
      setStages((prev) => prev.map((s) => (s.id === stageData.id ? savedStage : s)));
    } else {
      savedStage = {
        id: `stage_${Date.now()}`,
        name: stageData.name || 'مرحلة جديدة',
        description: stageData.description || '',
        code: stageData.code || `STAGE_${stages.length + 1}`,
        iconName: stageData.iconName || 'BookOpen',
        meetingDay: stageData.meetingDay || 'الجمعة',
        meetingTime: stageData.meetingTime || '10:00 ص',
        order: stages.length + 1,
        isActive: true,
      };
      await saveStageToFirestore(savedStage);
      setStages((prev) => [...prev, savedStage]);
    }
  };

  const deleteStage = async (stageId: string) => {
    const guard = guardSensitiveOfflineOperation('delete_record', currentUser, isNetworkOnlineNow());
    if (!guard.allowed) {
      throw new Error(guard.reason || 'غير مصرح بحذف المراحل بدون إنترنت.');
    }
    const targetStage = stages.find((s) => s.id === stageId);
    if (targetStage) {
      const safety = checkStageDeleteSafety(targetStage, {
        classes,
        students,
        attendanceRecords,
        visitationNotes,
      });
      if (!safety.canHardDelete) {
        throw new Error(safety.blockingReasons[0] || 'لا يمكن حذف المرحلة لوجود فصول أو سجلات مرتبطة بها.');
      }
    }
    await deleteStageFromFirestore(stageId);
    setStages((prev) => prev.filter((s) => s.id !== stageId));
  };

  const buildServantNamesMap = (servantIds: string[], existingMap?: Record<string, string>): Record<string, string> => {
    const next: Record<string, string> = {};
    for (const id of servantIds) {
      const matched = users.find((u) => u.id === id);
      if (matched?.name) {
        next[id] = matched.name;
      } else if (existingMap?.[id]) {
        next[id] = existingMap[id];
      }
    }
    return next;
  };

  const saveClass = async (classData: Partial<ClassRoom> & { id?: string }) => {
    const guard = guardSensitiveOfflineOperation('class_manage', currentUser, isNetworkOnlineNow());
    if (!guard.allowed) {
      throw new Error(guard.reason || 'غير مصرح بإدارة الفصول بدون اتصال بالإنترنت.');
    }

    let savedClass: ClassRoom;
    if (classData.id) {
      const existing = classes.find((c) => c.id === classData.id);
      const mergedIds = classData.servantIds ?? existing?.servantIds ?? [];
      savedClass = {
        ...existing,
        ...classData,
        servantIds: mergedIds,
        servantNames: buildServantNamesMap(mergedIds, classData.servantNames || existing?.servantNames),
      } as ClassRoom;
      await saveClassToFirestore(savedClass);
      setClasses((prev) => prev.map((c) => (c.id === classData.id ? savedClass : c)));
    } else {
      const servantIds = classData.servantIds || [];
      savedClass = {
        id: `cls_${Date.now()}`,
        stageId: classData.stageId || stages[0]?.id || '',
        name: classData.name || 'فصل جديد',
        gradeLevel: classData.gradeLevel || '',
        servantIds,
        servantNames: buildServantNamesMap(servantIds, classData.servantNames),
      };
      await saveClassToFirestore(savedClass);
      setClasses((prev) => [...prev, savedClass]);
    }
  };

  const deleteClass = async (classId: string) => {
    const guard = guardSensitiveOfflineOperation('delete_record', currentUser, isNetworkOnlineNow());
    if (!guard.allowed) {
      throw new Error(guard.reason || 'غير مصرح بحذف الفصول بدون إنترنت.');
    }
    const targetClass = classes.find((c) => c.id === classId);
    if (targetClass) {
      const safety = checkClassDeleteSafety(targetClass, {
        students,
        attendanceRecords,
        users,
      });
      if (!safety.canHardDelete) {
        throw new Error(safety.blockingReasons[0] || 'لا يمكن حذف الفصل لوجود مخدومين أو سجلات مرتبطة به.');
      }
    }
    await deleteClassFromFirestore(classId);
    setClasses((prev) => prev.filter((c) => c.id !== classId));
  };

  const applyStageClassDeleteMutationsToState = (mutations: StageClassDeleteMutations) => {
    const deletedStageSet = new Set(mutations.deletedStageIds);
    const deletedClassSet = new Set(mutations.deletedClassIds);

    const stageMap = new Map(mutations.updatedStages.map((s) => [s.id, s]));
    const classMap = new Map(mutations.updatedClasses.map((c) => [c.id, c]));
    const studentMap = new Map(mutations.updatedStudents.map((s) => [s.id, s]));
    const userMap = new Map(mutations.updatedUsers.map((u) => [u.id, u]));
    const attMap = new Map(mutations.updatedAttendanceRecords.map((a) => [a.id, a]));
    const visMap = new Map(mutations.updatedVisitationNotes.map((v) => [v.id, v]));

    setStages((prev) =>
      prev
        .filter((s) => !deletedStageSet.has(s.id))
        .map((s) => stageMap.get(s.id) || s)
    );
    setClasses((prev) =>
      prev
        .filter((c) => !deletedClassSet.has(c.id))
        .map((c) => classMap.get(c.id) || c)
    );
    if (mutations.updatedStudents.length > 0) {
      setStudents((prev) => prev.map((s) => studentMap.get(s.id) || s));
    }
    if (mutations.updatedUsers.length > 0) {
      setUsers((prev) => prev.map((u) => userMap.get(u.id) || u));
      if (currentUser && userMap.has(currentUser.id)) {
        setCurrentUser(userMap.get(currentUser.id)!);
      }
    }
    if (mutations.updatedAttendanceRecords.length > 0) {
      setAttendanceRecords((prev) => prev.map((a) => attMap.get(a.id) || a));
    }
    if (mutations.updatedVisitationNotes.length > 0) {
      setVisitationNotes((prev) => prev.map((v) => visMap.get(v.id) || v));
    }
  };

  const deleteClassWithResolution = async (
    plan: ClassDeleteResolutionPlan
  ): Promise<StageClassDeleteMutations> => {
    const guard = guardSensitiveOfflineOperation('delete_record', currentUser, isNetworkOnlineNow());
    if (!guard.allowed || currentUser?.role !== 'admin') {
      throw new Error(guard.reason || 'الحذف النهائي للفصول متاح للمشرف العام فقط وأثناء الاتصال بالإنترنت.');
    }
    const targetClass = classes.find((c) => c.id === plan.classId);
    if (!targetClass) {
      throw new Error('الفصل المحدد غير موجود أو تم حذفه بالفعل.');
    }

    const mutations = buildClassDeleteMutations({
      targetClass,
      plan,
      stages,
      classes,
      students,
      users,
      attendanceRecords,
      visitationNotes,
      performedByName: currentUser.name || 'المشرف العام',
    });

    await executeStageClassDeletePlanInFirestore(mutations);
    applyStageClassDeleteMutationsToState(mutations);
    return mutations;
  };

  const deleteStageWithResolution = async (
    plan: StageDeleteResolutionPlan
  ): Promise<StageClassDeleteMutations> => {
    const guard = guardSensitiveOfflineOperation('delete_record', currentUser, isNetworkOnlineNow());
    if (!guard.allowed || currentUser?.role !== 'admin') {
      throw new Error(guard.reason || 'الحذف النهائي للمراحل متاح للمشرف العام فقط وأثناء الاتصال بالإنترنت.');
    }
    const targetStage = stages.find((s) => s.id === plan.stageId);
    if (!targetStage) {
      throw new Error('المرحلة المحددة غير موجودة أو تم حذفها بالفعل.');
    }

    const mutations = buildStageDeleteMutations({
      targetStage,
      plan,
      stages,
      classes,
      students,
      users,
      attendanceRecords,
      visitationNotes,
      performedByName: currentUser.name || 'المشرف العام',
    });

    await executeStageClassDeletePlanInFirestore(mutations);
    applyStageClassDeleteMutationsToState(mutations);
    return mutations;
  };

  // Student management
  const saveStudent = async (studentData: Partial<Student> & { id?: string }) => {
    if (!currentUser) {
      throw new Error('يجب تسجيل الدخول بحساب خادم معتمد لحفظ المخدومين في Cloud Firestore.');
    }
    if (!currentUser.isActive) {
      throw new Error('حسابك غير نشط أو بانتظار تفعيل المشرف العام.');
    }

    let draftStudent: Student;
    let existing: Student | undefined;
    if (studentData.id) {
      existing = students.find((s) => s.id === studentData.id);
      const nextServantId = studentData.assignedServantId !== undefined ? studentData.assignedServantId : (existing?.assignedServantId || '');
      const resolvedServantName = nextServantId
        ? users.find((u) => u.id === nextServantId)?.name || studentData.assignedServantName || existing?.assignedServantName
        : undefined;
      draftStudent = {
        ...existing,
        ...studentData,
        personId: studentData.personId || existing?.personId,
        fullName: (studentData.fullName || existing?.fullName || '').trim(),
        nationalId: studentData.nationalId !== undefined ? studentData.nationalId : existing?.nationalId,
        phone: studentData.phone !== undefined ? studentData.phone : (existing?.phone || ''),
        parentName: (studentData.parentName || existing?.parentName || '').trim(),
        parentPhone: studentData.parentPhone !== undefined ? studentData.parentPhone : (existing?.parentPhone || ''),
        parentJob: studentData.parentJob !== undefined ? studentData.parentJob : (existing?.parentJob || ''),
        address: (studentData.address || existing?.address || 'كفر أسعد').trim(),
        confessionFather: (studentData.confessionFather || existing?.confessionFather || 'أبونا ميخائيل').trim(),
        notes: (studentData.notes || existing?.notes || '').trim(),
        healthNotes: (studentData.healthNotes || existing?.healthNotes || '').trim(),
        assignedServantId: nextServantId,
        assignedServantName: resolvedServantName,
      } as Student;

      // Scoped edit verification
      if (currentUser.role !== 'admin') {
        if (existing && !canUserManage(currentUser, existing.stageId, existing.classId)) {
          throw new Error('غير مصرح لك بتعديل بيانات مخدوم في فصل خارج نطاق إشرافك.');
        }
        if (!canUserManage(currentUser, draftStudent.stageId, draftStudent.classId)) {
          throw new Error('غير مصرح لك بتغيير المخدوم إلى فصل خارج نطاق إشرافك.');
        }
      }
    } else {
      const nextServantId = studentData.assignedServantId || '';
      const resolvedServantName = nextServantId
        ? users.find((u) => u.id === nextServantId)?.name || studentData.assignedServantName
        : undefined;
      draftStudent = {
        id: `std_${Date.now()}`,
        personId: studentData.personId,
        fullName: (studentData.fullName || 'مخدوم جديد').trim(),
        gender: studentData.gender || 'male',
        birthDate: studentData.birthDate !== undefined ? studentData.birthDate : '',
        nationalId: studentData.nationalId,
        phone: studentData.phone || '',
        parentName: (studentData.parentName || '').trim(),
        parentPhone: (studentData.parentPhone || '').trim(),
        parentJob: studentData.parentJob || '',
        address: (studentData.address || 'كفر أسعد').trim(),
        stageId: studentData.stageId || stages[0]?.id || '',
        classId: studentData.classId || classes[0]?.id || '',
        assignedServantId: nextServantId,
        assignedServantName: resolvedServantName,
        confessionFather: (studentData.confessionFather || 'أبونا ميخائيل').trim(),
        notes: (studentData.notes || '').trim(),
        healthNotes: (studentData.healthNotes || '').trim(),
        isActive: studentData.isActive !== undefined ? studentData.isActive : true,
        registrationDate: new Date().toISOString().split('T')[0],
        statusHistory: [],
      };

      // Scoped creation verification
      if (currentUser.role !== 'admin' && !canUserManage(currentUser, draftStudent.stageId, draftStudent.classId)) {
        throw new Error('غير مصرح لك بإضافة مخدومين في فصل خارج نطاق إشرافك.');
      }
    }

    // Shared multi-layer validation, digit normalization, 10->11 mobile fix & dataIssues tracking
    const savedStudent = prepareStudentPayloadForSave(draftStudent, stages, {
      hadExistingNationalId: Boolean(existing?.nationalId),
    });

    await executeOutboxAwareWrite({
      collection: 'students',
      docId: savedStudent.id,
      operationType: 'student_save',
      operationMode: studentData.id && existing ? 'update' : 'create',
      label: `حفظ بيانات المخدوم: ${savedStudent.fullName}`,
      payload: savedStudent,
      baseRecord: existing,
      baseTimestamp: existing?.registrationDate,
      firestoreWrite: () => saveStudentToFirestore(savedStudent),
    });

    setStudents((prev) => {
      const exists = prev.some((s) => s.id === savedStudent.id);
      if (exists) {
        return prev.map((s) => (s.id === savedStudent.id ? savedStudent : s));
      }
      return [savedStudent, ...prev];
    });
  };

  const toggleStudentStatus = async (studentId: string) => {
    if (!currentUser) {
      throw new Error('يجب تسجيل الدخول بحساب خادم معتمد لتعديل حالة المخدوم.');
    }
    const student = students.find((s) => s.id === studentId);
    if (!student) return;

    if (currentUser.role !== 'admin' && !canUserManage(currentUser, student.stageId, student.classId)) {
      throw new Error('غير مصرح لك بتعديل حالة مخدوم خارج فصولك المسندة.');
    }

    const updated: Student = {
      ...student,
      isActive: !student.isActive,
    };
    await executeOutboxAwareWrite({
      collection: 'students',
      docId: updated.id,
      operationType: 'student_toggle',
      operationMode: 'update',
      label: `${updated.isActive ? 'تفعيل' : 'تعطيل'} المخدوم: ${updated.fullName}`,
      payload: updated,
      baseRecord: student,
      baseTimestamp: student.registrationDate,
      firestoreWrite: () => saveStudentToFirestore(updated),
    });
    setStudents((prev) => prev.map((s) => (s.id === studentId ? updated : s)));
  };

  const deleteStudent = async (studentId: string) => {
    const guard = guardSensitiveOfflineOperation('delete_record', currentUser, isNetworkOnlineNow());
    if (!guard.allowed) {
      throw new Error(guard.reason || 'غير مصرح بحذف سجلات المخدومين بدون إنترنت.');
    }
    const targetStudent = students.find((s) => s.id === studentId);
    if (targetStudent) {
      const safety = checkStudentDeleteSafety(targetStudent, {
        attendanceRecords,
        visitationNotes,
        families,
      });
      if (!safety.canHardDelete) {
        throw new Error(
          safety.blockingReasons[0] ||
            'لا يمكن حذف المخدوم لوجود سجلات حضور أو افتقاد أو ارتباط أسري؛ يُنصح بتعطيله بدلاً من الحذف.'
        );
      }
    }
    await deleteStudentFromFirestore(studentId);
    setStudents((prev) => prev.filter((s) => s.id !== studentId));
  };

  const transferStudentHandler = async (
    studentId: string,
    toStageId: string,
    toClassId: string,
    reason?: string
  ) => {
    const student = students.find((s) => s.id === studentId);
    if (!student) throw new Error('المخدوم غير موجود');

    if (currentUser?.role !== 'admin') {
      const transferCheck = canUserTransferStudent(
        currentUser,
        student.stageId,
        student.classId,
        toStageId,
        toClassId
      );
      if (!transferCheck.allowed) {
        throw new Error(transferCheck.reason || 'غير مصرح بنقل المخدوم بين هذه الفصول.');
      }
    }

    const transferredStudent = transferStudent(
      student,
      toStageId,
      toClassId,
      currentUser?.name || 'الخادم المسؤول',
      reason
    );
    const updatedStudent: Student = {
      ...transferredStudent,
      dataIssues: evaluateStudentDataIssues(transferredStudent, stages),
    };
    await executeOutboxAwareWrite({
      collection: 'students',
      docId: updatedStudent.id,
      operationType: 'student_transfer',
      operationMode: 'update',
      label: `نقل المخدوم: ${updatedStudent.fullName}`,
      payload: updatedStudent,
      baseRecord: student,
      baseTimestamp: student.registrationDate,
      firestoreWrite: () => saveStudentToFirestore(updatedStudent),
    });
    setStudents((prev) => prev.map((s) => (s.id === studentId ? updatedStudent : s)));
  };

  const refreshUpdatedStudents = (updatedStudents: Student[]) => {
    if (updatedStudents.length > 0) {
      setStudents((prev) => {
        const map = new Map(updatedStudents.map((s) => [s.id, s]));
        const updatedExisting = prev.map((s) => (map.has(s.id) ? map.get(s.id)! : s));
        const existingIds = new Set(prev.map((s) => s.id));
        const brandNew = updatedStudents.filter((s) => !existingIds.has(s.id));
        return [...brandNew, ...updatedExisting];
      });
    }
  };

  // Attendance management - Deterministic ID + Outbox support on Personal Devices
  const saveAttendanceRecord = async (
    record: AttendanceRecord
  ): Promise<{ success: boolean; message: string }> => {
    if (!currentUser) {
      return { success: false, message: 'يجب تسجيل الدخول بحساب خادم معتمد لحفظ كشوف الحضور.' };
    }

    if (currentUser.role !== 'admin' && !canUserManage(currentUser, record.stageId, record.classId)) {
      return {
        success: false,
        message: 'عفواً، ليس لديك صلاحية حفظ أو تعديل كشف الحضور لهذا الفصل (خارج نطاق فصولك المسندة).',
      };
    }

    const writeCheck = canWriteInDeviceMode(ACTIVE_DEVICE_MODE, isNetworkOnlineNow(), currentUser);
    if (!writeCheck.allowed) {
      return {
        success: false,
        message: writeCheck.reason || 'غير مسموح بالتعديل بدون إنترنت في هذا الوضع.',
      };
    }

    const seenStudentIds = new Set<string>();
    const deduplicatedEntries: AttendanceEntry[] = [];
    for (const entry of record.entries) {
      if (!seenStudentIds.has(entry.studentId)) {
        seenStudentIds.add(entry.studentId);
        deduplicatedEntries.push(entry);
      }
    }

    const stageObj = stages.find((s) => s.id === record.stageId);
    const classObj = classes.find((c) => c.id === record.classId);

    const cleanRecord: AttendanceRecord = {
      ...record,
      stageName: record.stageName || stageObj?.name,
      className: record.className || classObj?.name,
      entries: deduplicatedEntries,
    };

    const deterministicId = buildAttendanceRecordId(
      cleanRecord.classId,
      cleanRecord.date,
      cleanRecord.meetingType
    );

    const existingIndex = attendanceRecords.findIndex(
      (r) =>
        r.id === cleanRecord.id ||
        r.id === deterministicId ||
        (r.classId === cleanRecord.classId &&
          r.date === cleanRecord.date &&
          r.meetingType === cleanRecord.meetingType)
    );

    if (existingIndex >= 0) {
      const existingRecord = attendanceRecords[existingIndex];
      if (
        cleanRecord.id &&
        existingRecord.id === cleanRecord.id &&
        (cleanRecord.stageId !== existingRecord.stageId ||
          cleanRecord.classId !== existingRecord.classId ||
          cleanRecord.date !== existingRecord.date ||
          cleanRecord.meetingType !== existingRecord.meetingType)
      ) {
        return {
          success: false,
          message: 'لا يمكن تغيير المرحلة أو الفصل أو التاريخ أو نوع الاجتماع لكشف حضور تاريخي محفوظ.',
        };
      }
      const updated: AttendanceRecord = {
        ...cleanRecord,
        id: cleanRecord.id || existingRecord.id || deterministicId,
        stageId: existingRecord.stageId,
        stageName: existingRecord.stageName || cleanRecord.stageName,
        classId: existingRecord.classId,
        className: existingRecord.className || cleanRecord.className,
        date: existingRecord.date,
        meetingType: existingRecord.meetingType,
        recordedByServantId: existingRecord.recordedByServantId || currentUser.id,
        recordedByName: existingRecord.recordedByName || currentUser.name,
        recordedAt: existingRecord.recordedAt || new Date().toISOString(),
        lastModifiedById: currentUser.id,
        lastModifiedBy: currentUser.name || 'الخادم',
        lastModifiedAt: new Date().toISOString(),
      };

      try {
        const res = await executeOutboxAwareWrite({
          collection: 'attendance_records',
          docId: updated.id,
          operationType: 'attendance_save',
          operationMode: 'update',
          label: `تحديث كشف الحضور (${updated.date})`,
          payload: updated,
          baseRecord: existingRecord,
          baseTimestamp: existingRecord.lastModifiedAt || existingRecord.recordedAt,
          firestoreWrite: () => saveAttendanceRecordToFirestore(updated),
        });
        setAttendanceRecords((prev) => {
          const copy = [...prev];
          copy[existingIndex] = updated;
          return copy;
        });
        return {
          success: true,
          message: res.queuedOffline
            ? 'تم حفظ تعديل كشف الحضور محليًا في قائمة المزامنة وسيرتفع للسحابة فور عودة الإنترنت.'
            : 'تم تحديث وحفظ كشف الحضور بنجاح في Cloud Firestore',
        };
      } catch (err: any) {
        console.error('Error updating attendance in Firestore:', err);
        return {
          success: false,
          message: `فشل الحفظ: ${err?.message || 'تحقق من اتصال الإنترنت والصلاحيات'}`,
        };
      }
    } else {
      const nowIso = new Date().toISOString();
      const newRecord: AttendanceRecord = {
        ...cleanRecord,
        id: cleanRecord.id || deterministicId,
        recordedByServantId: currentUser.id || 'unknown',
        recordedByName: currentUser.name || 'الخادم المسؤول',
        recordedAt: nowIso,
        lastModifiedById: currentUser.id,
        lastModifiedBy: currentUser.name || 'الخادم المسؤول',
        lastModifiedAt: nowIso,
      };

      try {
        const res = await executeOutboxAwareWrite({
          collection: 'attendance_records',
          docId: newRecord.id,
          operationType: 'attendance_save',
          operationMode: 'create',
          label: `تسجيل كشف حضور (${newRecord.date})`,
          payload: newRecord,
          firestoreWrite: () => saveAttendanceRecordToFirestore(newRecord),
        });
        setAttendanceRecords((prev) => [newRecord, ...prev]);
        return {
          success: true,
          message: res.queuedOffline
            ? 'تم حفظ كشف الحضور محليًا في قائمة المزامنة (Offline Outbox) وسيرفع تلقائيًا عند عودة الإنترنت.'
            : 'تم حفظ كشف الحضور الإلكتروني بنجاح في Cloud Firestore',
        };
      } catch (err: any) {
        console.error('Error saving new attendance in Firestore:', err);
        return {
          success: false,
          message: `فشل الحفظ: ${err?.message || 'تحقق من اتصال الإنترنت والصلاحيات'}`,
        };
      }
    }
  };

  const deleteAttendanceRecord = async (recordId: string) => {
    const guard = guardSensitiveOfflineOperation('delete_record', currentUser, isNetworkOnlineNow());
    if (!guard.allowed) {
      throw new Error(guard.reason || 'غير مصرح بحذف كشوف الحضور بدون إنترنت.');
    }

    await deleteAttendanceRecordFromFirestore(recordId);
    setAttendanceRecords((prev) =>
      prev.filter((record) => record.id !== recordId)
    );
  };

  // Visitation Notes
  const addVisitationNote = async (noteData: Omit<VisitationFollowUp, 'id'>) => {
    if (!currentUser || !currentUser.isActive) {
      throw new Error('يجب تسجيل الدخول بحساب خادم معتمد لتدوين ملاحظات الافتقاد.');
    }

    const student = students.find((s) => s.id === noteData.studentId);
    const studentStageId = noteData.stageId || student?.stageId;
    const serviceGroup = noteData.serviceGroup || getServiceGroupForStage(studentStageId);

    if (currentUser.role !== 'admin') {
      const servantGroups = getServantServiceGroups(currentUser, classes);
      if (!servantGroups.includes(serviceGroup)) {
        throw new Error('غير مصرح لك بتدوين افتقاد لمخدوم يتبع مجموعة خدمة أخرى.');
      }
    }

    const studentClassId = noteData.classId || student?.classId;
    const stageObj = studentStageId ? stages.find((s) => s.id === studentStageId) : undefined;
    const classObj = studentClassId ? classes.find((c) => c.id === studentClassId) : undefined;

    const newNote: VisitationFollowUp = {
      ...noteData,
      notes: String(noteData.notes ?? ''),
      stageId: studentStageId,
      stageName: noteData.stageName || stageObj?.name,
      classId: studentClassId,
      className: noteData.className || classObj?.name,
      serviceGroup,
      servantId: noteData.servantId || currentUser.id,
      servantName: noteData.servantName || currentUser.name,
      id: `vis_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    };
    await executeOutboxAwareWrite({
      collection: 'visitation_notes',
      docId: newNote.id,
      operationType: 'visitation_add',
      operationMode: 'create',
      label: `ملاحظة افتقاد: ${student?.fullName || newNote.studentId}`,
      payload: newNote,
      firestoreWrite: () => saveVisitationNoteToFirestore(newNote),
    });
    setVisitationNotes((prev) => [newNote, ...prev]);
  };

  const deleteVisitationNote = async (noteId: string) => {
    const guard = guardSensitiveOfflineOperation('delete_record', currentUser, isNetworkOnlineNow());
    if (!guard.allowed) {
      throw new Error(guard.reason || 'غير مصرح بحذف ملاحظات الافتقاد بدون إنترنت.');
    }
    await deleteVisitationNoteFromFirestore(noteId);
    setVisitationNotes((prev) => prev.filter((n) => n.id !== noteId));
  };

  // Family Management (Scoped serviceGroups + Outbox + Excel order preservation)
  const resolveFamilyScopeGroups = (candidate: Family, existingGroups?: Family['serviceGroups']) => {
    const derived = getFamilyServiceGroups(candidate, students);
    if (derived.length > 0) return derived;
    if (existingGroups && existingGroups.length > 0) return normalizeServiceGroups(existingGroups);
    if (currentUser && currentUser.role !== 'admin') {
      return getServantServiceGroups(currentUser, classes);
    }
    return undefined;
  };

  const saveFamily = async (
    familyData: Partial<Family> & { id?: string }
  ): Promise<{ success: boolean; message: string; familyId?: string }> => {
    if (!currentUser || !currentUser.isActive) {
      throw new Error('يجب تسجيل الدخول بحساب خادم معتمد لإدارة سجلات الأسر.');
    }

    const familyName = (familyData.familyName || '').trim();
    const headOfHousehold = (familyData.headOfHousehold || '').trim();
    const existingFamilyForPhone = familyData.id ? families.find((f) => f.id === familyData.id) : undefined;
    const rawPhone = (familyData.phone || '').trim();
    const isUnchangedLegacyPhone =
      Boolean(existingFamilyForPhone) && rawPhone === (existingFamilyForPhone?.phone || '').trim();
    const phoneValidation = validateEgyptianPhone(rawPhone, { required: true });
    const phone = isUnchangedLegacyPhone ? rawPhone : phoneValidation.normalized;
    const rawSecondaryPhone = (familyData.secondaryPhone || '').trim();
    const isUnchangedLegacySecPhone =
      Boolean(existingFamilyForPhone) && rawSecondaryPhone === (existingFamilyForPhone?.secondaryPhone || '').trim();
    const secPhoneValidation = validateEgyptianPhone(rawSecondaryPhone, { required: false });
    const normalizedSecondaryPhone = isUnchangedLegacySecPhone ? rawSecondaryPhone : secPhoneValidation.normalized;
    const address = (familyData.address || '').trim();

    if (!familyName) {
      return { success: false, message: 'يرجى إدخال اسم العائلة.' };
    }
    if (!headOfHousehold) {
      return { success: false, message: 'يرجى إدخال اسم رب الأسرة.' };
    }
    if (!rawPhone) {
      return { success: false, message: 'يرجى إدخال رقم الهاتف الأساسي للأسرة.' };
    }
    if (!isUnchangedLegacyPhone && !phoneValidation.isValid) {
      return { success: false, message: PARENT_PHONE_ERROR_MSG };
    }
    if (!isUnchangedLegacySecPhone && !secPhoneValidation.isValid) {
      return { success: false, message: PARENT_PHONE_ERROR_MSG };
    }
    if (!address) {
      return { success: false, message: 'يرجى إدخال عنوان الأسرة.' };
    }

    const duplicate = checkDuplicateFamily(
      families,
      familyName,
      headOfHousehold,
      phone,
      familyData.id
    );
    if (duplicate) {
      return {
        success: false,
        message: `تنبيه: يوجد بالفعل سجل أسرة مطابق («${duplicate.familyName}» - رب الأسرة: ${duplicate.headOfHousehold}، هاتف: ${duplicate.phone}). يرجى التحقق لمنع تكرار البيانات.`,
      };
    }

    const now = new Date().toISOString().split('T')[0];

    if (familyData.id) {
      const existing = families.find((f) => f.id === familyData.id);
      if (!existing) {
        return { success: false, message: 'سجل الأسرة المطلوب تعديله غير موجود.' };
      }
      const draftFamily: Family = {
        ...existing,
        ...familyData,
        familyName,
        headOfHousehold,
        phone,
        secondaryPhone: normalizedSecondaryPhone || undefined,
        address,
        area: (familyData.area || '').trim() || undefined,
        confessionFather: (familyData.confessionFather || '').trim() || undefined,
        notes: (familyData.notes || '').trim() || undefined,
        updatedAt: now,
        updatedBy: currentUser.id,
        members: familyData.members || existing.members || [],
      };
      const serviceGroups = resolveFamilyScopeGroups(draftFamily, familyData.serviceGroups || existing.serviceGroups);
      const updatedFamily: Family = serviceGroups ? { ...draftFamily, serviceGroups } : draftFamily;

      const writeRes = await executeOutboxAwareWrite({
        collection: 'families',
        docId: updatedFamily.id,
        operationType: 'family_save',
        operationMode: 'update',
        label: `تحديث بيانات الأسرة: ${updatedFamily.familyName}`,
        payload: updatedFamily,
        baseRecord: existing,
        baseTimestamp: existing.updatedAt || existing.createdAt,
        firestoreWrite: () => saveFamilyToFirestore(updatedFamily),
      });
      setFamilies((prev) =>
        sortFamiliesInExcelOrder(prev.map((f) => (f.id === familyData.id ? updatedFamily : f)))
      );
      return {
        success: true,
        message: writeRes.queuedOffline
          ? 'تم حفظ تعديل بيانات الأسرة محليًا في قائمة المزامنة وسيرفع فور عودة الإنترنت.'
          : 'تم حفظ وتحديث بيانات الأسرة في قاعدة البيانات السحابية بنجاح.',
        familyId: updatedFamily.id,
      };
    } else {
      const draftFamily: Family = {
        id: `fam_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        familyName,
        headOfHousehold,
        phone,
        secondaryPhone: normalizedSecondaryPhone || undefined,
        address,
        area: (familyData.area || '').trim() || undefined,
        confessionFather: (familyData.confessionFather || '').trim() || undefined,
        notes: (familyData.notes || '').trim() || undefined,
        createdAt: now,
        updatedBy: currentUser.id,
        members: familyData.members || [],
      };
      const serviceGroups = resolveFamilyScopeGroups(draftFamily, familyData.serviceGroups);
      const newFamily: Family = serviceGroups ? { ...draftFamily, serviceGroups } : draftFamily;

      const writeRes = await executeOutboxAwareWrite({
        collection: 'families',
        docId: newFamily.id,
        operationType: 'family_save',
        operationMode: 'create',
        label: `إضافة أسرة جديدة: ${newFamily.familyName}`,
        payload: newFamily,
        firestoreWrite: () => saveFamilyToFirestore(newFamily),
      });
      setFamilies((prev) =>
        sortFamiliesInExcelOrder([
          newFamily,
          ...prev.filter((family) => family.id !== newFamily.id),
        ])
      );
      return {
        success: true,
        message: writeRes.queuedOffline
          ? 'تم حفظ الأسرة الجديدة محليًا في قائمة المزامنة وسترفع للسحابة فور عودة الإنترنت.'
          : 'تم حفظ بيانات الأسرة الجديدة في قاعدة البيانات السحابية بنجاح.',
        familyId: newFamily.id,
      };
    }
  };

  const deleteFamily = async (
    familyId: string
  ): Promise<{ success: boolean; message: string }> => {
    const guard = guardSensitiveOfflineOperation('delete_record', currentUser, isNetworkOnlineNow());
    if (!guard.allowed) {
      throw new Error(guard.reason || 'غير مصرح بحذف سجلات الأسر بدون إنترنت.');
    }
    const targetFamily = families.find((f) => f.id === familyId);
    if (targetFamily) {
      const safety = checkFamilyDeleteSafety(targetFamily, { students });
      if (!safety.canHardDelete) {
        throw new Error(safety.blockingReasons[0] || 'لا يمكن حذف بطاقة الأسرة لوجود مخدومين مرتبطين بها.');
      }
    }
    await deleteFamilyFromFirestore(familyId);
    setFamilies((prev) => prev.filter((f) => f.id !== familyId));
    return { success: true, message: 'تم حذف سجل الأسرة من قاعدة البيانات بنجاح (مع الإبقاء على الملفات المركزية للأفراد).' };
  };

  const addFamilyMember = async (
    familyId: string,
    memberData: Omit<FamilyMember, 'id'>
  ): Promise<void> => {
    if (!currentUser || !currentUser.isActive) {
      throw new Error('يجب تسجيل الدخول بحساب خادم معتمد لإضافة أفراد الأسرة.');
    }
    const family = families.find((f) => f.id === familyId);
    if (!family) {
      throw new Error('سجل الأسرة المستهدفة غير موجود.');
    }
    const newMember: FamilyMember = {
      ...memberData,
      id: `mem_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      name: memberData.name.trim(),
      phone: memberData.phone?.trim() || undefined,
      occupation: memberData.occupation?.trim() || undefined,
      confessionFather: memberData.confessionFather?.trim() || undefined,
      notes: memberData.notes?.trim() || undefined,
    };
    const now = new Date().toISOString().split('T')[0];
    const draftFamily: Family = {
      ...family,
      updatedAt: now,
      updatedBy: currentUser.id,
      members: [...(family.members || []), newMember],
    };
    const serviceGroups = resolveFamilyScopeGroups(draftFamily, family.serviceGroups);
    const updatedFamily: Family = serviceGroups ? { ...draftFamily, serviceGroups } : draftFamily;

    await executeOutboxAwareWrite({
      collection: 'families',
      docId: updatedFamily.id,
      operationType: 'family_member_add',
      operationMode: 'update',
      label: `إضافة فرد (${newMember.name}) لأسرة ${updatedFamily.familyName}`,
      payload: updatedFamily,
      baseRecord: family,
      baseTimestamp: family.updatedAt || family.createdAt,
      firestoreWrite: () => saveFamilyToFirestore(updatedFamily),
    });
    setFamilies((prev) => sortFamiliesInExcelOrder(prev.map((f) => (f.id === familyId ? updatedFamily : f))));
  };

  const updateFamilyMember = async (
    familyId: string,
    memberId: string,
    memberData: Partial<FamilyMember>
  ): Promise<void> => {
    if (!currentUser || !currentUser.isActive) {
      throw new Error('يجب تسجيل الدخول بحساب خادم معتمد لتعديل بيانات فرد الأسرة.');
    }
    const family = families.find((f) => f.id === familyId);
    if (!family) {
      throw new Error('سجل الأسرة المستهدفة غير موجود.');
    }
    const now = new Date().toISOString().split('T')[0];
    const draftFamily: Family = {
      ...family,
      updatedAt: now,
      updatedBy: currentUser.id,
      members: (family.members || []).map((m) =>
        m.id === memberId
          ? {
              ...m,
              ...memberData,
              name: (memberData.name || m.name).trim(),
              phone: memberData.phone !== undefined ? memberData.phone.trim() || undefined : m.phone,
              occupation:
                memberData.occupation !== undefined
                  ? memberData.occupation.trim() || undefined
                  : m.occupation,
              confessionFather:
                memberData.confessionFather !== undefined
                  ? memberData.confessionFather.trim() || undefined
                  : m.confessionFather,
              notes: memberData.notes !== undefined ? memberData.notes.trim() || undefined : m.notes,
            }
          : m
      ),
    };
    const serviceGroups = resolveFamilyScopeGroups(draftFamily, family.serviceGroups);
    const updatedFamily: Family = serviceGroups ? { ...draftFamily, serviceGroups } : draftFamily;

    await executeOutboxAwareWrite({
      collection: 'families',
      docId: updatedFamily.id,
      operationType: 'family_member_update',
      operationMode: 'update',
      label: `تعديل فرد بأسرة ${updatedFamily.familyName}`,
      payload: updatedFamily,
      baseRecord: family,
      baseTimestamp: family.updatedAt || family.createdAt,
      firestoreWrite: () => saveFamilyToFirestore(updatedFamily),
    });
    setFamilies((prev) => sortFamiliesInExcelOrder(prev.map((f) => (f.id === familyId ? updatedFamily : f))));
  };

  const removeFamilyMember = async (familyId: string, memberId: string): Promise<void> => {
    if (!currentUser || !currentUser.isActive) {
      throw new Error('يجب تسجيل الدخول بحساب خادم معتمد لحذف فرد من الأسرة.');
    }
    const family = families.find((f) => f.id === familyId);
    if (!family) {
      throw new Error('سجل الأسرة المستهدفة غير موجود.');
    }
    const now = new Date().toISOString().split('T')[0];
    const draftFamily: Family = {
      ...family,
      updatedAt: now,
      updatedBy: currentUser.id,
      members: (family.members || []).filter((m) => m.id !== memberId),
    };
    const serviceGroups = resolveFamilyScopeGroups(draftFamily, family.serviceGroups);
    const updatedFamily: Family = serviceGroups ? { ...draftFamily, serviceGroups } : draftFamily;

    await executeOutboxAwareWrite({
      collection: 'families',
      docId: updatedFamily.id,
      operationType: 'family_member_remove',
      operationMode: 'update',
      label: `إزالة فرد من أسرة ${updatedFamily.familyName}`,
      payload: updatedFamily,
      baseRecord: family,
      baseTimestamp: family.updatedAt || family.createdAt,
      firestoreWrite: () => saveFamilyToFirestore(updatedFamily),
    });
    setFamilies((prev) => sortFamiliesInExcelOrder(prev.map((f) => (f.id === familyId ? updatedFamily : f))));
  };

  const refreshImportedFamiliesAndPeople = (newFamilies: Family[], newPeople: Person[]) => {
    if (newFamilies.length > 0) {
      setFamilies((prev) => {
        const existingIds = new Set(prev.map((f) => f.id));
        const filteredNew = newFamilies.filter((f) => !existingIds.has(f.id));
        return sortFamiliesInExcelOrder([...filteredNew, ...prev]);
      });
    }
    if (newPeople.length > 0) {
      setPeople((prev) => {
        const existingIds = new Set(prev.map((p) => p.id));
        const filteredNew = newPeople.filter((p) => !existingIds.has(p.id));
        return sortPeopleLocally([...filteredNew, ...prev]);
      });
    }
  };

  const refreshUpdatedPeopleAndFamilies = (updatedPeople: Person[], updatedFamilies: Family[]) => {
    if (updatedPeople.length > 0) {
      const map = new Map(updatedPeople.map((p) => [p.id, p]));
      setPeople((prev) => sortPeopleLocally(prev.map((p) => (map.has(p.id) ? map.get(p.id)! : p))));
    }
    if (updatedFamilies.length > 0) {
      const famMap = new Map(updatedFamilies.map((f) => [f.id, f]));
      setFamilies((prev) => sortFamiliesInExcelOrder(prev.map((f) => (famMap.has(f.id) ? famMap.get(f.id)! : f))));
    }
  };

  const clearAllFamiliesAndPeople = async (): Promise<{ deletedFamilies: number; deletedPeople: number }> => {
    const guard = guardSensitiveOfflineOperation('clear_all_families_people', currentUser, isNetworkOnlineNow());
    if (!guard.allowed) {
      throw new Error(guard.reason || 'غير مصرح بمسح بيانات الأسر والأفراد.');
    }
    const res = await clearAllFamiliesAndPeopleFromFirestore();
    setFamilies([]);
    setPeople([]);
    return res;
  };

  // Central People Management
  const savePerson = async (
    personData: Partial<Person> & { id?: string; fullName: string }
  ): Promise<{ success: boolean; person: Person; message: string }> => {
    if (!currentUser || !currentUser.isActive) {
      throw new Error('يجب تسجيل الدخول بحساب خادم معتمد لحفظ بيانات الأفراد.');
    }

    const fullName = (personData.fullName || '').trim();
    if (!fullName) {
      throw new Error('يرجى إدخال اسم الشخص بالكامل.');
    }

    const existing = personData.id ? people.find((p) => p.id === personData.id) : undefined;
    const rawNatId = personData.nationalId !== undefined ? personData.nationalId : existing?.nationalId;
    const nidRes = normalizeAndValidateNationalId(rawNatId);
    if (!nidRes.isEmpty && !nidRes.isValid) {
      throw new Error(NATIONAL_ID_ERROR_MSG);
    }

    const rawPhone = personData.phone !== undefined ? (personData.phone || '').trim() : (existing?.phone || '');
    const isUnchangedLegacyPhone = Boolean(existing) && rawPhone === (existing?.phone || '').trim();
    const phoneValidation = validateEgyptianPhone(rawPhone, { required: false });
    if (!isUnchangedLegacyPhone && !phoneValidation.isValid) {
      throw new Error(PARENT_PHONE_ERROR_MSG);
    }
    const normalizedPhone = isUnchangedLegacyPhone ? rawPhone : phoneValidation.normalized;

    const rawSecPhone =
      personData.secondaryPhone !== undefined ? (personData.secondaryPhone || '').trim() : (existing?.secondaryPhone || '');
    const isUnchangedLegacySecPhone = Boolean(existing) && rawSecPhone === (existing?.secondaryPhone || '').trim();
    const secPhoneValidation = validateEgyptianPhone(rawSecPhone, { required: false });
    if (!isUnchangedLegacySecPhone && !secPhoneValidation.isValid) {
      throw new Error(PARENT_PHONE_ERROR_MSG);
    }
    const normalizedSecPhone = isUnchangedLegacySecPhone ? rawSecPhone : secPhoneValidation.normalized;

    const duplicate = checkDuplicatePerson(people, {
      fullName,
      nationalId: nidRes.isEmpty ? undefined : nidRes.normalized,
      phone: normalizedPhone || undefined,
      excludeId: personData.id,
    });
    if (duplicate.isDuplicate && duplicate.reason) {
      throw new Error(duplicate.reason);
    }

    const now = new Date().toISOString().split('T')[0];
    let draftPerson: Person;

    const resolvedNationalId = nidRes.isEmpty
      ? (existing?.nationalId ? '' : undefined)
      : nidRes.normalized;

    if (personData.id) {
      draftPerson = {
        ...(existing || {}),
        ...personData,
        id: personData.id,
        fullName,
        nationalId: resolvedNationalId,
        phone: normalizedPhone || (existing?.phone ? '' : undefined),
        secondaryPhone: normalizedSecPhone || (existing?.secondaryPhone ? '' : undefined),
        dateOfBirth: personData.dateOfBirth?.trim() || undefined,
        gender: personData.gender || existing?.gender || 'male',
        address: (personData.address || '').trim() || undefined,
        area: (personData.area || '').trim() || undefined,
        confessionFather: (personData.confessionFather || '').trim() || undefined,
        notes: (personData.notes || '').trim() || undefined,
        healthNotes: (personData.healthNotes || '').trim() || undefined,
        occupation: (personData.occupation || '').trim() || undefined,
        createdAt: existing?.createdAt || now,
        updatedAt: now,
        updatedBy: currentUser.id,
      };
    } else {
      draftPerson = {
        id: `per_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        fullName,
        nationalId: resolvedNationalId,
        phone: normalizedPhone || undefined,
        secondaryPhone: normalizedSecPhone || undefined,
        dateOfBirth: personData.dateOfBirth?.trim() || undefined,
        gender: personData.gender || 'male',
        address: (personData.address || '').trim() || undefined,
        area: (personData.area || '').trim() || undefined,
        confessionFather: (personData.confessionFather || '').trim() || undefined,
        notes: (personData.notes || '').trim() || undefined,
        healthNotes: (personData.healthNotes || '').trim() || undefined,
        occupation: (personData.occupation || '').trim() || undefined,
        createdAt: now,
        updatedAt: now,
        createdBy: currentUser.id,
      };
    }

    const derivedGroups = getPersonServiceGroups(draftPerson, students, families);
    const fallbackGroups =
      derivedGroups.length > 0
        ? derivedGroups
        : existing?.serviceGroups && existing.serviceGroups.length > 0
          ? existing.serviceGroups
          : currentUser.role !== 'admin'
            ? getServantServiceGroups(currentUser, classes)
            : undefined;
    const personToSave: Person =
      fallbackGroups && fallbackGroups.length > 0 ? { ...draftPerson, serviceGroups: fallbackGroups } : draftPerson;

    const writeRes = await executeOutboxAwareWrite({
      collection: 'people',
      docId: personToSave.id,
      operationType: 'person_save',
      operationMode: personData.id && existing ? 'update' : 'create',
      label: `حفظ الملف الشخصي: ${personToSave.fullName}`,
      payload: personToSave,
      baseRecord: existing,
      baseTimestamp: existing?.updatedAt || existing?.createdAt,
      firestoreWrite: () => savePersonToFirestore(personToSave),
    });

    setPeople((prev) =>
      sortPeopleLocally([
        personToSave,
        ...prev.filter((p) => p.id !== personToSave.id),
      ])
    );

    // Propagate to linked student
    const linkedStudent = students.find((s) => s.personId === personToSave.id);
    if (linkedStudent) {
      const nextLinkedNationalId =
        personData.nationalId !== undefined
          ? (nidRes.isEmpty ? (linkedStudent.nationalId ? '' : undefined) : nidRes.normalized)
          : linkedStudent.nationalId;
      const nextLinkedStudentBase: Student = {
        ...linkedStudent,
        fullName: personToSave.fullName,
        gender: personToSave.gender || linkedStudent.gender,
        birthDate: personToSave.dateOfBirth || linkedStudent.birthDate,
        nationalId: nextLinkedNationalId,
        phone: personData.phone !== undefined ? (normalizedPhone || '') : linkedStudent.phone,
        address: personToSave.address || linkedStudent.address,
        confessionFather: personToSave.confessionFather || linkedStudent.confessionFather,
        notes: personToSave.notes || linkedStudent.notes,
        healthNotes: personToSave.healthNotes || linkedStudent.healthNotes,
      };
      const updatedStudent: Student = {
        ...nextLinkedStudentBase,
        dataIssues: evaluateStudentDataIssues(nextLinkedStudentBase, stages),
      };
      await executeOutboxAwareWrite({
        collection: 'students',
        docId: updatedStudent.id,
        operationType: 'student_save',
        operationMode: 'update',
        label: `مزامنة بيانات المخدوم: ${updatedStudent.fullName}`,
        payload: updatedStudent,
        baseRecord: linkedStudent,
        baseTimestamp: linkedStudent.registrationDate,
        firestoreWrite: () => saveStudentToFirestore(updatedStudent),
      });
      setStudents((prev) => prev.map((s) => (s.id === updatedStudent.id ? updatedStudent : s)));
    }

    // Propagate to linked user ONLY for Admin online (since /users is restricted to admin)
    if (currentUser.role === 'admin' && isNetworkOnlineNow()) {
      const linkedUser = users.find((u) => u.personId === personToSave.id);
      if (linkedUser && (linkedUser.name !== personToSave.fullName || linkedUser.phone !== personToSave.phone)) {
        const updatedUser: User = {
          ...linkedUser,
          name: personToSave.fullName,
          phone: personToSave.phone || linkedUser.phone,
        };
        await saveUserToFirestore(updatedUser);
        setUsers((prev) => prev.map((u) => (u.id === updatedUser.id ? updatedUser : u)));
      }
    }

    // Propagate to families where this person is a registered member
    for (const fam of families) {
      let famChanged = false;
      const updatedMembers = (fam.members || []).map((m) => {
        if (m.personId === personToSave.id) {
          famChanged = true;
          return {
            ...m,
            name: personToSave.fullName,
            gender: personToSave.gender || m.gender,
            birthDate: personToSave.dateOfBirth || m.birthDate,
            phone: personToSave.phone || m.phone,
            confessionFather: personToSave.confessionFather || m.confessionFather,
            occupation: personToSave.occupation || m.occupation,
          };
        }
        return m;
      });
      if (famChanged) {
        const updatedFam: Family = { ...fam, members: updatedMembers, updatedAt: now, updatedBy: currentUser.id };
        await executeOutboxAwareWrite({
          collection: 'families',
          docId: updatedFam.id,
          operationType: 'family_member_update',
          operationMode: 'update',
          label: `تحديث عضو بأسرة ${updatedFam.familyName}`,
          payload: updatedFam,
          baseRecord: fam,
          baseTimestamp: fam.updatedAt || fam.createdAt,
          firestoreWrite: () => saveFamilyToFirestore(updatedFam),
        });
        setFamilies((prev) => sortFamiliesInExcelOrder(prev.map((f) => (f.id === fam.id ? updatedFam : f))));
      }
    }

    return {
      success: true,
      person: personToSave,
      message: writeRes.queuedOffline
        ? 'تم حفظ تعديل الملف الشخصي محليًا في قائمة المزامنة وسيرفع عند عودة الإنترنت.'
        : 'تم حفظ وتحديث الملف الشخصي المركزي بنجاح.',
    };
  };

  const deletePerson = async (
    personId: string
  ): Promise<{ success: boolean; message: string }> => {
    const guard = guardSensitiveOfflineOperation('delete_record', currentUser, isNetworkOnlineNow());
    if (!guard.allowed) {
      throw new Error(guard.reason || 'غير مصرح بحذف السجلات المركزية للأفراد بدون إنترنت.');
    }
    const targetPerson = people.find((p) => p.id === personId);
    if (targetPerson) {
      const safety = checkPersonDeleteSafety(targetPerson, {
        students,
        users,
        families,
        ministries,
        events,
        financialRecords,
        assets,
        tasks,
      });
      if (!safety.canHardDelete) {
        throw new Error(safety.blockingReasons[0] || 'لا يمكن حذف ملف هذا الشخص لوجود ارتباطات نشطة له في النظام.');
      }
    }

    await deletePersonFromFirestore(personId);
    setPeople((prev) => prev.filter((p) => p.id !== personId));
    return { success: true, message: 'تم حذف الملف المركزي للشخص من قاعدة البيانات بنجاح.' };
  };

  const syncLegacyEntitiesWithPeople = async (): Promise<{
    createdCount: number;
    linkedCount: number;
    failedCount: number;
    warnings: string[];
  }> => {
    const guard = guardSensitiveOfflineOperation('sync_legacy_entities', currentUser, isNetworkOnlineNow());
    if (!guard.allowed) {
      throw new Error(guard.reason || 'عملية التوفيق والمزامنة الشاملة تتطلب صلاحية المشرف العام والاتصال بالإنترنت.');
    }

    let createdCount = 0;
    let linkedCount = 0;
    let failedCount = 0;
    const warnings: string[] = [];
    const now = new Date().toISOString().split('T')[0];
    const peopleMap = new Map<string, Person>();
    people.forEach((p) => peopleMap.set(p.id, p));

    const findOrCreate = async (candidate: {
      fullName: string;
      nationalId?: string;
      phone?: string;
      gender?: 'male' | 'female';
      dateOfBirth?: string;
      address?: string;
      confessionFather?: string;
      notes?: string;
      healthNotes?: string;
      occupation?: string;
    }): Promise<Person | null> => {
      const candNid = candidate.nationalId ? normalizeDigitsToEnglish(candidate.nationalId).trim() : '';
      if (candNid) {
        const found = Array.from(peopleMap.values()).find(
          (p) => p.nationalId && normalizeDigitsToEnglish(p.nationalId).trim() === candNid
        );
        if (found) return found;
      }
      const normCandName = normalizeArabicText(candidate.fullName);
      const candMobileCheck = normalizeImportedEgyptianMobile(candidate.phone);
      const normCandPhone = candMobileCheck.isValidMobile
        ? candMobileCheck.normalized
        : normalizePhone(candidate.phone);
      if (normCandName) {
        const found = Array.from(peopleMap.values()).find((p) => {
          const pName = normalizeArabicText(p.fullName);
          if (normCandPhone && normCandPhone.length >= 7) {
            const pMobCheck = normalizeImportedEgyptianMobile(p.phone);
            const pPhone = pMobCheck.isValidMobile ? pMobCheck.normalized : normalizePhone(p.phone);
            return pName === normCandName && pPhone === normCandPhone;
          }
          return pName === normCandName;
        });
        if (found) return found;
      }

      const draftPerson: Person = {
        id: `per_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        fullName: candidate.fullName.trim(),
        nationalId: candidate.nationalId?.trim() || undefined,
        phone: candidate.phone?.trim() || undefined,
        gender: candidate.gender || 'male',
        dateOfBirth: candidate.dateOfBirth?.trim() || undefined,
        address: candidate.address?.trim() || undefined,
        confessionFather: candidate.confessionFather?.trim() || undefined,
        notes: candidate.notes?.trim() || undefined,
        healthNotes: candidate.healthNotes?.trim() || undefined,
        occupation: candidate.occupation?.trim() || undefined,
        createdAt: now,
        createdBy: currentUser!.id,
      };

      const { person: newPerson } = sanitizePersonForFirestoreSave(draftPerson, 'مزامنة قديمة');

      try {
        await savePersonToFirestore(newPerson);
        peopleMap.set(newPerson.id, newPerson);
        createdCount++;
        return newPerson;
      } catch (err: any) {
        failedCount++;
        warnings.push(`تعذر إنشاء ملف الشخص «${candidate.fullName}»: ${err?.message || String(err)}`);
        return null;
      }
    };

    for (const st of students) {
      if (!st.personId) {
        const p = await findOrCreate({
          fullName: st.fullName,
          nationalId: st.nationalId,
          phone: st.phone || st.parentPhone,
          gender: st.gender,
          dateOfBirth: st.birthDate,
          address: st.address,
          confessionFather: st.confessionFather,
          notes: st.notes,
          healthNotes: st.healthNotes,
        });
        if (!p) continue;
        try {
          const updatedStudent: Student = { ...st, personId: p.id };
          await saveStudentToFirestore(updatedStudent);
          setStudents((prev) => prev.map((s) => (s.id === st.id ? updatedStudent : s)));
          linkedCount++;
        } catch (err: any) {
          failedCount++;
          warnings.push(`تعذر ربط المخدوم «${st.fullName}»: ${err?.message || String(err)}`);
        }
      }
    }

    for (const u of users) {
      if (!u.personId) {
        const p = await findOrCreate({
          fullName: u.name,
          phone: u.phone,
        });
        if (!p) continue;
        try {
          const updatedUser: User = { ...u, personId: p.id };
          await saveUserToFirestore(updatedUser);
          setUsers((prev) => prev.map((item) => (item.id === u.id ? updatedUser : item)));
          linkedCount++;
        } catch (err: any) {
          failedCount++;
          warnings.push(`تعذر ربط المستخدم «${u.name}»: ${err?.message || String(err)}`);
        }
      }
    }

    for (const fam of families) {
      let famChanged = false;
      const updatedMembers: FamilyMember[] = [];
      for (const m of fam.members || []) {
        if (!m.personId) {
          const p = await findOrCreate({
            fullName: m.name,
            nationalId: m.nationalId,
            phone: m.phone,
            gender: m.gender,
            dateOfBirth: m.birthDate,
            confessionFather: m.confessionFather,
            occupation: m.occupation,
            notes: m.notes,
          });
          if (p) {
            famChanged = true;
            linkedCount++;
            updatedMembers.push({ ...m, personId: p.id });
          } else {
            updatedMembers.push(m);
          }
        } else {
          updatedMembers.push(m);
        }
      }
      if (famChanged) {
        try {
          const updatedFam: Family = { ...fam, members: updatedMembers, updatedAt: now };
          await saveFamilyToFirestore(updatedFam);
          setFamilies((prev) => prev.map((f) => (f.id === fam.id ? updatedFam : f)));
        } catch (err: any) {
          failedCount++;
          warnings.push(`تعذر تحديث ربط أفراد الأسرة «${fam.familyName}»: ${err?.message || String(err)}`);
        }
      }
    }

    setPeople(Array.from(peopleMap.values()));
    return { createdCount, linkedCount, failedCount, warnings };
  };

  // Ministry actions
  const saveMinistry = async (ministryData: Partial<Ministry> & { id?: string; name: string }) => {
    if (!currentUser) throw new Error('يرجى تسجيل الدخول أولاً.');
    const now = new Date().toISOString();
    let saved: Ministry;
    let existing: Ministry | undefined;
    if (ministryData.id) {
      existing = ministries.find((m) => m.id === ministryData.id);
      saved = { ...existing, ...ministryData, updatedAt: now } as Ministry;
    } else {
      saved = {
        id: `min_${Date.now()}`,
        name: ministryData.name.trim(),
        description: (ministryData.description || '').trim(),
        category: ministryData.category || 'other',
        responsibleServantIds: ministryData.responsibleServantIds || [],
        meetingDay: ministryData.meetingDay || 'الجمعة',
        meetingTime: ministryData.meetingTime || '',
        location: ministryData.location || '',
        isActive: ministryData.isActive !== undefined ? ministryData.isActive : true,
        memberPersonIds: ministryData.memberPersonIds || [],
        createdAt: now,
      };
    }
    const writeRes = await executeOutboxAwareWrite({
      collection: 'ministries',
      docId: saved.id,
      operationType: 'ministry_save',
      operationMode: ministryData.id && existing ? 'update' : 'create',
      label: `حفظ بيانات خدمة: ${saved.name}`,
      payload: saved,
      baseRecord: existing,
      baseTimestamp: existing?.updatedAt || existing?.createdAt,
      firestoreWrite: () => saveMinistryToFirestore(saved),
    });
    setMinistries((prev) => {
      const has = prev.some((m) => m.id === saved.id);
      return has ? prev.map((m) => (m.id === saved.id ? saved : m)) : [...prev, saved];
    });
    return {
      success: true,
      message: writeRes.queuedOffline ? 'تم حفظ تعديل الخدمة محليًا في قائمة المزامنة.' : 'تم حفظ بيانات الخدمة بنجاح',
    };
  };

  const deleteMinistry = async (ministryId: string) => {
    const guard = guardSensitiveOfflineOperation('delete_record', currentUser, isNetworkOnlineNow());
    if (!guard.allowed) {
      throw new Error(guard.reason || 'غير مصرح بحذف الخدمات بدون إنترنت.');
    }
    const targetMinistry = ministries.find((m) => m.id === ministryId);
    if (targetMinistry) {
      const safety = checkMinistryDeleteSafety(targetMinistry, { events, documents });
      if (!safety.canHardDelete) {
        throw new Error(safety.blockingReasons[0] || 'لا يمكن حذف هذه الخدمة لوجود فعاليات أو مستندات مرتبطة بها.');
      }
    }
    await deleteMinistryFromFirestore(ministryId);
    setMinistries((prev) => prev.filter((m) => m.id !== ministryId));
    return { success: true, message: 'تم حذف الخدمة بنجاح (مع الإبقاء على الملفات المركزية للأعضاء).' };
  };

  // Event actions
  const saveEvent = async (eventData: Partial<ChurchEvent> & { id?: string; title: string }) => {
    if (!currentUser) throw new Error('يرجى تسجيل الدخول أولاً.');
    const now = new Date().toISOString();
    let saved: ChurchEvent;
    let existing: ChurchEvent | undefined;
    if (eventData.id) {
      existing = events.find((e) => e.id === eventData.id);
      saved = { ...existing, ...eventData, updatedAt: now } as ChurchEvent;
    } else {
      saved = {
        id: `ev_${Date.now()}`,
        title: eventData.title.trim(),
        eventType: eventData.eventType || 'meeting',
        date: eventData.date || new Date().toISOString().split('T')[0],
        startTime: eventData.startTime || '18:00',
        endTime: eventData.endTime,
        location: eventData.location || 'الكنيسة',
        description: eventData.description,
        ministryId: eventData.ministryId,
        organizerServantId: eventData.organizerServantId || currentUser.id,
        maxParticipants: eventData.maxParticipants,
        participantPersonIds: eventData.participantPersonIds || [],
        status: eventData.status || 'upcoming',
        createdAt: now,
      };
    }
    const writeRes = await executeOutboxAwareWrite({
      collection: 'church_events',
      docId: saved.id,
      operationType: 'event_save',
      operationMode: eventData.id && existing ? 'update' : 'create',
      label: `حفظ مناسبة: ${saved.title}`,
      payload: saved,
      baseRecord: existing,
      baseTimestamp: existing?.updatedAt || existing?.createdAt,
      firestoreWrite: () => saveEventToFirestore(saved),
    });
    setEvents((prev) => {
      const has = prev.some((e) => e.id === saved.id);
      return has ? prev.map((e) => (e.id === saved.id ? saved : e)) : [...prev, saved];
    });
    return {
      success: true,
      message: writeRes.queuedOffline ? 'تم حفظ المناسبة محليًا في قائمة المزامنة.' : 'تم حفظ المناسبة بنجاح',
    };
  };

  const deleteEvent = async (eventId: string) => {
    const guard = guardSensitiveOfflineOperation('delete_record', currentUser, isNetworkOnlineNow());
    if (!guard.allowed) {
      throw new Error(guard.reason || 'غير مصرح بحذف المناسبات بدون إنترنت.');
    }
    await deleteEventFromFirestore(eventId);
    setEvents((prev) => prev.filter((e) => e.id !== eventId));
    return { success: true, message: 'تم حذف المناسبة بنجاح' };
  };

  // Financial actions (Online-only & Admin/Finance only)
  const saveFinancialRecord = async (
    recordData: Partial<FinancialRecord> & { id?: string; amount: number; description: string }
  ) => {
    if (!currentUser || !currentUser.isActive) throw new Error('يرجى تسجيل الدخول بحساب معتمد أولاً.');
    if (currentUser.role !== 'admin' && currentUser.role !== 'finance') {
      throw new Error('غير مصرح لغير الإدارة المالية بإضافة أو تعديل القيود المالية.');
    }
    if (!isNetworkOnlineNow()) {
      throw new Error('لا يُسمح بإضافة أو تعديل القيود المالية بدون اتصال بالإنترنت.');
    }
    const now = new Date().toISOString();
    let saved: FinancialRecord;
    if (recordData.id) {
      const existing = financialRecords.find((r) => r.id === recordData.id);
      saved = { ...existing, ...recordData, updatedAt: now } as FinancialRecord;
    } else {
      saved = {
        id: `fin_${Date.now()}`,
        type: recordData.type || 'income',
        amount: Number(recordData.amount) || 0,
        category: recordData.category || 'tithes',
        description: recordData.description.trim(),
        date: recordData.date || new Date().toISOString().split('T')[0],
        paymentMethod: recordData.paymentMethod || 'cash',
        receiptNumber: recordData.receiptNumber || `REC-${Date.now().toString().slice(-6)}`,
        donorPersonId: recordData.donorPersonId,
        recordedByUserId: currentUser.id,
        recordedByName: currentUser.name,
        verified: recordData.verified !== undefined ? recordData.verified : true,
        notes: recordData.notes,
        createdAt: now,
      };
    }
    await saveFinancialRecordToFirestore(saved);
    setFinancialRecords((prev) => {
      const has = prev.some((r) => r.id === saved.id);
      return has ? prev.map((r) => (r.id === saved.id ? saved : r)) : [...prev, saved];
    });
    return { success: true, message: 'تم حفظ القيد المالي بنجاح' };
  };

  const deleteFinancialRecord = async (recordId: string) => {
    const guard = guardSensitiveOfflineOperation('delete_record', currentUser, isNetworkOnlineNow());
    if (!guard.allowed) {
      throw new Error(guard.reason || 'غير مصرح بحذف القيود المالية بدون إنترنت.');
    }
    await deleteFinancialRecordFromFirestore(recordId);
    setFinancialRecords((prev) => prev.filter((r) => r.id !== recordId));
    return { success: true, message: 'تم حذف القيد المالي بنجاح' };
  };

  // Asset actions
  const saveAsset = async (assetData: Partial<ChurchAsset> & { id?: string; name: string }) => {
    if (!currentUser) throw new Error('يرجى تسجيل الدخول أولاً.');
    const now = new Date().toISOString();
    let saved: ChurchAsset;
    let existing: ChurchAsset | undefined;
    if (assetData.id) {
      existing = assets.find((a) => a.id === assetData.id);
      saved = { ...existing, ...assetData, updatedAt: now } as ChurchAsset;
    } else {
      saved = {
        id: `ast_${Date.now()}`,
        name: assetData.name.trim(),
        inventoryNumber: assetData.inventoryNumber || `AST-${assets.length + 1}`,
        category: assetData.category || 'other',
        quantity: assetData.quantity !== undefined ? Number(assetData.quantity) : 1,
        location: assetData.location || 'الكنيسة',
        condition: assetData.condition || 'good',
        responsiblePersonName: assetData.responsiblePersonName,
        responsiblePersonId: assetData.responsiblePersonId,
        purchaseDate: assetData.purchaseDate,
        purchaseCost: assetData.purchaseCost ? Number(assetData.purchaseCost) : undefined,
        lastMaintenanceDate: assetData.lastMaintenanceDate,
        notes: assetData.notes,
        createdAt: now,
      };
    }
    const writeRes = await executeOutboxAwareWrite({
      collection: 'church_assets',
      docId: saved.id,
      operationType: 'asset_save',
      operationMode: assetData.id && existing ? 'update' : 'create',
      label: `حفظ بيانات عهدة: ${saved.name}`,
      payload: saved,
      baseRecord: existing,
      baseTimestamp: existing?.updatedAt || existing?.createdAt,
      firestoreWrite: () => saveAssetToFirestore(saved),
    });
    setAssets((prev) => {
      const has = prev.some((a) => a.id === saved.id);
      return has ? prev.map((a) => (a.id === saved.id ? saved : a)) : [...prev, saved];
    });
    return {
      success: true,
      message: writeRes.queuedOffline ? 'تم حفظ بيانات العهدة محليًا في قائمة المزامنة.' : 'تم حفظ بيانات العهدة بنجاح',
    };
  };

  const deleteAsset = async (assetId: string) => {
    const guard = guardSensitiveOfflineOperation('delete_record', currentUser, isNetworkOnlineNow());
    if (!guard.allowed) {
      throw new Error(guard.reason || 'غير مصرح بحذف العهدة والأصول بدون إنترنت.');
    }
    await deleteAssetFromFirestore(assetId);
    setAssets((prev) => prev.filter((a) => a.id !== assetId));
    return { success: true, message: 'تم حذف بند العهدة بنجاح' };
  };

  // Document actions
  const saveDocument = async (docData: Partial<ChurchDocument> & { id?: string; title: string }) => {
    if (!currentUser) throw new Error('يرجى تسجيل الدخول أولاً.');
    const now = new Date().toISOString();
    let saved: ChurchDocument;
    let existing: ChurchDocument | undefined;
    if (docData.id) {
      existing = documents.find((d) => d.id === docData.id);
      saved = { ...existing, ...docData } as ChurchDocument;
    } else {
      saved = {
        id: `doc_${Date.now()}`,
        title: docData.title.trim(),
        category: docData.category || 'administrative',
        issueDate: docData.issueDate || new Date().toISOString().split('T')[0],
        referenceNumber: docData.referenceNumber || `DOC-${Date.now().toString().slice(-4)}`,
        summary: docData.summary || '',
        relatedMinistryId: docData.relatedMinistryId,
        recordedBy: currentUser.name,
        createdAt: now,
      };
    }
    const writeRes = await executeOutboxAwareWrite({
      collection: 'church_documents',
      docId: saved.id,
      operationType: 'document_save',
      operationMode: docData.id && existing ? 'update' : 'create',
      label: `حفظ سجل إداري: ${saved.title}`,
      payload: saved,
      baseRecord: existing,
      baseTimestamp: existing?.createdAt,
      firestoreWrite: () => saveDocumentToFirestore(saved),
    });
    setDocuments((prev) => {
      const has = prev.some((d) => d.id === saved.id);
      return has ? prev.map((d) => (d.id === saved.id ? saved : d)) : [...prev, saved];
    });
    return {
      success: true,
      message: writeRes.queuedOffline ? 'تم حفظ السجل الإداري محليًا في قائمة المزامنة.' : 'تم حفظ السجل الإداري بنجاح',
    };
  };

  const deleteDocument = async (documentId: string) => {
    const guard = guardSensitiveOfflineOperation('delete_record', currentUser, isNetworkOnlineNow());
    if (!guard.allowed) {
      throw new Error(guard.reason || 'غير مصرح بحذف السجلات والوثائق بدون إنترنت.');
    }
    await deleteDocumentFromFirestore(documentId);
    setDocuments((prev) => prev.filter((d) => d.id !== documentId));
    return { success: true, message: 'تم حذف السجل الإداري بنجاح' };
  };

  // Task actions
  const saveTask = async (taskData: Partial<ChurchTask> & { id?: string; title: string }) => {
    if (!currentUser) throw new Error('يرجى تسجيل الدخول أولاً.');
    const now = new Date().toISOString();
    let saved: ChurchTask;
    let existing: ChurchTask | undefined;
    if (taskData.id) {
      existing = tasks.find((t) => t.id === taskData.id);
      saved = {
        ...existing,
        ...taskData,
        completedAt: taskData.status === 'completed' && !existing?.completedAt ? now : existing?.completedAt,
      } as ChurchTask;
    } else {
      saved = {
        id: `tsk_${Date.now()}`,
        title: taskData.title.trim(),
        description: taskData.description,
        assignedToPersonId: taskData.assignedToPersonId,
        assignedToServantId: taskData.assignedToServantId,
        assignedToName: taskData.assignedToName || 'خادم الكنيسة',
        dueDate: taskData.dueDate || new Date().toISOString().split('T')[0],
        priority: taskData.priority || 'medium',
        status: taskData.status || 'pending',
        category: taskData.category || 'administrative',
        createdAt: now,
        createdBy: currentUser.name,
      };
    }
    const writeRes = await executeOutboxAwareWrite({
      collection: 'church_tasks',
      docId: saved.id,
      operationType: 'task_save',
      operationMode: taskData.id && existing ? 'update' : 'create',
      label: `حفظ مهمة: ${saved.title}`,
      payload: saved,
      baseRecord: existing,
      baseTimestamp: existing?.completedAt || existing?.createdAt,
      firestoreWrite: () => saveTaskToFirestore(saved),
    });
    setTasks((prev) => {
      const has = prev.some((t) => t.id === saved.id);
      return has ? prev.map((t) => (t.id === saved.id ? saved : t)) : [...prev, saved];
    });
    return {
      success: true,
      message: writeRes.queuedOffline ? 'تم حفظ المهمة محليًا في قائمة المزامنة.' : 'تم حفظ المهمة بنجاح',
    };
  };

  const deleteTask = async (taskId: string) => {
    const guard = guardSensitiveOfflineOperation('delete_record', currentUser, isNetworkOnlineNow());
    if (!guard.allowed) {
      throw new Error(guard.reason || 'غير مصرح بحذف المهام بدون إنترنت.');
    }
    await deleteTaskFromFirestore(taskId);
    setTasks((prev) => prev.filter((t) => t.id !== taskId));
    return { success: true, message: 'تم حذف المهمة بنجاح' };
  };

  // Backup & Reset
  const resetToDefaultData = () => {
    console.warn(
      'تم تعطيل إعادة البيانات التجريبية لحماية بيانات الكنيسة.'
    );
  };

  const exportDatabaseBackup = () => {
    const backup = {
      version: '3.0',
      exportDate: new Date().toISOString(),
      church: 'كنيسة السيدة العذراء ورئيس الملائكة ميخائيل بكفر أسعد',
      diocese: 'إيبارشية الزقازيق ومنيا القمح',
      users,
      stages,
      classes,
      students,
      attendanceRecords,
      visitationNotes,
      families,
      people,
      ministries,
      events,
      financialRecords,
      assets,
      documents,
      tasks,
    };
    return JSON.stringify(backup, null, 2);
  };

  const importDatabaseBackup = async (jsonContent: string): Promise<BackupRestoreResult> => {
    const makeEarlyFailure = (message: string): BackupRestoreResult => ({
      success: false,
      partialSuccess: false,
      message,
      totalWritten: 0,
      restoredCount: 0,
      skippedCount: 0,
      invalidDataCount: 0,
      failedCount: 0,
      normalizedPhonesCount: 0,
      preservedIssues: [],
      unrestoredDetails: [],
    });

    const guard = guardSensitiveOfflineOperation('backup_restore', currentUser, isNetworkOnlineNow());
    if (!guard.allowed) {
      return makeEarlyFailure(
        guard.reason || 'غير مصرح: استعادة النسخة الاحتياطية تتطلب صلاحية المشرف العام والاتصال بالإنترنت.'
      );
    }

    if (!jsonContent || !jsonContent.trim()) {
      return makeEarlyFailure('ملف النسخة الاحتياطية فارغ. يرجى تزويد ملف JSON صالح.');
    }

    let parsed: any;
    try {
      parsed = JSON.parse(jsonContent);
    } catch {
      return makeEarlyFailure('خطأ في بنية الملف: محتوى الملف ليس بتنسيق JSON صالح.');
    }

    if (typeof parsed !== 'object' || parsed === null) {
      return makeEarlyFailure('ملف غير صالح: يجب أن يحتوي ملف النسخة الاحتياطية على كائن بيانات كنسي متكامل.');
    }

    const hasValidKey =
      Array.isArray(parsed.stages) ||
      Array.isArray(parsed.classes) ||
      Array.isArray(parsed.students) ||
      Array.isArray(parsed.families) ||
      Array.isArray(parsed.people) ||
      Array.isArray(parsed.attendanceRecords) ||
      parsed.version;

    if (!hasValidKey) {
      return makeEarlyFailure('هذا الملف لا يمثل ملف نسخة احتياطية صالح لنظام كنيسة كفر أسعد.');
    }

    return executeNonDestructiveBackupRestore({
      parsed,
      existingIds: {
        stages: new Set(stages.map((s) => s.id)),
        classes: new Set(classes.map((c) => c.id)),
        students: new Set(students.map((s) => s.id)),
        families: new Set(families.map((f) => f.id)),
        people: new Set(people.map((p) => p.id)),
        attendanceRecords: new Set(attendanceRecords.map((a) => a.id)),
        tasks: new Set(tasks.map((t) => t.id)),
        documents: new Set(documents.map((d) => d.id)),
        assets: new Set(assets.map((a) => a.id)),
      },
      existingStages: stages,
      writers: {
        saveStage: async (st) => {
          await saveStageToFirestore(st);
          setStages((prev) => [...prev, st]);
        },
        saveClass: async (cl) => {
          await saveClassToFirestore(cl);
          setClasses((prev) => [...prev, cl]);
        },
        saveStudent: async (std) => {
          await saveStudentToFirestore(std);
          setStudents((prev) => [...prev, std]);
        },
        saveFamily: async (fam) => {
          await saveFamilyToFirestore(fam);
          setFamilies((prev) => sortFamiliesInExcelOrder([...prev, fam]));
        },
        savePerson: async (p) => {
          await savePersonToFirestore(p);
          setPeople((prev) => [...prev, p]);
        },
        saveAttendance: async (att) => {
          await saveAttendanceRecordToFirestore(att);
          setAttendanceRecords((prev) => [...prev, att]);
        },
        saveTask: async (tsk) => {
          await saveTaskToFirestore(tsk);
          setTasks((prev) => [...prev, tsk]);
        },
        saveDocument: async (docItem) => {
          await saveDocumentToFirestore(docItem);
          setDocuments((prev) => [...prev, docItem]);
        },
        saveAsset: async (ast) => {
          await saveAssetToFirestore(ast);
          setAssets((prev) => [...prev, ast]);
        },
      },
    });
  };

  return (
    <ChurchContext.Provider
      value={{
        currentUser,
        users,
        stages,
        classes,
        students,
        attendanceRecords,
        visitationNotes,
        families,
        people,
        ministries,
        events,
        financialRecords,
        assets,
        documents,
        tasks,
        activeTab,
        setActiveTab,
        selectedStageFilter,
        setSelectedStageFilter,
        requestedEditStudentId,
        openStudentForEdit,
        clearRequestedEditStudent,
        authLoading,
        authError,
        setAuthError,
        isFirebaseConnected,
        isOnline,
        firebaseAuthUser,
        isSyncingToCloud,
        deviceMode: ACTIVE_DEVICE_MODE,
        wipeBlockedError,
        offlineLockState,
        legacyStorageAudit,
        retryPendingWipe,
        retryOnlineVerification,
        switchDeviceMode,
        switchAccountSafely,
        exportLegacyStorageSnapshot,
        dismissLegacyStorageAudit,
        outboxItems,
        isSyncingOutbox,
        lastOutboxSyncMessage,
        isOutboxModalOpen,
        setIsOutboxModalOpen,
        pendingLogoutAction,
        cancelPendingLogoutAction,
        confirmDiscardOutboxAndProceed,
        exportUnsyncedOutboxJson,
        syncOutboxNow,
        resolveOutboxConflict,
        signInWithGoogleHandler,
        signInWithEmailHandler,
        signUpWithEmailHandler,
        resendEmailVerificationHandler,
        recheckEmailVerificationHandler,
        logout,
        seedToCloudFirestore,
        servantJoinRequests,
        saveUser,
        toggleUserStatus,
        deleteUser,
        updateServantJoinRequestStatus,
        deleteServantJoinRequest,
        saveStage,
        deleteStage,
        deleteStageWithResolution,
        saveClass,
        deleteClass,
        deleteClassWithResolution,
        saveStudent,
        toggleStudentStatus,
        deleteStudent,
        transferStudentHandler,
        refreshUpdatedStudents,
        saveAttendanceRecord,
        deleteAttendanceRecord,
        addVisitationNote,
        deleteVisitationNote,
        saveFamily,
        deleteFamily,
        addFamilyMember,
        updateFamilyMember,
        removeFamilyMember,
        refreshImportedFamiliesAndPeople,
        refreshUpdatedPeopleAndFamilies,
        clearAllFamiliesAndPeople,
        savePerson,
        deletePerson,
        syncLegacyEntitiesWithPeople,
        saveMinistry,
        deleteMinistry,
        saveEvent,
        deleteEvent,
        saveFinancialRecord,
        deleteFinancialRecord,
        saveAsset,
        deleteAsset,
        saveDocument,
        deleteDocument,
        saveTask,
        deleteTask,
        resetToDefaultData,
        exportDatabaseBackup,
        importDatabaseBackup,
      }}
    >
      {children}
    </ChurchContext.Provider>
  );
};

export const useChurch = () => {
  const context = useContext(ChurchContext);
  if (!context) {
    throw new Error('useChurch must be used within a ChurchProvider');
  }
  return context;
};
