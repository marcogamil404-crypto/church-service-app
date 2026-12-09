const REDIRECT_ATTEMPT_KEY = 'church_google_redirect_pending_v1';
const REDIRECT_ATTEMPT_TTL_MS = 5 * 60 * 1000;

/**
 * Detects whether the application is currently rendered inside an embedded iframe
 * (such as AI Studio Preview), where third-party OAuth pages (`accounts.google.com`)
 * cannot be navigated inside the frame due to `X-Frame-Options: DENY`.
 */
export function isEmbeddedIframeContext(
  win?: { self?: unknown; top?: unknown } | null
): boolean {
  const target = win !== undefined ? win : typeof window !== 'undefined' ? window : null;
  if (!target) return false;
  try {
    return target.self !== target.top;
  } catch {
    // Accessing window.top across origins throws SecurityError only inside a cross-origin iframe
    return true;
  }
}

export function markRedirectAttempt(nowMs = Date.now()): void {
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(REDIRECT_ATTEMPT_KEY, String(nowMs));
    }
  } catch {
    // ignore storage restriction
  }
}

export function clearRedirectAttempt(): void {
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem(REDIRECT_ATTEMPT_KEY);
    }
  } catch {
    // ignore storage restriction
  }
}

export function hasRecentRedirectAttempt(nowMs = Date.now()): boolean {
  try {
    if (typeof sessionStorage === 'undefined') return false;
    const raw = sessionStorage.getItem(REDIRECT_ATTEMPT_KEY);
    if (!raw) return false;
    const ts = Number(raw);
    if (!Number.isFinite(ts) || nowMs - ts > REDIRECT_ATTEMPT_TTL_MS || nowMs < ts) {
      sessionStorage.removeItem(REDIRECT_ATTEMPT_KEY);
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Maps Firebase Auth Redirect / OAuth errors to accurate, actionable Arabic messages.
 * Never emits misleading popup-closed errors during a Redirect flow.
 */
export function mapGoogleAuthErrorToArabic(error: unknown, currentHostname?: string): string {
  const code =
    error && typeof error === 'object' && 'code' in error
      ? String((error as { code?: unknown }).code)
      : '';
  const message =
    error && typeof error === 'object' && 'message' in error
      ? String((error as { message?: unknown }).message)
      : '';

  const hostHint = currentHostname ? ` (${currentHostname})` : '';

  switch (code) {
    case 'auth/unauthorized-domain':
      return `النطاق الحالي${hostHint} غير مضاف ضمن النطاقات المصرح بها (Authorized Domains) في Firebase Console -> Authentication -> Settings. يرجى إضافته ثم إعادة المحاولة.`;
    case 'auth/operation-not-allowed':
      return 'موفر تسجيل الدخول بحساب Google غير مفعّل في Firebase Console -> Authentication -> Sign-in method.';
    case 'auth/redirect-cancelled-by-user':
    case 'auth/user-cancelled':
      return 'تم إلغاء عملية تسجيل الدخول من صفحة مصادقة Google قبل إتمامها.';
    case 'auth/redirect-operation-pending':
      return 'توجد عملية تحويل مصادقة قيد التنفيذ بالفعل. يرجى الانتظار أو إعادة تحميل الصفحة.';
    case 'auth/web-storage-unsupported':
    case 'auth/missing-initial-state':
      return 'بيئة المتصفح الحالية لا تسمح بحفظ حالة الجلسة أثناء التحويل (مثل الوضع الخفي الصارم أو التشغيل داخل iframe). يرجى فتح التطبيق في نافذة متصفح مستقلة.';
    case 'auth/network-request-failed':
      return 'تعذر الاتصال بخوادم Google أو Firebase. يرجى التحقق من اتصال الإنترنت والمحاولة مرة أخرى.';
    case 'auth/account-exists-with-different-credential':
      return 'هذا البريد الإلكتروني مسجل بالفعل بطريقة دخول أخرى. يرجى تسجيل الدخول بالطريقة المستخدمة سابقًا.';
    case 'auth/invalid-api-key':
    case 'auth/app-not-authorized':
      return 'إعدادات مشروع Firebase غير مصرح لها على هذا النطاق أو مفتاح التطبيق غير صالح.';
    default:
      if (message && message.toLowerCase().includes('missing initial state')) {
        return 'فُقدت حالة التحويل المؤقتة أثناء العودة من Google بسبب قيود تخزين المتصفح أو التشغيل داخل iframe. يرجى فتح التطبيق في نافذة مستقلة والمحاولة مجددًا.';
      }
      return code
        ? `تعذر إتمام تسجيل الدخول بحساب Google (${code}). تأكد من فتح التطبيق في نافذة مستقلة وإضافة النطاق${hostHint} في Authorized Domains.`
        : 'تعذر إتمام تسجيل الدخول بحساب Google عبر التحويل المباشر. يرجى التأكد من فتح التطبيق في نافذة مستقلة والمحاولة مرة أخرى.';
  }
}
