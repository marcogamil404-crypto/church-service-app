import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getDocsFromServer,
  setDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  writeBatch,
  query,
  where,
  serverTimestamp,
} from 'firebase/firestore';
import { db, auth } from './firebase.ts';
import { handleFirestoreError, OperationType } from './firestoreErrors.ts';
import {
  AttendanceRecord,
  ClassRoom,
  Family,
  Person,
  Stage,
  Student,
  User,
  UserRole,
  ServantPermissionScope,
  VisitationFollowUp,
  Ministry,
  ChurchEvent,
  FinancialRecord,
  ChurchAsset,
  ChurchDocument,
  ChurchTask,
  ServantJoinRequest,
  ServantJoinRequestStatus,
} from '../types/church.ts';
import {
  normalizeServiceGroups,
  sortFamiliesInExcelOrder,
  sortPeopleLocally,
} from '../utils/churchLogic.ts';
import {
  type AuthLinkRecord,
  normalizeServantEmail,
} from '../utils/servantEmailLinking.ts';
import {
  validateJoinRequestInput,
  type JoinRequestFormInput,
} from '../utils/servantJoinRequestLogic.ts';
import { isFirestoreBackendUnavailableError } from '../utils/firestoreConnectivityLogic.ts';
import {
  executeStageClassDeletePlanWithBatchRunner,
  type DeletePlanBatchHandle,
  type StageClassDeleteMutations,
} from '../utils/stageClassDeletionLogic.ts';
export { executeStageClassDeletePlanWithBatchRunner, type DeletePlanBatchHandle };

// Collections constants
export const COLLECTIONS = {
  USERS: 'users',
  AUTH_LINKS: 'auth_links',
  STAGES: 'stages',
  CLASSES: 'classes',
  STUDENTS: 'students',
  ATTENDANCE: 'attendance_records',
  VISITATION: 'visitation_notes',
  ADMINS: 'admins',
  FAMILIES: 'families',
  PEOPLE: 'people',
  MINISTRIES: 'ministries',
  EVENTS: 'church_events',
  FINANCES: 'financial_records',
  ASSETS: 'church_assets',
  DOCUMENTS: 'church_documents',
  TASKS: 'church_tasks',
  SERVANT_JOIN_REQUESTS: 'servant_join_requests',
};

// --- Scoped Query Options Interface ---
export interface ScopedQueryOptions {
  userRole?: UserRole;
  permissionScope?: ServantPermissionScope;
  assignedClassIds?: string[];
  assignedStageIds?: string[];
  assignedServiceGroups?: string[];
  userId?: string;
}

// --- Realtime Subscriptions ---

export function subscribeToStages(
  onUpdate: (stages: Stage[]) => void,
  onError?: (error: unknown) => void
) {
  const colRef = collection(db, COLLECTIONS.STAGES);
  return onSnapshot(
    colRef,
    (snapshot) => {
      const items = snapshot.docs.map((d) => ({ ...d.data(), id: d.id } as Stage));
      items.sort((a, b) => (a.order || 0) - (b.order || 0));
      onUpdate(items);
    },
    (error) => {
      if (onError) {
        onError(error);
      } else {
        handleFirestoreError(error, OperationType.LIST, COLLECTIONS.STAGES);
      }
    }
  );
}

export function subscribeToClasses(
  onUpdate: (classes: ClassRoom[]) => void,
  onError?: (error: unknown) => void
) {
  const colRef = collection(db, COLLECTIONS.CLASSES);
  return onSnapshot(
    colRef,
    (snapshot) => {
      const items = snapshot.docs.map((d) => ({ ...d.data(), id: d.id } as ClassRoom));
      onUpdate(items);
    },
    (error) => {
      if (onError) {
        onError(error);
      } else {
        handleFirestoreError(error, OperationType.LIST, COLLECTIONS.CLASSES);
      }
    }
  );
}

export function subscribeToStudents(
  optionsOrCallback: ScopedQueryOptions | ((students: Student[]) => void),
  onUpdateOrCallback?: ((students: Student[]) => void) | ((error: unknown) => void),
  onErrorCallback?: (error: unknown) => void
): () => void {
  let options: ScopedQueryOptions;
  let onUpdate: (students: Student[]) => void;
  let onError: ((error: unknown) => void) | undefined;

  if (typeof optionsOrCallback === 'function') {
    options = { userRole: 'admin' };
    onUpdate = optionsOrCallback;
    onError = onUpdateOrCallback as (error: unknown) => void;
  } else {
    options = optionsOrCallback;
    onUpdate = onUpdateOrCallback as (students: Student[]) => void;
    onError = onErrorCallback;
  }

  // 1. Admin reads all students
  if (options.userRole === 'admin') {
    const colRef = collection(db, COLLECTIONS.STUDENTS);
    return onSnapshot(
      colRef,
      (snapshot) => {
        const items = snapshot.docs.map((d) => ({ ...d.data(), id: d.id } as Student));
        onUpdate(items);
      },
      (error) => {
        if (onError) onError(error);
        else handleFirestoreError(error, OperationType.LIST, COLLECTIONS.STUDENTS);
      }
    );
  }

  // 2. Servant query scoped strictly by permitted stageIds
  const stageIds = (options.assignedStageIds || []).filter(Boolean);
  if (stageIds.length === 0) {
    onUpdate([]);
    return () => {};
  }

  const chunks: string[][] = [];
  for (let i = 0; i < stageIds.length; i += 30) {
    chunks.push(stageIds.slice(i, i + 30));
  }

  const chunkResults = new Map<number, Student[]>();
  const unsubs: (() => void)[] = [];

  const emitCombined = () => {
    const combinedMap = new Map<string, Student>();
    for (const list of chunkResults.values()) {
      for (const item of list) {
        combinedMap.set(item.id, item);
      }
    }
    onUpdate(Array.from(combinedMap.values()));
  };

  chunks.forEach((chunk, index) => {
    const q = query(collection(db, COLLECTIONS.STUDENTS), where('stageId', 'in', chunk));
    const unsub = onSnapshot(
      q,
      (snapshot) => {
        const items = snapshot.docs.map((d) => ({ ...d.data(), id: d.id } as Student));
        chunkResults.set(index, items);
        emitCombined();
      },
      (error) => {
        if (onError) onError(error);
        else handleFirestoreError(error, OperationType.LIST, COLLECTIONS.STUDENTS);
      }
    );
    unsubs.push(unsub);
  });

  return () => {
    unsubs.forEach((u) => u());
  };
}

export function subscribeToAttendance(
  optionsOrCallback: ScopedQueryOptions | ((records: AttendanceRecord[]) => void),
  onUpdateOrCallback?: ((records: AttendanceRecord[]) => void) | ((error: unknown) => void),
  onErrorCallback?: (error: unknown) => void
): () => void {
  let options: ScopedQueryOptions;
  let onUpdate: (records: AttendanceRecord[]) => void;
  let onError: ((error: unknown) => void) | undefined;

  if (typeof optionsOrCallback === 'function') {
    options = { userRole: 'admin' };
    onUpdate = optionsOrCallback;
    onError = onUpdateOrCallback as (error: unknown) => void;
  } else {
    options = optionsOrCallback;
    onUpdate = onUpdateOrCallback as (records: AttendanceRecord[]) => void;
    onError = onErrorCallback;
  }

  // 1. Admin reads all attendance records
  if (options.userRole === 'admin') {
    const colRef = collection(db, COLLECTIONS.ATTENDANCE);
    return onSnapshot(
      colRef,
      (snapshot) => {
        const items = snapshot.docs.map((d) => ({ ...d.data(), id: d.id } as AttendanceRecord));
        items.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
        onUpdate(items);
      },
      (error) => {
        if (onError) onError(error);
        else handleFirestoreError(error, OperationType.LIST, COLLECTIONS.ATTENDANCE);
      }
    );
  }

  // 2. Servant: scoped strictly by assignedClassIds (or assignedStageIds ONLY when permissionScope === 'stage_wide')
  const classIds = (options.assignedClassIds || []).filter(Boolean);
  const stageIds = (options.assignedStageIds || []).filter(Boolean);

  let filterField: 'classId' | 'stageId';
  let filterValues: string[];

  if (options.permissionScope === 'stage_wide' && stageIds.length > 0) {
    filterField = 'stageId';
    filterValues = stageIds;
  } else if (classIds.length > 0) {
    filterField = 'classId';
    filterValues = classIds;
  } else {
    onUpdate([]);
    return () => {};
  }

  const chunks: string[][] = [];
  for (let i = 0; i < filterValues.length; i += 30) {
    chunks.push(filterValues.slice(i, i + 30));
  }

  const chunkResults = new Map<number, AttendanceRecord[]>();
  const unsubs: (() => void)[] = [];

  const emitCombined = () => {
    const combinedMap = new Map<string, AttendanceRecord>();
    for (const list of chunkResults.values()) {
      for (const item of list) {
        combinedMap.set(item.id, item);
      }
    }
    const combinedList = Array.from(combinedMap.values());
    combinedList.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    onUpdate(combinedList);
  };

  chunks.forEach((chunk, index) => {
    const q = query(collection(db, COLLECTIONS.ATTENDANCE), where(filterField, 'in', chunk));
    const unsub = onSnapshot(
      q,
      (snapshot) => {
        const items = snapshot.docs.map((d) => ({ ...d.data(), id: d.id } as AttendanceRecord));
        chunkResults.set(index, items);
        emitCombined();
      },
      (error) => {
        if (onError) onError(error);
        else handleFirestoreError(error, OperationType.LIST, COLLECTIONS.ATTENDANCE);
      }
    );
    unsubs.push(unsub);
  });

  return () => {
    unsubs.forEach((u) => u());
  };
}

export function subscribeToVisitation(
  optionsOrCallback: ScopedQueryOptions | ((notes: VisitationFollowUp[]) => void),
  onUpdateOrCallback?: ((notes: VisitationFollowUp[]) => void) | ((error: unknown) => void),
  onErrorCallback?: (error: unknown) => void
): () => void {
  let options: ScopedQueryOptions;
  let onUpdate: (notes: VisitationFollowUp[]) => void;
  let onError: ((error: unknown) => void) | undefined;

  if (typeof optionsOrCallback === 'function') {
    options = { userRole: 'admin' };
    onUpdate = optionsOrCallback;
    onError = onUpdateOrCallback as (error: unknown) => void;
  } else {
    options = optionsOrCallback;
    onUpdate = onUpdateOrCallback as (notes: VisitationFollowUp[]) => void;
    onError = onErrorCallback;
  }

  // 1. Admin reads all pastoral notes
  if (options.userRole === 'admin') {
    const colRef = collection(db, COLLECTIONS.VISITATION);
    return onSnapshot(
      colRef,
      (snapshot) => {
        const items = snapshot.docs.map((d) => ({ ...d.data(), id: d.id } as VisitationFollowUp));
        onUpdate(items);
      },
      (error) => {
        if (onError) onError(error);
        else handleFirestoreError(error, OperationType.LIST, COLLECTIONS.VISITATION);
      }
    );
  }

  // 2. Servant query scoped strictly by broader serviceGroup AND author uid for legacy notes
  const serviceGroups = (options.assignedServiceGroups || []).filter(Boolean);
  const unsubs: (() => void)[] = [];
  const chunkResults = new Map<string, VisitationFollowUp[]>();

  const emitCombined = () => {
    const combinedMap = new Map<string, VisitationFollowUp>();
    for (const list of chunkResults.values()) {
      for (const item of list) {
        combinedMap.set(item.id, item);
      }
    }
    onUpdate(Array.from(combinedMap.values()));
  };

  // Query by permitted serviceGroups
  if (serviceGroups.length > 0) {
    const chunks: string[][] = [];
    for (let i = 0; i < serviceGroups.length; i += 30) {
      chunks.push(serviceGroups.slice(i, i + 30));
    }

    chunks.forEach((chunk, index) => {
      const q = query(collection(db, COLLECTIONS.VISITATION), where('serviceGroup', 'in', chunk));
      const unsub = onSnapshot(
        q,
        (snapshot) => {
          const items = snapshot.docs.map((d) => ({ ...d.data(), id: d.id } as VisitationFollowUp));
          chunkResults.set(`group_${index}`, items);
          emitCombined();
        },
        (error) => {
          if (onError) onError(error);
          else handleFirestoreError(error, OperationType.LIST, COLLECTIONS.VISITATION);
        }
      );
      unsubs.push(unsub);
    });
  }

  // Also query author's own notes (covers legacy notes missing serviceGroup without leaking other services)
  if (options.userId) {
    const qAuthor = query(collection(db, COLLECTIONS.VISITATION), where('servantId', '==', options.userId));
    const unsubAuthor = onSnapshot(
      qAuthor,
      (snapshot) => {
        const items = snapshot.docs.map((d) => ({ ...d.data(), id: d.id } as VisitationFollowUp));
        chunkResults.set('author', items);
        emitCombined();
      },
      (error) => {
        if (onError) onError(error);
        else handleFirestoreError(error, OperationType.LIST, COLLECTIONS.VISITATION);
      }
    );
    unsubs.push(unsubAuthor);
  }

  if (unsubs.length === 0) {
    onUpdate([]);
    return () => {};
  }

  return () => {
    unsubs.forEach((u) => u());
  };
}

export function subscribeToUsers(
  onUpdate: (users: User[]) => void,
  onError?: (error: unknown) => void
) {
  const colRef = collection(db, COLLECTIONS.USERS);
  return onSnapshot(
    colRef,
    (snapshot) => {
      const items = snapshot.docs.map((d) => ({ ...d.data(), id: d.id } as User));
      onUpdate(items);
    },
    (error) => {
      if (onError) {
        onError(error);
      } else {
        handleFirestoreError(error, OperationType.LIST, COLLECTIONS.USERS);
      }
    }
  );
}

export function subscribeToFamilies(
  optionsOrCallback: ScopedQueryOptions | ((families: Family[]) => void),
  onUpdateOrCallback?: ((families: Family[]) => void) | ((error: unknown) => void),
  onErrorCallback?: (error: unknown) => void
): () => void {
  let options: ScopedQueryOptions;
  let onUpdate: (families: Family[]) => void;
  let onError: ((error: unknown) => void) | undefined;

  if (typeof optionsOrCallback === 'function') {
    options = { userRole: 'admin' };
    onUpdate = optionsOrCallback;
    onError = onUpdateOrCallback as (error: unknown) => void;
  } else {
    options = optionsOrCallback;
    onUpdate = onUpdateOrCallback as (families: Family[]) => void;
    onError = onErrorCallback;
  }

  if (options.userRole === 'admin') {
    const colRef = collection(db, COLLECTIONS.FAMILIES);
    return onSnapshot(
      colRef,
      (snapshot) => {
        const items = snapshot.docs.map((d) => ({ ...d.data(), id: d.id } as Family));
        onUpdate(sortFamiliesInExcelOrder(items));
      },
      (error) => {
        if (onError) {
          onError(error);
        } else {
          handleFirestoreError(error, OperationType.LIST, COLLECTIONS.FAMILIES);
        }
      }
    );
  }

  const permittedGroups = normalizeServiceGroups(
    options.assignedServiceGroups,
    options.assignedStageIds
  );

  if (permittedGroups.length === 0) {
    onUpdate([]);
    return () => {};
  }

  // Firestore allows max 10 items in array-contains-any (canonical groups <= 7)
  const chunks: string[][] = [];
  for (let i = 0; i < permittedGroups.length; i += 10) {
    chunks.push(permittedGroups.slice(i, i + 10));
  }

  const chunkResults = new Map<number, Family[]>();
  const unsubs: (() => void)[] = [];

  const emitCombined = () => {
    const combinedMap = new Map<string, Family>();
    for (const list of chunkResults.values()) {
      for (const fam of list) {
        combinedMap.set(fam.id, fam);
      }
    }
    onUpdate(sortFamiliesInExcelOrder(Array.from(combinedMap.values())));
  };

  chunks.forEach((chunk, index) => {
    const q = query(
      collection(db, COLLECTIONS.FAMILIES),
      where('serviceGroups', 'array-contains-any', chunk)
    );
    const unsub = onSnapshot(
      q,
      (snapshot) => {
        const items = snapshot.docs.map((d) => ({ ...d.data(), id: d.id } as Family));
        chunkResults.set(index, items);
        emitCombined();
      },
      (error) => {
        if (onError) {
          onError(error);
        } else {
          handleFirestoreError(error, OperationType.LIST, COLLECTIONS.FAMILIES);
        }
      }
    );
    unsubs.push(unsub);
  });

  return () => {
    unsubs.forEach((u) => u());
  };
}

export function subscribeToPeople(
  optionsOrCallback: ScopedQueryOptions | ((people: Person[]) => void),
  onUpdateOrCallback?: ((people: Person[]) => void) | ((error: unknown) => void),
  onErrorCallback?: (error: unknown) => void
): () => void {
  let options: ScopedQueryOptions;
  let onUpdate: (people: Person[]) => void;
  let onError: ((error: unknown) => void) | undefined;

  if (typeof optionsOrCallback === 'function') {
    options = { userRole: 'admin' };
    onUpdate = optionsOrCallback;
    onError = onUpdateOrCallback as (error: unknown) => void;
  } else {
    options = optionsOrCallback;
    onUpdate = onUpdateOrCallback as (people: Person[]) => void;
    onError = onErrorCallback;
  }

  if (options.userRole === 'admin') {
    const colRef = collection(db, COLLECTIONS.PEOPLE);
    return onSnapshot(
      colRef,
      (snapshot) => {
        const items = snapshot.docs.map((d) => ({ ...d.data(), id: d.id } as Person));
        onUpdate(sortPeopleLocally(items));
      },
      (error) => {
        if (onError) {
          onError(error);
        } else {
          handleFirestoreError(error, OperationType.LIST, COLLECTIONS.PEOPLE);
        }
      }
    );
  }

  const permittedGroups = normalizeServiceGroups(
    options.assignedServiceGroups,
    options.assignedStageIds
  );

  if (permittedGroups.length === 0) {
    onUpdate([]);
    return () => {};
  }

  const chunks: string[][] = [];
  for (let i = 0; i < permittedGroups.length; i += 10) {
    chunks.push(permittedGroups.slice(i, i + 10));
  }

  const chunkResults = new Map<number, Person[]>();
  const unsubs: (() => void)[] = [];

  const emitCombined = () => {
    const combinedMap = new Map<string, Person>();
    for (const list of chunkResults.values()) {
      for (const person of list) {
        combinedMap.set(person.id, person);
      }
    }
    onUpdate(sortPeopleLocally(Array.from(combinedMap.values())));
  };

  chunks.forEach((chunk, index) => {
    const q = query(
      collection(db, COLLECTIONS.PEOPLE),
      where('serviceGroups', 'array-contains-any', chunk)
    );
    const unsub = onSnapshot(
      q,
      (snapshot) => {
        const items = snapshot.docs.map((d) => ({ ...d.data(), id: d.id } as Person));
        chunkResults.set(index, items);
        emitCombined();
      },
      (error) => {
        if (onError) {
          onError(error);
        } else {
          handleFirestoreError(error, OperationType.LIST, COLLECTIONS.PEOPLE);
        }
      }
    );
    unsubs.push(unsub);
  });

  return () => {
    unsubs.forEach((u) => u());
  };
}

export function subscribeToMinistries(
  onUpdate: (ministries: Ministry[]) => void,
  onError?: (error: unknown) => void
) {
  const colRef = collection(db, COLLECTIONS.MINISTRIES);
  return onSnapshot(
    colRef,
    (snapshot) => {
      const items = snapshot.docs.map((d) => ({ ...d.data(), id: d.id } as Ministry));
      items.sort((a, b) => (a.name || '').localeCompare(b.name || '', 'ar'));
      onUpdate(items);
    },
    (error) => {
      if (onError) {
        onError(error);
      } else {
        handleFirestoreError(error, OperationType.LIST, COLLECTIONS.MINISTRIES);
      }
    }
  );
}

export function subscribeToEvents(
  onUpdate: (events: ChurchEvent[]) => void,
  onError?: (error: unknown) => void
) {
  const colRef = collection(db, COLLECTIONS.EVENTS);
  return onSnapshot(
    colRef,
    (snapshot) => {
      const items = snapshot.docs.map((d) => ({ ...d.data(), id: d.id } as ChurchEvent));
      items.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
      onUpdate(items);
    },
    (error) => {
      if (onError) {
        onError(error);
      } else {
        handleFirestoreError(error, OperationType.LIST, COLLECTIONS.EVENTS);
      }
    }
  );
}

export function subscribeToFinances(
  onUpdate: (records: FinancialRecord[]) => void,
  onError?: (error: unknown) => void
) {
  const colRef = collection(db, COLLECTIONS.FINANCES);
  return onSnapshot(
    colRef,
    (snapshot) => {
      const items = snapshot.docs.map((d) => ({ ...d.data(), id: d.id } as FinancialRecord));
      items.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
      onUpdate(items);
    },
    (error) => {
      if (onError) {
        onError(error);
      } else {
        handleFirestoreError(error, OperationType.LIST, COLLECTIONS.FINANCES);
      }
    }
  );
}

export function subscribeToAssets(
  onUpdate: (assets: ChurchAsset[]) => void,
  onError?: (error: unknown) => void
) {
  const colRef = collection(db, COLLECTIONS.ASSETS);
  return onSnapshot(
    colRef,
    (snapshot) => {
      const items = snapshot.docs.map((d) => ({ ...d.data(), id: d.id } as ChurchAsset));
      items.sort((a, b) => (a.name || '').localeCompare(b.name || '', 'ar'));
      onUpdate(items);
    },
    (error) => {
      if (onError) {
        onError(error);
      } else {
        handleFirestoreError(error, OperationType.LIST, COLLECTIONS.ASSETS);
      }
    }
  );
}

export function subscribeToDocuments(
  onUpdate: (docs: ChurchDocument[]) => void,
  onError?: (error: unknown) => void
) {
  const colRef = collection(db, COLLECTIONS.DOCUMENTS);
  return onSnapshot(
    colRef,
    (snapshot) => {
      const items = snapshot.docs.map((d) => ({ ...d.data(), id: d.id } as ChurchDocument));
      items.sort((a, b) => new Date(b.issueDate).getTime() - new Date(a.issueDate).getTime());
      onUpdate(items);
    },
    (error) => {
      if (onError) {
        onError(error);
      } else {
        handleFirestoreError(error, OperationType.LIST, COLLECTIONS.DOCUMENTS);
      }
    }
  );
}

export function subscribeToTasks(
  onUpdate: (tasks: ChurchTask[]) => void,
  onError?: (error: unknown) => void
) {
  const colRef = collection(db, COLLECTIONS.TASKS);
  return onSnapshot(
    colRef,
    (snapshot) => {
      const items = snapshot.docs.map((d) => ({ ...d.data(), id: d.id } as ChurchTask));
      items.sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime());
      onUpdate(items);
    },
    (error) => {
      if (onError) {
        onError(error);
      } else {
        handleFirestoreError(error, OperationType.LIST, COLLECTIONS.TASKS);
      }
    }
  );
}

function getJoinRequestTimeMs(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === 'string' || typeof ts === 'number') {
    const ms = new Date(ts).getTime();
    return Number.isNaN(ms) ? 0 : ms;
  }
  if (typeof ts === 'object') {
    const obj = ts as { toMillis?: () => number; seconds?: number };
    if (typeof obj.toMillis === 'function') return obj.toMillis();
    if (typeof obj.seconds === 'number') return obj.seconds * 1000;
  }
  return 0;
}

export function subscribeToServantJoinRequests(
  onUpdate: (requests: ServantJoinRequest[]) => void,
  onError?: (error: unknown) => void
) {
  const colRef = collection(db, COLLECTIONS.SERVANT_JOIN_REQUESTS);
  return onSnapshot(
    colRef,
    (snapshot) => {
      const items = snapshot.docs.map(
        (d) => ({ ...d.data(), id: d.id } as ServantJoinRequest)
      );
      const statusWeight: Record<ServantJoinRequestStatus, number> = {
        pending: 0,
        approved: 1,
        rejected: 2,
      };
      items.sort((a, b) => {
        const wDiff = (statusWeight[a.status] ?? 9) - (statusWeight[b.status] ?? 9);
        if (wDiff !== 0) return wDiff;
        return getJoinRequestTimeMs(b.createdAt) - getJoinRequestTimeMs(a.createdAt);
      });
      onUpdate(items);
    },
    (error) => {
      if (onError) {
        onError(error);
      } else {
        handleFirestoreError(error, OperationType.LIST, COLLECTIONS.SERVANT_JOIN_REQUESTS);
      }
    }
  );
}

export async function submitServantJoinRequestToFirestore(
  input: JoinRequestFormInput
): Promise<{ requestId: string }> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error(
      'تعذر إرسال طلب الانضمام بدون اتصال بالإنترنت. يرجى الاتصال بالإنترنت وإعادة المحاولة.'
    );
  }

  const validation = validateJoinRequestInput(input);
  if (!validation.valid) {
    throw new Error(validation.error);
  }

  const { payload } = validation;
  const docRef = doc(db, COLLECTIONS.SERVANT_JOIN_REQUESTS, payload.id);

  try {
    await setDoc(
      docRef,
      sanitizeForFirestore({
        ...payload,
        createdAt: serverTimestamp(),
      })
    );
    return { requestId: payload.id };
  } catch (error: any) {
    const code = typeof error?.code === 'string' ? error.code : '';
    if (code === 'permission-denied' || code === 'already-exists') {
      throw new Error(
        'يوجد طلب انضمام مسجل بالفعل لهذا البريد الإلكتروني، وهو قيد المراجعة لدى المشرف العام. يرجى انتظار موافقة المشرف أو التواصل معه.'
      );
    }
    if (isFirestoreBackendUnavailableError(error)) {
      throw new Error(
        'تعذر الوصول إلى خادم النظام حاليًا. يرجى التأكد من اتصال الإنترنت والمحاولة مرة أخرى.'
      );
    }
    throw new Error('تعذر إرسال طلب الانضمام حاليًا. يرجى المحاولة مرة أخرى.');
  }
}

export async function updateServantJoinRequestStatusInFirestore(params: {
  requestId: string;
  status: ServantJoinRequestStatus;
  reviewedBy: string;
  approvedUserId?: string;
  adminNotes?: string;
}): Promise<void> {
  const path = `${COLLECTIONS.SERVANT_JOIN_REQUESTS}/${params.requestId}`;
  try {
    const payload = sanitizeForFirestore({
      status: params.status,
      reviewedAt: serverTimestamp(),
      reviewedBy: params.reviewedBy,
      ...(params.approvedUserId ? { approvedUserId: params.approvedUserId } : {}),
      ...(params.adminNotes ? { adminNotes: params.adminNotes } : {}),
    });
    await updateDoc(doc(db, COLLECTIONS.SERVANT_JOIN_REQUESTS, params.requestId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteServantJoinRequestFromFirestore(requestId: string): Promise<void> {
  const path = `${COLLECTIONS.SERVANT_JOIN_REQUESTS}/${requestId}`;
  try {
    await deleteDoc(doc(db, COLLECTIONS.SERVANT_JOIN_REQUESTS, requestId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// --- Mutations & Single Fetches ---

export type UserProfileLookupResult =
  | { status: 'found'; profile: User }
  | { status: 'not_found' }
  | { status: 'offline_unavailable'; error: unknown };

function isOfflineLookupError(error: unknown): boolean {
  return isFirestoreBackendUnavailableError(error);
}

export async function getUserProfileFromFirestore(
  userId: string
): Promise<UserProfileLookupResult> {
  const path = `${COLLECTIONS.USERS}/${userId}`;
  try {
    const docSnap = await getDoc(doc(db, COLLECTIONS.USERS, userId));
    if (docSnap.exists()) {
      return {
        status: 'found',
        profile: { ...docSnap.data(), id: docSnap.id } as User,
      };
    }
    return { status: 'not_found' };
  } catch (error) {
    if (isOfflineLookupError(error)) {
      console.warn(`Firestore offline/unavailable while getting user profile for ${userId}`);
      return { status: 'offline_unavailable', error };
    }
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function getUserProfileFromServer(
  userId: string
): Promise<UserProfileLookupResult> {
  const path = `${COLLECTIONS.USERS}/${userId}`;
  try {
    const docSnap = await getDocFromServer(doc(db, COLLECTIONS.USERS, userId));
    if (docSnap.exists()) {
      return {
        status: 'found',
        profile: { ...docSnap.data(), id: docSnap.id } as User,
      };
    }
    return { status: 'not_found' };
  } catch (error) {
    if (isOfflineLookupError(error)) {
      return { status: 'offline_unavailable', error };
    }
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export type AuthLinkLookupResult =
  | { status: 'found'; link: AuthLinkRecord }
  | { status: 'not_found' }
  | { status: 'offline_unavailable'; error: unknown };

export async function getAuthLinkFromFirestore(
  authUid: string
): Promise<AuthLinkLookupResult> {
  const path = `${COLLECTIONS.AUTH_LINKS}/${authUid}`;
  try {
    const docSnap = await getDoc(doc(db, COLLECTIONS.AUTH_LINKS, authUid));
    if (docSnap.exists()) {
      return {
        status: 'found',
        link: docSnap.data() as AuthLinkRecord,
      };
    }
    return { status: 'not_found' };
  } catch (error) {
    if (isOfflineLookupError(error)) {
      return { status: 'offline_unavailable', error };
    }
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function getAuthLinkFromServer(
  authUid: string
): Promise<AuthLinkLookupResult> {
  const path = `${COLLECTIONS.AUTH_LINKS}/${authUid}`;
  try {
    const docSnap = await getDocFromServer(doc(db, COLLECTIONS.AUTH_LINKS, authUid));
    if (docSnap.exists()) {
      return {
        status: 'found',
        link: docSnap.data() as AuthLinkRecord,
      };
    }
    return { status: 'not_found' };
  } catch (error) {
    if (isOfflineLookupError(error)) {
      return { status: 'offline_unavailable', error };
    }
    handleFirestoreError(error, OperationType.GET, path);
  }
}

/**
 * Offline/cache-aware lookup for a Firebase Auth UID.
 * Resolves `/auth_links/{authUid}` -> `/users/{userId}` first so linked servants
 * keep working seamlessly offline, falling back to direct `/users/{authUid}`.
 */
export async function resolveCachedUserProfileForUid(
  authUid: string
): Promise<UserProfileLookupResult> {
  const linkRes = await getAuthLinkFromFirestore(authUid);
  if (linkRes.status === 'offline_unavailable') {
    return { status: 'offline_unavailable', error: linkRes.error };
  }
  if (linkRes.status === 'found' && linkRes.link.userId) {
    return getUserProfileFromFirestore(linkRes.link.userId);
  }
  return getUserProfileFromFirestore(authUid);
}

/**
 * Server-authoritative lookup for Firebase Auth UID:
 * fetches `/users/{authUid}`, `/auth_links/{authUid}`, and linked `/users/{userId}` (if present).
 */
export async function resolveOnlineUserProfileForServer(authUid: string): Promise<{
  backendReachable: boolean;
  directUserDoc: User | null;
  authLinkDoc: AuthLinkRecord | null;
  linkedTargetDoc: User | null;
}> {
  const [directRes, authLinkRes] = await Promise.all([
    getUserProfileFromServer(authUid),
    getAuthLinkFromServer(authUid),
  ]);

  if (directRes.status === 'offline_unavailable' || authLinkRes.status === 'offline_unavailable') {
    return {
      backendReachable: false,
      directUserDoc: null,
      authLinkDoc: null,
      linkedTargetDoc: null,
    };
  }

  const directUserDoc = directRes.status === 'found' ? directRes.profile : null;
  const authLinkDoc = authLinkRes.status === 'found' ? authLinkRes.link : null;

  let linkedTargetDoc: User | null = null;
  if (authLinkDoc?.userId) {
    try {
      const targetRes = await getUserProfileFromServer(authLinkDoc.userId);
      if (targetRes.status === 'offline_unavailable') {
        return {
          backendReachable: false,
          directUserDoc,
          authLinkDoc,
          linkedTargetDoc: null,
        };
      }
      if (targetRes.status === 'found') {
        linkedTargetDoc = targetRes.profile;
      }
    } catch {
      // Stale/revoked link target may return permission-denied if Admin changed email/cleared authUid;
      // treat as null so resolveServantAccountLinkingPlan cleanly emits error_stale_link.
      linkedTargetDoc = null;
    }
  }

  return { backendReachable: true, directUserDoc, authLinkDoc, linkedTargetDoc };
}

/**
 * Queries `/users` strictly scoped to `email == normalizedEmail` (permitted by rules ONLY when token email_verified == true).
 */
export async function findUsersByVerifiedEmailFromServer(
  normalizedEmail: string
): Promise<{ backendReachable: boolean; users: User[] }> {
  const email = normalizeServantEmail(normalizedEmail);
  if (!email) return { backendReachable: true, users: [] };
  try {
    const q = query(collection(db, COLLECTIONS.USERS), where('email', '==', email));
    const snapshot = await getDocsFromServer(q);
    return {
      backendReachable: true,
      users: snapshot.docs.map((d) => ({ ...d.data(), id: d.id } as User)),
    };
  } catch (error) {
    if (isOfflineLookupError(error)) {
      return { backendReachable: false, users: [] };
    }
    handleFirestoreError(error, OperationType.LIST, COLLECTIONS.USERS);
  }
}

/**
 * Binds an authenticated verified Firebase Auth UID to an existing servant user document
 * without altering document ID, `personId`, role, stages, classes, or active status.
 * Uses updateDoc for `/users/{userId}` so affectedKeys strictly match security rules.
 */
export async function bindServantAuthLinkInFirestore(params: {
  authUid: string;
  userId: string;
  needsAuthLinkWrite: boolean;
  needsUserBindWrite: boolean;
  lastLogin: string;
  emailVerifiedAt?: string;
  avatar?: string;
}): Promise<void> {
  const { authUid, userId, needsAuthLinkWrite, needsUserBindWrite, lastLogin, emailVerifiedAt, avatar } = params;

  const userUpdatePayload: Record<string, any> = sanitizeForFirestore({
    authUid,
    lastLogin,
    ...(emailVerifiedAt ? { emailVerifiedAt } : {}),
    ...(avatar ? { avatar } : {}),
  });

  if (needsUserBindWrite) {
    await updateDoc(doc(db, COLLECTIONS.USERS, userId), userUpdatePayload);
  } else {
    // Refresh non-sensitive login metadata only
    const metaPayload: Record<string, any> = sanitizeForFirestore({
      lastLogin,
      ...(emailVerifiedAt ? { emailVerifiedAt } : {}),
      ...(avatar ? { avatar } : {}),
    });
    await updateDoc(doc(db, COLLECTIONS.USERS, userId), metaPayload);
  }

  if (needsAuthLinkWrite) {
    const linkPayload: AuthLinkRecord = {
      authUid,
      userId,
      linkedAt: new Date().toISOString(),
    };
    await setDoc(doc(db, COLLECTIONS.AUTH_LINKS, authUid), linkPayload);
  }
}

/**
 * Updates allowed non-privileged login metadata on a direct UID servant document
 * using `updateDoc` so `affectedKeys().hasOnly(...)` in firestore.rules never triggers false denials.
 */
export async function updateServantLoginMetadataInFirestore(params: {
  userId: string;
  lastLogin: string;
  emailVerifiedAt?: string;
  avatar?: string;
  authUid?: string;
}): Promise<void> {
  const payload = sanitizeForFirestore({
    lastLogin: params.lastLogin,
    ...(params.emailVerifiedAt ? { emailVerifiedAt: params.emailVerifiedAt } : {}),
    ...(params.avatar ? { avatar: params.avatar } : {}),
    ...(params.authUid ? { authUid: params.authUid } : {}),
  });
  await updateDoc(doc(db, COLLECTIONS.USERS, params.userId), payload);
}

/**
 * Admin-only helper: clears previous Firebase Auth binding (`authUid`, `emailVerifiedAt`)
 * and removes `/auth_links/{previousAuthUid}` when a servant's email is edited or cleared.
 */
export async function clearServantAuthBindingInFirestore(
  userId: string,
  previousAuthUid?: string
): Promise<void> {
  await updateDoc(doc(db, COLLECTIONS.USERS, userId), {
    authUid: '',
    emailVerifiedAt: '',
  });
  if (previousAuthUid) {
    try {
      await deleteDoc(doc(db, COLLECTIONS.AUTH_LINKS, previousAuthUid));
    } catch (err) {
      console.warn(`Could not delete previous auth_link ${previousAuthUid}:`, err);
    }
  }
}

export async function getDocumentFromServer<T = Record<string, any>>(
  collectionName: string,
  docId: string
): Promise<T | null> {
  const docSnap = await getDocFromServer(doc(db, collectionName, docId));
  if (!docSnap.exists()) return null;
  return { ...docSnap.data(), id: docSnap.id } as T;
}

/**
 * Checks whether a deterministic attendance record ID already exists on Firestore server
 * WITHOUT calling `getDocFromServer` on a non-existent doc (which fails `allow get` when `resource == null`
 * for non-admin servants). Uses a rule-scoped `allow list` query matching the servant's exact class/stage scope.
 */
export async function findExistingAttendanceRecordFromServer(params: {
  docId: string;
  stageId: string;
  classId: string;
  userProfile: User;
}): Promise<AttendanceRecord | null> {
  const { docId, stageId, classId, userProfile } = params;
  const colRef = collection(db, COLLECTIONS.ATTENDANCE);
  const useStageFilter =
    userProfile.role !== 'admin' &&
    userProfile.permissionScope === 'stage_wide' &&
    Array.isArray(userProfile.assignedStageIds) &&
    userProfile.assignedStageIds.length > 0;

  if (
    userProfile.role !== 'admin' &&
    !useStageFilter &&
    (!Array.isArray(userProfile.assignedClassIds) || !userProfile.assignedClassIds.includes(classId))
  ) {
    return null;
  }

  const scopedQuery = useStageFilter
    ? query(colRef, where('stageId', '==', stageId))
    : query(colRef, where('classId', '==', classId));

  const snapshot = await getDocsFromServer(scopedQuery);
  const match = snapshot.docs.find((d) => d.id === docId);
  if (!match) return null;
  return { ...match.data(), id: match.id } as AttendanceRecord;
}

export async function createDocumentInFirestore(
  collectionName: string,
  docId: string,
  payload: Record<string, any>
): Promise<void> {
  const cleanPayload = sanitizeForFirestore(payload);
  await setDoc(doc(db, collectionName, docId), cleanPayload);
}

export async function mergeDocumentInFirestore(
  collectionName: string,
  docId: string,
  payload: Record<string, any>
): Promise<void> {
  const cleanPayload = sanitizeForFirestore(payload);
  await setDoc(doc(db, collectionName, docId), cleanPayload, { merge: true });
}

export async function saveUserToFirestore(user: User): Promise<void> {
  const path = `${COLLECTIONS.USERS}/${user.id}`;

  try {
    const normalizedUser: User = {
      ...user,
      email: normalizeServantEmail(user.email),
    };
    const cleanUser = sanitizeForFirestore(normalizedUser);
    await setDoc(doc(db, COLLECTIONS.USERS, user.id), cleanUser, {
      merge: true,
    });

    const adminRef = doc(db, COLLECTIONS.ADMINS, user.id);

    if (normalizedUser.role === 'admin') {
      await setDoc(
        adminRef,
        {
          email: normalizedUser.email || '',
          name: normalizedUser.name,
          assignedAt: new Date().toISOString(),
        },
        { merge: true }
      );
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteUserFromFirestore(
  userId: string,
  authUid?: string
): Promise<void> {
  const path = `${COLLECTIONS.USERS}/${userId}`;

  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, COLLECTIONS.USERS, userId));
    batch.delete(doc(db, COLLECTIONS.ADMINS, userId));
    if (authUid && authUid !== userId) {
      batch.delete(doc(db, COLLECTIONS.AUTH_LINKS, authUid));
    } else {
      batch.delete(doc(db, COLLECTIONS.AUTH_LINKS, userId));
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveStageToFirestore(stage: Stage): Promise<void> {
  const path = `${COLLECTIONS.STAGES}/${stage.id}`;
  try {
    const cleanStage = sanitizeForFirestore(stage);
    await setDoc(doc(db, COLLECTIONS.STAGES, stage.id), cleanStage, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteStageFromFirestore(stageId: string): Promise<void> {
  const path = `${COLLECTIONS.STAGES}/${stageId}`;
  try {
    await deleteDoc(doc(db, COLLECTIONS.STAGES, stageId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveClassToFirestore(cls: ClassRoom): Promise<void> {
  const path = `${COLLECTIONS.CLASSES}/${cls.id}`;
  try {
    const cleanClass = sanitizeForFirestore(cls);
    await setDoc(doc(db, COLLECTIONS.CLASSES, cls.id), cleanClass, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// Helper to recursively remove undefined properties that cause Firestore setDoc() to fail
export function sanitizeForFirestore<T>(data: T): T {
  if (data === null || data === undefined) {
    return data;
  }
  if (Array.isArray(data)) {
    return data.map((item) => sanitizeForFirestore(item)) as unknown as T;
  }
  if (typeof data === 'object' && !(data instanceof Date)) {
    const sanitized: Record<string, any> = {};
    for (const [key, value] of Object.entries(data)) {
      if (value !== undefined) {
        sanitized[key] = sanitizeForFirestore(value);
      }
    }
    return sanitized as T;
  }
  return data;
}

export async function deleteClassFromFirestore(classId: string): Promise<void> {
  const path = `${COLLECTIONS.CLASSES}/${classId}`;
  try {
    await deleteDoc(doc(db, COLLECTIONS.CLASSES, classId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}



/**
 * Executes a validated stage/class deletion resolution plan in Firestore.
 * Uses a two-phase architecture with a hard single-atomic-batch limit (<= 450 structural ops)
 * so partial failures never corrupt stage/class links or leave orphaned records.
 */
export async function executeStageClassDeletePlanInFirestore(
  mutations: StageClassDeleteMutations
): Promise<void> {
  try {
    await executeStageClassDeletePlanWithBatchRunner<ReturnType<typeof doc>>(
      mutations,
      () => {
        const batch = writeBatch(db);
        return {
          update: (ref, data) => batch.update(ref, data),
          delete: (ref) => batch.delete(ref),
          commit: () => batch.commit(),
        };
      },
      (collectionName, docId) => doc(db, collectionName, docId)
    );
  } catch (error) {
    if ((error as any)?.isAtomicLimitExceeded) {
      throw error;
    }
    const targetPath =
      mutations.deletedStageIds[0]
        ? `${COLLECTIONS.STAGES}/${mutations.deletedStageIds[0]}`
        : `${COLLECTIONS.CLASSES}/${mutations.deletedClassIds[0] || ''}`;
    handleFirestoreError(error, OperationType.WRITE, targetPath);
  }
}

export async function saveStudentToFirestore(student: Student): Promise<void> {
  const path = `${COLLECTIONS.STUDENTS}/${student.id}`;
  try {
    const cleanStudent = sanitizeForFirestore(student);
    await setDoc(doc(db, COLLECTIONS.STUDENTS, student.id), cleanStudent, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteStudentFromFirestore(studentId: string): Promise<void> {
  const path = `${COLLECTIONS.STUDENTS}/${studentId}`;
  try {
    await deleteDoc(doc(db, COLLECTIONS.STUDENTS, studentId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveAttendanceRecordToFirestore(record: AttendanceRecord): Promise<void> {
  const path = `${COLLECTIONS.ATTENDANCE}/${record.id}`;
  try {
    const cleanRecord = sanitizeForFirestore(record);
    await setDoc(doc(db, COLLECTIONS.ATTENDANCE, record.id), cleanRecord, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteAttendanceRecordFromFirestore(recordId: string): Promise<void> {
  const path = `${COLLECTIONS.ATTENDANCE}/${recordId}`;
  try {
    await deleteDoc(doc(db, COLLECTIONS.ATTENDANCE, recordId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveVisitationNoteToFirestore(note: VisitationFollowUp): Promise<void> {
  const path = `${COLLECTIONS.VISITATION}/${note.id}`;
  try {
    const cleanNote = sanitizeForFirestore(note);
    await setDoc(doc(db, COLLECTIONS.VISITATION, note.id), cleanNote, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteVisitationNoteFromFirestore(noteId: string): Promise<void> {
  const path = `${COLLECTIONS.VISITATION}/${noteId}`;
  try {
    await deleteDoc(doc(db, COLLECTIONS.VISITATION, noteId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveFamilyToFirestore(family: Family): Promise<void> {
  const path = `${COLLECTIONS.FAMILIES}/${family.id}`;
  try {
    const cleanFamily = sanitizeForFirestore(family);
    await setDoc(doc(db, COLLECTIONS.FAMILIES, family.id), cleanFamily, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteFamilyFromFirestore(familyId: string): Promise<void> {
  const path = `${COLLECTIONS.FAMILIES}/${familyId}`;
  try {
    await deleteDoc(doc(db, COLLECTIONS.FAMILIES, familyId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function getPersonFromFirestore(personId: string): Promise<Person | null> {
  const path = `${COLLECTIONS.PEOPLE}/${personId}`;
  try {
    const docSnap = await getDoc(doc(db, COLLECTIONS.PEOPLE, personId));
    if (docSnap.exists()) {
      return { ...docSnap.data(), id: docSnap.id } as Person;
    }
    return null;
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : String(error);
    if (
      errorMsg.includes('offline') ||
      errorMsg.includes('unavailable') ||
      errorMsg.includes('network') ||
      errorMsg.includes('Could not reach Cloud Firestore backend')
    ) {
      console.warn(`Firestore offline/connecting while getting person record for ${personId}:`, errorMsg);
      return null;
    }
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function savePersonToFirestore(person: Person): Promise<void> {
  const path = `${COLLECTIONS.PEOPLE}/${person.id}`;
  try {
    const cleanPerson = sanitizeForFirestore(person);
    await setDoc(doc(db, COLLECTIONS.PEOPLE, person.id), cleanPerson, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deletePersonFromFirestore(personId: string): Promise<void> {
  const path = `${COLLECTIONS.PEOPLE}/${personId}`;
  try {
    await deleteDoc(doc(db, COLLECTIONS.PEOPLE, personId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * Safely clears all documents in a specific Firestore collection in batched chunks.
 */
export async function clearCollectionFromFirestore(collectionName: string): Promise<number> {
  const colRef = collection(db, collectionName);
  try {
    const snapshot = await getDocs(colRef);
    if (snapshot.empty) return 0;

    let deletedCount = 0;
    const batchSize = 100;
    for (let i = 0; i < snapshot.docs.length; i += batchSize) {
      const chunk = snapshot.docs.slice(i, i + batchSize);
      const batch = writeBatch(db);
      chunk.forEach((d) => batch.delete(d.ref));
      await batch.commit();
      deletedCount += chunk.length;
    }
    return deletedCount;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, collectionName);
    return 0;
  }
}

/**
 * Safely deletes all documents from both the 'families' and 'people' collections.
 */
export async function clearAllFamiliesAndPeopleFromFirestore(): Promise<{
  deletedFamilies: number;
  deletedPeople: number;
}> {
  const deletedFamilies = await clearCollectionFromFirestore(COLLECTIONS.FAMILIES);
  const deletedPeople = await clearCollectionFromFirestore(COLLECTIONS.PEOPLE);
  return { deletedFamilies, deletedPeople };
}

export async function saveMinistryToFirestore(ministry: Ministry): Promise<void> {
  const path = `${COLLECTIONS.MINISTRIES}/${ministry.id}`;
  try {
    const cleanMinistry = sanitizeForFirestore(ministry);
    await setDoc(doc(db, COLLECTIONS.MINISTRIES, ministry.id), cleanMinistry, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteMinistryFromFirestore(ministryId: string): Promise<void> {
  const path = `${COLLECTIONS.MINISTRIES}/${ministryId}`;
  try {
    await deleteDoc(doc(db, COLLECTIONS.MINISTRIES, ministryId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveEventToFirestore(event: ChurchEvent): Promise<void> {
  const path = `${COLLECTIONS.EVENTS}/${event.id}`;
  try {
    const cleanEvent = sanitizeForFirestore(event);
    await setDoc(doc(db, COLLECTIONS.EVENTS, event.id), cleanEvent, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteEventFromFirestore(eventId: string): Promise<void> {
  const path = `${COLLECTIONS.EVENTS}/${eventId}`;
  try {
    await deleteDoc(doc(db, COLLECTIONS.EVENTS, eventId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveFinancialRecordToFirestore(record: FinancialRecord): Promise<void> {
  const path = `${COLLECTIONS.FINANCES}/${record.id}`;
  try {
    const cleanRecord = sanitizeForFirestore(record);
    await setDoc(doc(db, COLLECTIONS.FINANCES, record.id), cleanRecord, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteFinancialRecordFromFirestore(recordId: string): Promise<void> {
  const path = `${COLLECTIONS.FINANCES}/${recordId}`;
  try {
    await deleteDoc(doc(db, COLLECTIONS.FINANCES, recordId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveAssetToFirestore(asset: ChurchAsset): Promise<void> {
  const path = `${COLLECTIONS.ASSETS}/${asset.id}`;
  try {
    const cleanAsset = sanitizeForFirestore(asset);
    await setDoc(doc(db, COLLECTIONS.ASSETS, asset.id), cleanAsset, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteAssetFromFirestore(assetId: string): Promise<void> {
  const path = `${COLLECTIONS.ASSETS}/${assetId}`;
  try {
    await deleteDoc(doc(db, COLLECTIONS.ASSETS, assetId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveDocumentToFirestore(document: ChurchDocument): Promise<void> {
  const path = `${COLLECTIONS.DOCUMENTS}/${document.id}`;
  try {
    const cleanDoc = sanitizeForFirestore(document);
    await setDoc(doc(db, COLLECTIONS.DOCUMENTS, document.id), cleanDoc, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteDocumentFromFirestore(documentId: string): Promise<void> {
  const path = `${COLLECTIONS.DOCUMENTS}/${documentId}`;
  try {
    await deleteDoc(doc(db, COLLECTIONS.DOCUMENTS, documentId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveTaskToFirestore(task: ChurchTask): Promise<void> {
  const path = `${COLLECTIONS.TASKS}/${task.id}`;
  try {
    const cleanTask = sanitizeForFirestore(task);
    await setDoc(doc(db, COLLECTIONS.TASKS, task.id), cleanTask, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteTaskFromFirestore(taskId: string): Promise<void> {
  const path = `${COLLECTIONS.TASKS}/${taskId}`;
  try {
    await deleteDoc(doc(db, COLLECTIONS.TASKS, taskId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * Safely writes a large dataset to Cloud Firestore using chunked write batches (max 400 operations per batch).
 * Uses merge: true and sanitizeForFirestore to prevent data loss or crashes from undefined values.
 */
export async function restoreDatasetToFirestore(dataset: {
  users?: User[];
  stages?: Stage[];
  classes?: ClassRoom[];
  students?: Student[];
  attendanceRecords?: AttendanceRecord[];
  visitationNotes?: VisitationFollowUp[];
  families?: Family[];
  people?: Person[];
  ministries?: Ministry[];
  events?: ChurchEvent[];
  financialRecords?: FinancialRecord[];
  assets?: ChurchAsset[];
  documents?: ChurchDocument[];
  tasks?: ChurchTask[];
}): Promise<{ totalWritten: number }> {
  interface BatchOp {
    ref: any;
    data: any;
  }

  const operations: BatchOp[] = [];

  if (dataset.users && Array.isArray(dataset.users)) {
    for (const u of dataset.users) {
      if (u.id) {
        operations.push({
          ref: doc(db, COLLECTIONS.USERS, u.id),
          data: sanitizeForFirestore(u),
        });
        if (u.role === 'admin') {
          operations.push({
            ref: doc(db, COLLECTIONS.ADMINS, u.id),
            data: {
              email: u.email || '',
              name: u.name || 'مشرف عام',
              assignedAt: new Date().toISOString(),
            },
          });
        }
      }
    }
  }

  if (dataset.stages && Array.isArray(dataset.stages)) {
    for (const s of dataset.stages) {
      if (s.id) {
        operations.push({
          ref: doc(db, COLLECTIONS.STAGES, s.id),
          data: sanitizeForFirestore(s),
        });
      }
    }
  }

  if (dataset.classes && Array.isArray(dataset.classes)) {
    for (const c of dataset.classes) {
      if (c.id) {
        operations.push({
          ref: doc(db, COLLECTIONS.CLASSES, c.id),
          data: sanitizeForFirestore(c),
        });
      }
    }
  }

  if (dataset.students && Array.isArray(dataset.students)) {
    for (const st of dataset.students) {
      if (st.id) {
        operations.push({
          ref: doc(db, COLLECTIONS.STUDENTS, st.id),
          data: sanitizeForFirestore(st),
        });
      }
    }
  }

  if (dataset.attendanceRecords && Array.isArray(dataset.attendanceRecords)) {
    for (const r of dataset.attendanceRecords) {
      if (r.id) {
        operations.push({
          ref: doc(db, COLLECTIONS.ATTENDANCE, r.id),
          data: sanitizeForFirestore(r),
        });
      }
    }
  }

  if (dataset.visitationNotes && Array.isArray(dataset.visitationNotes)) {
    for (const n of dataset.visitationNotes) {
      if (n.id) {
        operations.push({
          ref: doc(db, COLLECTIONS.VISITATION, n.id),
          data: sanitizeForFirestore(n),
        });
      }
    }
  }

  if (dataset.families && Array.isArray(dataset.families)) {
    for (const fam of dataset.families) {
      if (fam.id) {
        operations.push({
          ref: doc(db, COLLECTIONS.FAMILIES, fam.id),
          data: sanitizeForFirestore(fam),
        });
      }
    }
  }

  if (dataset.people && Array.isArray(dataset.people)) {
    for (const p of dataset.people) {
      if (p.id) {
        operations.push({
          ref: doc(db, COLLECTIONS.PEOPLE, p.id),
          data: sanitizeForFirestore(p),
        });
      }
    }
  }

  if (dataset.ministries && Array.isArray(dataset.ministries)) {
    for (const m of dataset.ministries) {
      if (m.id) {
        operations.push({
          ref: doc(db, COLLECTIONS.MINISTRIES, m.id),
          data: sanitizeForFirestore(m),
        });
      }
    }
  }

  if (dataset.events && Array.isArray(dataset.events)) {
    for (const ev of dataset.events) {
      if (ev.id) {
        operations.push({
          ref: doc(db, COLLECTIONS.EVENTS, ev.id),
          data: sanitizeForFirestore(ev),
        });
      }
    }
  }

  if (dataset.financialRecords && Array.isArray(dataset.financialRecords)) {
    for (const fn of dataset.financialRecords) {
      if (fn.id) {
        operations.push({
          ref: doc(db, COLLECTIONS.FINANCES, fn.id),
          data: sanitizeForFirestore(fn),
        });
      }
    }
  }

  if (dataset.assets && Array.isArray(dataset.assets)) {
    for (const ast of dataset.assets) {
      if (ast.id) {
        operations.push({
          ref: doc(db, COLLECTIONS.ASSETS, ast.id),
          data: sanitizeForFirestore(ast),
        });
      }
    }
  }

  if (dataset.documents && Array.isArray(dataset.documents)) {
    for (const docItem of dataset.documents) {
      if (docItem.id) {
        operations.push({
          ref: doc(db, COLLECTIONS.DOCUMENTS, docItem.id),
          data: sanitizeForFirestore(docItem),
        });
      }
    }
  }

  if (dataset.tasks && Array.isArray(dataset.tasks)) {
    for (const t of dataset.tasks) {
      if (t.id) {
        operations.push({
          ref: doc(db, COLLECTIONS.TASKS, t.id),
          data: sanitizeForFirestore(t),
        });
      }
    }
  }

  // Split into chunks of 400 operations (Firestore batch limit is 500)
  const CHUNK_SIZE = 400;
  let totalWritten = 0;

  for (let i = 0; i < operations.length; i += CHUNK_SIZE) {
    const chunk = operations.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const op of chunk) {
      batch.set(op.ref, op.data, { merge: true });
    }
    await batch.commit();
    totalWritten += chunk.length;
  }

  return { totalWritten };
}

// Initial batch seed to Cloud Firestore using safe chunked restore
export async function seedInitialDataToCloud(
  users: User[],
  stages: Stage[],
  classes: ClassRoom[],
  students: Student[],
  records: AttendanceRecord[],
  notes: VisitationFollowUp[]
): Promise<{ totalWritten: number }> {
  return restoreDatasetToFirestore({
    users,
    stages,
    classes,
    students,
    attendanceRecords: records,
    visitationNotes: notes,
  });
}

/**
 * Automatic bootstrap disabled to prevent uploading local demo data.
 * Existing Firebase data is not modified.
 */
export async function ensureDataBootstrappedInFirestore(
  _localStages: Stage[],
  _localClasses: ClassRoom[],
  _localStudents: Student[],
  _isAdminUser: boolean
): Promise<{ syncedStudents: number }> {
  return { syncedStudents: 0 };
}

