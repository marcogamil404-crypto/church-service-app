import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isFirebaseHostingDomain,
  isSameOriginAuthProxyEligible,
  resolveRuntimeAuthDomain,
} from './authDomainLogic.ts';

const DEFAULT_AUTH_DOMAIN = 'speedy-tooling-v2w8r.firebaseapp.com';

test('AD1. resolveRuntimeAuthDomain uses same-origin host on AI Studio HTTPS dev and pre domains', () => {
  assert.equal(
    resolveRuntimeAuthDomain(DEFAULT_AUTH_DOMAIN, {
      protocol: 'https:',
      host: 'ais-dev-jxgjwumxluqmf63gvnrmud-569540264063.europe-west2.run.app',
    }),
    'ais-dev-jxgjwumxluqmf63gvnrmud-569540264063.europe-west2.run.app'
  );

  assert.equal(
    resolveRuntimeAuthDomain(DEFAULT_AUTH_DOMAIN, {
      protocol: 'https:',
      host: 'ais-pre-jxgjwumxluqmf63gvnrmud-569540264063.europe-west2.run.app',
    }),
    'ais-pre-jxgjwumxluqmf63gvnrmud-569540264063.europe-west2.run.app'
  );
});

test('AD2. resolveRuntimeAuthDomain falls back to configured authDomain on plain HTTP localhost or missing location', () => {
  assert.equal(
    resolveRuntimeAuthDomain(DEFAULT_AUTH_DOMAIN, {
      protocol: 'http:',
      host: 'localhost:3000',
    }),
    DEFAULT_AUTH_DOMAIN
  );
  assert.equal(resolveRuntimeAuthDomain(DEFAULT_AUTH_DOMAIN, null), DEFAULT_AUTH_DOMAIN);
  assert.equal(
    resolveRuntimeAuthDomain(DEFAULT_AUTH_DOMAIN, { protocol: 'https:', host: '' }),
    DEFAULT_AUTH_DOMAIN
  );
});

test('AD3. isSameOriginAuthProxyEligible and isFirebaseHostingDomain handle edge inputs accurately', () => {
  assert.equal(
    isSameOriginAuthProxyEligible({ protocol: 'HTTPS:', host: 'example.com:8443' }),
    true
  );
  assert.equal(
    isSameOriginAuthProxyEligible({ protocol: 'http:', host: '127.0.0.1:3000' }),
    false
  );
  assert.equal(isFirebaseHostingDomain('speedy-tooling-v2w8r.firebaseapp.com'), true);
  assert.equal(isFirebaseHostingDomain('speedy-tooling-v2w8r.web.app'), true);
  assert.equal(
    isFirebaseHostingDomain('ais-dev-jxgjwumxluqmf63gvnrmud-569540264063.europe-west2.run.app'),
    false
  );
});
