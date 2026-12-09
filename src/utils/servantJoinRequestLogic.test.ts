import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { Person, ServantJoinRequest, User } from '../types/church.ts';
import {
  ADMIN_WHATSAPP_URL,
  canManageJoinRequests,
  deriveJoinRequestId,
  findMatchingServantForJoinRequest,
  formatJoinRequestTimestamp,
  getJoinRequestStatusLabel,
  sha256Hex,
  validateJoinRequestInput,
} from './servantJoinRequestLogic.ts';

test('J1. Pure SHA-256 matches Node crypto SHA-256 standard vectors', () => {
  for (const sample of ['', 'abc', 'servant@gmail.com', 'كنيسة العذراء كفر أسعد']) {
    const expected = crypto.createHash('sha256').update(sample, 'utf8').digest('hex');
    assert.equal(sha256Hex(sample), expected);
  }
});

test('J2. deriveJoinRequestId produces normalized, Firestore-safe deterministic IDs', () => {
  const idA = deriveJoinRequestId('  New.Servant@Gmail.COM ');
  const idB = deriveJoinRequestId('new.servant@gmail.com');
  assert.equal(idA, idB);
  assert.match(idA, /^req_[a-f0-9]{48}$/);
  assert.ok(idA.length <= 128);
  assert.equal(deriveJoinRequestId('   '), '');
});

test('J3. validateJoinRequestInput normalizes, validates required fields, and forces pending status', () => {
  const invalidName = validateJoinRequestInput({
    fullName: 'أ',
    phone: '01234567890',
    email: 'servant@gmail.com',
  });
  assert.equal(invalidName.valid, false);

  const invalidPhone = validateJoinRequestInput({
    fullName: 'بيشوي سامي',
    phone: '123',
    email: 'servant@gmail.com',
  });
  assert.equal(invalidPhone.valid, false);

  const invalidEmail = validateJoinRequestInput({
    fullName: 'بيشوي سامي',
    phone: '01234567890',
    email: 'not-an-email',
  });
  assert.equal(invalidEmail.valid, false);

  const validMinimal = validateJoinRequestInput({
    fullName: '  بيشوي   سامي  ',
    phone: ' 01234567890 ',
    email: '  Beshoy.Samy@GMAIL.com ',
    requestedStageOrService: '   ',
  });
  assert.equal(validMinimal.valid, true);
  if (validMinimal.valid) {
    assert.equal(validMinimal.payload.fullName, 'بيشوي سامي');
    assert.equal(validMinimal.payload.phone, '01234567890');
    assert.equal(validMinimal.payload.email, 'beshoy.samy@gmail.com');
    assert.equal(validMinimal.payload.status, 'pending');
    assert.equal('requestedStageOrService' in validMinimal.payload, false);
    assert.equal(validMinimal.payload.id, deriveJoinRequestId('beshoy.samy@gmail.com'));
  }

  const validWithStage = validateJoinRequestInput({
    fullName: 'مارينا نبيل',
    phone: '01122334455',
    email: 'marina@gmail.com',
    requestedStageOrService: 'أولى ابتدائي',
  });
  assert.equal(validWithStage.valid, true);
  if (validWithStage.valid) {
    assert.equal(validWithStage.payload.requestedStageOrService, 'أولى ابتدائي');
  }
});

test('J4. Admin authorization check and WhatsApp link format', () => {
  const admin: User = {
    id: 'a1',
    name: 'المشرف',
    username: 'admin',
    role: 'admin',
    phone: '010',
    assignedStageIds: [],
    isActive: true,
    createdAt: '2026-01-01',
  };
  const activeServant: User = { ...admin, id: 's1', role: 'servant' };
  const inactiveAdmin: User = { ...admin, id: 'a2', isActive: false };

  assert.equal(canManageJoinRequests(admin), true);
  assert.equal(canManageJoinRequests(activeServant), false);
  assert.equal(canManageJoinRequests(inactiveAdmin), false);
  assert.equal(canManageJoinRequests(null), false);

  assert.equal(ADMIN_WHATSAPP_URL, 'https://wa.me/201207144317');
  assert.equal(getJoinRequestStatusLabel('pending'), 'قيد المراجعة');
  assert.equal(getJoinRequestStatusLabel('approved'), 'تم الاعتماد');
  assert.equal(getJoinRequestStatusLabel('rejected'), 'مرفوض');
});

test('J5. findMatchingServantForJoinRequest detects existing accounts/people to avoid duplicates', () => {
  const request: ServantJoinRequest = {
    id: deriveJoinRequestId('kirollos@gmail.com'),
    fullName: 'كيرلس صبحي',
    phone: '01299998888',
    email: 'kirollos@gmail.com',
    requestedStageOrService: 'مرحلة إعدادي',
    status: 'pending',
    createdAt: '2026-11-24T10:00:00Z',
  };

  const existingByEmail: User = {
    id: 'u_email',
    name: 'كيرلس صبحي',
    username: 'user_998888',
    role: 'servant',
    phone: '01299998888',
    email: 'Kirollos@Gmail.com',
    assignedStageIds: ['stage_prep'],
    isActive: true,
    createdAt: '2026-01-01',
  };

  const existingByPhone: User = {
    id: 'u_phone',
    name: 'كيرلس صبحي',
    username: 'user_phone',
    role: 'servant',
    phone: '+20 129 999 8888',
    email: '',
    assignedStageIds: ['stage_prep'],
    isActive: true,
    createdAt: '2026-01-01',
  };

  const person: Person = {
    id: 'per_1',
    fullName: 'كيرلس صبحي',
    phone: '01299998888',
    createdAt: '2026-01-01',
  };

  const emailMatch = findMatchingServantForJoinRequest(request, [existingByEmail], [person]);
  assert.equal(emailMatch.existingUserByEmail?.id, 'u_email');
  assert.equal(emailMatch.existingPersonByPhone?.id, 'per_1');

  const phoneMatch = findMatchingServantForJoinRequest(request, [existingByPhone], [person]);
  assert.equal(phoneMatch.existingUserByEmail, undefined);
  assert.equal(phoneMatch.existingUserByPhone?.id, 'u_phone');
  assert.equal(phoneMatch.existingPersonByPhone?.id, 'per_1');
});

test('J6. formatJoinRequestTimestamp formats Timestamp objects, seconds maps, and ISO strings safely', () => {
  assert.notEqual(formatJoinRequestTimestamp('2026-11-24T12:00:00Z'), '—');
  assert.notEqual(
    formatJoinRequestTimestamp({ toDate: () => new Date('2026-11-24T12:00:00Z') }),
    '—'
  );
  assert.notEqual(formatJoinRequestTimestamp({ seconds: 1795520000 }), '—');
  assert.equal(formatJoinRequestTimestamp(undefined), '—');
});
