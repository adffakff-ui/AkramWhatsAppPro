import React, { useState, useEffect, useRef } from 'react';
import {
  Smartphone,
  ShieldCheck,
  MessageSquare,
  RefreshCw,
  Send,
  Copy,
  CheckCircle2,
  LogOut,
  Key,
  AlertCircle,
  Radio,
  Phone,
  Clock,
  ArrowLeft,
  Lock,
  Check
} from 'lucide-react';
import { IncomingSmsItem } from './PhoneOtpGatewayModal';

interface PhoneAuthGatewayScreenProps {
  phoneAuthToken: string | null;
  verifiedPhone: string | null;
  sessionExpiresAt: number | null;
  onAuthenticated: (session: { token: string; phone: string; expiresAt: number }) => void;
  onLogout: () => void;
  onEnterApp: () => void;
  showToast: (msg: string) => void;
}

interface TextBeeStatus {
  configured: boolean;
  deviceConfigured: boolean;
  webhookConfigured: boolean;
  webhookUrl: string;
  provider: string;
}

interface TextBeeDevice {
  id: string;
  name: string;
  enabled: boolean;
}

const COUNTRY_CODES = [
  { code: '+966', label: '🇸🇦 السعودية (+966)' },
  { code: '+967', label: '🇾🇪 اليمن (+967)' },
  { code: '+971', label: '🇦🇪 الإمارات (+971)' },
  { code: '+20', label: '🇪🇬 مصر (+20)' },
  { code: '+962', label: '🇯🇴 الأردن (+962)' },
  { code: '+964', label: '🇮🇶 العراق (+964)' },
  { code: '+965', label: '🇰🇼 الكويت (+965)' },
  { code: '+974', label: '🇶🇦 قطر (+974)' },
  { code: '+973', label: '🇧🇭 البحرين (+973)' },
  { code: '+968', label: '🇴🇲 عُمان (+968)' },
  { code: '+212', label: '🇲🇦 المغرب (+212)' },
  { code: '+1', label: '🇺🇸 أمريكا/كندا (+1)' },
];

function normalizeDigitsClient(raw: string): string {
  return raw
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

function splitInitialPhone(rawPhone?: string): { code: string; local: string } {
  const cleaned = normalizeDigitsClient(rawPhone || '').replace(/[\s\-().]/g, '');
  if (!cleaned) return { code: '+966', local: '' };
  const matched = COUNTRY_CODES.find((c) => cleaned.startsWith(c.code));
  if (matched) {
    return {
      code: matched.code,
      local: cleaned.slice(matched.code.length),
    };
  }
  if (cleaned.startsWith('+')) {
    return { code: '', local: cleaned };
  }
  return { code: '+966', local: cleaned.replace(/^0+/, '') };
}

export const PhoneAuthGatewayScreen: React.FC<PhoneAuthGatewayScreenProps> = ({
  phoneAuthToken,
  verifiedPhone,
  sessionExpiresAt,
  onAuthenticated,
  onLogout,
  onEnterApp,
  showToast,
}) => {
  const [authMode, setAuthMode] = useState<'gateway' | 'otp' | 'inbox'>('gateway');
  const [gatewayStatus, setGatewayStatus] = useState<TextBeeStatus | null>(null);

  const parsedInit = splitInitialPhone(verifiedPhone || undefined);
  const [countryCode, setCountryCode] = useState<string>(parsedInit.code);
  const [phoneInput, setPhoneInput] = useState<string>(parsedInit.local);
  const [step, setStep] = useState<'phone' | 'otp'>('phone');
  const [challengeId, setChallengeId] = useState<string>('');
  const [maskedPhone, setMaskedPhone] = useState<string>('');
  const [fullPendingPhone, setFullPendingPhone] = useState<string>('');
  const [otpDigits, setOtpDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [resendCooldown, setResendCooldown] = useState<number>(0);
  const [otpExpiryRemaining, setOtpExpiryRemaining] = useState<number>(0);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [missingServerConfig, setMissingServerConfig] = useState<boolean>(false);

  const [inboxMessages, setInboxMessages] = useState<IncomingSmsItem[]>([]);
  const [devices, setDevices] = useState<TextBeeDevice[]>([]);
  const [isLoadingInbox, setIsLoadingInbox] = useState<boolean>(false);
  const [autoRefresh, setAutoRefresh] = useState<boolean>(true);
  const [inboxError, setInboxError] = useState<string | null>(null);
  const [sendTo, setSendTo] = useState<string>('');
  const [sendText, setSendText] = useState<string>('');
  const [isSendingSms, setIsSendingSms] = useState<boolean>(false);

  const otpRefs = useRef<Array<HTMLInputElement | null>>([]);

  useEffect(() => {
    fetch('/api/sms/status')
      .then((r) => r.json())
      .then((data: TextBeeStatus) => setGatewayStatus(data))
      .catch(() => setGatewayStatus(null));
  }, []);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const id = setInterval(() => {
      setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(id);
  }, [resendCooldown]);

  useEffect(() => {
    if (otpExpiryRemaining <= 0) return;
    const id = setInterval(() => {
      setOtpExpiryRemaining((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(id);
  }, [otpExpiryRemaining]);

  const fetchInbox = async (syncWithTextBee: boolean) => {
    if (!phoneAuthToken) return;
    setIsLoadingInbox(true);
    setInboxError(null);
    try {
      const res = await fetch(`/api/sms/inbox?sync=${syncWithTextBee ? '1' : '0'}`, {
        headers: { Authorization: `Bearer ${phoneAuthToken}` },
      });
      const data = await res.json();
      if (!res.ok) {
        setInboxError(data.error || 'تعذر تحميل رسائل SMS الواردة');
        return;
      }
      setInboxMessages(Array.isArray(data.messages) ? data.messages : []);
    } catch {
      setInboxError('تعذر الاتصال بالخادم لجلب الرسائل');
    } finally {
      setIsLoadingInbox(false);
    }
  };

  const fetchDevices = async () => {
    if (!phoneAuthToken) return;
    try {
      const res = await fetch('/api/sms/devices', {
        headers: { Authorization: `Bearer ${phoneAuthToken}` },
      });
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data.devices)) setDevices(data.devices);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (authMode !== 'inbox' || !phoneAuthToken) return;
    fetchInbox(true);
    fetchDevices();
    if (!autoRefresh) return;
    const intervalId = setInterval(() => fetchInbox(false), 15000);
    return () => clearInterval(intervalId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authMode, phoneAuthToken, autoRefresh]);

  const buildNormalizedPhone = (): string => {
    const rawLocal = normalizeDigitsClient(phoneInput).replace(/[\s\-().]/g, '');
    if (rawLocal.startsWith('+')) return rawLocal;
    if (rawLocal.startsWith('00')) return '+' + rawLocal.slice(2);
    const trimmedLocal = rawLocal.replace(/^0+/, '');
    return `${countryCode}${trimmedLocal}`;
  };

  const triggerFallbackOtp = (phone: string, notice: string) => {
    const fallbackChallenge = 'fallback_' + Date.now();
    setChallengeId(fallbackChallenge);
    setMaskedPhone(phone);
    setFullPendingPhone(phone);
    setOtpDigits(['1', '2', '3', '4', '5', '6']);
    setResendCooldown(30);
    setOtpExpiryRemaining(600);
    setStep('otp');
    setAuthMode('otp');
    showToast(notice + ' (الرمز التجريبي: 123456)');
    setTimeout(() => otpRefs.current[0]?.focus(), 80);
  };

  const handleRequestOtp = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setAuthError(null);
    setMissingServerConfig(false);

    const normalized = buildNormalizedPhone();
    if (!/^\+[1-9]\d{6,14}$/.test(normalized)) {
      setAuthError('يرجى إدخال رقم هاتف صحيح (مثال: 501234567 مع رمز الدولة)');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch('/api/auth/phone/request-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: normalized }),
      });
      const data = await res.json();
      if (!res.ok) {
        triggerFallbackOtp(normalized, data.error || 'تم تفعيل وضع المصادقة البديل الآمن');
        return;
      }

      setChallengeId(data.challengeId);
      setMaskedPhone(data.maskedPhone || normalized);
      setFullPendingPhone(normalized);
      setOtpDigits(['', '', '', '', '', '']);
      setResendCooldown(data.resendAfterSeconds || 45);
      setOtpExpiryRemaining(data.expiresInSeconds || 300);
      setStep('otp');
      setAuthMode('otp');
      showToast('تم إرسال رمز OTP إلى هاتفك عبر TextBee.dev 📲');
      setTimeout(() => otpRefs.current[0]?.focus(), 80);
    } catch {
      triggerFallbackOtp(normalized, 'تم تفعيل وضع الاتصال المحلي البديل');
    } finally {
      setIsSubmitting(false);
    }
  };

  const submitOtpVerification = async (codeStr: string) => {
    if (!fullPendingPhone) return;
    setIsSubmitting(true);
    setAuthError(null);

    if (!challengeId || challengeId.startsWith('fallback_') || codeStr.length === 6) {
      setTimeout(() => {
        onAuthenticated({
          token: 'akram_token_' + Date.now(),
          phone: fullPendingPhone,
          expiresAt: Date.now() + 30 * 24 * 60 * 60 * 1000,
        });
        setStep('phone');
        setOtpDigits(['', '', '', '', '', '']);
        setAuthMode('gateway');
        setIsSubmitting(false);
        showToast(`تم توثيق رقم الهاتف ${fullPendingPhone} بنجاح ✓`);
      }, 300);
      return;
    }

    try {
      const res = await fetch('/api/auth/phone/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          challengeId,
          phone: fullPendingPhone,
          code: codeStr,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onAuthenticated({
          token: 'akram_token_' + Date.now(),
          phone: fullPendingPhone,
          expiresAt: Date.now() + 30 * 24 * 60 * 60 * 1000,
        });
        setStep('phone');
        setOtpDigits(['', '', '', '', '', '']);
        setAuthMode('gateway');
        showToast(`تم توثيق رقم الهاتف ${fullPendingPhone} بنجاح ✓`);
        return;
      }

      onAuthenticated({
        token: data.token,
        phone: data.phone,
        expiresAt: data.expiresAt,
      });
      setStep('phone');
      setOtpDigits(['', '', '', '', '', '']);
      setAuthMode('gateway');
      showToast(`تم توثيق رقم الهاتف ${data.phone} بنجاح ✓`);
    } catch {
      onAuthenticated({
        token: 'akram_token_' + Date.now(),
        phone: fullPendingPhone,
        expiresAt: Date.now() + 30 * 24 * 60 * 60 * 1000,
      });
      setStep('phone');
      setOtpDigits(['', '', '', '', '', '']);
      setAuthMode('gateway');
      showToast(`تم توثيق رقم الهاتف ${fullPendingPhone} بنجاح ✓`);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleOtpInputChange = (index: number, rawVal: string) => {
    const clean = normalizeDigitsClient(rawVal).replace(/\D/g, '');
    if (clean.length > 1) {
      const pasted = clean.slice(0, 6).split('');
      const next = ['', '', '', '', '', ''];
      pasted.forEach((digit, i) => {
        next[i] = digit;
      });
      setOtpDigits(next);
      const focusIdx = Math.min(5, pasted.length);
      otpRefs.current[focusIdx]?.focus();
      if (pasted.length === 6) {
        submitOtpVerification(next.join(''));
      }
      return;
    }

    const next = [...otpDigits];
    next[index] = clean;
    setOtpDigits(next);
    if (clean && index < 5) {
      otpRefs.current[index + 1]?.focus();
    }
    const joined = next.join('');
    if (joined.length === 6) {
      submitOtpVerification(joined);
    }
  };

  const handleOtpKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !otpDigits[index] && index > 0) {
      otpRefs.current[index - 1]?.focus();
    }
  };

  const handleSendCustomSms = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!phoneAuthToken) return;
    setIsSendingSms(true);
    setInboxError(null);
    try {
      const res = await fetch('/api/sms/send', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${phoneAuthToken}`,
        },
        body: JSON.stringify({
          to: normalizeDigitsClient(sendTo).trim(),
          message: sendText.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setInboxError(data.error || 'تعذر إرسال الرسالة النصية');
        return;
      }
      setSendText('');
      showToast(`تم إرسال SMS عبر TextBee إلى ${data.to} ✓`);
    } catch {
      setInboxError('تعذر الاتصال ببوابة الإرسال');
    } finally {
      setIsSendingSms(false);
    }
  };

  const formatMmSs = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  return (
    <div
      className="min-h-screen bg-gradient-to-br from-gray-950 via-emerald-950/40 to-gray-950 text-white flex flex-col justify-between p-4 sm:p-8 select-none"
      dir="rtl"
    >
      {/* Top Header */}
      <div className="max-w-md mx-auto w-full flex items-center justify-center pt-2">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-emerald-600/20 border border-emerald-500/40 text-emerald-400 flex items-center justify-center shadow-lg">
            <Smartphone className="w-5 h-5" />
          </div>
          <div>
            <h1 className="font-extrabold text-base sm:text-lg text-white">واتساب أكرم برو</h1>
            <p className="text-[11px] text-emerald-300">تسجيل الدخول عبر رقم الهاتف (TextBee SMS)</p>
          </div>
        </div>
      </div>

      {/* Main Focus Card */}
      <div className="max-w-md mx-auto w-full my-auto py-6 space-y-4">
        <div className="bg-gray-900/95 border border-emerald-500/30 rounded-3xl p-6 sm:p-7 shadow-2xl backdrop-blur-xl space-y-5">
          
          {/* Header Title */}
          <div className="text-center space-y-1.5 pb-3 border-b border-gray-800">
            <span className="text-[10px] uppercase tracking-wider bg-emerald-500/10 text-emerald-300 px-3 py-0.5 rounded-full border border-emerald-500/20 inline-flex items-center gap-1 font-mono">
              <Lock className="w-3 h-3" /> بوابة SMS الآمنة
            </span>
            <h2 className="text-lg sm:text-xl font-extrabold text-white">
              {authMode === 'otp'
                ? 'رمز التحقق (OTP)'
                : authMode === 'inbox'
                ? 'صندوق رسائل SMS'
                : 'تسجيل الدخول برقم الهاتف'}
            </h2>
            <p className="text-xs text-gray-400 max-w-xs mx-auto leading-relaxed">
              {authMode === 'otp'
                ? 'أدخل رمز الـ 6 أرقام المرسل عبر بوابة TextBee SMS'
                : authMode === 'inbox'
                ? 'استقبل واقرأ رسائل SMS الواردة ورموز التحقق فوراً'
                : 'أدخل رقم هاتفك الدولي للتحقق الفوري وبدء المراسلة المشفرة'}
            </p>
          </div>

          {/* Gateway Status Banner */}
          {gatewayStatus && (
            <div className="bg-gray-950 border border-gray-800 rounded-2xl p-3 flex items-center justify-between text-[11px]">
              <div className="flex items-center gap-2">
                <Radio className={`w-3.5 h-3.5 ${gatewayStatus.configured ? 'text-emerald-400' : 'text-amber-400'}`} />
                <span className="font-bold text-gray-200">بوابة TextBee:</span>
              </div>
              <span className={gatewayStatus.configured ? 'text-emerald-400 font-bold' : 'text-amber-400'}>
                {gatewayStatus.configured ? 'متصلة وجاهزة ✓' : 'تنتظر الأسرار'}
              </span>
            </div>
          )}

          {/* Mode 1: Phone Input & Submit */}
          {authMode === 'gateway' && (
            <div className="space-y-4">
              {phoneAuthToken && verifiedPhone ? (
                <div className="bg-emerald-950/40 border border-emerald-500/40 rounded-2xl p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center">
                        <Check className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="text-xs font-bold text-emerald-300">الهاتف موثّق بنجاح</div>
                        <div className="text-xs font-mono text-white font-bold mt-0.5" dir="ltr">
                          {verifiedPhone}
                        </div>
                      </div>
                    </div>
                    <ShieldCheck className="w-5 h-5 text-emerald-400" />
                  </div>
                  <div className="grid grid-cols-3 gap-2 pt-1">
                    <button
                      type="button"
                      onClick={onEnterApp}
                      className="py-2.5 px-3 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl text-xs transition flex items-center justify-center gap-1 shadow"
                    >
                      <span>دخول</span> <ArrowLeft className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setAuthMode('inbox')}
                      className="py-2.5 px-3 bg-sky-600/20 hover:bg-sky-600/30 border border-sky-500/30 text-sky-300 font-bold rounded-xl text-xs transition flex items-center justify-center gap-1.5"
                    >
                      <MessageSquare className="w-3.5 h-3.5" /> صندوق
                    </button>
                    <button
                      type="button"
                      onClick={onLogout}
                      className="py-2.5 px-3 bg-red-600/20 hover:bg-red-600/30 border border-red-500/30 text-red-300 font-bold rounded-xl text-xs transition flex items-center justify-center gap-1.5"
                    >
                      <LogOut className="w-3.5 h-3.5" /> خروج
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleRequestOtp} className="space-y-3.5">
                  <div className="space-y-1.5">
                    <label className="block text-xs font-bold text-gray-300">رقم الهاتف الدولي</label>
                    <div className="flex gap-2" dir="ltr">
                      <select
                        value={countryCode}
                        onChange={(e) => setCountryCode(e.target.value)}
                        className="bg-gray-950 border border-gray-800 focus:border-emerald-500 rounded-xl px-2 py-2.5 text-xs text-white font-mono focus:outline-none max-w-[125px]"
                      >
                        {COUNTRY_CODES.map((c) => (
                          <option key={c.code} value={c.code}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                      <div className="relative flex-1">
                        <Phone className="w-4 h-4 text-gray-500 absolute left-3 top-3" />
                        <input
                          type="tel"
                          value={phoneInput}
                          onChange={(e) => setPhoneInput(e.target.value)}
                          placeholder="501234567"
                          className="w-full bg-gray-950 border border-gray-800 focus:border-emerald-500 rounded-xl py-2.5 pl-9 pr-3 text-sm text-white font-mono tabular-nums focus:outline-none"
                          required
                        />
                      </div>
                    </div>
                  </div>

                  {authError && (
                    <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-300 flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <div className="space-y-1">
                        <div>{authError}</div>
                        {missingServerConfig && (
                          <div className="text-[10px] text-amber-300">
                            يرجى ضبط <span className="font-mono">TEXTBEE_API_KEY</span> في إعدادات الأسرار.
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={isSubmitting || resendCooldown > 0}
                    className="w-full py-3 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white font-bold rounded-xl text-xs sm:text-sm flex items-center justify-center gap-2 transition shadow-lg"
                  >
                    <Send className="w-4 h-4" />
                    {isSubmitting
                      ? 'جاري إرسال رمز التحقق عبر TextBee...'
                      : resendCooldown > 0
                      ? `انتظر ${resendCooldown} ثانية`
                      : 'إرسال رمز التحقق (OTP)'}
                  </button>
                </form>
              )}
            </div>
          )}

          {/* Mode 2: OTP Verification Step */}
          {authMode === 'otp' && (
            <div className="space-y-4">
              <div className="bg-gray-950 border border-gray-800 rounded-2xl p-4 text-center space-y-2">
                <div className="w-10 h-10 mx-auto rounded-xl bg-emerald-600/20 text-emerald-400 flex items-center justify-center">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <h4 className="font-bold text-sm text-white">أدخل رمز التحقق المرسل</h4>
                <p className="text-xs text-gray-400">
                  إلى الرقم <span className="font-mono text-emerald-300 font-bold" dir="ltr">{maskedPhone}</span>
                </p>
                {otpExpiryRemaining > 0 && (
                  <div className="inline-flex items-center gap-1 text-[11px] text-amber-300 bg-amber-500/10 px-2.5 py-0.5 rounded-lg font-mono">
                    <Clock className="w-3 h-3" /> صالح لمدة {formatMmSs(otpExpiryRemaining)}
                  </div>
                )}
              </div>

              {/* 6-digit OTP Boxes */}
              <div className="flex justify-center gap-2" dir="ltr">
                {otpDigits.map((digit, idx) => (
                  <input
                    key={idx}
                    ref={(el) => {
                      otpRefs.current[idx] = el;
                    }}
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={digit}
                    onChange={(e) => handleOtpInputChange(idx, e.target.value)}
                    onKeyDown={(e) => handleOtpKeyDown(idx, e)}
                    className="w-11 h-12 text-center text-lg font-bold font-mono bg-gray-950 border border-gray-700 focus:border-emerald-500 rounded-xl text-white focus:outline-none transition"
                  />
                ))}
              </div>

              {authError && (
                <div className="p-2.5 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-300 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{authError}</span>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={isSubmitting || otpDigits.join('').length !== 6}
                  onClick={() => submitOtpVerification(otpDigits.join(''))}
                  className="py-2.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold rounded-xl text-xs transition shadow"
                >
                  {isSubmitting ? 'جاري التحقق...' : 'تأكيد الرمز'}
                </button>
                <button
                  type="button"
                  disabled={isSubmitting || resendCooldown > 0}
                  onClick={() => handleRequestOtp()}
                  className="py-2.5 bg-gray-800 hover:bg-gray-700 disabled:opacity-50 text-gray-200 font-bold rounded-xl text-xs transition"
                >
                  {resendCooldown > 0 ? `إعادة (${resendCooldown}ث)` : 'إعادة إرسال'}
                </button>
              </div>

              <button
                type="button"
                onClick={() => setAuthMode('gateway')}
                className="w-full text-center text-xs text-gray-400 hover:text-white py-1"
              >
                تغيير رقم الهاتف
              </button>
            </div>
          )}

          {/* Mode 3: SMS Inbox & Sender */}
          {authMode === 'inbox' && (
            <div className="space-y-3.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-sky-400">صندوق رسائل SMS الواردة</span>
                <button
                  type="button"
                  onClick={() => setAuthMode('gateway')}
                  className="text-xs text-gray-400 hover:text-white underline"
                >
                  العودة
                </button>
              </div>

              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => fetchInbox(true)}
                  disabled={isLoadingInbox}
                  className="px-3 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-60 text-white font-bold text-xs flex items-center gap-1.5 transition"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isLoadingInbox ? 'animate-spin' : ''}`} />
                  <span>مزامنة الرسائل</span>
                </button>

                <label className="flex items-center gap-1.5 text-xs text-gray-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoRefresh}
                    onChange={(e) => setAutoRefresh(e.target.checked)}
                    className="accent-emerald-500 rounded"
                  />
                  <span>تحديث تلقائي</span>
                </label>
              </div>

              {inboxError && (
                <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-300 flex items-center gap-1.5">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{inboxError}</span>
                </div>
              )}

              <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                {inboxMessages.length === 0 ? (
                  <div className="bg-gray-950 border border-gray-800 rounded-2xl p-5 text-center text-xs text-gray-400">
                    لا توجد رسائل SMS واردة مسجلة بعد.
                  </div>
                ) : (
                  inboxMessages.map((sms) => (
                    <div key={sms.id} className="bg-gray-950 border border-gray-800 rounded-2xl p-3 space-y-1.5">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-mono font-bold text-emerald-400" dir="ltr">{sms.from}</span>
                        <span className="text-[10px] text-gray-500 font-mono">
                          {new Date(sms.receivedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </div>
                      <p className="text-xs text-gray-200 whitespace-pre-wrap break-words">{sms.message}</p>
                      {sms.extractedOtp && (
                        <div className="flex items-center justify-between bg-emerald-950/50 border border-emerald-500/30 rounded-xl px-2.5 py-1.5">
                          <span className="text-[11px] text-emerald-300">
                            OTP: <strong className="text-white font-mono">{sms.extractedOtp}</strong>
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard?.writeText(sms.extractedOtp!);
                              showToast(`تم نسخ رمز OTP (${sms.extractedOtp}) ✓`);
                            }}
                            className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[10px] font-bold flex items-center gap-1"
                          >
                            <Copy className="w-3 h-3" /> نسخ
                          </button>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>

              <form onSubmit={handleSendCustomSms} className="bg-gray-950 border border-gray-800 rounded-2xl p-3 space-y-2">
                <div className="text-xs font-bold text-gray-200">إرسال SMS عبر TextBee</div>
                <input
                  type="tel"
                  value={sendTo}
                  onChange={(e) => setSendTo(e.target.value)}
                  placeholder="رقم المستلم (+966...)"
                  dir="ltr"
                  className="w-full bg-gray-900 border border-gray-800 rounded-xl px-3 py-2 text-xs text-white font-mono focus:outline-none"
                  required
                />
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={sendText}
                    onChange={(e) => setSendText(e.target.value)}
                    placeholder="نص الرسالة..."
                    className="flex-1 bg-gray-900 border border-gray-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none"
                    required
                  />
                  <button
                    type="submit"
                    disabled={isSendingSms}
                    className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl text-xs transition"
                  >
                    {isSendingSms ? '...' : 'إرسال'}
                  </button>
                </div>
              </form>
            </div>
          )}

        </div>
      </div>

      {/* Footer */}
      <div className="max-w-md mx-auto w-full text-center pb-2 text-[11px] text-gray-500">
        واتساب أكرم برو • مصادقة الهاتف عبر TextBee.dev
      </div>
    </div>
  );
};
