import React, { useState } from 'react';
import { useChurch } from '../context/ChurchContext.tsx';
import { submitServantJoinRequestToFirestore } from '../services/churchFirestore.ts';
import { isEmbeddedIframeContext } from '../utils/authRedirectLogic.ts';
import { ADMIN_WHATSAPP_URL, validateJoinRequestInput } from '../utils/servantJoinRequestLogic.ts';
import { CopticCross } from './CopticCross.tsx';
import {
  Mail,
  User as UserIcon,
  Phone,
  Layers,
  X,
  AlertCircle,
  Loader2,
  CheckCircle,
  Info,
  ExternalLink,
  Send,
} from 'lucide-react';

interface LoginModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const LoginModal: React.FC<LoginModalProps> = ({ isOpen, onClose }) => {
  const {
    signInWithGoogleHandler,
    authError,
    setAuthError,
  } = useChurch();

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [requestedStageOrService, setRequestedStageOrService] = useState('');
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [isSubmittingRequest, setIsSubmittingRequest] = useState(false);
  const [requestSuccessMessage, setRequestSuccessMessage] = useState<string | null>(null);
  const [requestErrorMessage, setRequestErrorMessage] = useState<string | null>(null);

  if (!isOpen) return null;

  const inIframe = isEmbeddedIframeContext();
  const standaloneUrl = typeof window !== 'undefined' ? window.location.href : '/';

  const handleGoogleSignIn = async () => {
    setIsGoogleLoading(true);
    setRequestErrorMessage(null);
    try {
      await signInWithGoogleHandler();
    } catch (e: any) {
      if (e?.message !== 'iframe_redirect_blocked') {
        console.error('Google Sign-In redirect initiation failed in LoginModal:', e);
      }
      setIsGoogleLoading(false);
    }
  };

  const handleJoinRequestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setRequestErrorMessage(null);
    setRequestSuccessMessage(null);
    setAuthError(null);

    const validation = validateJoinRequestInput({
      fullName,
      phone,
      email,
      requestedStageOrService,
    });

    if (!validation.valid) {
      setRequestErrorMessage(validation.error);
      return;
    }

    setIsSubmittingRequest(true);
    try {
      await submitServantJoinRequestToFirestore({
        fullName,
        phone,
        email,
        requestedStageOrService,
      });
      setFullName('');
      setPhone('');
      setEmail('');
      setRequestedStageOrService('');
      setRequestSuccessMessage(
        'تم إرسال طلب الانضمام بنجاح. طلبك الآن «قيد المراجعة» ويتطلب موافقة المشرف العام وتفعيل حسابك قبل تسجيل الدخول بحساب Google.'
      );
    } catch (err: any) {
      setRequestErrorMessage(err?.message || 'تعذر إرسال طلب الانضمام حاليًا.');
    } finally {
      setIsSubmittingRequest(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="login-modal-title"
      dir="rtl"
    >
      <div className="relative w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden text-right animate-in fade-in zoom-in-95 duration-150">
        {/* Top Header */}
        <div className="bg-gradient-to-r from-slate-900 via-slate-800 to-slate-900 p-6 text-white text-center relative border-b border-amber-600/30">
          <button
            type="button"
            onClick={() => {
              setAuthError(null);
              onClose();
            }}
            className="absolute left-4 top-4 text-slate-400 hover:text-white p-1 rounded-lg"
            aria-label="إغلاق نافذة الدخول"
          >
            <X className="w-5 h-5" />
          </button>

          <div className="w-14 h-14 mx-auto rounded-full bg-slate-800 border-2 border-amber-500/40 flex items-center justify-center shadow-lg mb-3">
            <CopticCross size={32} variant="gold" />
          </div>

          <h2 id="login-modal-title" className="text-lg font-bold text-amber-100">
            تسجيل الدخول لمنظومة الخدمة
          </h2>
          <p className="text-xs text-amber-300/80 mt-1">
            كنيسة العذراء والملاك كفر أسعد
          </p>
        </div>

        {/* Body */}
        <div className="p-6 max-h-[82vh] overflow-y-auto space-y-5">
          {authError && (
            <div
              role="alert"
              className="p-3 rounded-xl border bg-red-50 border-red-200 text-red-700 flex items-start space-x-2.5 space-x-reverse text-xs font-semibold"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
              <span>{authError}</span>
            </div>
          )}

          {inIframe && (
            <div className="p-3 rounded-xl bg-sky-50 border border-sky-200 text-xs text-sky-950 space-y-2">
              <p className="font-semibold leading-relaxed">
                أنت تتصفح التطبيق حاليًا داخل إطار المعاينة (iframe)، والذي تمنع Google فتح صفحة مصادقة التحويل بداخله. لإتمام الدخول بحساب Google، افتح التطبيق في نافذة مستقلة:
              </p>
              <a
                href={standaloneUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full py-2 px-3 rounded-lg bg-sky-700 hover:bg-sky-800 text-white font-bold flex items-center justify-center gap-2 transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>فتح التطبيق في نافذة مستقلة</span>
              </a>
            </div>
          )}

          {/* Section 1: Google Sign-In */}
          <section className="space-y-2.5" aria-labelledby="google-signin-heading">
            <h3 id="google-signin-heading" className="text-sm font-bold text-slate-900">
              تسجيل الدخول باستخدام Google
            </h3>

            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={isGoogleLoading || isSubmittingRequest}
              className="w-full py-3 px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 font-bold text-xs shadow-sm transition-all flex items-center justify-center gap-2.5 disabled:opacity-60"
            >
              {isGoogleLoading ? (
                <Loader2 className="w-4 h-4 animate-spin text-amber-600" />
              ) : (
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                  />
                </svg>
              )}
              <span>متابعة باستخدام Google</span>
            </button>

            <p className="text-[11px] text-slate-500 leading-relaxed">
              يقتصر الدخول عبر Google على الخدام والمسؤولين المعتمدين مسبقًا في المنظومة.
            </p>
          </section>

          {/* Divider */}
          <div className="relative flex items-center py-0.5">
            <div className="flex-grow border-t border-slate-200"></div>
            <span className="flex-shrink mx-3 text-slate-400 text-[11px] font-semibold">
              أو
            </span>
            <div className="flex-grow border-t border-slate-200"></div>
          </div>

          {/* Section 2: New Servant Join Request */}
          <section className="space-y-3" aria-labelledby="join-request-heading">
            <div>
              <h3 id="join-request-heading" className="text-sm font-bold text-slate-900">
                طلب تسجيل دخول لخادم جديد
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5 leading-relaxed">
                أرسل بياناتك لمراجعتها واعتماد حسابك من المشرف العام قبل الدخول بحساب Google.
              </p>
            </div>

            {requestSuccessMessage && (
              <div
                role="status"
                className="p-3 rounded-xl border bg-emerald-50 border-emerald-200 text-emerald-800 flex items-start space-x-2.5 space-x-reverse text-xs font-semibold leading-relaxed"
              >
                <CheckCircle className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
                <span>{requestSuccessMessage}</span>
              </div>
            )}

            {requestErrorMessage && (
              <div
                role="alert"
                className="p-3 rounded-xl border bg-red-50 border-red-200 text-red-700 flex items-start space-x-2.5 space-x-reverse text-xs font-semibold leading-relaxed"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                <span>{requestErrorMessage}</span>
              </div>
            )}

            <form onSubmit={handleJoinRequestSubmit} className="space-y-3" noValidate>
              <div>
                <label htmlFor="join-req-fullname" className="block text-xs font-bold text-slate-700 mb-1">
                  الاسم بالكامل <span className="text-red-500">*</span>
                </label>
                <div className="relative">
                  <input
                    id="join-req-fullname"
                    type="text"
                    required
                    maxLength={150}
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="مثال: بيشوي سامي مجدي"
                    className="w-full pl-3 pr-9 py-2 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-amber-500 outline-none"
                  />
                  <UserIcon className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-2.5" />
                </div>
              </div>

              <div>
                <label htmlFor="join-req-phone" className="block text-xs font-bold text-slate-700 mb-1">
                  رقم الهاتف <span className="text-red-500">*</span>
                </label>
                <div className="relative">
                  <input
                    id="join-req-phone"
                    type="tel"
                    required
                    maxLength={30}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="01xxxxxxxxx"
                    className="w-full pl-3 pr-9 py-2 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-amber-500 outline-none text-left font-mono"
                    dir="ltr"
                  />
                  <Phone className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-2.5" />
                </div>
              </div>

              <div>
                <label htmlFor="join-req-email" className="block text-xs font-bold text-slate-700 mb-1">
                  البريد الإلكتروني الخاص بحساب Google <span className="text-red-500">*</span>
                </label>
                <div className="relative">
                  <input
                    id="join-req-email"
                    type="email"
                    required
                    maxLength={150}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@gmail.com"
                    className="w-full pl-3 pr-9 py-2 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-amber-500 outline-none font-mono text-left"
                    dir="ltr"
                  />
                  <Mail className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-2.5" />
                </div>
              </div>

              <div>
                <label htmlFor="join-req-stage" className="block text-xs font-bold text-slate-700 mb-1">
                  المرحلة أو الخدمة التي يخدم بها <span className="text-slate-400 font-normal">(اختياري)</span>
                </label>
                <div className="relative">
                  <input
                    id="join-req-stage"
                    type="text"
                    maxLength={150}
                    value={requestedStageOrService}
                    onChange={(e) => setRequestedStageOrService(e.target.value)}
                    placeholder="مثال: مرحلة ابتدائي / إعدادي / ثانوي"
                    className="w-full pl-3 pr-9 py-2 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-amber-500 outline-none"
                  />
                  <Layers className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-2.5" />
                </div>
              </div>

              <button
                type="submit"
                disabled={isSubmittingRequest || isGoogleLoading}
                className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-amber-600 to-amber-700 hover:from-amber-700 hover:to-amber-800 text-white font-bold text-xs shadow-md transition-all flex items-center justify-center gap-2 disabled:opacity-60"
              >
                {isSubmittingRequest ? (
                  <Loader2 className="w-4 h-4 animate-spin text-white" />
                ) : (
                  <Send className="w-3.5 h-3.5" />
                )}
                <span>إرسال طلب الانضمام</span>
              </button>
            </form>
          </section>

          {/* Footer: Security Note & WhatsApp Admin Link */}
          <div className="pt-3 border-t border-slate-100 space-y-2.5">
            <div className="flex items-start gap-1.5 text-[11px] text-slate-500">
              <Info className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
              <span>
                إرسال الطلب لا ينشئ حسابًا تلقائيًا؛ بل يتطلب مراجعة وموافقة المشرف العام لحماية بيانات المخدومين.
              </span>
            </div>

            <p className="text-xs text-slate-700 text-center pt-1 font-medium">
              للتواصل مع المشرف{' '}
              <a
                href={ADMIN_WHATSAPP_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="font-bold text-amber-700 hover:text-amber-800 underline underline-offset-4"
              >
                اضغط هنا
              </a>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
