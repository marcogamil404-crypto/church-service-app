import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isEmbeddedIframeContext,
  mapGoogleAuthErrorToArabic,
} from './authRedirectLogic';

test('G1. isEmbeddedIframeContext detects top-level vs iframe vs cross-origin SecurityError', () => {
  const sameObj = {};
  assert.equal(isEmbeddedIframeContext({ self: sameObj, top: sameObj }), false);
  assert.equal(isEmbeddedIframeContext({ self: {}, top: {} }), true);

  const crossOriginMock = {
    self: {},
    get top(): unknown {
      throw new DOMException('Blocked a frame with origin', 'SecurityError');
    },
  };
  assert.equal(isEmbeddedIframeContext(crossOriginMock), true);
  assert.equal(isEmbeddedIframeContext(null), false);
});

test('G2. mapGoogleAuthErrorToArabic surfaces accurate redirect diagnostics and never popup-closed copy', () => {
  const domainMsg = mapGoogleAuthErrorToArabic(
    { code: 'auth/unauthorized-domain' },
    'ais-dev-example.run.app'
  );
  assert.match(domainMsg, /Authorized Domains/);
  assert.match(domainMsg, /ais-dev-example\.run\.app/);
  assert.doesNotMatch(domainMsg, /تم إغلاق نافذة تسجيل الدخول/);

  const stateMsg = mapGoogleAuthErrorToArabic({ code: 'auth/missing-initial-state' });
  assert.match(stateMsg, /iframe|نافذة متصفح مستقلة/);
  assert.doesNotMatch(stateMsg, /تم إغلاق نافذة تسجيل الدخول/);

  const cancelMsg = mapGoogleAuthErrorToArabic({ code: 'auth/redirect-cancelled-by-user' });
  assert.match(cancelMsg, /تم إلغاء عملية تسجيل الدخول/);

  const disabledMsg = mapGoogleAuthErrorToArabic({ code: 'auth/operation-not-allowed' });
  assert.match(disabledMsg, /Sign-in method/);
});
