/**
 * Service to review and update educational stages for Church members
 * كنيسة السيدة العذراء والملاك ميخائيل بكفر أسعد
 */

import {
  doc,
  writeBatch,
  Firestore,
  WriteBatch,
  DocumentReference,
} from 'firebase/firestore';
import { db } from './firebase.ts';
import { COLLECTIONS, sanitizeForFirestore } from './churchFirestore.ts';
import { handleFirestoreError, OperationType } from './firestoreErrors.ts';
import { Person, Family, Student, User } from '../types/church.ts';

export interface EducationalUpdateItem {
  personId: string;
  newStage: string;
}

export interface BulkEducationalUpdateResult {
  success: boolean;
  updatedCount: number;
  skippedCount: number;
  updatedPeople: Person[];
  updatedFamilies: Family[];
  errors: string[];
  message: string;
}

export interface ServiceDependencies {
  _injectedDb?: Firestore;
  _injectedWriteBatch?: () => WriteBatch;
  _injectedDoc?: (db: any, collection: string, id: string) => DocumentReference;
}

/**
 * Validates admin permissions before executing updates
 */
export function ensureAdminUser(currentUser: User | null): void {
  if (!currentUser || !currentUser.isActive) {
    throw new Error('يجب تسجيل الدخول بحساب معتمد لتنفيذ هذا الإجراء.');
  }
  if (currentUser.role !== 'admin') {
    throw new Error('غير مصرح لغير المشرف العام (Admin) بمراجعة وتحديث المراحل التعليمية.');
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('لا يمكن تنفيذ التعديلات الجماعية للمراحل التعليمية أثناء انقطاع الإنترنت. يرجى الاتصال بالإنترنت أولًا.');
  }
}

/**
 * Updates an individual person's educational stage safely in Firestore and in linked families
 */
export async function updatePersonEducationalStage(
  personId: string,
  newStage: string,
  existingPerson: Person,
  existingFamilies: Family[] = [],
  adminUser: User | null,
  deps: ServiceDependencies = {}
): Promise<{ success: boolean; person: Person; affectedFamilies: Family[]; message: string }> {
  ensureAdminUser(adminUser);

  const cleanStage = (newStage || '').trim();
  if (!cleanStage) {
    throw new Error('يرجى تحديد أو إدخال المرحلة التعليمية الجديدة.');
  }

  const firestoreDb = deps._injectedDb || db;
  const docFn = deps._injectedDoc || doc;
  const batchFactory = deps._injectedWriteBatch || (() => writeBatch(firestoreDb));

  const now = new Date().toISOString();

  // Create clean updated Person preserving all existing personal information
  const updatedPerson: Person = {
    ...existingPerson,
    occupation: cleanStage,
    updatedAt: now,
    updatedBy: adminUser?.id,
  };

  const cleanPerson = sanitizeForFirestore(updatedPerson);
  const personRef = docFn(firestoreDb, COLLECTIONS.PEOPLE, personId);

  const batch = batchFactory();
  batch.set(personRef, cleanPerson, { merge: true });

  // Synchronize linked family member rows
  const affectedFamilies: Family[] = [];
  for (const fam of existingFamilies) {
    let familyChanged = false;
    const updatedMembers = (fam.members || []).map((m) => {
      if (m.personId === personId) {
        familyChanged = true;
        return {
          ...m,
          occupation: cleanStage,
        };
      }
      return m;
    });

    if (familyChanged) {
      const updatedFam: Family = {
        ...fam,
        members: updatedMembers,
        updatedAt: now,
      };
      const cleanFam = sanitizeForFirestore(updatedFam);
      const famRef = docFn(firestoreDb, COLLECTIONS.FAMILIES, fam.id);
      batch.set(famRef, cleanFam, { merge: true });
      affectedFamilies.push(updatedFam);
    }
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `${COLLECTIONS.PEOPLE}/${personId}`);
  }

  return {
    success: true,
    person: updatedPerson,
    affectedFamilies,
    message: `تم تحديث المرحلة التعليمية للشخص «${updatedPerson.fullName}» إلى «${cleanStage}» بنجاح.`,
  };
}

/**
 * Bulk updates educational stages for multiple selected people in batches of up to 400 writes
 */
export async function bulkUpdatePeopleEducationalStages(
  updates: EducationalUpdateItem[],
  existingPeople: Person[],
  existingFamilies: Family[] = [],
  adminUser: User | null,
  deps: ServiceDependencies = {},
  onProgress?: (processed: number, total: number) => void
): Promise<BulkEducationalUpdateResult> {
  ensureAdminUser(adminUser);

  if (!updates || updates.length === 0) {
    return {
      success: true,
      updatedCount: 0,
      skippedCount: 0,
      updatedPeople: [],
      updatedFamilies: [],
      errors: [],
      message: 'لا توجد عناصر محددة للتحديث.',
    };
  }

  const peopleMap = new Map<string, Person>(existingPeople.map((p) => [p.id, p]));
  const familyMap = new Map<string, Family>(existingFamilies.map((f) => [f.id, f]));

  const firestoreDb = deps._injectedDb || db;
  const docFn = deps._injectedDoc || doc;
  const batchFactory = deps._injectedWriteBatch || (() => writeBatch(firestoreDb));

  const now = new Date().toISOString();
  const updatedPeople: Person[] = [];
  const errors: string[] = [];

  // Group writes into chunks (max 350 per batch to account for family updates safely)
  const BATCH_SIZE = 350;
  let currentBatch = batchFactory();
  let operationsInBatch = 0;
  let updatedCount = 0;
  let skippedCount = 0;

  const changedFamilyIds = new Set<string>();

  for (let i = 0; i < updates.length; i++) {
    const item = updates[i];
    const person = peopleMap.get(item.personId);

    if (!person) {
      skippedCount++;
      errors.push(`لم يتم العثور على الشخص بالمعرف: ${item.personId}`);
      continue;
    }

    const cleanNewStage = (item.newStage || '').trim();
    if (!cleanNewStage) {
      skippedCount++;
      errors.push(`المرحلة التعليمية فارغة للشخص: ${person.fullName}`);
      continue;
    }

    // Skip if unchanged
    if ((person.occupation || '').trim() === cleanNewStage) {
      skippedCount++;
      continue;
    }

    // Prepare updated person
    const updatedPerson: Person = {
      ...person,
      occupation: cleanNewStage,
      updatedAt: now,
      updatedBy: adminUser?.id,
    };
    updatedPeople.push(updatedPerson);
    peopleMap.set(updatedPerson.id, updatedPerson);

    const cleanPerson = sanitizeForFirestore(updatedPerson);
    const personRef = docFn(firestoreDb, COLLECTIONS.PEOPLE, updatedPerson.id);
    currentBatch.set(personRef, cleanPerson, { merge: true });
    operationsInBatch++;
    updatedCount++;

    // Propagate to families in local map
    for (const [famId, fam] of familyMap.entries()) {
      let changed = false;
      const updatedMembers = (fam.members || []).map((m) => {
        if (m.personId === updatedPerson.id) {
          changed = true;
          return {
            ...m,
            occupation: cleanNewStage,
          };
        }
        return m;
      });

      if (changed) {
        const updatedFam: Family = { ...fam, members: updatedMembers, updatedAt: now };
        familyMap.set(famId, updatedFam);
        changedFamilyIds.add(famId);
      }
    }

    // If batch is getting full, commit and start a new batch
    if (operationsInBatch >= BATCH_SIZE) {
      try {
        await currentBatch.commit();
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, COLLECTIONS.PEOPLE);
      }
      currentBatch = batchFactory();
      operationsInBatch = 0;
    }

    if (onProgress) {
      onProgress(i + 1, updates.length);
    }
  }

  // Write all affected families in the current or new batch
  for (const famId of changedFamilyIds) {
    const fam = familyMap.get(famId);
    if (fam) {
      const cleanFam = sanitizeForFirestore(fam);
      const famRef = docFn(firestoreDb, COLLECTIONS.FAMILIES, fam.id);
      currentBatch.set(famRef, cleanFam, { merge: true });
      operationsInBatch++;

      if (operationsInBatch >= BATCH_SIZE) {
        try {
          await currentBatch.commit();
        } catch (error) {
          handleFirestoreError(error, OperationType.WRITE, COLLECTIONS.FAMILIES);
        }
        currentBatch = batchFactory();
        operationsInBatch = 0;
      }
    }
  }

  // Commit any remaining writes
  if (operationsInBatch > 0) {
    try {
      await currentBatch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, COLLECTIONS.PEOPLE);
    }
  }

  const updatedFamilies = Array.from(changedFamilyIds)
    .map((id) => familyMap.get(id))
    .filter(Boolean) as Family[];

  return {
    success: errors.length === 0 || updatedCount > 0,
    updatedCount,
    skippedCount,
    updatedPeople,
    updatedFamilies,
    errors,
    message: `تم تحديث المراحل التعليمية لـ ${updatedCount} فرداً بنجاح${skippedCount > 0 ? ` (تم تجاوز ${skippedCount} فرداً دون تعديل)` : ''}.`,
  };
}
