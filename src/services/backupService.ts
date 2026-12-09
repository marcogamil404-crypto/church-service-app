import { collection, getDocsFromServer } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { db } from './firebase.ts';
import { COLLECTIONS } from './churchFirestore.ts';
import type { User } from '../types/church.ts';
import {
  buildFullBackupArtifact,
  type BuiltBackupArtifact,
  type FullBackupDataset,
} from '../utils/backupLogic.ts';
import { guardSensitiveOfflineOperation } from '../utils/offlineOutboxLogic.ts';

async function fetchCollectionFromServer(collectionName: string): Promise<any[]> {
  const snap = await getDocsFromServer(collection(db, collectionName));
  return snap.docs.map((d) => ({ ...d.data(), id: d.id }));
}

/**
 * Fetches ALL 15 Firestore collections directly from Cloud Firestore server (`getDocsFromServer`),
 * producing a complete, standalone, non-overwriting JSON backup artifact.
 * Strictly Admin + Online only.
 */
export async function exportFullServerBackup(
  adminUser: User | null
): Promise<BuiltBackupArtifact> {
  const isOnline =
    typeof navigator === 'undefined' || typeof navigator.onLine !== 'boolean'
      ? true
      : navigator.onLine;

  const guard = guardSensitiveOfflineOperation('backup_restore', adminUser, isOnline);
  if (!guard.allowed) {
    throw new Error(
      guard.reason || 'تصدير النسخة الاحتياطية الخادمية الكاملة يتطلب صلاحية المشرف العام واتصالاً بالإنترنت.'
    );
  }

  const [
    users,
    admins,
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
  ] = await Promise.all([
    fetchCollectionFromServer(COLLECTIONS.USERS),
    fetchCollectionFromServer(COLLECTIONS.ADMINS),
    fetchCollectionFromServer(COLLECTIONS.STAGES),
    fetchCollectionFromServer(COLLECTIONS.CLASSES),
    fetchCollectionFromServer(COLLECTIONS.STUDENTS),
    fetchCollectionFromServer(COLLECTIONS.ATTENDANCE),
    fetchCollectionFromServer(COLLECTIONS.VISITATION),
    fetchCollectionFromServer(COLLECTIONS.FAMILIES),
    fetchCollectionFromServer(COLLECTIONS.PEOPLE),
    fetchCollectionFromServer(COLLECTIONS.MINISTRIES),
    fetchCollectionFromServer(COLLECTIONS.EVENTS),
    fetchCollectionFromServer(COLLECTIONS.FINANCES),
    fetchCollectionFromServer(COLLECTIONS.ASSETS),
    fetchCollectionFromServer(COLLECTIONS.DOCUMENTS),
    fetchCollectionFromServer(COLLECTIONS.TASKS),
  ]);

  const dataset: FullBackupDataset = {
    users,
    admins,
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

  return buildFullBackupArtifact(dataset, {
    source: 'firestore_server_live',
    exportedByEmail: adminUser?.email || adminUser?.username,
    projectId: firebaseConfig.projectId,
    databaseId: firebaseConfig.firestoreDatabaseId,
  });
}
