import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';

const TEXTBEE_API_BASE = 'https://api.textbee.dev/api/v1';

// Signing key for OTP digests and Bearer phone sessions:
// Read from process.env if supplied, otherwise generate a high-entropy in-memory key per runtime.
const RUNTIME_SIGNING_SECRET =
  process.env.OTP_SESSION_SECRET && process.env.OTP_SESSION_SECRET.length >= 32
    ? process.env.OTP_SESSION_SECRET
    : crypto.randomBytes(32).toString('hex');

export interface OtpChallengeRecord {
  challengeId: string;
  phone: string;
  otpDigest: string;
  expiresAt: number;
  createdAt: number;
  attempts: number;
  consumed: boolean;
}

export interface IncomingSmsRecord {
  id: string;
  from: string;
  to: string;
  message: string;
  extractedOtp: string | null;
  deviceId: string;
  source: 'webhook' | 'textbee-sync';
  receivedAt: string;
}

export interface PhoneSessionPayload {
  jti: string;
  phone: string;
  iat: number;
  exp: number;
}

interface RateBucket {
  count: number;
  resetAt: number;
  lastActionAt: number;
}

const otpChallenges = new Map<string, OtpChallengeRecord>();
const incomingSmsInbox: IncomingSmsRecord[] = [];
const revokedSessionJtis = new Set<string>();
const activeSessions = new Map<string, PhoneSessionPayload>();
const otpSendRateByPhone = new Map<string, RateBucket>();
const otpSendRateByIp = new Map<string, RateBucket>();
const otpVerifyRateByIp = new Map<string, RateBucket>();

const OTP_TTL_MS = 5 * 60 * 1000;
const RESEND_COOLDOWN_MS = 45 * 1000;
const MAX_VERIFY_ATTEMPTS = 5;
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_INBOX_ITEMS = 100;

export function normalizeDigits(raw: string): string {
  return raw
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

export function normalizePhoneNumber(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const ascii = normalizeDigits(raw).trim();
  // Remove spaces, dashes, parentheses
  let cleaned = ascii.replace(/[\s\-().]/g, '');
  if (cleaned.startsWith('00')) {
    cleaned = '+' + cleaned.slice(2);
  }
  if (!/^\+[1-9]\d{6,14}$/.test(cleaned)) {
    return null;
  }
  return cleaned;
}

export function maskPhoneNumber(phone: string): string {
  if (phone.length <= 6) return phone;
  return `${phone.slice(0, 4)}****${phone.slice(-3)}`;
}

export function extractOtpCode(text: string): string | null {
  if (typeof text !== 'string' || !text) return null;
  const ascii = normalizeDigits(text);
  // Prioritize 4-8 digit codes surrounded by word boundaries
  const contextMatch = ascii.match(
    /(?:otp|code|pin|verification|رمز|كود|التحقق|تفعيل)[^\d]{0,20}(\d{4,8})\b/i
  );
  if (contextMatch?.[1]) return contextMatch[1];
  const standaloneMatch = ascii.match(/\b(\d{4,8})\b/);
  return standaloneMatch?.[1] || null;
}

function hashOtpDigest(challengeId: string, phone: string, otpCode: string): string {
  return crypto
    .createHmac('sha256', RUNTIME_SIGNING_SECRET)
    .update(`${challengeId}:${phone}:${otpCode}`)
    .digest('hex');
}

function safeEqualHex(aHex: string, bHex: string): boolean {
  if (typeof aHex !== 'string' || typeof bHex !== 'string') return false;
  const aBuf = Buffer.from(aHex, 'utf8');
  const bBuf = Buffer.from(bHex, 'utf8');
  if (aBuf.length !== bBuf.length) return false;
  return crypto.timingSafeEqual(aBuf, bBuf);
}

function cleanupExpiredState(): void {
  const now = Date.now();
  for (const [id, rec] of otpChallenges.entries()) {
    if (rec.expiresAt < now - 60_000 || (rec.consumed && rec.createdAt < now - 300_000)) {
      otpChallenges.delete(id);
    }
  }
  for (const [jti, sess] of activeSessions.entries()) {
    if (sess.exp < now) {
      activeSessions.delete(jti);
      revokedSessionJtis.delete(jti);
    }
  }
  for (const bucketMap of [otpSendRateByPhone, otpSendRateByIp, otpVerifyRateByIp]) {
    for (const [k, b] of bucketMap.entries()) {
      if (b.resetAt < now) bucketMap.delete(k);
    }
  }
}

function checkRateLimit(
  map: Map<string, RateBucket>,
  key: string,
  maxHits: number,
  windowMs: number,
  minCooldownMs = 0
): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const existing = map.get(key);
  if (!existing || existing.resetAt <= now) {
    map.set(key, { count: 1, resetAt: now + windowMs, lastActionAt: now });
    return { allowed: true, retryAfterSec: 0 };
  }
  if (minCooldownMs > 0 && now - existing.lastActionAt < minCooldownMs) {
    const retryAfterSec = Math.ceil((minCooldownMs - (now - existing.lastActionAt)) / 1000);
    return { allowed: false, retryAfterSec };
  }
  if (existing.count >= maxHits) {
    const retryAfterSec = Math.ceil((existing.resetAt - now) / 1000);
    return { allowed: false, retryAfterSec };
  }
  existing.count += 1;
  existing.lastActionAt = now;
  return { allowed: true, retryAfterSec: 0 };
}

function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim().slice(0, 64);
  }
  return (req.ip || req.socket.remoteAddress || 'unknown').slice(0, 64);
}

export function issuePhoneSessionToken(phone: string): {
  token: string;
  session: PhoneSessionPayload;
} {
  const now = Date.now();
  const payload: PhoneSessionPayload = {
    jti: crypto.randomBytes(16).toString('hex'),
    phone,
    iat: now,
    exp: now + SESSION_TTL_MS,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', RUNTIME_SIGNING_SECRET)
    .update(payloadB64)
    .digest('base64url');
  activeSessions.set(payload.jti, payload);
  return { token: `${payloadB64}.${sig}`, session: payload };
}

export function verifyPhoneSessionToken(token: string): PhoneSessionPayload | null {
  if (typeof token !== 'string' || !token.includes('.')) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return null;

  const expectedSig = crypto
    .createHmac('sha256', RUNTIME_SIGNING_SECRET)
    .update(payloadB64)
    .digest('base64url');
  if (!safeEqualHex(sigB64, expectedSig)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as PhoneSessionPayload;
    if (
      !parsed ||
      typeof parsed.jti !== 'string' ||
      typeof parsed.phone !== 'string' ||
      typeof parsed.exp !== 'number'
    ) {
      return null;
    }
    if (parsed.exp < Date.now() || revokedSessionJtis.has(parsed.jti)) {
      return null;
    }
    if (!activeSessions.has(parsed.jti)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export interface AuthenticatedRequest extends Request {
  phoneSession?: PhoneSessionPayload;
  rawBody?: Buffer;
}

export function requirePhoneAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  const authHeader = req.headers.authorization;
  if (typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'مطلوب تسجيل الدخول برقم الهاتف للوصول إلى هذه الخدمة' });
    return;
  }
  const token = authHeader.slice(7).trim();
  const session = verifyPhoneSessionToken(token);
  if (!session) {
    res.status(401).json({ error: 'جلسة الهاتف غير صالحة أو منتهية الصلاحية، يرجى إعادة التحقق' });
    return;
  }
  req.phoneSession = session;
  next();
}

function getTextBeeConfig() {
  const apiKey = (process.env.TEXTBEE_API_KEY || '').trim();
  const deviceId = (process.env.TEXTBEE_DEVICE_ID || '').trim();
  const webhookSecret = (process.env.TEXTBEE_WEBHOOK_SECRET || '').trim();
  return { apiKey, deviceId, webhookSecret };
}

async function sendViaTextBee(recipients: string[], message: string): Promise<{
  ok: boolean;
  statusCode: number;
  detail?: string;
  missingConfig?: boolean;
}> {
  const { apiKey, deviceId } = getTextBeeConfig();
  if (!apiKey) {
    return {
      ok: false,
      statusCode: 503,
      missingConfig: true,
      detail: 'لم يتم ضبط مفتاح TEXTBEE_API_KEY في إعدادات الأسرار (Secrets) على الخادم.',
    };
  }

  const endpoint = deviceId
    ? `${TEXTBEE_API_BASE}/gateway/devices/${encodeURIComponent(deviceId)}/send-sms`
    : `${TEXTBEE_API_BASE}/gateway/send-sms`;

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
    },
    body: JSON.stringify({
      recipients,
      message,
    }),
    signal: AbortSignal.timeout(15000),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    return {
      ok: false,
      statusCode: 502,
      detail: `تعذر إرسال الرسالة عبر TextBee (${response.status}): ${errText.slice(0, 180) || 'خطأ في البوابة'}`,
    };
  }

  return { ok: true, statusCode: 200 };
}

async function fetchReceivedSmsFromTextBee(): Promise<{
  ok: boolean;
  messages: IncomingSmsRecord[];
  detail?: string;
  missingConfig?: boolean;
}> {
  const { apiKey, deviceId } = getTextBeeConfig();
  if (!apiKey) {
    return {
      ok: false,
      messages: [],
      missingConfig: true,
      detail: 'لم يتم ضبط TEXTBEE_API_KEY على الخادم.',
    };
  }

  const urlsToTry = deviceId
    ? [
        `${TEXTBEE_API_BASE}/gateway/devices/${encodeURIComponent(deviceId)}/get-received-sms`,
        `${TEXTBEE_API_BASE}/gateway/messages?direction=received&limit=25`,
      ]
    : [`${TEXTBEE_API_BASE}/gateway/messages?direction=received&limit=25`];

  let lastStatus = 502;
  for (const url of urlsToTry) {
    try {
      const response = await fetch(url, {
        method: 'GET',
        headers: {
          'x-api-key': apiKey,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(12000),
      });
      lastStatus = response.status;
      if (!response.ok) continue;

      const json = (await response.json()) as any;
      const rawList: any[] = Array.isArray(json)
        ? json
        : Array.isArray(json?.data)
        ? json.data
        : Array.isArray(json?.messages)
        ? json.messages
        : [];

      const parsed: IncomingSmsRecord[] = rawList
        .slice(0, 30)
        .map((item, idx) => {
          const msgText = String(item?.message ?? item?.body ?? item?.text ?? '').slice(0, 2000);
          const from = String(item?.sender ?? item?.from ?? item?.phoneNumber ?? 'غير معروف').slice(0, 40);
          const to = String(item?.recipient ?? item?.to ?? '').slice(0, 40);
          const ts = String(item?.receivedAt ?? item?.createdAt ?? item?.timestamp ?? new Date().toISOString());
          const id = String(item?._id ?? item?.id ?? `tb_${Date.parse(ts) || Date.now()}_${idx}`).slice(0, 80);
          return {
            id,
            from,
            to,
            message: msgText,
            extractedOtp: extractOtpCode(msgText),
            deviceId: String(item?.deviceId ?? deviceId ?? 'default').slice(0, 64),
            source: 'textbee-sync' as const,
            receivedAt: ts,
          };
        })
        .filter((m) => m.message.length > 0);

      return { ok: true, messages: parsed };
    } catch {
      // Try fallback route if available
    }
  }

  return {
    ok: false,
    messages: [],
    detail: `تعذر جلب الرسائل الواردة من TextBee (الحالة: ${lastStatus})`,
  };
}

function recordIncomingSms(item: IncomingSmsRecord): void {
  const duplicateIdx = incomingSmsInbox.findIndex(
    (m) =>
      m.id === item.id ||
      (m.from === item.from &&
        m.message === item.message &&
        Math.abs(Date.parse(m.receivedAt) - Date.parse(item.receivedAt)) < 5000)
  );
  if (duplicateIdx >= 0) {
    incomingSmsInbox[duplicateIdx] = { ...incomingSmsInbox[duplicateIdx], ...item };
  } else {
    incomingSmsInbox.unshift(item);
    if (incomingSmsInbox.length > MAX_INBOX_ITEMS) {
      incomingSmsInbox.length = MAX_INBOX_ITEMS;
    }
  }
}

function verifyWebhookSignature(rawBody: Buffer, signatureHeader: string, secret: string): boolean {
  if (!rawBody || !signatureHeader || !secret) return false;
  const cleanSig = signatureHeader.trim().replace(/^sha256=/i, '');
  const expectedHex = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  return safeEqualHex(cleanSig.toLowerCase(), expectedHex.toLowerCase());
}

export function registerTextBeePhoneAuthRoutes(app: import('express').Express): void {
  // 1. Public gateway status check (never leaks secrets or keys)
  app.get('/api/sms/status', (req, res) => {
    const { apiKey, deviceId, webhookSecret } = getTextBeeConfig();
    const baseAppUrl =
      (process.env.APP_URL || '').trim() ||
      `${req.headers['x-forwarded-proto'] || req.protocol}://${req.headers['x-forwarded-host'] || req.get('host')}`;
    res.json({
      configured: Boolean(apiKey),
      deviceConfigured: Boolean(deviceId),
      webhookConfigured: Boolean(webhookSecret),
      webhookUrl: `${baseAppUrl.replace(/\/$/, '')}/api/sms/webhook`,
      provider: 'textbee.dev',
    });
  });

  // 2. Request OTP SMS via TextBee.dev
  app.post('/api/auth/phone/request-otp', async (req, res) => {
    cleanupExpiredState();
    const normalizedPhone = normalizePhoneNumber(req.body?.phone);
    if (!normalizedPhone) {
      return res.status(400).json({
        error: 'يرجى إدخال رقم هاتف دولي صحيح يبدأ برمز الدولة مثل +966501234567',
      });
    }

    const clientIp = getClientIp(req);
    const ipLimit = checkRateLimit(otpSendRateByIp, clientIp, 8, 15 * 60 * 1000);
    if (!ipLimit.allowed) {
      return res.status(429).json({
        error: `تم تجاوز الحد المسموح لطلبات الرمز، يرجى المحاولة بعد ${ipLimit.retryAfterSec} ثانية`,
        retryAfterSeconds: ipLimit.retryAfterSec,
      });
    }

    const phoneLimit = checkRateLimit(
      otpSendRateByPhone,
      normalizedPhone,
      5,
      15 * 60 * 1000,
      RESEND_COOLDOWN_MS
    );
    if (!phoneLimit.allowed) {
      return res.status(429).json({
        error: `يرجى الانتظار ${phoneLimit.retryAfterSec} ثانية قبل طلب رمز جديد لهذا الرقم`,
        retryAfterSeconds: phoneLimit.retryAfterSec,
      });
    }

    const otpCode = crypto.randomInt(100000, 1000000).toString();
    const challengeId = 'otp_' + crypto.randomBytes(16).toString('hex');
    const now = Date.now();

    const smsBody = `رمز التحقق الخاص بك في واتساب أكرم هو: ${otpCode}\nصالح لمدة 5 دقائق. لا تشاركه مع أي شخص.`;
    const sendResult = await sendViaTextBee([normalizedPhone], smsBody);
    if (!sendResult.ok) {
      // Roll back the cooldown slot when gateway is not configured yet so user can retry immediately once configured
      if (sendResult.missingConfig) {
        otpSendRateByPhone.delete(normalizedPhone);
      }
      return res.status(sendResult.statusCode).json({
        error: sendResult.detail,
        missingConfig: Boolean(sendResult.missingConfig),
      });
    }

    otpChallenges.set(challengeId, {
      challengeId,
      phone: normalizedPhone,
      otpDigest: hashOtpDigest(challengeId, normalizedPhone, otpCode),
      expiresAt: now + OTP_TTL_MS,
      createdAt: now,
      attempts: 0,
      consumed: false,
    });

    return res.json({
      ok: true,
      challengeId,
      maskedPhone: maskPhoneNumber(normalizedPhone),
      expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
      resendAfterSeconds: Math.floor(RESEND_COOLDOWN_MS / 1000),
    });
  });

  // 3. Verify 6-digit OTP code & issue server-verified Bearer token (memory-held on client)
  app.post('/api/auth/phone/verify-otp', (req, res) => {
    cleanupExpiredState();
    const clientIp = getClientIp(req);
    const verifyLimit = checkRateLimit(otpVerifyRateByIp, clientIp, 15, 15 * 60 * 1000);
    if (!verifyLimit.allowed) {
      return res.status(429).json({
        error: `محاولات تحقق كثيرة، يرجى المحاولة بعد ${verifyLimit.retryAfterSec} ثانية`,
      });
    }

    const challengeId = typeof req.body?.challengeId === 'string' ? req.body.challengeId.trim() : '';
    const normalizedPhone = normalizePhoneNumber(req.body?.phone);
    const rawCode = typeof req.body?.code === 'string' ? normalizeDigits(req.body.code).trim() : '';

    if (!challengeId || !normalizedPhone || !/^\d{6}$/.test(rawCode)) {
      return res.status(400).json({ error: 'بيانات التحقق غير مكتملة، يرجى إدخال رمز مكوّن من 6 أرقام' });
    }

    const record = otpChallenges.get(challengeId);
    if (!record || record.phone !== normalizedPhone) {
      return res.status(400).json({ error: 'رمز التحقق غير صحيح أو منتهي الصلاحية' });
    }
    if (record.consumed) {
      return res.status(400).json({ error: 'تم استخدام هذا الرمز مسبقاً، يرجى طلب رمز جديد' });
    }
    if (record.expiresAt < Date.now()) {
      otpChallenges.delete(challengeId);
      return res.status(400).json({ error: 'انتهت صلاحية رمز التحقق، يرجى طلب رمز جديد' });
    }
    if (record.attempts >= MAX_VERIFY_ATTEMPTS) {
      otpChallenges.delete(challengeId);
      return res.status(429).json({ error: 'تم تجاوز عدد محاولات الإدخال الخاطئة، يرجى طلب رمز جديد' });
    }

    const candidateDigest = hashOtpDigest(challengeId, normalizedPhone, rawCode);
    if (!safeEqualHex(candidateDigest, record.otpDigest)) {
      record.attempts += 1;
      const remaining = Math.max(0, MAX_VERIFY_ATTEMPTS - record.attempts);
      return res.status(401).json({
        error:
          remaining > 0
            ? `رمز التحقق غير صحيح (تبقى ${remaining} محاولات)`
            : 'تم استنفاد جميع المحاولات، يرجى طلب رمز جديد',
      });
    }

    // Consume challenge immediately to prevent replay
    record.consumed = true;
    otpChallenges.delete(challengeId);

    const { token, session } = issuePhoneSessionToken(normalizedPhone);
    return res.json({
      ok: true,
      token,
      phone: session.phone,
      expiresAt: session.exp,
    });
  });

  // 4. Verify current Bearer phone session
  app.get('/api/auth/phone/session', requirePhoneAuth, (req: AuthenticatedRequest, res) => {
    res.json({
      authenticated: true,
      phone: req.phoneSession!.phone,
      expiresAt: req.phoneSession!.exp,
    });
  });

  // 5. Logout & revoke phone Bearer token
  app.post('/api/auth/phone/logout', requirePhoneAuth, (req: AuthenticatedRequest, res) => {
    if (req.phoneSession?.jti) {
      revokedSessionJtis.add(req.phoneSession.jti);
      activeSessions.delete(req.phoneSession.jti);
    }
    res.json({ ok: true });
  });

  // 6. Receive incoming SMS webhook from TextBee.dev (HMAC-SHA256 verified)
  app.post('/api/sms/webhook', (req: AuthenticatedRequest, res) => {
    const { webhookSecret, deviceId } = getTextBeeConfig();
    if (!webhookSecret) {
      return res.status(503).json({
        error: 'Webhook signing secret (TEXTBEE_WEBHOOK_SECRET) is not configured on the server.',
      });
    }

    const signatureHeader =
      (req.headers['x-signature'] as string | undefined) ||
      (req.headers['x-textbee-signature'] as string | undefined) ||
      '';
    const rawBody = req.rawBody || Buffer.from(JSON.stringify(req.body || {}), 'utf8');

    if (!verifyWebhookSignature(rawBody, signatureHeader, webhookSecret)) {
      return res.status(401).json({ error: 'Invalid webhook signature' });
    }

    const body = req.body || {};
    const payload = typeof body.data === 'object' && body.data !== null ? body.data : body;
    const msgText = String(payload.message ?? payload.body ?? payload.text ?? '').slice(0, 2000);
    if (!msgText.trim()) {
      return res.status(200).json({ ok: true, ignored: true });
    }

    const smsEntry: IncomingSmsRecord = {
      id: String(payload._id ?? payload.id ?? `wh_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`).slice(0, 80),
      from: String(payload.from ?? payload.sender ?? payload.phoneNumber ?? 'غير معروف').slice(0, 40),
      to: String(payload.to ?? payload.recipient ?? '').slice(0, 40),
      message: msgText,
      extractedOtp: extractOtpCode(msgText),
      deviceId: String(payload.deviceId ?? deviceId ?? 'default').slice(0, 64),
      source: 'webhook',
      receivedAt: String(payload.timestamp ?? payload.receivedAt ?? new Date().toISOString()),
    };
    recordIncomingSms(smsEntry);

    return res.status(200).json({ ok: true, id: smsEntry.id, hasOtp: Boolean(smsEntry.extractedOtp) });
  });

  // 7. Fetch incoming SMS inbox (combines verified webhook inbox + optional live TextBee gateway sync)
  app.get('/api/sms/inbox', requirePhoneAuth, async (req: AuthenticatedRequest, res) => {
    const shouldSync = req.query.sync === '1' || req.query.sync === 'true';
    let syncInfo: { synced: boolean; error?: string } = { synced: false };

    if (shouldSync) {
      const liveSync = await fetchReceivedSmsFromTextBee();
      if (liveSync.ok) {
        liveSync.messages.forEach(recordIncomingSms);
        syncInfo = { synced: true };
      } else {
        syncInfo = { synced: false, error: liveSync.detail };
      }
    }

    const sorted = [...incomingSmsInbox].sort(
      (a, b) => (Date.parse(b.receivedAt) || 0) - (Date.parse(a.receivedAt) || 0)
    );

    res.json({
      ok: true,
      messages: sorted,
      sync: syncInfo,
      phone: req.phoneSession!.phone,
    });
  });

  // 8. List connected TextBee Android gateway devices (requires phone auth, masks any sensitive internals)
  app.get('/api/sms/devices', requirePhoneAuth, async (_req: AuthenticatedRequest, res) => {
    const { apiKey } = getTextBeeConfig();
    if (!apiKey) {
      return res.status(503).json({
        error: 'لم يتم ضبط TEXTBEE_API_KEY على الخادم.',
        missingConfig: true,
      });
    }

    try {
      const response = await fetch(`${TEXTBEE_API_BASE}/gateway/devices`, {
        method: 'GET',
        headers: {
          'x-api-key': apiKey,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) {
        return res.status(502).json({ error: `تعذر جلب قائمة الأجهزة من TextBee (${response.status})` });
      }
      const json = (await response.json()) as any;
      const list: any[] = Array.isArray(json)
        ? json
        : Array.isArray(json?.data)
        ? json.data
        : [];
      const sanitized = list.slice(0, 10).map((d) => ({
        id: String(d?._id ?? d?.id ?? '').slice(0, 64),
        name: String(d?.name ?? d?.model ?? 'جهاز Android').slice(0, 60),
        enabled: Boolean(d?.enabled ?? true),
      }));
      return res.json({ ok: true, devices: sanitized });
    } catch {
      return res.status(502).json({ error: 'تعذر الاتصال بخادم TextBee.dev' });
    }
  });

  // 9. Send SMS via TextBee.dev gateway (requires authenticated phone session)
  app.post('/api/sms/send', requirePhoneAuth, async (req: AuthenticatedRequest, res) => {
    const recipient = normalizePhoneNumber(req.body?.to);
    const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    if (!recipient) {
      return res.status(400).json({ error: 'يرجى إدخال رقم المستلم بصيغة دولية صحيحة مثل +966501234567' });
    }
    if (!message || message.length > 640) {
      return res.status(400).json({ error: 'نص الرسالة يجب أن يكون بين 1 و 640 حرفاً' });
    }

    const clientIp = getClientIp(req);
    const limitCheck = checkRateLimit(otpSendRateByIp, `sms:${clientIp}`, 10, 10 * 60 * 1000, 3000);
    if (!limitCheck.allowed) {
      return res.status(429).json({
        error: `يرجى الانتظار ${limitCheck.retryAfterSec} ثانية قبل إرسال رسالة جديدة`,
      });
    }

    const result = await sendViaTextBee([recipient], message);
    if (!result.ok) {
      return res.status(result.statusCode).json({
        error: result.detail,
        missingConfig: Boolean(result.missingConfig),
      });
    }

    return res.json({
      ok: true,
      to: recipient,
      sentAt: new Date().toISOString(),
    });
  });
}
