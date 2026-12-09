import type {
  Person,
  ServantJoinRequest,
  ServantJoinRequestStatus,
  User,
} from '../types/church.ts';
import { normalizePhone } from './churchLogic.ts';
import { isValidServantEmail, normalizeServantEmail } from './servantEmailLinking.ts';

export const ADMIN_WHATSAPP_URL = 'https://wa.me/201207144317';

export const JOIN_REQUEST_LIMITS = {
  MIN_FULL_NAME: 2,
  MAX_FULL_NAME: 150,
  MIN_PHONE: 6,
  MAX_PHONE: 30,
  MIN_EMAIL: 5,
  MAX_EMAIL: 150,
  MAX_STAGE_OR_SERVICE: 150,
  MAX_ADMIN_NOTES: 500,
} as const;

export interface JoinRequestFormInput {
  fullName: string;
  phone: string;
  email: string;
  requestedStageOrService?: string;
}

export interface ValidatedJoinRequestPayload {
  id: string;
  fullName: string;
  phone: string;
  email: string;
  requestedStageOrService?: string;
  status: 'pending';
}

export type JoinRequestValidationResult =
  | { valid: true; payload: ValidatedJoinRequestPayload }
  | { valid: false; error: string };

/**
 * Pure synchronous UTF-8 SHA-256 hex digest (FIPS 180-4) so deterministic IDs
 * work identically in browsers (even non-secure dev contexts) and Node unit tests.
 */
export function sha256Hex(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);
  const H = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);

  const bitLen = bytes.length * 8;
  const totalLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(totalLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  const highBits = Math.floor(bitLen / 0x100000000);
  const lowBits = bitLen >>> 0;
  view.setUint32(totalLen - 8, highBits, false);
  view.setUint32(totalLen - 4, lowBits, false);

  const W = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < totalLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      W[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(W[i - 15], 7) ^ rotr(W[i - 15], 18) ^ (W[i - 15] >>> 3);
      const s1 = rotr(W[i - 2], 17) ^ rotr(W[i - 2], 19) ^ (W[i - 2] >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
    }

    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i] + W[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    H[0] = (H[0] + a) >>> 0;
    H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0;
    H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0;
    H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0;
    H[7] = (H[7] + h) >>> 0;
  }

  return Array.from(H, (word) => word.toString(16).padStart(8, '0')).join('');
}

/**
 * Generates a Firestore-safe deterministic document ID (`^[a-zA-Z0-9_-]+$`, <= 128 chars)
 * from a normalized Google email address so duplicate requests for the same email
 * collide at the database boundary without giving visitors collection read permissions.
 */
export function deriveJoinRequestId(email: string): string {
  const normalized = normalizeServantEmail(email);
  if (!normalized) return '';
  return `req_${sha256Hex(normalized).slice(0, 48)}`;
}

/**
 * Normalizes and validates prospective servant join request inputs synchronously
 * matching Firestore rules bounds identically.
 */
export function validateJoinRequestInput(
  input: JoinRequestFormInput
): JoinRequestValidationResult {
  const fullName = (input.fullName || '').trim().replace(/\s+/g, ' ');
  const phone = (input.phone || '').trim();
  const normalizedEmail = normalizeServantEmail(input.email);
  const requestedStageOrService = (input.requestedStageOrService || '').trim().replace(/\s+/g, ' ');

  if (fullName.length < JOIN_REQUEST_LIMITS.MIN_FULL_NAME) {
    return { valid: false, error: 'يرجى إدخال الاسم بالكامل.' };
  }
  if (fullName.length > JOIN_REQUEST_LIMITS.MAX_FULL_NAME) {
    return { valid: false, error: 'الاسم المدخل طويل جدًا (الحد الأقصى 150 حرفًا).' };
  }

  const phoneDigits = normalizePhone(phone);
  if (
    phone.length < JOIN_REQUEST_LIMITS.MIN_PHONE ||
    phoneDigits.length < JOIN_REQUEST_LIMITS.MIN_PHONE
  ) {
    return { valid: false, error: 'يرجى إدخال رقم هاتف صحيح للتواصل.' };
  }
  if (phone.length > JOIN_REQUEST_LIMITS.MAX_PHONE) {
    return { valid: false, error: 'رقم الهاتف طويل جدًا (الحد الأقصى 30 حرفًا).' };
  }

  if (
    normalizedEmail.length < JOIN_REQUEST_LIMITS.MIN_EMAIL ||
    !isValidServantEmail(normalizedEmail)
  ) {
    return {
      valid: false,
      error: 'يرجى إدخال البريد الإلكتروني الصحيح الخاص بحساب Google (مثال: name@gmail.com).',
    };
  }

  if (requestedStageOrService.length > JOIN_REQUEST_LIMITS.MAX_STAGE_OR_SERVICE) {
    return {
      valid: false,
      error: 'وصف المرحلة أو الخدمة طويل جدًا (الحد الأقصى 150 حرفًا).',
    };
  }

  const id = deriveJoinRequestId(normalizedEmail);
  return {
    valid: true,
    payload: {
      id,
      fullName,
      phone,
      email: normalizedEmail,
      ...(requestedStageOrService ? { requestedStageOrService } : {}),
      status: 'pending',
    },
  };
}

export function canManageJoinRequests(user: User | null | undefined): boolean {
  return Boolean(user && user.role === 'admin' && user.isActive === true);
}

export interface JoinRequestMatchResult {
  existingUserByEmail?: User;
  existingUserByPhone?: User;
  existingPersonByPhone?: Person;
}

/**
 * Finds existing servant accounts or central people records matching a join request
 * so the Admin links or updates existing accounts cleanly instead of creating duplicates.
 */
export function findMatchingServantForJoinRequest(
  request: ServantJoinRequest,
  users: User[],
  people: Person[]
): JoinRequestMatchResult {
  const reqEmail = normalizeServantEmail(request.email);
  const reqPhoneDigits = normalizePhone(request.phone);

  const existingUserByEmail = reqEmail
    ? users.find((u) => normalizeServantEmail(u.email) === reqEmail)
    : undefined;

  const existingUserByPhone =
    !existingUserByEmail && reqPhoneDigits.length >= 6
      ? users.find((u) => {
          const d = normalizePhone(u.phone);
          return d.length >= 6 && d === reqPhoneDigits;
        })
      : undefined;

  const existingPersonByPhone =
    reqPhoneDigits.length >= 6
      ? people.find((p) => {
          const d = normalizePhone(p.phone);
          const d2 = normalizePhone(p.secondaryPhone);
          return (
            (d.length >= 6 && d === reqPhoneDigits) ||
            (d2.length >= 6 && d2 === reqPhoneDigits)
          );
        })
      : undefined;

  return {
    existingUserByEmail,
    existingUserByPhone,
    existingPersonByPhone,
  };
}

/**
 * Formats Firestore Timestamp, `{ seconds }` JSON-like objects, or ISO strings safely to Arabic date label.
 */
export function formatJoinRequestTimestamp(ts: unknown): string {
  if (!ts) return '—';
  let date: Date | null = null;
  if (typeof ts === 'string' || typeof ts === 'number') {
    const parsed = new Date(ts);
    if (!Number.isNaN(parsed.getTime())) date = parsed;
  } else if (typeof ts === 'object') {
    const obj = ts as { toDate?: () => Date; seconds?: number };
    if (typeof obj.toDate === 'function') {
      const parsed = obj.toDate();
      if (!Number.isNaN(parsed.getTime())) date = parsed;
    } else if (typeof obj.seconds === 'number') {
      const parsed = new Date(obj.seconds * 1000);
      if (!Number.isNaN(parsed.getTime())) date = parsed;
    }
  }
  if (!date) return '—';
  return date.toLocaleDateString('ar-EG', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function getJoinRequestStatusLabel(status: ServantJoinRequestStatus): string {
  switch (status) {
    case 'pending':
      return 'قيد المراجعة';
    case 'approved':
      return 'تم الاعتماد';
    case 'rejected':
      return 'مرفوض';
  }
}
