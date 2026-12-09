import type { User } from '../types/church.ts';

export const BOOTSTRAPPED_ADMIN_EMAIL = 'marcogamil404@gmail.com';
export const BOOTSTRAPPED_ADMIN_UID = 'hD1bLpWVMtSGpue8GQVUSsg6kWM2';

export interface AuthLinkRecord {
  authUid: string;
  userId: string;
  linkedAt: string;
}

export type ServantEmailFilterMode = 'all' | 'linked' | 'unlinked_email' | 'pending';

/**
 * Normalizes an email address to trimmed lowercase.
 */
export function normalizeServantEmail(email?: string | null): string {
  if (!email || typeof email !== 'string') return '';
  return email.trim().toLowerCase();
}

/**
 * Validates standard email syntax and schema maxLength (150).
 */
export function isValidServantEmail(email?: string | null): boolean {
  const normalized = normalizeServantEmail(email);
  if (!normalized || normalized.length > 150) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normalized);
}

/**
 * Checks whether assigning `candidateEmail` to a servant conflicts with another user document.
 */
export function findEmailDuplicateInUsers(
  users: User[],
  candidateEmail?: string | null,
  excludeUserId?: string
): {
  hasDuplicate: boolean;
  conflictingUser?: User;
  isPendingDuplicateOnly?: boolean;
  message?: string;
} {
  const normalized = normalizeServantEmail(candidateEmail);
  if (!normalized) {
    return { hasDuplicate: false };
  }

  const conflictingUser = users.find(
    (u) => u && u.id !== excludeUserId && normalizeServantEmail(u.email) === normalized
  );

  if (!conflictingUser) {
    return { hasDuplicate: false };
  }

  const isPendingDuplicateOnly =
    conflictingUser.isActive === false &&
    conflictingUser.role === 'servant' &&
    (!conflictingUser.assignedStageIds || conflictingUser.assignedStageIds.length === 0) &&
    (!conflictingUser.assignedClassIds || conflictingUser.assignedClassIds.length === 0);

  const statusText = conflictingUser.isActive ? 'حساب مفعّل' : 'طلب بانتظار الاعتماد';
  const message = isPendingDuplicateOnly
    ? `البريد الإلكتروني (${normalized}) مستخدم حاليًا في طلب انتظار اعتماد غير مفعّل باسم «${conflictingUser.name}» (@${conflictingUser.username}). يرجى حذف طلب الانتظار المكرر أولًا أو ربطه من قائمة الانتظار لمنع التكرار.`
    : `البريد الإلكتروني (${normalized}) مسجل بالفعل لحساب آخر: «${conflictingUser.name}» (@${conflictingUser.username} - ${statusText}). لا يمكن تكرار نفس البريد لأكثر من خادم.`;

  return {
    hasDuplicate: true,
    conflictingUser,
    isPendingDuplicateOnly,
    message,
  };
}

/**
 * Finds all normalized emails shared by 2+ user documents (for Admin conflict visibility).
 */
export function detectAllEmailDuplicates(users: User[]): Map<string, User[]> {
  const byEmail = new Map<string, User[]>();
  for (const user of users) {
    const email = normalizeServantEmail(user?.email);
    if (!email) continue;
    const list = byEmail.get(email) || [];
    list.push(user);
    byEmail.set(email, list);
  }
  const duplicates = new Map<string, User[]>();
  for (const [email, list] of byEmail.entries()) {
    if (list.length > 1) {
      duplicates.set(email, list);
    }
  }
  return duplicates;
}

/**
 * Filters users by name, username, phone, or email, plus optional linking filter.
 */
export function filterServantsList(
  users: User[],
  searchTerm: string,
  filterMode: ServantEmailFilterMode = 'all'
): User[] {
  const q = (searchTerm || '').trim().toLowerCase();

  return users.filter((u) => {
    if (!u) return false;

    const email = normalizeServantEmail(u.email);
    if (filterMode === 'linked' && !email) return false;
    if (filterMode === 'unlinked_email' && Boolean(email)) return false;
    if (filterMode === 'pending' && u.isActive) return false;

    if (!q) return true;

    const haystacks = [
      (u.name || '').toLowerCase(),
      (u.username || '').toLowerCase(),
      (u.phone || '').toLowerCase(),
      email,
    ];
    return haystacks.some((h) => h.includes(q));
  });
}

export interface ResolveAccountLinkingInput {
  authUid: string;
  authEmail?: string | null;
  emailVerified: boolean;
  directUserDoc: User | null;
  authLinkDoc: AuthLinkRecord | null;
  linkedTargetDoc: User | null;
  emailMatchedDocs: User[];
}

export type AccountLinkingPlan =
  | { action: 'error_unverified_email'; email: string; message: string }
  | {
      action: 'error_conflict';
      reason:
        | 'multiple_profiles'
        | 'auth_uid_mismatch'
        | 'auth_link_mismatch'
        | 'admin_auto_link_blocked';
      message: string;
      conflictingIds?: string[];
    }
  | { action: 'error_disabled'; profile: User; message: string }
  | { action: 'error_stale_link'; message: string }
  | {
      action: 'login_linked';
      targetProfile: User;
      needsAuthLinkWrite: boolean;
      needsUserBindWrite: boolean;
      supersededPendingDocId?: string;
    }
  | { action: 'login_direct'; targetProfile: User; isAdminBootstrap: boolean }
  | { action: 'bootstrap_admin' }
  | { action: 'error_unregistered'; normalizedEmail: string; message: string };

/**
 * Pure deterministic login & profile-binding decision engine.
 * Guarantees:
 * - Never auto-links using unverified Firebase Auth email.
 * - Never grants `admin` role via email matching.
 * - Never activates a disabled account (`isActive === false`).
 * - Detects multi-profile email conflicts and refuses arbitrary selection.
 * - Preserves pre-existing servant Document ID (`u_...`), `personId`, stages & classes.
 * - Safely resolves a legacy self-created inactive pending duplicate when an active approved profile matches the verified email.
 * - Idempotent across repeated logins and multiple devices.
 */
export function resolveServantAccountLinkingPlan(
  input: ResolveAccountLinkingInput
): AccountLinkingPlan {
  const {
    authUid,
    authEmail,
    emailVerified,
    directUserDoc,
    authLinkDoc,
    linkedTargetDoc,
    emailMatchedDocs,
  } = input;

  const normalizedEmail = normalizeServantEmail(authEmail);
  const isBootstrappedAdmin =
    authUid === BOOTSTRAPPED_ADMIN_UID ||
    (normalizedEmail === BOOTSTRAPPED_ADMIN_EMAIL && emailVerified === true);

  // 1. Bootstrapped primary Admin UID/Email path
  if (isBootstrappedAdmin) {
    if (directUserDoc) {
      return { action: 'login_direct', targetProfile: directUserDoc, isAdminBootstrap: true };
    }
    return { action: 'bootstrap_admin' };
  }

  // 2. If Auth email is NOT verified (e.g., fresh Email/Password account before clicking link)
  if (!emailVerified) {
    // Allow already-active direct UID owner ONLY (legacy pre-approved Email/Password accounts)
    if (directUserDoc && directUserDoc.isActive) {
      return { action: 'login_direct', targetProfile: directUserDoc, isAdminBootstrap: false };
    }
    return {
      action: 'error_unverified_email',
      email: normalizedEmail,
      message:
        'يجب تأكيد بريدك الإلكتروني أولًا عبر رابط التحقق المرسل إلى بريدك قبل ربط الحساب أو تفعيل الدخول. يرجى فتح رسالة التأكيد ثم إعادة المحاولة.',
    };
  }

  // 3. Verified email path — inspect all server matches for `normalizedEmail`
  if (emailMatchedDocs.length > 1) {
    // Check Scenario 5: exactly ONE active pre-registered servant (id !== authUid)
    // AND the ONLY other doc is a self-created inactive pending duplicate (id === authUid)
    const activeNonSelf = emailMatchedDocs.filter((d) => d.isActive && d.id !== authUid);
    const pendingSelf = emailMatchedDocs.filter(
      (d) => d.id === authUid && d.isActive === false && d.role === 'servant'
    );
    const otherDocs = emailMatchedDocs.filter(
      (d) => !activeNonSelf.includes(d) && !pendingSelf.includes(d)
    );

    if (activeNonSelf.length === 1 && pendingSelf.length === 1 && otherDocs.length === 0) {
      const target = activeNonSelf[0];
      if (target.role === 'admin') {
        return {
          action: 'error_conflict',
          reason: 'admin_auto_link_blocked',
          message:
            'لا يمكن ربط حساب تسجيل الدخول تلقائيًا بملف مشرف عام (Admin). يرجى مراجعة أمين الخدمة.',
          conflictingIds: [target.id],
        };
      }
      if (target.authUid && target.authUid !== authUid) {
        return {
          action: 'error_conflict',
          reason: 'auth_uid_mismatch',
          message:
            'ملف هذا الخادم مرتبط بالفعل بحساب دخول آخر. يرجى مراجعة المشرف العام لفصل الارتباط السابق.',
          conflictingIds: [target.id],
        };
      }
      if (authLinkDoc && authLinkDoc.userId !== target.id) {
        return {
          action: 'error_conflict',
          reason: 'auth_link_mismatch',
          message:
            'يوجد تعارض في ربط حساب الدخول الحالي بملف خادم مختلف. يرجى مراجعة المشرف العام.',
          conflictingIds: [authLinkDoc.userId, target.id],
        };
      }
      return {
        action: 'login_linked',
        targetProfile: target,
        needsAuthLinkWrite: !authLinkDoc || authLinkDoc.userId !== target.id,
        needsUserBindWrite: target.authUid !== authUid,
        supersededPendingDocId: pendingSelf[0].id,
      };
    }

    // Strict conflict (Scenario 4): >=2 servant profiles share this email
    return {
      action: 'error_conflict',
      reason: 'multiple_profiles',
      message:
        'يوجد تعارض: هذا البريد الإلكتروني مسجل لأكثر من ملف خادم في قاعدة البيانات. تم إيقاف الدخول لحين مراجعة المشرف العام وتوحيد الملف.',
      conflictingIds: emailMatchedDocs.map((d) => d.id),
    };
  }

  if (emailMatchedDocs.length === 1) {
    const matched = emailMatchedDocs[0];

    // Direct UID doc match (already keyed by authUid)
    if (matched.id === authUid) {
      if (!matched.isActive) {
        return {
          action: 'error_disabled',
          profile: matched,
          message:
            'هذا الحساب معطّل أو بانتظار تفعيل المشرف العام. يرجى مراجعة أمين الخدمة لتفعيل الحساب.',
        };
      }
      return { action: 'login_direct', targetProfile: matched, isAdminBootstrap: false };
    }

    // Cross-document match (pre-registered servant with existing Document ID != authUid)
    if (matched.role === 'admin') {
      return {
        action: 'error_conflict',
        reason: 'admin_auto_link_blocked',
        message:
          'لا يمكن ربط حساب تسجيل الدخول تلقائيًا بملف مشرف عام (Admin). يرجى مراجعة أمين الخدمة.',
        conflictingIds: [matched.id],
      };
    }

    if (matched.authUid && matched.authUid !== authUid) {
      return {
        action: 'error_conflict',
        reason: 'auth_uid_mismatch',
        message:
          'ملف هذا الخادم مرتبط بالفعل بحساب دخول آخر في Firebase Auth. يرجى مراجعة المشرف العام.',
        conflictingIds: [matched.id],
      };
    }

    if (authLinkDoc && authLinkDoc.userId !== matched.id) {
      return {
        action: 'error_conflict',
        reason: 'auth_link_mismatch',
        message:
          'حساب الدخول هذا مرتبط مسبقًا بملف خادم مختلف. يرجى مراجعة المشرف العام لحل التعارض.',
        conflictingIds: [authLinkDoc.userId, matched.id],
      };
    }

    if (!matched.isActive) {
      return {
        action: 'error_disabled',
        profile: matched,
        message:
          'هذا الحساب معطّل حاليًا أو لم يتم تفعيله بعد من المشرف العام. يرجى مراجعة أمين الخدمة.',
      };
    }

    return {
      action: 'login_linked',
      targetProfile: matched,
      needsAuthLinkWrite: !authLinkDoc || authLinkDoc.userId !== matched.id,
      needsUserBindWrite: matched.authUid !== authUid,
    };
  }

  // 4. emailMatchedDocs.length === 0
  // Check if an old authLinkDoc exists whose target email was changed or removed by Admin
  if (authLinkDoc) {
    if (
      !linkedTargetDoc ||
      (normalizeServantEmail(linkedTargetDoc.email) &&
        normalizeServantEmail(linkedTargetDoc.email) !== normalizedEmail) ||
      (linkedTargetDoc.authUid && linkedTargetDoc.authUid !== authUid) ||
      !linkedTargetDoc.authUid
    ) {
      return {
        action: 'error_stale_link',
        message:
          'تم تعديل البريد الإلكتروني المرتبط بهذا الملف أو إلغاء ربطه من قِبل المشرف العام. يرجى مراجعة أمين الخدمة.',
      };
    }
    if (!linkedTargetDoc.isActive) {
      return {
        action: 'error_disabled',
        profile: linkedTargetDoc,
        message:
          'هذا الحساب معطّل أو بانتظار تفعيل المشرف العام. يرجى مراجعة أمين الخدمة لتفعيل الحساب.',
      };
    }
    return {
      action: 'login_linked',
      targetProfile: linkedTargetDoc,
      needsAuthLinkWrite: false,
      needsUserBindWrite: false,
    };
  }

  // Check if user already has a direct UID doc (e.g., previously registered without email or different legacy email)
  if (directUserDoc) {
    if (!directUserDoc.isActive) {
      return {
        action: 'error_disabled',
        profile: directUserDoc,
        message:
          'هذا الحساب معطّل أو بانتظار تفعيل المشرف العام. يرجى مراجعة أمين الخدمة لتفعيل الحساب.',
      };
    }
    return { action: 'login_direct', targetProfile: directUserDoc, isAdminBootstrap: false };
  }

  // 5. No match anywhere -> NEVER auto-create an account; require Admin approval request first
  return {
    action: 'error_unregistered',
    normalizedEmail,
    message:
      'هذا الحساب غير مسجل أو غير معتمد بعد في منظومة الكنيسة. يرجى إرسال «طلب تسجيل دخول لخادم جديد» أولًا وانتظار موافقة المشرف العام قبل تسجيل الدخول بحساب Google.',
  };
}
