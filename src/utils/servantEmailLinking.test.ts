import test from 'node:test';
import assert from 'node:assert/strict';
import type { User } from '../types/church.ts';
import {
  detectAllEmailDuplicates,
  filterServantsList,
  findEmailDuplicateInUsers,
  isValidServantEmail,
  normalizeServantEmail,
  resolveServantAccountLinkingPlan,
} from './servantEmailLinking.ts';

function makeServant(overrides: Partial<User> = {}): User {
  return {
    id: 'u_003857',
    personId: 'per_003857',
    name: 'ماركو جميل صبحى ونيس',
    username: 'user_003857',
    role: 'servant',
    phone: '01554003857',
    email: 'marcogamil217@gmail.com',
    assignedStageIds: ['stage_prim_a'],
    assignedClassIds: ['cls_prim_1', 'cls_prim_2', 'cls_prim_3'],
    assignedServiceGroups: ['primary_a'],
    isActive: true,
    createdAt: '2026-01-10',
    ...overrides,
  };
}

test('E1. Email normalization & format validation', () => {
  assert.equal(normalizeServantEmail('  MarcoGamil217@Gmail.COM  '), 'marcogamil217@gmail.com');
  assert.equal(normalizeServantEmail(undefined), '');
  assert.equal(isValidServantEmail('marcogamil217@gmail.com'), true);
  assert.equal(isValidServantEmail('  SERVANT.NAME+1@church.org '), true);
  assert.equal(isValidServantEmail('invalid-email'), false);
  assert.equal(isValidServantEmail('missing@tld'), false);
  assert.equal(isValidServantEmail(''), false);
});

test('E2. Uniqueness enforcement blocks assigning duplicate email across active or pending servants', () => {
  const existing = makeServant();
  const other = makeServant({ id: 'u_other', username: 'other', email: 'other@church.org' });
  const pendingDup = makeServant({
    id: 'fb_uid_999',
    name: 'Marko Gamil',
    username: 'marcogamil217',
    assignedStageIds: [],
    assignedClassIds: [],
    isActive: false,
    email: 'marcogamil217@gmail.com',
  });

  // Self-edit keeps same email without conflict
  assert.equal(
    findEmailDuplicateInUsers([existing, other], 'MARCOGAMIL217@gmail.com', existing.id).hasDuplicate,
    false
  );

  // Assigning existing email to another servant is blocked
  const dupRes = findEmailDuplicateInUsers([existing, other], 'marcogamil217@gmail.com', other.id);
  assert.equal(dupRes.hasDuplicate, true);
  assert.equal(dupRes.conflictingUser?.id, existing.id);

  // Conflict against inactive pending request flags isPendingDuplicateOnly
  const pendingCheck = findEmailDuplicateInUsers(
    [pendingDup, other],
    'marcogamil217@gmail.com',
    other.id
  );
  assert.equal(pendingCheck.hasDuplicate, true);
  assert.equal(pendingCheck.isPendingDuplicateOnly, true);

  // detectAllEmailDuplicates groups duplicate accounts
  const allDups = detectAllEmailDuplicates([existing, other, pendingDup]);
  assert.equal(allDups.size, 1);
  assert.equal(allDups.get('marcogamil217@gmail.com')?.length, 2);
});

test('E3. Search filter supports searching by email, name, username, and phone', () => {
  const s1 = makeServant();
  const s2 = makeServant({
    id: 'u_2',
    name: 'كيرلس صبحي',
    username: 'kirollos',
    phone: '01299998888',
    email: '',
    isActive: false,
  });

  assert.equal(filterServantsList([s1, s2], 'marcogamil217@gmail.com').length, 1);
  assert.equal(filterServantsList([s1, s2], 'user_003857').length, 1);
  assert.equal(filterServantsList([s1, s2], '012999').length, 1);
  assert.equal(filterServantsList([s1, s2], '', 'linked').map((u) => u.id)[0], 'u_003857');
  assert.equal(filterServantsList([s1, s2], '', 'unlinked_email').map((u) => u.id)[0], 'u_2');
  assert.equal(filterServantsList([s1, s2], '', 'pending').map((u) => u.id)[0], 'u_2');
});

test('E4. Scenario 1: Active pre-registered servant signs in with verified email -> binds authUid & preserves original doc ID + permissions', () => {
  const preRegistered = makeServant();
  const plan = resolveServantAccountLinkingPlan({
    authUid: 'GoogleAuthUid_ABC',
    authEmail: 'MarcoGamil217@Gmail.com',
    emailVerified: true,
    directUserDoc: null,
    authLinkDoc: null,
    linkedTargetDoc: null,
    emailMatchedDocs: [preRegistered],
  });

  assert.equal(plan.action, 'login_linked');
  if (plan.action === 'login_linked') {
    assert.equal(plan.targetProfile.id, 'u_003857');
    assert.equal(plan.targetProfile.personId, 'per_003857');
    assert.deepEqual(plan.targetProfile.assignedClassIds, [
      'cls_prim_1',
      'cls_prim_2',
      'cls_prim_3',
    ]);
    assert.equal(plan.needsAuthLinkWrite, true);
    assert.equal(plan.needsUserBindWrite, true);
  }
});

test('E5. Scenario 2: Inactive pre-registered servant signs in -> login refused, NEVER auto-activated', () => {
  const inactiveServant = makeServant({ isActive: false });
  const plan = resolveServantAccountLinkingPlan({
    authUid: 'GoogleAuthUid_ABC',
    authEmail: 'marcogamil217@gmail.com',
    emailVerified: true,
    directUserDoc: null,
    authLinkDoc: null,
    linkedTargetDoc: null,
    emailMatchedDocs: [inactiveServant],
  });

  assert.equal(plan.action, 'error_disabled');
});

test('E6. Scenario 3: Unregistered verified email -> rejected without auto-creating account', () => {
  const plan = resolveServantAccountLinkingPlan({
    authUid: 'NewAuthUid_123',
    authEmail: 'newservant@gmail.com',
    emailVerified: true,
    directUserDoc: null,
    authLinkDoc: null,
    linkedTargetDoc: null,
    emailMatchedDocs: [],
  });

  assert.equal(plan.action, 'error_unregistered');
  if (plan.action === 'error_unregistered') {
    assert.equal(plan.normalizedEmail, 'newservant@gmail.com');
    assert.ok(plan.message.includes('طلب تسجيل دخول لخادم جديد'));
  }
});

test('E7. Scenario 4: Email shared by 2+ servant profiles -> conflict detected, login aborted safely', () => {
  const s1 = makeServant({ id: 'u_1' });
  const s2 = makeServant({ id: 'u_2' });
  const plan = resolveServantAccountLinkingPlan({
    authUid: 'GoogleAuthUid_ABC',
    authEmail: 'marcogamil217@gmail.com',
    emailVerified: true,
    directUserDoc: null,
    authLinkDoc: null,
    linkedTargetDoc: null,
    emailMatchedDocs: [s1, s2],
  });

  assert.equal(plan.action, 'error_conflict');
  if (plan.action === 'error_conflict') {
    assert.equal(plan.reason, 'multiple_profiles');
    assert.deepEqual(plan.conflictingIds, ['u_1', 'u_2']);
  }
});

test('E8. Scenario 5: Legacy self-created inactive pending duplicate + approved servant profile -> safely binds to approved servant without losing data', () => {
  const approved = makeServant({ id: 'u_003857', isActive: true });
  const legacyPending = makeServant({
    id: 'GoogleAuthUid_ABC',
    name: 'Marko Gamil',
    username: 'marcogamil217',
    assignedStageIds: [],
    assignedClassIds: [],
    isActive: false,
  });

  const plan = resolveServantAccountLinkingPlan({
    authUid: 'GoogleAuthUid_ABC',
    authEmail: 'marcogamil217@gmail.com',
    emailVerified: true,
    directUserDoc: legacyPending,
    authLinkDoc: null,
    linkedTargetDoc: null,
    emailMatchedDocs: [legacyPending, approved],
  });

  assert.equal(plan.action, 'login_linked');
  if (plan.action === 'login_linked') {
    assert.equal(plan.targetProfile.id, 'u_003857');
    assert.equal(plan.supersededPendingDocId, 'GoogleAuthUid_ABC');
  }
});

test('E9. Scenario 6: Repeat login across multiple devices -> idempotent, zero extra writes needed', () => {
  const bound = makeServant({ id: 'u_003857', authUid: 'GoogleAuthUid_ABC' });
  const plan = resolveServantAccountLinkingPlan({
    authUid: 'GoogleAuthUid_ABC',
    authEmail: 'marcogamil217@gmail.com',
    emailVerified: true,
    directUserDoc: null,
    authLinkDoc: {
      authUid: 'GoogleAuthUid_ABC',
      userId: 'u_003857',
      linkedAt: '2026-11-19T10:00:00Z',
    },
    linkedTargetDoc: bound,
    emailMatchedDocs: [bound],
  });

  assert.equal(plan.action, 'login_linked');
  if (plan.action === 'login_linked') {
    assert.equal(plan.targetProfile.id, 'u_003857');
    assert.equal(plan.needsAuthLinkWrite, false);
    assert.equal(plan.needsUserBindWrite, false);
  }
});

test('E10. Security: Unverified email cannot auto-link to pre-registered profile, and Admin role cannot be auto-linked', () => {
  const preRegistered = makeServant();
  const unverifiedPlan = resolveServantAccountLinkingPlan({
    authUid: 'AttackerUid',
    authEmail: 'marcogamil217@gmail.com',
    emailVerified: false,
    directUserDoc: null,
    authLinkDoc: null,
    linkedTargetDoc: null,
    emailMatchedDocs: [preRegistered],
  });
  assert.equal(unverifiedPlan.action, 'error_unverified_email');

  const adminTarget = makeServant({ id: 'u_fake_admin', role: 'admin', email: 'other@gmail.com' });
  const adminLinkPlan = resolveServantAccountLinkingPlan({
    authUid: 'ServantUid',
    authEmail: 'other@gmail.com',
    emailVerified: true,
    directUserDoc: null,
    authLinkDoc: null,
    linkedTargetDoc: null,
    emailMatchedDocs: [adminTarget],
  });
  assert.equal(adminLinkPlan.action, 'error_conflict');
  if (adminLinkPlan.action === 'error_conflict') {
    assert.equal(adminLinkPlan.reason, 'admin_auto_link_blocked');
  }

  // Another Firebase Auth UID trying to bind to an already-bound profile is blocked
  const alreadyBound = makeServant({ authUid: 'OriginalGoogleUid' });
  const hijackPlan = resolveServantAccountLinkingPlan({
    authUid: 'DifferentAuthUid',
    authEmail: 'marcogamil217@gmail.com',
    emailVerified: true,
    directUserDoc: null,
    authLinkDoc: null,
    linkedTargetDoc: null,
    emailMatchedDocs: [alreadyBound],
  });
  assert.equal(hijackPlan.action, 'error_conflict');
  if (hijackPlan.action === 'error_conflict') {
    assert.equal(hijackPlan.reason, 'auth_uid_mismatch');
  }
});
