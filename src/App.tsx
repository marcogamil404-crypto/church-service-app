/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { Suspense, useEffect, useState } from 'react';
import { DeviceGateScreen } from './components/DeviceGateScreen.tsx';
import { PWAUpdateBanner } from './components/PWAUpdateBanner.tsx';
import {
  attemptBootPersistenceWipe,
  getLocalCacheState,
} from './services/deviceSession.ts';
import { evaluateBootGate } from './utils/deviceSessionLogic.ts';

// Lazy-loaded directly (after fail-closed wipe check) using fixed personal mode.
const AuthenticatedApp = React.lazy(() => import('./AuthenticatedApp.tsx'));

export default function App() {
  const [cacheState, setCacheState] = useState(() => getLocalCacheState());

  const gateDecision = evaluateBootGate('personal', false, cacheState);

  // If boot starts with wipe_pending, automatically attempt wipe once BEFORE loading Firebase Auth/App
  useEffect(() => {
    if (gateDecision !== 'blocked_wipe_pending') return;
    let active = true;
    attemptBootPersistenceWipe().then(() => {
      if (active) {
        setCacheState(getLocalCacheState());
      }
    });
    return () => {
      active = false;
    };
  }, [gateDecision]);

  const handleRetryWipe = async () => {
    await attemptBootPersistenceWipe();
    setCacheState(getLocalCacheState());
  };

  return (
    <>
      {gateDecision === 'blocked_wipe_pending' ? (
        <DeviceGateScreen
          cacheState={cacheState}
          onRetryWipe={handleRetryWipe}
        />
      ) : (
        <Suspense
          fallback={
            <div
              className="min-h-screen flex items-center justify-center bg-slate-100 p-6 font-sans"
              dir="rtl"
            >
              <div className="text-center">
                <div
                  className="mx-auto mb-4 h-10 w-10 animate-spin rounded-full border-4 border-slate-300 border-t-slate-800"
                  aria-label="جاري تهيئة المنظومة"
                />
                <p className="text-slate-700 font-semibold text-sm">
                  جاري تهيئة المنظومة وفق إعدادات الجهاز...
                </p>
              </div>
            </div>
          }
        >
          <AuthenticatedApp />
        </Suspense>
      )}
      <PWAUpdateBanner />
    </>
  );
}
