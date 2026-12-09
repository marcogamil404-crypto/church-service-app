import test from 'node:test';
import assert from 'node:assert/strict';
import { isFirestoreBackendUnavailableError } from './firestoreConnectivityLogic';

test('C1: detects 10-second Cloud Firestore backend timeout message as unavailable', () => {
  const err = new Error(
    "@firebase/firestore: Firestore (13.0.0): Could not reach Cloud Firestore backend. Backend didn't respond within 10 seconds."
  );
  assert.equal(isFirestoreBackendUnavailableError(err), true);
});

test('C2: detects Firebase unavailable / failed-precondition / offline client errors', () => {
  assert.equal(isFirestoreBackendUnavailableError({ code: 'unavailable', message: 'Network issue' }), true);
  assert.equal(isFirestoreBackendUnavailableError({ code: 'failed-precondition', message: 'client' }), true);
  assert.equal(
    isFirestoreBackendUnavailableError(new Error('Failed to get document from server. (offline)')),
    true
  );
});

test('C3: does not classify permission-denied or invalid-argument errors as backend unavailable', () => {
  assert.equal(
    isFirestoreBackendUnavailableError({
      code: 'permission-denied',
      message: 'Missing or insufficient permissions.',
    }),
    false
  );
  assert.equal(
    isFirestoreBackendUnavailableError({
      code: 'invalid-argument',
      message: 'Unsupported field value: undefined',
    }),
    false
  );
});
