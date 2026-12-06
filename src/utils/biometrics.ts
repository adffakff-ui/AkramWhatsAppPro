const BIOMETRIC_CRED_STORAGE_KEY = 'akram_whatsapp_biometric_cred_id';

function bufferToBase64Url(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBuffer(base64url: string): ArrayBuffer {
  const base64 = base64url.replace(/-/g, '+').replace(/_/g, '/');
  const pad = base64.length % 4 === 0 ? '' : '='.repeat(4 - (base64.length % 4));
  const binary = atob(base64 + pad);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

export function isEmbeddedContext(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export async function checkPlatformBiometricAvailability(): Promise<{
  supported: boolean;
  platformAuthenticator: boolean;
  isEmbedded: boolean;
}> {
  const isEmbedded = isEmbeddedContext();
  if (typeof window === 'undefined' || !('PublicKeyCredential' in window)) {
    return { supported: false, platformAuthenticator: false, isEmbedded };
  }
  try {
    const available = await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
    return { supported: true, platformAuthenticator: available, isEmbedded };
  } catch {
    return { supported: true, platformAuthenticator: false, isEmbedded };
  }
}

export function getStoredBiometricCredentialId(): string | null {
  try {
    return localStorage.getItem(BIOMETRIC_CRED_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function clearStoredBiometricCredential(): void {
  try {
    localStorage.removeItem(BIOMETRIC_CRED_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export interface BiometricResult {
  ok: boolean;
  credentialId?: string;
  reason?: 'unsupported' | 'iframe_blocked' | 'cancelled' | 'error';
  message?: string;
}

export async function registerPlatformBiometric(
  userHandle = 'akram-hassan',
  displayName = 'أكرم حسن • واتساب أكرم'
): Promise<BiometricResult> {
  if (typeof window === 'undefined' || !navigator.credentials || !('PublicKeyCredential' in window)) {
    return {
      ok: false,
      reason: 'unsupported',
      message: 'المتصفح أو الجهاز الحالي لا يدعم واجهة المصادقة الحيوية WebAuthn.'
    };
  }

  try {
    const challenge = crypto.getRandomValues(new Uint8Array(32));
    const userId = crypto.getRandomValues(new Uint8Array(16));
    const hostname = window.location.hostname;

    const publicKey: PublicKeyCredentialCreationOptions = {
      challenge,
      rp: {
        name: 'واتساب أكرم (Akram WhatsApp Pro)',
        ...(hostname ? { id: hostname } : {})
      },
      user: {
        id: userId,
        name: userHandle,
        displayName
      },
      pubKeyCredParams: [
        { alg: -7, type: 'public-key' },
        { alg: -257, type: 'public-key' }
      ],
      authenticatorSelection: {
        authenticatorAttachment: 'platform',
        residentKey: 'preferred',
        userVerification: 'required'
      },
      timeout: 60000,
      attestation: 'none'
    };

    const credential = (await navigator.credentials.create({ publicKey })) as PublicKeyCredential | null;
    if (!credential) {
      return {
        ok: false,
        reason: 'cancelled',
        message: 'لم يتم إكمال تسجيل البصمة الحيوية.'
      };
    }

    const credId = bufferToBase64Url(credential.rawId);
    localStorage.setItem(BIOMETRIC_CRED_STORAGE_KEY, credId);
    navigator.vibrate?.([25, 45, 25]);

    return {
      ok: true,
      credentialId: credId
    };
  } catch (err: any) {
    const errName = err?.name || '';
    const msg = String(err?.message || '');
    if (
      errName === 'SecurityError' ||
      msg.includes('publickey-credentials-create') ||
      msg.includes('Permissions Policy') ||
      (errName === 'NotAllowedError' && isEmbeddedContext())
    ) {
      return {
        ok: false,
        reason: 'iframe_blocked',
        message: 'مستشعر البصمة يتطلب فتح التطبيق كتطبيق مستقل مثبت (Standalone) لتفعيل WebAuthn بأمان النظام.'
      };
    }
    if (errName === 'NotAllowedError' || errName === 'AbortError') {
      return {
        ok: false,
        reason: 'cancelled',
        message: 'تم إلغاء عملية مسح البصمة أو انتهت المهلة.'
      };
    }
    return {
      ok: false,
      reason: 'error',
      message: msg || 'تعذر تفعيل البصمة الحيوية على هذا الجهاز.'
    };
  }
}

export async function verifyPlatformBiometric(
  storedCredentialId?: string | null
): Promise<BiometricResult> {
  if (typeof window === 'undefined' || !navigator.credentials || !('PublicKeyCredential' in window)) {
    return {
      ok: false,
      reason: 'unsupported',
      message: 'المصادقة الحيوية غير مدعومة في هذا المتصفح.'
    };
  }

  try {
    const challenge = crypto.getRandomValues(new Uint8Array(32));
    const hostname = window.location.hostname;
    const credId = storedCredentialId ?? getStoredBiometricCredentialId();

    const publicKey: PublicKeyCredentialRequestOptions = {
      challenge,
      ...(hostname ? { rpId: hostname } : {}),
      ...(credId
        ? {
            allowCredentials: [
              {
                id: base64UrlToBuffer(credId),
                type: 'public-key',
                transports: ['internal']
              }
            ]
          }
        : {}),
      userVerification: 'required',
      timeout: 60000
    };

    const assertion = (await navigator.credentials.get({ publicKey })) as PublicKeyCredential | null;
    if (!assertion) {
      return {
        ok: false,
        reason: 'cancelled',
        message: 'لم يتم التحقق من البصمة.'
      };
    }

    navigator.vibrate?.([25, 45, 25]);
    return {
      ok: true,
      credentialId: bufferToBase64Url(assertion.rawId)
    };
  } catch (err: any) {
    const errName = err?.name || '';
    const msg = String(err?.message || '');
    if (
      errName === 'SecurityError' ||
      msg.includes('publickey-credentials-get') ||
      msg.includes('Permissions Policy') ||
      (errName === 'NotAllowedError' && isEmbeddedContext())
    ) {
      return {
        ok: false,
        reason: 'iframe_blocked',
        message: 'افتح التطبيق كتطبيق مستقل مثبت (Standalone) لاستخدام بصمة الجهاز، أو استخدم رمز الأمان PIN.'
      };
    }
    if (errName === 'NotAllowedError' || errName === 'AbortError') {
      return {
        ok: false,
        reason: 'cancelled',
        message: 'لم تكتمل عملية التحقق بالبصمة.'
      };
    }
    return {
      ok: false,
      reason: 'error',
      message: msg || 'فشل التحقق البيومتري.'
    };
  }
}
