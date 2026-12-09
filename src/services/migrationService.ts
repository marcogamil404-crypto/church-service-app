import { collection, doc, getDocsFromServer, setDoc, writeBatch } from 'firebase/firestore';
import { auth, db } from './firebase.ts';
import { COLLECTIONS, sanitizeForFirestore } from './churchFirestore.ts';
import {
  ClassRoom,
  Family,
  Person,
  Student,
  User,
  VisitationFollowUp,
} from '../types/church.ts';
import {
  buildMigrationOperationsList,
  buildMigrationPlan,
  buildMigrationRollbackSnapshot,
  executeMigrationOperationsWithIsolation,
  extractFirebaseErrorDetails,
  inspectMigrationRuleCompatibility,
  MigrationErrorDetail,
  MigrationExecutionReport,
  MigrationOperation,
  MigrationPlan,
  MigrationRollbackSnapshot,
  RawFirestoreDocRecord,
} from '../utils/migrationLogic.ts';
import { guardSensitiveOfflineOperation } from '../utils/offlineOutboxLogic.ts';
import firebaseConfig from '../../firebase-applet-config.json';

async function fetchServerCollectionWithRaw<T>(
  collectionName: string
): Promise<{ items: T[]; rawRecords: RawFirestoreDocRecord[] }> {
  const snap = await getDocsFromServer(collection(db, collectionName));
  const items: T[] = [];
  const rawRecords: RawFirestoreDocRecord[] = [];
  for (const d of snap.docs) {
    const rawData = d.data() as Record<string, any>;
    rawRecords.push({ id: d.id, rawData });
    items.push({ ...rawData, id: d.id } as T);
  }
  return { items, rawRecords };
}

export async function previewServiceGroupMigration(
  adminUser: User | null
): Promise<{ plan: MigrationPlan; rollbackSnapshot: MigrationRollbackSnapshot }> {
  const guard = guardSensitiveOfflineOperation(
    'sync_legacy_entities',
    adminUser,
    typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean' ? navigator.onLine : true
  );
  if (!guard.allowed) {
    throw new Error(guard.reason || 'غير مسموح بإجراء الترحيل الآن.');
  }

  const [
    familiesRes,
    peopleRes,
    visitationRes,
    studentsRes,
    classesRes,
    usersRes,
  ] = await Promise.all([
    fetchServerCollectionWithRaw<Family>(COLLECTIONS.FAMILIES),
    fetchServerCollectionWithRaw<Person>(COLLECTIONS.PEOPLE),
    fetchServerCollectionWithRaw<VisitationFollowUp>(COLLECTIONS.VISITATION),
    fetchServerCollectionWithRaw<Student>(COLLECTIONS.STUDENTS),
    fetchServerCollectionWithRaw<ClassRoom>(COLLECTIONS.CLASSES),
    fetchServerCollectionWithRaw<User>(COLLECTIONS.USERS),
  ]);

  const plan = buildMigrationPlan({
    families: familiesRes.items,
    people: peopleRes.items,
    visitationNotes: visitationRes.items,
    students: studentsRes.items,
    classes: classesRes.items,
    users: usersRes.items,
  });

  plan.compatibilityIssues = inspectMigrationRuleCompatibility({
    plan,
    rawFamilies: familiesRes.rawRecords,
    rawPeople: peopleRes.rawRecords,
    rawVisitationNotes: visitationRes.rawRecords,
  });

  const rollbackSnapshot = buildMigrationRollbackSnapshot(plan);
  return { plan, rollbackSnapshot };
}

export interface MigrationExecutionServiceResult extends MigrationExecutionReport {
  plan: MigrationPlan;
  rollbackSnapshot: MigrationRollbackSnapshot;
  durationMs: number;
}

export async function executeServiceGroupMigration(
  adminUser: User | null,
  onProgress?: (completedOps: number, totalOps: number) => void
): Promise<MigrationExecutionServiceResult> {
  const startedAt = Date.now();
  const { plan, rollbackSnapshot } = await previewServiceGroupMigration(adminUser);

  const authContext = {
    uid: auth.currentUser?.uid || null,
    email: auth.currentUser?.email || null,
    databaseId: firebaseConfig.firestoreDatabaseId,
  };

  if (plan.isAlreadyUpToDate || plan.totalOperationsCount === 0) {
    return {
      plan,
      rollbackSnapshot,
      committedOperations: 0,
      failedOperations: 0,
      totalBatches: 0,
      succeededBatches: 0,
      failedBatches: 0,
      succeededDocs: [],
      failedDocs: [],
      errorDetails: [],
      errors: [],
      collectionSummary: {},
      authContext,
      durationMs: Date.now() - startedAt,
    };
  }

  if (!auth.currentUser) {
    const preflightErr: MigrationErrorDetail = {
      scope: 'preflight',
      collection: 'auth',
      code: 'unauthenticated',
      message: 'auth.currentUser is null — Firebase Authentication session is missing before committing batches.',
      rawError: '[unauthenticated] auth.currentUser is null',
    };
    return {
      plan,
      rollbackSnapshot,
      committedOperations: 0,
      failedOperations: plan.totalOperationsCount,
      totalBatches: 0,
      succeededBatches: 0,
      failedBatches: 0,
      succeededDocs: [],
      failedDocs: [],
      errorDetails: [preflightErr],
      errors: [preflightErr.rawError],
      collectionSummary: {},
      authContext,
      durationMs: Date.now() - startedAt,
    };
  }

  const operations: MigrationOperation[] = buildMigrationOperationsList(plan);

  const report = await executeMigrationOperationsWithIsolation({
    operations,
    chunkSize: 200,
    authContext,
    onProgress,
    commitBatch: async (opsChunk) => {
      const batch = writeBatch(db);
      for (const op of opsChunk) {
        batch.set(doc(db, op.col, op.id), sanitizeForFirestore(op.data), { merge: true });
      }
      await batch.commit();
    },
    commitSingle: async (op) => {
      await setDoc(doc(db, op.col, op.id), sanitizeForFirestore(op.data), { merge: true });
    },
  });

  if (report.failedOperations > 0) {
    console.error('Migration failedOperations diagnostic log:', {
      authContext,
      collectionSummary: report.collectionSummary,
      errorDetails: report.errorDetails,
      failedDocs: report.failedDocs,
    });
  }

  return {
    plan,
    rollbackSnapshot,
    ...report,
    durationMs: Date.now() - startedAt,
  };
}

export async function rollbackServiceGroupMigration(
  snapshot: MigrationRollbackSnapshot,
  adminUser: User | null
): Promise<{ restoredCount: number }> {
  const guard = guardSensitiveOfflineOperation(
    'sync_legacy_entities',
    adminUser,
    typeof navigator === 'undefined' ? true : navigator.onLine
  );
  if (!guard.allowed) {
    throw new Error(guard.reason || 'غير مسموح بالتراجع بدون صلاحية المشرف العام والاتصال بالإنترنت.');
  }

  const ops: Array<{ col: string; id: string; data: any }> = [];
  for (const fam of snapshot.families || []) {
    ops.push({ col: COLLECTIONS.FAMILIES, id: fam.id, data: fam });
  }
  for (const p of snapshot.people || []) {
    ops.push({ col: COLLECTIONS.PEOPLE, id: p.id, data: p });
  }
  for (const n of snapshot.visitationNotes || []) {
    ops.push({ col: COLLECTIONS.VISITATION, id: n.id, data: n });
  }
  for (const c of snapshot.classes || []) {
    ops.push({ col: COLLECTIONS.CLASSES, id: c.id, data: c });
  }
  for (const s of snapshot.students || []) {
    ops.push({ col: COLLECTIONS.STUDENTS, id: s.id, data: s });
  }

  const CHUNK_SIZE = 200;
  let restoredCount = 0;
  for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
    const chunk = ops.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const op of chunk) {
      batch.set(doc(db, op.col, op.id), sanitizeForFirestore(op.data), { merge: false });
    }
    try {
      await batch.commit();
      restoredCount += chunk.length;
    } catch (err) {
      const details = extractFirebaseErrorDetails(err);
      throw new Error(`فشل التراجع في دفعة (${chunk[0]?.col}): ${details.rawError}`);
    }
  }

  return { restoredCount };
}
