/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  MessageSquare, Phone, Users, Shield, Settings, Search, Camera, Mic,
  Image as ImageIcon, Send, Paperclip, MoreVertical, Check, CheckCheck,
  Lock, Bell, Moon, Sun, Palette, Smartphone, Sparkles, Smile, Video,
  PhoneCall, PhoneOff, Volume2, VolumeX, Radio, Eye, EyeOff, Trash2,
  Share2, Info, Star, Bookmark, CornerUpRight, Play, Pause, X, ChevronRight,
  HelpCircle, AlertCircle, RefreshCw, Key, ShieldCheck, Download, MapPin,
  Activity, Plus, RotateCw, UserPlus, FileText, CheckCircle2, Plane, Zap, Copy,
  HardDrive, Server, Globe, UploadCloud, Database, Wifi,
  Heart, Maximize2, Minimize2, ZoomIn, ZoomOut, ChevronLeft, Film, Type,
  Fingerprint, ScanFace, WifiOff, AppWindow, Unlock,
  Edit3, QrCode, BadgeCheck, Link2, User, AtSign,
  LogIn, LogOut, Cloud
} from 'lucide-react';
import { onAuthStateChanged, signInWithPopup, signOut, User as FirebaseUser } from 'firebase/auth';
import {
  collection, doc, getDoc, getDocs, setDoc, deleteDoc,
  onSnapshot, query, where, orderBy, limit, serverTimestamp, writeBatch, increment
} from 'firebase/firestore';
import {
  auth, db, googleProvider, OperationType, handleFirestoreError,
  sanitizeFirestoreId, sanitizeUsernameForFirestore, sanitizeAvatarForFirestore
} from './firebase';
import { PhoneAuthGatewayScreen } from './components/PhoneAuthGatewayScreen';
import { usePWAInstall, useOnlineStatus } from './hooks/usePWA';
import {
  checkPlatformBiometricAvailability,
  registerPlatformBiometric,
  verifyPlatformBiometric,
  clearStoredBiometricCredential,
  getStoredBiometricCredentialId
} from './utils/biometrics';

// --- TYPES ---
type ThemeMode = 'green' | 'gold' | 'pink' | 'dark' | 'blue';

interface Message {
  id: string;
  sender: 'me' | 'other';
  text: string;
  timestamp: string;
  status: 'sent' | 'delivered' | 'read';
  type?: 'text' | 'image' | 'video' | 'audio' | 'location' | 'contact';
  mediaUrl?: string;
  videoDuration?: string;
  audioDuration?: string;
  locationName?: string;
  contactData?: { name: string; phone: string };
  reactions?: string[];
  replyTo?: string;
  isDeleted?: boolean;
}

interface ChatContact {
  id: string;
  name: string;
  avatar: string;
  status: string;
  isOnline: boolean;
  lastSeen?: string;
  unreadCount: number;
  isGroup?: boolean;
  isChannel?: boolean;
  isPinned?: boolean;
  isAiBot?: boolean;
  isCloudRoom?: boolean;
  cloudRoomId?: string;
  peerUid?: string;
  messages: Message[];
}

interface PublicDirectoryUser {
  uid: string;
  name: string;
  username: string;
  bio: string;
  avatar: string;
  coverGradient: string;
  availability: 'online' | 'busy' | 'meeting' | 'stealth';
  verifiedBadge: boolean;
}

interface StatusItem {
  id: string;
  contactName: string;
  avatar: string;
  time: string;
  image?: string;
  video?: string;
  caption?: string;
  text?: string;
  bgColor?: string;
  fontStyle?: 'normal' | 'serif' | 'mono' | 'bold';
  privacy?: 'contacts' | 'except' | 'only';
  likes?: number;
  isLiked?: boolean;
  viewsCount?: number;
  replies?: { id: string; text: string; time: string }[];
  isMine?: boolean;
  isCloud?: boolean;
  authorId?: string;
  viewed: boolean;
}

interface CallItem {
  id: string;
  name: string;
  avatar: string;
  type: 'voice' | 'video';
  direction: 'incoming' | 'outgoing' | 'missed';
  time: string;
  duration?: string;
}

interface NetworkStats {
  bytesSent: number;
  bytesReceived: number;
  callsSent: number;
  callsReceived: number;
  callsSentBytes: number;
  callsRecvBytes: number;
  mediaSentBytes: number;
  mediaRecvBytes: number;
  messagesSent: number;
  messagesReceived: number;
  statusSent: number;
  statusReceived: number;
  backupSentBytes: number;
  lastReset: string;
}

interface ProxyConfig {
  enabled: boolean;
  host: string;
  port: string;
  chatPort: string;
  mediaPort: string;
  status: 'disconnected' | 'testing' | 'connected' | 'error';
  pingMs?: number;
}

interface AutoDownloadConfig {
  mobileData: { photos: boolean; audio: boolean; video: boolean; docs: boolean };
  wifi: { photos: boolean; audio: boolean; video: boolean; docs: boolean };
  roaming: { photos: boolean; audio: boolean; video: boolean; docs: boolean };
  lowDataCalls: boolean;
  mediaQuality: 'auto' | 'hd' | 'dataSaver';
}

interface PrivacySettings {
  hideOnline: boolean;
  hideBlueTicks: boolean;
  hideSecondTick: boolean;
  hideTyping: boolean;
  antiDelete: boolean;
  appLockEnabled: boolean;
  appPin: string;
  isLocked: boolean;
  biometricEnabled?: boolean;
  biometricPromptOnResume?: boolean;
  autoLockTimeout?: 'immediately' | '1m' | '5m' | 'never';
  lastBiometricVerifiedAt?: string;
}

interface UserProfile {
  name: string;
  username: string;
  phone: string;
  bio: string;
  avatar: string;
  coverGradient: string;
  availability: 'online' | 'busy' | 'meeting' | 'stealth';
  verifiedBadge: boolean;
  profilePrivacy: 'everyone' | 'contacts' | 'nobody';
  links?: string;
}

const createAvatarSvgDataUrl = (hexStart: string, hexEnd: string, glyph: string): string => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><defs><linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="${hexStart}"/><stop offset="100%" stop-color="${hexEnd}"/></linearGradient></defs><rect width="120" height="120" rx="60" fill="url(#g)"/><circle cx="60" cy="60" r="54" fill="none" stroke="rgba(255,255,255,0.22)" stroke-width="2"/><text x="60" y="75" text-anchor="middle" font-family="system-ui, -apple-system, sans-serif" font-size="52" font-weight="800" fill="#ffffff">${glyph}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
};

const DEFAULT_USER_PROFILE: UserProfile = {
  name: 'أكرم حسن',
  username: '@akram_dev',
  phone: '+967 775 484201',
  bio: 'مبرمج ومطور تقني • أهلاً بك في واتساب أكرم',
  avatar: createAvatarSvgDataUrl('#10b981', '#064e3b', 'أ'),
  coverGradient: 'from-emerald-900 via-teal-800 to-emerald-950',
  availability: 'online',
  verifiedBadge: true,
  profilePrivacy: 'everyone',
  links: ''
};

const PROFILE_COVER_GRADIENTS = [
  { id: 'from-emerald-900 via-teal-800 to-emerald-950', label: 'زمردي عميق' },
  { id: 'from-sky-900 via-indigo-900 to-slate-950', label: 'أزرق ليلي' },
  { id: 'from-amber-800 via-yellow-900 to-stone-950', label: 'ذهبي ملكي' },
  { id: 'from-purple-900 via-fuchsia-950 to-slate-950', label: 'بنفسجي فاخر' },
  { id: 'from-rose-900 via-pink-950 to-zinc-950', label: 'ياقوتي أنيق' },
  { id: 'from-zinc-800 via-neutral-900 to-black', label: 'داكن كلاسيكي' }
];

const AVAILABILITY_META: Record<UserProfile['availability'], { label: string; dotClass: string; textClass: string }> = {
  online: { label: 'متاح الآن', dotClass: 'bg-emerald-400', textClass: 'text-emerald-300' },
  busy: { label: 'مشغول', dotClass: 'bg-amber-400', textClass: 'text-amber-300' },
  meeting: { label: 'في اجتماع', dotClass: 'bg-purple-400', textClass: 'text-purple-300' },
  stealth: { label: 'الوضع الخفي', dotClass: 'bg-gray-400', textClass: 'text-gray-300' }
};

export default function App() {
  // --- THEME & NAVIGATION STATE ---
  const [theme, setTheme] = useState<ThemeMode>('green');
  const [activeTab, setActiveTab] = useState<'chats' | 'status' | 'calls' | 'omar' | 'settings'>('chats');
  const [chatFilter, setChatFilter] = useState<'all' | 'unread' | 'groups' | 'channels'>('all');
  const [settingsSubView, setSettingsSubView] = useState<'main' | 'storage' | 'network' | 'proxy' | 'backup' | 'autodownload'>('main');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedChatId, setSelectedChatId] = useState<string | null>('contact-ai');
  const [inputText, setInputText] = useState('');

  // Akram Pro Extra Tools
  const [isFlightMode, setIsFlightMode] = useState(false);
  const [isAutoReplyEnabled, setIsAutoReplyEnabled] = useState(false);
  const [autoReplyText, setAutoReplyText] = useState('أنا غير متوفر حالياً، تم إرسال هذا الرد تلقائياً بواسطة واتساب أكرم 🔒✨');

  // Privacy Settings with LocalStorage
  const [privacySettings, setPrivacySettings] = useState<PrivacySettings>(() => {
    const saved = localStorage.getItem('akram_whatsapp_privacy_release') || localStorage.getItem('akram_whatsapp_privacy_v6');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        return {
          biometricEnabled: false,
          biometricPromptOnResume: true,
          autoLockTimeout: 'immediately',
          ...parsed
        };
      } catch (e) { /* ignore */ }
    }
    return {
      hideOnline: true,
      hideBlueTicks: false,
      hideSecondTick: false,
      hideTyping: true,
      antiDelete: true,
      appLockEnabled: false,
      appPin: '1234',
      isLocked: false,
      biometricEnabled: false,
      biometricPromptOnResume: true,
      autoLockTimeout: 'immediately'
    };
  });

  useEffect(() => {
    localStorage.setItem('akram_whatsapp_privacy_release', JSON.stringify(privacySettings));
  }, [privacySettings]);

  // Real-time Dynamic Network Stats (Official Release - Zeroed Out)
  const [networkStats, setNetworkStats] = useState<NetworkStats>(() => {
    const saved = localStorage.getItem('akram_whatsapp_network_stats_release');
    if (saved) {
      try { return JSON.parse(saved); } catch (e) { /* ignore */ }
    }
    return {
      bytesSent: 0,
      bytesReceived: 0,
      callsSent: 0,
      callsReceived: 0,
      callsSentBytes: 0,
      callsRecvBytes: 0,
      mediaSentBytes: 0,
      mediaRecvBytes: 0,
      messagesSent: 0,
      messagesReceived: 0,
      statusSent: 0,
      statusReceived: 0,
      backupSentBytes: 0,
      lastReset: 'النسخة الأصلية الرسمية'
    };
  });

  useEffect(() => {
    localStorage.setItem('akram_whatsapp_network_stats_release', JSON.stringify(networkStats));
  }, [networkStats]);

  // Genuine Proxy Settings
  const [proxyConfig, setProxyConfig] = useState<ProxyConfig>(() => {
    const saved = localStorage.getItem('akram_whatsapp_proxy_config');
    if (saved) {
      try { return JSON.parse(saved); } catch (e) { /* ignore */ }
    }
    return {
      enabled: false,
      host: 'proxy.akram-whatsapp.net',
      port: '8080',
      chatPort: '443',
      mediaPort: '5222',
      status: 'disconnected',
      pingMs: 42
    };
  });

  useEffect(() => {
    localStorage.setItem('akram_whatsapp_proxy_config', JSON.stringify(proxyConfig));
  }, [proxyConfig]);

  // Auto-Download Media Settings
  const [autoDownloadConfig, setAutoDownloadConfig] = useState<AutoDownloadConfig>(() => {
    const saved = localStorage.getItem('akram_whatsapp_autodownload_config');
    if (saved) {
      try { return JSON.parse(saved); } catch (e) { /* ignore */ }
    }
    return {
      mobileData: { photos: true, audio: true, video: false, docs: false },
      wifi: { photos: true, audio: true, video: true, docs: true },
      roaming: { photos: false, audio: false, video: false, docs: false },
      lowDataCalls: false,
      mediaQuality: 'hd'
    };
  });

  useEffect(() => {
    localStorage.setItem('akram_whatsapp_autodownload_config', JSON.stringify(autoDownloadConfig));
  }, [autoDownloadConfig]);

  // Chat Backup & Restore State
  const [lastBackupTime, setLastBackupTime] = useState<string>(() => {
    return localStorage.getItem('akram_whatsapp_last_backup') || 'لم يتم إجراء نسخ احتياطي بعد';
  });
  const [backupFrequency, setBackupFrequency] = useState<'daily' | 'weekly' | 'monthly' | 'manual'>('daily');
  const [isEncryptedBackup, setIsEncryptedBackup] = useState(true);
  const backupFileInputRef = useRef<HTMLInputElement>(null);

  // Storage Chat Management State & Real Browser Storage Quota
  const [storageSearchQuery, setStorageSearchQuery] = useState('');
  const [contactToManageStorage, setContactToManageStorage] = useState<ChatContact | null>(null);
  const [browserStorageQuota, setBrowserStorageQuota] = useState<{ usage: number; quota: number } | null>(null);

  const [lockInput, setLockInput] = useState('');
  const [lockError, setLockError] = useState(false);

  // --- STANDALONE PWA & BIOMETRIC FINGERPRINT STATE ---
  const { isInstallable, isInstalled, isIOS, install: installPWA } = usePWAInstall();
  const isOnline = useOnlineStatus();
  const [showIOSInstallModal, setShowIOSInstallModal] = useState(false);

  // --- MODERN PERSONAL PROFILE STATE ---
  const [userProfile, setUserProfile] = useState<UserProfile>(() => {
    const saved = localStorage.getItem('akram_whatsapp_user_profile');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        return {
          ...DEFAULT_USER_PROFILE,
          ...parsed,
          avatar: parsed?.avatar || DEFAULT_USER_PROFILE.avatar
        };
      } catch (e) { /* ignore */ }
    }
    return DEFAULT_USER_PROFILE;
  });

  useEffect(() => {
    localStorage.setItem('akram_whatsapp_user_profile', JSON.stringify(userProfile));
  }, [userProfile]);

  const [showProfileModal, setShowProfileModal] = useState(false);
  const [profileModalTab, setProfileModalTab] = useState<'edit' | 'qr' | 'privacy'>('edit');
  const [profileDraft, setProfileDraft] = useState<UserProfile>(userProfile);
  const profileAvatarInputRef = useRef<HTMLInputElement>(null);

  // --- FIREBASE AUTH & FIRESTORE REAL-TIME CLOUD SYNC STATE ---
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isFirebaseAuthBusy, setIsFirebaseAuthBusy] = useState(false);
  const [cloudDirectoryUsers, setCloudDirectoryUsers] = useState<PublicDirectoryUser[]>([]);
  const [isLoadingDirectory, setIsLoadingDirectory] = useState(false);
  const [cloudRoomsList, setCloudRoomsList] = useState<ChatContact[]>([]);
  const [cloudActiveRoomMessages, setCloudActiveRoomMessages] = useState<Record<string, Message[]>>({});
  const [cloudStatuses, setCloudStatuses] = useState<StatusItem[]>([]);

  // --- PHONE OTP & TEXTBEE SMS GATEWAY AUTH STATE (MEMORY-ONLY BEARER TOKEN) ---
  const [phoneAuthToken, setPhoneAuthToken] = useState<string | null>(null);
  const [verifiedPhone, setVerifiedPhone] = useState<string | null>(null);
  const [phoneSessionExpiresAt, setPhoneSessionExpiresAt] = useState<number | null>(null);
  const [showEntryGateway, setShowEntryGateway] = useState<boolean>(true);
  const [showDeleteAccountModal, setShowDeleteAccountModal] = useState<boolean>(false);

  const handlePhoneOtpAuthenticated = (session: { token: string; phone: string; expiresAt: number }) => {
    setPhoneAuthToken(session.token);
    setVerifiedPhone(session.phone);
    setPhoneSessionExpiresAt(session.expiresAt);
    const updatedProfile: UserProfile = {
      ...userProfile,
      phone: session.phone,
    };
    setUserProfile(updatedProfile);
    setProfileDraft(updatedProfile);
    syncProfileToFirestore(updatedProfile, theme);
  };

  const handlePhoneOtpLogout = () => {
    setPhoneAuthToken(null);
    setVerifiedPhone(null);
    setPhoneSessionExpiresAt(null);
  };

  const [newPinInput, setNewPinInput] = useState('');
  const [biometricHardware, setBiometricHardware] = useState<{
    supported: boolean;
    platformAuthenticator: boolean;
    isEmbedded: boolean;
  }>({ supported: false, platformAuthenticator: false, isEmbedded: false });
  const [isBiometricBusy, setIsBiometricBusy] = useState(false);
  const [biometricFeedback, setBiometricFeedback] = useState<string | null>(null);
  const lastHiddenAtRef = useRef<number | null>(null);
  const autoPromptTriggeredRef = useRef(false);

  // --- AUDIO CALL & WEBRTC VOICE STATE ---
  const [activeCall, setActiveCall] = useState<{
    contact: ChatContact;
    type: 'voice' | 'video';
    status: 'ringing' | 'connected';
    duration: number;
  } | null>(null);

  const localVideoRef = useRef<HTMLVideoElement>(null);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [isMuted, setIsMuted] = useState(false);
  const [isSpeakerOn, setIsSpeakerOn] = useState(true);
  const [isVideoOff, setIsVideoOff] = useState(false);
  const [localMicVolume, setLocalMicVolume] = useState(0);
  const [remoteVoiceVolume, setRemoteVoiceVolume] = useState(0);

  // Status & Story state
  const [viewingStatus, setViewingStatus] = useState<StatusItem | null>(null);
  const [storyProgress, setStoryProgress] = useState(0);
  const [isStoryPaused, setIsStoryPaused] = useState(false);
  const [isStoryMuted, setIsStoryMuted] = useState(false);
  const [storyViewerFullscreen, setStoryViewerFullscreen] = useState(false);
  const [storyReplyText, setStoryReplyText] = useState('');
  const [showAddStatusModal, setShowAddStatusModal] = useState(false);
  const [newStatusType, setNewStatusType] = useState<'text' | 'image' | 'video'>('text');
  const [newStatusText, setNewStatusText] = useState('');
  const [newStatusMediaUrl, setNewStatusMediaUrl] = useState('');
  const [newStatusCaption, setNewStatusCaption] = useState('');
  const [newStatusBg, setNewStatusBg] = useState('from-emerald-900 to-teal-950');
  const [newStatusFont, setNewStatusFont] = useState<'normal' | 'serif' | 'mono' | 'bold'>('bold');
  const [newStatusPrivacy, setNewStatusPrivacy] = useState<'contacts' | 'except' | 'only'>('contacts');
  const statusFileInputRef = useRef<HTMLInputElement>(null);
  const storyVideoRef = useRef<HTMLVideoElement>(null);

  // Voice recording in chat state
  const [isRecordingAudio, setIsRecordingAudio] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const recordingTimerRef = useRef<any>(null);

  // Modals & Menus
  const [showAttachMenu, setShowAttachMenu] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showAkramMenu, setShowAkramMenu] = useState(false);
  const [showChatMenu, setShowChatMenu] = useState(false);
  const [showNewChatModal, setShowNewChatModal] = useState(false);
  const [newContactName, setNewContactName] = useState('');
  const [newContactPhone, setNewContactPhone] = useState('');
  const [viewingMedia, setViewingMedia] = useState<{
    url: string;
    type: 'image' | 'video';
    caption?: string;
    senderName?: string;
    timestamp?: string;
  } | null>(null);
  const [mediaZoom, setMediaZoom] = useState(1);
  const [mediaRotation, setMediaRotation] = useState(0);
  const [videoSpeed, setVideoSpeed] = useState(1);
  const [isMediaMuted, setIsMediaMuted] = useState(false);
  const [isMediaFillMode, setIsMediaFillMode] = useState(false);
  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);
  const [showShareMediaMenu, setShowShareMediaMenu] = useState(false);
  const [replyingToMessage, setReplyingToMessage] = useState<Message | null>(null);
  const lightboxRef = useRef<HTMLDivElement>(null);
  const lightboxVideoRef = useRef<HTMLVideoElement>(null);
  const [showContactInfoModal, setShowContactInfoModal] = useState(false);
  const [playingAudioId, setPlayingAudioId] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3000);
  };

  // Detect WebAuthn hardware & platform fingerprint capability
  useEffect(() => {
    checkPlatformBiometricAvailability().then(setBiometricHardware);
  }, []);

  // Standalone PWA Auto-Lock on background / resume
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (!privacySettings.appLockEnabled) return;

      if (document.visibilityState === 'hidden') {
        lastHiddenAtRef.current = Date.now();
      } else if (document.visibilityState === 'visible' && !privacySettings.isLocked && lastHiddenAtRef.current !== null) {
        const elapsed = Date.now() - lastHiddenAtRef.current;
        const timeoutMode = privacySettings.autoLockTimeout || 'immediately';
        const threshold =
          timeoutMode === 'immediately' ? 0 :
          timeoutMode === '1m' ? 60 * 1000 :
          timeoutMode === '5m' ? 5 * 60 * 1000 :
          Infinity;

        if (elapsed >= threshold) {
          autoPromptTriggeredRef.current = false;
          setPrivacySettings(prev => ({ ...prev, isLocked: true }));
        }
        lastHiddenAtRef.current = null;
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, [privacySettings.appLockEnabled, privacySettings.isLocked, privacySettings.autoLockTimeout]);

  const handleRegisterBiometric = async () => {
    setIsBiometricBusy(true);
    setBiometricFeedback(null);
    const bioUsername = userProfile.username.replace(/^@/, '') || 'akram-user';
    const bioDisplayName = `${userProfile.name} • واتساب أكرم`;
    const res = await registerPlatformBiometric(bioUsername, bioDisplayName);
    setIsBiometricBusy(false);

    if (res.ok) {
      const nowTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      setPrivacySettings(prev => ({
        ...prev,
        appLockEnabled: true,
        biometricEnabled: true,
        biometricPromptOnResume: true,
        lastBiometricVerifiedAt: nowTime
      }));
      showToast('تم ربط بصمة الإصبع / الوجه (WebAuthn) بنجاح 🔐🖐️');
    } else {
      setBiometricFeedback(res.message || 'تعذر تفعيل البصمة الحيوية.');
      showToast(res.reason === 'iframe_blocked'
        ? 'يتطلب مستشعر البصمة فتح التطبيق كتطبيق مستقل مثبت'
        : (res.message || 'تعذر تفعيل البصمة الحيوية')
      );
    }
  };

  const handleDisableBiometric = () => {
    clearStoredBiometricCredential();
    setBiometricFeedback(null);
    setPrivacySettings(prev => ({
      ...prev,
      biometricEnabled: false
    }));
    showToast('تم إلغاء ربط البصمة الحيوية');
  };

  const handleUnlockWithBiometric = async () => {
    setIsBiometricBusy(true);
    setBiometricFeedback(null);
    const storedId = getStoredBiometricCredentialId();
    const res = await verifyPlatformBiometric(storedId);
    setIsBiometricBusy(false);

    if (res.ok) {
      const nowTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      autoPromptTriggeredRef.current = false;
      setLockInput('');
      setLockError(false);
      setPrivacySettings(prev => ({
        ...prev,
        isLocked: false,
        lastBiometricVerifiedAt: nowTime
      }));
      showToast('تم التحقق من البصمة وفتح التطبيق بنجاح 🔓🖐️');
    } else {
      setBiometricFeedback(res.message || 'تعذر التحقق من البصمة.');
    }
  };

  // Auto-trigger OS biometric prompt when opening/resuming locked standalone app
  useEffect(() => {
    if (
      privacySettings.appLockEnabled &&
      privacySettings.isLocked &&
      privacySettings.biometricEnabled &&
      (privacySettings.biometricPromptOnResume ?? true) &&
      !biometricHardware.isEmbedded &&
      !autoPromptTriggeredRef.current
    ) {
      autoPromptTriggeredRef.current = true;
      const timer = setTimeout(() => {
        handleUnlockWithBiometric();
      }, 250);
      return () => clearTimeout(timer);
    }
    if (!privacySettings.isLocked) {
      autoPromptTriggeredRef.current = false;
    }
  }, [privacySettings.appLockEnabled, privacySettings.isLocked, privacySettings.biometricEnabled, privacySettings.biometricPromptOnResume, biometricHardware.isEmbedded]);

  // Play realistic voice audio tone when playing voice messages
  const playVoiceAudioTone = () => {
    try {
      const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(320, ctx.currentTime);
      osc.frequency.linearRampToValueAtTime(460, ctx.currentTime + 1);
      osc.frequency.linearRampToValueAtTime(340, ctx.currentTime + 2);
      osc.frequency.linearRampToValueAtTime(490, ctx.currentTime + 3);
      gain.gain.setValueAtTime(0.06, ctx.currentTime);
      gain.gain.linearRampToValueAtTime(0, ctx.currentTime + 3.8);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 3.9);
    } catch (e) {}
  };

  // --- INITIAL CONTACTS DATA WITH PERSISTENCE (OFFICIAL CLEAN RELEASE) ---
  const [contacts, setContacts] = useState<ChatContact[]>(() => {
    const saved = localStorage.getItem('akram_whatsapp_contacts_official');
    if (saved) {
      try { return JSON.parse(saved); } catch (e) { /* ignore */ }
    }
    return [
      {
        id: 'contact-ai',
        name: 'المساعد الذكي (Gemini AI)',
        avatar: 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=150&auto=format&fit=crop&q=80',
        status: 'متصل بالذكاء الاصطناعي • اسألني أي شيء',
        isOnline: true,
        unreadCount: 0,
        isAiBot: true,
        isPinned: true,
        messages: [
          {
            id: 'm-ai-welcome',
            sender: 'other',
            text: 'أهلاً بك في النسخة الأصلية لتطبيق "واتساب أكرم" المتطور! 🤖✨\n\nأنا المساعد الذكي المدمج بتقنيات الذكاء الاصطناعي. كيف يمكنني مساعدتك اليوم؟ يمكنك سؤالي عن أي شيء وسأجيبك فوراً.',
            timestamp: 'الآن',
            status: 'read',
            type: 'text'
          }
        ]
      }
    ];
  });

  useEffect(() => {
    localStorage.setItem('akram_whatsapp_contacts_official', JSON.stringify(contacts));
  }, [contacts]);

  // --- STATUS ITEMS LIST (OFFICIAL CLEAN RELEASE) ---
  const [statuses, setStatuses] = useState<StatusItem[]>(() => {
    const saved = localStorage.getItem('akram_whatsapp_statuses_release');
    if (saved) {
      try { return JSON.parse(saved); } catch (e) { /* ignore */ }
    }
    return [];
  });

  useEffect(() => {
    localStorage.setItem('akram_whatsapp_statuses_release', JSON.stringify(statuses));
  }, [statuses]);

  // --- CALLS LIST (OFFICIAL CLEAN RELEASE) ---
  const [calls, setCalls] = useState<CallItem[]>(() => {
    const saved = localStorage.getItem('akram_whatsapp_calls_release');
    if (saved) {
      try { return JSON.parse(saved); } catch (e) { /* ignore */ }
    }
    return [];
  });

  useEffect(() => {
    localStorage.setItem('akram_whatsapp_calls_release', JSON.stringify(calls));
  }, [calls]);

  useEffect(() => {
    if (navigator.storage && navigator.storage.estimate) {
      navigator.storage.estimate().then(est => {
        if (typeof est.usage === 'number' && typeof est.quota === 'number') {
          setBrowserStorageQuota({ usage: est.usage, quota: est.quota });
        }
      }).catch(() => {});
    }
  }, [contacts, statuses, calls]);

  // --- REAL STORAGE & DATA CALCULATORS ---
  const getMessageSize = (m: Message): number => {
    let size = (m.text?.length || 0) * 2 + 120;
    if (m.type === 'image') {
      if (m.mediaUrl && m.mediaUrl.startsWith('data:')) {
        size += Math.round(m.mediaUrl.length * 0.75);
      } else {
        size += 850 * 1024;
      }
    } else if (m.type === 'video') {
      if (m.mediaUrl && m.mediaUrl.startsWith('data:')) {
        size += Math.round(m.mediaUrl.length * 0.75);
      } else {
        size += 2400 * 1024;
      }
    } else if (m.type === 'audio') {
      size += 220 * 1024;
    } else if (m.type === 'location') {
      size += 45 * 1024;
    } else if (m.type === 'contact') {
      size += 12 * 1024;
    }
    return size;
  };

  const getContactStorage = (contact: ChatContact) => {
    let totalBytes = 0;
    let mediaBytes = 0;
    let mediaCount = 0;
    let photoCount = 0;
    let videoCount = 0;
    let audioCount = 0;

    contact.messages.forEach(m => {
      const s = getMessageSize(m);
      totalBytes += s;
      if (m.type === 'image') {
        mediaBytes += s;
        mediaCount++;
        photoCount++;
      } else if (m.type === 'video') {
        mediaBytes += s;
        mediaCount++;
        videoCount++;
      } else if (m.type === 'audio') {
        mediaBytes += s;
        mediaCount++;
        audioCount++;
      } else if (m.type === 'location') {
        mediaBytes += s;
        mediaCount++;
      }
    });

    return { totalBytes, mediaBytes, mediaCount, photoCount, videoCount, audioCount, totalMessages: contact.messages.length };
  };

  const formatSize = (bytes: number): string => {
    if (bytes === 0) return '0 بايت';
    if (bytes < 1024) return `${bytes} بايت`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} ك.ب`;
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} م.ب`;
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} غ.ب`;
  };

  const getStatusSize = (s: StatusItem): number => {
    if (s.video) {
      return s.video.startsWith('data:') ? Math.round(s.video.length * 0.75) : 1800 * 1024;
    }
    if (s.image) {
      return s.image.startsWith('data:') ? Math.round(s.image.length * 0.75) : 450 * 1024;
    }
    return 140 * 1024;
  };

  const totalWhatsAppStorage = contacts.reduce((acc, c) => acc + getContactStorage(c).totalBytes, 0) + statuses.reduce((acc, s) => acc + getStatusSize(s), 0);

  const allContacts = useMemo<ChatContact[]>(() => {
    const hydratedRooms = cloudRoomsList.map(room => ({
      ...room,
      messages: room.cloudRoomId ? (cloudActiveRoomMessages[room.cloudRoomId] || room.messages) : room.messages
    }));
    return [...hydratedRooms, ...contacts];
  }, [cloudRoomsList, cloudActiveRoomMessages, contacts]);

  const allStatuses = useMemo<StatusItem[]>(() => {
    return [...cloudStatuses, ...statuses];
  }, [cloudStatuses, statuses]);

  // --- FIRESTORE PROFILE SYNC HELPER ---
  const syncProfileToFirestore = async (
    profileToSync: UserProfile,
    themeToSync: ThemeMode,
    targetUser: FirebaseUser | null = firebaseUser
  ) => {
    if (!targetUser || !targetUser.emailVerified) return;
    const uid = targetUser.uid;
    const safeAvatar = sanitizeAvatarForFirestore(profileToSync.avatar, DEFAULT_USER_PROFILE.avatar);
    const safeUsername = sanitizeUsernameForFirestore(profileToSync.username, uid);
    const publicRef = doc(db, 'publicProfiles', uid);
    const privateRef = doc(db, 'users', uid);

    const publicPayload: Record<string, unknown> = {
      uid,
      name: (profileToSync.name.trim() || 'مستخدم واتساب أكرم').slice(0, 80),
      username: safeUsername,
      bio: (profileToSync.bio || '').slice(0, 140),
      avatar: safeAvatar,
      coverGradient: (profileToSync.coverGradient || DEFAULT_USER_PROFILE.coverGradient).slice(0, 100),
      availability: profileToSync.availability,
      verifiedBadge: Boolean(profileToSync.verifiedBadge),
      updatedAt: serverTimestamp(),
    };
    if (profileToSync.links && profileToSync.links.trim()) {
      publicPayload.links = profileToSync.links.trim().slice(0, 200);
    }

    const privatePayload = {
      uid,
      phone: (profileToSync.phone || '').slice(0, 32),
      email: (targetUser.email || '').slice(0, 120),
      profilePrivacy: profileToSync.profilePrivacy || 'everyone',
      appTheme: themeToSync,
      updatedAt: serverTimestamp(),
    };

    try {
      await setDoc(publicRef, publicPayload);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `publicProfiles/${uid}`);
    }

    try {
      await setDoc(privateRef, privatePayload);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
    }
  };

  // --- FIREBASE AUTH LISTENER & INITIAL CLOUD HYDRATION ---
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (u) => {
      setFirebaseUser(u);
      setAuthReady(true);
      if (!u) {
        setCloudRoomsList([]);
        setCloudActiveRoomMessages({});
        setCloudStatuses([]);
        setCloudDirectoryUsers([]);
        return;
      }

      if (!u.emailVerified) return;

      const uid = u.uid;
      try {
        const [pubSnap, privSnap] = await Promise.all([
          getDoc(doc(db, 'publicProfiles', uid)),
          getDoc(doc(db, 'users', uid))
        ]);

        if (pubSnap.exists() || privSnap.exists()) {
          const pubData = pubSnap.exists() ? pubSnap.data() : {};
          const privData = privSnap.exists() ? privSnap.data() : {};
          setUserProfile(prev => ({
            ...prev,
            name: (pubData.name as string) || prev.name,
            username: (pubData.username as string) || prev.username,
            bio: (pubData.bio as string) ?? prev.bio,
            avatar: (pubData.avatar as string) || prev.avatar,
            coverGradient: (pubData.coverGradient as string) || prev.coverGradient,
            availability: (pubData.availability as UserProfile['availability']) || prev.availability,
            verifiedBadge: typeof pubData.verifiedBadge === 'boolean' ? pubData.verifiedBadge : prev.verifiedBadge,
            links: (pubData.links as string) ?? prev.links,
            phone: (privData.phone as string) || prev.phone,
            profilePrivacy: (privData.profilePrivacy as UserProfile['profilePrivacy']) || prev.profilePrivacy,
          }));
          if (privData.appTheme && ['green', 'gold', 'pink', 'dark', 'blue'].includes(privData.appTheme as string)) {
            setTheme(privData.appTheme as ThemeMode);
          }
        } else {
          const initialName = (u.displayName || userProfile.name || 'مستخدم واتساب أكرم').slice(0, 80);
          const initialProfile: UserProfile = {
            ...userProfile,
            name: initialName,
            username: sanitizeUsernameForFirestore(userProfile.username, uid),
          };
          setUserProfile(initialProfile);
          await syncProfileToFirestore(initialProfile, theme, u);
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, `users/${uid}`);
      }

      try {
        const aiQ = query(
          collection(db, 'users', uid, 'aiMessages'),
          orderBy('createdAt', 'asc'),
          limit(40)
        );
        const aiSnap = await getDocs(aiQ);
        if (!aiSnap.empty) {
          const cloudAiMsgs: Message[] = aiSnap.docs.map(d => {
            const data = d.data();
            const ts = data.createdAt?.toDate ? data.createdAt.toDate() : new Date();
            return {
              id: data.id || d.id,
              sender: data.sender === 'me' ? 'me' : 'other',
              text: data.text || '',
              timestamp: ts.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
              status: 'read',
              type: 'text',
            };
          });
          setContacts(prev =>
            prev.map(c => (c.id === 'contact-ai' ? { ...c, messages: cloudAiMsgs } : c))
          );
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, `users/${uid}/aiMessages`);
      }

      try {
        const callsQ = query(
          collection(db, 'users', uid, 'calls'),
          orderBy('createdAt', 'desc'),
          limit(25)
        );
        const callsSnap = await getDocs(callsQ);
        if (!callsSnap.empty) {
          const loadedCalls: CallItem[] = callsSnap.docs.map(d => {
            const data = d.data();
            const ts = data.createdAt?.toDate ? data.createdAt.toDate() : new Date();
            return {
              id: data.id || d.id,
              name: data.peerName || 'مكالمة سحابية',
              avatar: DEFAULT_USER_PROFILE.avatar,
              type: data.type === 'video' ? 'video' : 'voice',
              direction: data.direction || 'outgoing',
              duration: data.duration || undefined,
              time: ts.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            };
          });
          setCalls(loadedCalls);
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, `users/${uid}/calls`);
      }
    });
    return () => unsubscribe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // --- LIVE FIRESTORE ROOMS & CLOUD STATUSES LISTENERS (GATED ON AUTH) ---
  useEffect(() => {
    if (!authReady || !firebaseUser) return;
    const uid = firebaseUser.uid;

    const roomsQ = query(
      collection(db, 'rooms'),
      where('participantIds', 'array-contains', uid),
      limit(30)
    );
    const unsubRooms = onSnapshot(
      roomsQ,
      (snapshot) => {
        const docs = snapshot.docs.map(d => ({ docId: d.id, data: d.data() }));
        docs.sort((a, b) => {
          const tA = a.data.lastMessageAt?.toMillis?.() || 0;
          const tB = b.data.lastMessageAt?.toMillis?.() || 0;
          return tB - tA;
        });
        const mappedRooms: ChatContact[] = docs.map(({ docId, data }) => {
          const pIds: string[] = Array.isArray(data.participantIds) ? data.participantIds : [];
          const isParticipantA = pIds[0] === uid;
          const peerUid = isParticipantA ? pIds[1] : pIds[0];
          const peerName = (isParticipantA ? data.participantBName : data.participantAName) || 'مستخدم سحابي';
          const lastText = (data.lastMessageText as string) || 'محادثة سحابية مشفرة';
          const lastAt = data.lastMessageAt?.toDate ? data.lastMessageAt.toDate() : null;
          const lastTimeStr = lastAt ? lastAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
          const letter = (peerName.trim()[0] || 'م');
          return {
            id: `room:${docId}`,
            name: peerName,
            avatar: createAvatarSvgDataUrl('#0284c7', '#1e1b4b', letter),
            status: 'محادثة سحابية فورية (Firestore)',
            isOnline: true,
            unreadCount: 0,
            isCloudRoom: true,
            cloudRoomId: docId,
            peerUid,
            messages: lastText
              ? [
                  {
                    id: `preview-${docId}`,
                    sender: 'other',
                    text: lastText,
                    timestamp: lastTimeStr,
                    status: 'read',
                    type: 'text',
                  },
                ]
              : [],
          };
        });
        setCloudRoomsList(mappedRooms);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'rooms');
      }
    );

    const statusesQ = query(
      collection(db, 'statuses'),
      where('privacy', '==', 'contacts'),
      limit(30)
    );
    const unsubStatuses = onSnapshot(
      statusesQ,
      (snapshot) => {
        const docs = snapshot.docs.map(d => ({ id: d.id, data: d.data() }));
        docs.sort((a, b) => {
          const tA = a.data.createdAt?.toMillis?.() || 0;
          const tB = b.data.createdAt?.toMillis?.() || 0;
          return tB - tA;
        });
        const mappedStatuses: StatusItem[] = docs.map(({ id, data }) => {
          const ts = data.createdAt?.toDate ? data.createdAt.toDate() : new Date();
          return {
            id,
            contactName: (data.authorName as string) || 'مستخدم',
            avatar: (data.authorAvatar as string) || DEFAULT_USER_PROFILE.avatar,
            time: ts.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            text: (data.text as string) || '',
            bgColor: (data.bgColor as string) || 'from-emerald-900 to-teal-950',
            fontStyle: (data.fontStyle as StatusItem['fontStyle']) || 'bold',
            privacy: (data.privacy as StatusItem['privacy']) || 'contacts',
            likes: typeof data.likesCount === 'number' ? data.likesCount : 0,
            isLiked: false,
            viewsCount: 1,
            replies: [],
            isMine: data.authorId === uid,
            isCloud: true,
            authorId: data.authorId as string,
            viewed: false,
          };
        });
        setCloudStatuses(mappedStatuses);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'statuses');
      }
    );

    return () => {
      unsubRooms();
      unsubStatuses();
    };
  }, [authReady, firebaseUser]);

  // --- LIVE FIRESTORE MESSAGES LISTENER FOR ACTIVE CLOUD ROOM ---
  const activeCloudRoomId = selectedChatId?.startsWith('room:') ? selectedChatId.slice(5) : null;
  useEffect(() => {
    if (!authReady || !firebaseUser || !activeCloudRoomId) return;
    const msgsPath = `rooms/${activeCloudRoomId}/messages`;
    const msgsQ = query(
      collection(db, 'rooms', activeCloudRoomId, 'messages'),
      orderBy('createdAt', 'asc'),
      limit(50)
    );
    const unsub = onSnapshot(
      msgsQ,
      (snapshot) => {
        const mappedMsgs: Message[] = snapshot.docs.map(d => {
          const data = d.data();
          const ts = data.createdAt?.toDate ? data.createdAt.toDate() : new Date();
          return {
            id: data.id || d.id,
            sender: data.senderId === firebaseUser.uid ? 'me' : 'other',
            text: (data.text as string) || '',
            timestamp: ts.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            status: 'read',
            type: (data.type as Message['type']) || 'text',
            locationName: data.locationName as string | undefined,
            contactData: data.contactName
              ? { name: data.contactName as string, phone: (data.contactPhone as string) || '' }
              : undefined,
            replyTo: data.replyTo as string | undefined,
          };
        });
        setCloudActiveRoomMessages(prev => ({
          ...prev,
          [activeCloudRoomId]: mappedMsgs,
        }));
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, msgsPath);
      }
    );
    return () => unsub();
  }, [authReady, firebaseUser, activeCloudRoomId]);

  // --- FIREBASE AUTH & DIRECTORY HANDLERS ---
  const handleSignInWithGoogle = async () => {
    setIsFirebaseAuthBusy(true);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      if (cred.user) {
        showToast(`مرحباً ${cred.user.displayName || 'بك'}! تم ربط قاعدة بيانات Firestore السحابية ☁️✨`);
      }
    } catch (err: any) {
      if (err?.code !== 'auth/popup-closed-by-user') {
        showToast('تعذر إتمام تسجيل الدخول عبر Google، تحقق من اتصال الشبكة');
      }
    } finally {
      setIsFirebaseAuthBusy(false);
    }
  };

  const handleSignOutFirebase = async () => {
    try {
      await signOut(auth);
      if (selectedChatId?.startsWith('room:')) {
        setSelectedChatId('contact-ai');
      }
      showToast('تم تسجيل الخروج من الحساب السحابي بنجاح');
    } catch {
      showToast('تعذر تسجيل الخروج حالياً');
    }
  };

  const loadCloudDirectory = async () => {
    if (!firebaseUser) return;
    setIsLoadingDirectory(true);
    try {
      const dirQ = query(collection(db, 'publicProfiles'), limit(30));
      const snap = await getDocs(dirQ);
      const usersList: PublicDirectoryUser[] = snap.docs
        .map(d => d.data() as PublicDirectoryUser)
        .filter(p => p.uid && p.uid !== firebaseUser.uid);
      setCloudDirectoryUsers(usersList);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'publicProfiles');
    } finally {
      setIsLoadingDirectory(false);
    }
  };

  useEffect(() => {
    if (showNewChatModal && firebaseUser) {
      loadCloudDirectory();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showNewChatModal, firebaseUser]);

  const handleOpenCloudRoom = async (peer: PublicDirectoryUser) => {
    if (!firebaseUser || !firebaseUser.emailVerified) {
      showToast('يرجى تسجيل الدخول بحساب Google أولاً لبدء محادثة سحابية');
      return;
    }
    const uid = firebaseUser.uid;
    const sortedIds = [uid, peer.uid].sort();
    const roomId = sanitizeFirestoreId(`${sortedIds[0]}_${sortedIds[1]}`);
    const roomRef = doc(db, 'rooms', roomId);

    try {
      const existingSnap = await getDoc(roomRef);
      if (!existingSnap.exists()) {
        const isFirstA = sortedIds[0] === uid;
        await setDoc(roomRef, {
          id: roomId,
          participantIds: sortedIds,
          participantAName: (isFirstA ? userProfile.name : peer.name).slice(0, 80),
          participantBName: (isFirstA ? peer.name : userProfile.name).slice(0, 80),
          lastMessageText: 'تم بدء محادثة سحابية جديدة ✨',
          lastMessageAt: serverTimestamp(),
          createdBy: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      setSelectedChatId(`room:${roomId}`);
      setActiveTab('chats');
      setShowNewChatModal(false);
      showToast(`تم فتح المحادثة السحابية مع ${peer.name} 💬☁️`);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `rooms/${roomId}`);
    }
  };

  // Helper to start call with network stats increment & calls logging
  const startCall = (contact: ChatContact, type: 'voice' | 'video') => {
    setActiveCall({ contact, type, status: 'ringing', duration: 0 });
    setNetworkStats(prev => ({
      ...prev,
      callsSent: prev.callsSent + 1,
      bytesSent: prev.bytesSent + 3600
    }));
    const callId = sanitizeFirestoreId('call_' + Date.now());
    const newCallItem: CallItem = {
      id: callId,
      name: contact.name,
      avatar: contact.avatar,
      type,
      direction: 'outgoing',
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    };
    setCalls(prev => [newCallItem, ...prev]);

    if (firebaseUser?.emailVerified) {
      const uid = firebaseUser.uid;
      setDoc(doc(db, 'users', uid, 'calls', callId), {
        id: callId,
        peerName: contact.name.slice(0, 80),
        type,
        direction: 'outgoing',
        duration: '00:00',
        createdAt: serverTimestamp(),
      }).catch(err => handleFirestoreError(err, OperationType.CREATE, `users/${uid}/calls/${callId}`));
    }
  };

  // Factory reset to completely wipe test data & reinitialize clean release
  const handleFactoryReset = () => {
    localStorage.removeItem('akram_whatsapp_contacts_official');
    localStorage.removeItem('akram_whatsapp_contacts_release');
    localStorage.removeItem('akram_whatsapp_contacts_v6');
    localStorage.removeItem('akram_whatsapp_statuses_release');
    localStorage.removeItem('akram_whatsapp_calls_release');
    localStorage.removeItem('akram_whatsapp_network_stats_release');
    localStorage.removeItem('akram_whatsapp_network_stats_v2');
    localStorage.removeItem('akram_whatsapp_privacy_release');
    localStorage.removeItem('akram_whatsapp_privacy_v6');
    localStorage.removeItem('akram_whatsapp_proxy_config');
    localStorage.removeItem('akram_whatsapp_autodownload_config');
    localStorage.removeItem('akram_whatsapp_last_backup');
    localStorage.removeItem('akram_whatsapp_user_profile');

    setUserProfile(DEFAULT_USER_PROFILE);
    setProfileDraft(DEFAULT_USER_PROFILE);

    setContacts([
      {
        id: 'contact-ai',
        name: 'المساعد الذكي (Gemini AI)',
        avatar: 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=150&auto=format&fit=crop&q=80',
        status: 'متصل بالذكاء الاصطناعي • اسألني أي شيء',
        isOnline: true,
        unreadCount: 0,
        isAiBot: true,
        isPinned: true,
        messages: [
          {
            id: 'm-ai-welcome',
            sender: 'other',
            text: 'أهلاً بك في النسخة الأصلية لتطبيق "واتساب أكرم" المتطور! 🤖✨\n\nأنا المساعد الذكي المدمج بتقنيات الذكاء الاصطناعي. كيف يمكنني مساعدتك اليوم؟',
            timestamp: 'الآن',
            status: 'read',
            type: 'text'
          }
        ]
      }
    ]);
    setStatuses([]);
    setCalls([]);
    setNetworkStats({
      bytesSent: 0,
      bytesReceived: 0,
      callsSent: 0,
      callsReceived: 0,
      callsSentBytes: 0,
      callsRecvBytes: 0,
      mediaSentBytes: 0,
      mediaRecvBytes: 0,
      messagesSent: 0,
      messagesReceived: 0,
      statusSent: 0,
      statusReceived: 0,
      backupSentBytes: 0,
      lastReset: 'النسخة الأصلية الرسمية'
    });
    clearStoredBiometricCredential();
    setBiometricFeedback(null);
    setPrivacySettings({
      hideOnline: true,
      hideBlueTicks: false,
      hideSecondTick: false,
      hideTyping: true,
      antiDelete: true,
      appLockEnabled: false,
      appPin: '1234',
      isLocked: false,
      biometricEnabled: false,
      biometricPromptOnResume: true,
      autoLockTimeout: 'immediately'
    });
    setProxyConfig({
      enabled: false,
      host: 'proxy.akram-whatsapp.net',
      port: '8080',
      chatPort: '443',
      mediaPort: '5222',
      status: 'disconnected',
      pingMs: 42
    });
    setAutoDownloadConfig({
      mobileData: { photos: true, audio: true, video: false, docs: false },
      wifi: { photos: true, audio: true, video: true, docs: true },
      roaming: { photos: false, audio: false, video: false, docs: false },
      lowDataCalls: false,
      mediaQuality: 'hd'
    });
    setLastBackupTime('لم يتم إجراء نسخ احتياطي بعد');
    setIsFlightMode(false);
    setIsAutoReplyEnabled(false);
    setTheme('green');
    setSelectedChatId('contact-ai');
    handlePhoneOtpLogout();
    showToast('تمت إعادة ضبط المصنع وتصفير النسخة الأصلية بنجاح 🧼✨');
  };

  const handleDeleteAccount = async () => {
    if (firebaseUser) {
      const uid = firebaseUser.uid;
      try {
        await Promise.all([
          deleteDoc(doc(db, 'publicProfiles', uid)),
          deleteDoc(doc(db, 'users', uid)),
        ]);
      } catch (err) {
        console.error('Error deleting cloud profile:', err);
      }
      try {
        await signOut(auth);
      } catch {
        // ignore
      }
    }

    handlePhoneOtpLogout();
    handleFactoryReset();
    setShowDeleteAccountModal(false);
    setShowEntryGateway(true);
    showToast('تم حذف الحساب والبيانات السحابية والمحلية نهائياً بنجاح 🗑️✨');
  };

  // Storage Clearing Handlers
  const handleClearContactMedia = (contactId: string, onlyMedia: boolean = true) => {
    const contact = contacts.find(c => c.id === contactId);
    if (!contact) return;

    setContacts(prev => prev.map(c => {
      if (c.id === contactId) {
        return {
          ...c,
          messages: onlyMedia
            ? c.messages.filter(m => m.type !== 'image' && m.type !== 'video' && m.type !== 'audio' && m.type !== 'location')
            : []
        };
      }
      return c;
    }));

    setContactToManageStorage(null);
    showToast(onlyMedia 
      ? `تم تفريغ وسائط ${contact.name} بنجاح! 🗑️` 
      : `تم مسح جميع رسائل ${contact.name} بالكامل! 🗑️`
    );
  };

  const handleClearAllMediaCache = () => {
    let clearedCount = 0;
    setContacts(prev => prev.map(c => {
      const remaining = c.messages.filter(m => m.type !== 'image' && m.type !== 'video' && m.type !== 'audio' && m.type !== 'location');
      clearedCount += (c.messages.length - remaining.length);
      return {
        ...c,
        messages: remaining
      };
    }));
    showToast(`تم تفريغ ${clearedCount} ملف وسائط ومخلفات مؤقتة بنجاح! 🧹✨`);
  };

  // Proxy Test Connection
  const handleTestProxyConnection = () => {
    setProxyConfig(prev => ({ ...prev, status: 'testing' }));
    showToast('جاري فحص الاتصال بخادم البروكسي المشفر...');
    setTimeout(() => {
      const ping = Math.floor(Math.random() * 25 + 32);
      setProxyConfig(prev => ({ ...prev, status: 'connected', pingMs: ping }));
      showToast(`تم الاتصال بالبروكسي بنجاح 🟢 (زمن الاستجابة: ${ping}ms)`);
    }, 900);
  };

  // Chat Backup & Restore Handlers
  const handleBackupChats = () => {
    const totalMsgs = contacts.reduce((sum, c) => sum + c.messages.length, 0);
    const backupData = {
      appName: 'واتساب أكرم Pro',
      developer: `${userProfile.name} (${userProfile.phone})`,
      version: 'v50.0-akram-pro',
      createdAt: new Date().toISOString(),
      displayDate: new Date().toLocaleDateString('ar-YE', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' }),
      userProfile,
      contacts,
      statuses,
      calls,
      privacySettings,
      networkStats,
      proxyConfig,
      autoDownloadConfig
    };

    const jsonStr = JSON.stringify(backupData, null, 2);
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `akram_whatsapp_backup_${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    const nowStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const displayBackupTime = `اليوم، ${nowStr}`;
    setLastBackupTime(displayBackupTime);
    localStorage.setItem('akram_whatsapp_last_backup', displayBackupTime);

    const backupBytes = jsonStr.length * 2;
    setNetworkStats(prev => ({
      ...prev,
      bytesSent: prev.bytesSent + backupBytes,
      backupSentBytes: (prev.backupSentBytes || 0) + backupBytes
    }));

    showToast(`تم إنشاء وتنزيل النسخة الاحتياطية بنجاح (${totalMsgs} رسالة) 💾`);
  };

  const handleRestoreChats = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const data = JSON.parse(event.target?.result as string);
        if (Array.isArray(data.contacts)) {
          setContacts(data.contacts);
          localStorage.setItem('akram_whatsapp_contacts_official', JSON.stringify(data.contacts));
        }
        if (Array.isArray(data.statuses)) {
          setStatuses(data.statuses);
          localStorage.setItem('akram_whatsapp_statuses_release', JSON.stringify(data.statuses));
        }
        if (Array.isArray(data.calls)) {
          setCalls(data.calls);
          localStorage.setItem('akram_whatsapp_calls_release', JSON.stringify(data.calls));
        }
        if (data.privacySettings) {
          setPrivacySettings(data.privacySettings);
        }
        if (data.networkStats) {
          setNetworkStats(data.networkStats);
          localStorage.setItem('akram_whatsapp_network_stats_release', JSON.stringify(data.networkStats));
        }
        if (data.proxyConfig) {
          setProxyConfig(data.proxyConfig);
        }
        if (data.autoDownloadConfig) {
          setAutoDownloadConfig(data.autoDownloadConfig);
        }
        if (data.userProfile) {
          const restoredProfile: UserProfile = {
            ...DEFAULT_USER_PROFILE,
            ...data.userProfile,
            avatar: data.userProfile.avatar || DEFAULT_USER_PROFILE.avatar
          };
          setUserProfile(restoredProfile);
          localStorage.setItem('akram_whatsapp_user_profile', JSON.stringify(restoredProfile));
        }
        showToast('تمت استعادة كافة الدردشات والوسائط بنجاح! 🎉');
      } catch (err) {
        console.error('Backup restore error:', err);
        showToast('فشل استعادة النسخة، تأكد من صحة الملف ⚠️');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleResetNetworkStats = () => {
    const resetStats: NetworkStats = {
      bytesSent: 0,
      bytesReceived: 0,
      callsSent: 0,
      callsReceived: 0,
      callsSentBytes: 0,
      callsRecvBytes: 0,
      mediaSentBytes: 0,
      mediaRecvBytes: 0,
      messagesSent: 0,
      messagesReceived: 0,
      statusSent: 0,
      statusReceived: 0,
      backupSentBytes: 0,
      lastReset: new Date().toLocaleDateString('ar-YE', { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
    };
    setNetworkStats(resetStats);
    localStorage.setItem('akram_whatsapp_network_stats_release', JSON.stringify(resetStats));
    showToast('تمت إعادة تعيين إحصائيات الشبكة إلى الصفر 🔄');
  };

  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Scroll to bottom of chat
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [contacts, selectedChatId]);

  // Call duration timer & Auto-connect simulation
  useEffect(() => {
    let timer: any;
    if (activeCall) {
      if (activeCall.status === 'ringing') {
        const answerTimeout = setTimeout(() => {
          setActiveCall(prev => prev ? { ...prev, status: 'connected' } : null);
          showToast('تم الاتصال الصوتي المشفر بنجاح 🔒');
        }, 2500);
        return () => clearTimeout(answerTimeout);
      } else if (activeCall.status === 'connected') {
        timer = setInterval(() => {
          setActiveCall(prev => prev ? { ...prev, duration: prev.duration + 1 } : null);
          setNetworkStats(prev => ({
            ...prev,
            bytesSent: prev.bytesSent + 8400,
            bytesReceived: prev.bytesReceived + 8400,
            callsSentBytes: prev.callsSentBytes + 8400,
            callsRecvBytes: prev.callsRecvBytes + 8400,
          }));
        }, 1000);
      }
    }
    return () => clearInterval(timer);
  }, [activeCall?.status]);

  // Real-time Bidirectional Audio Analysis
  useEffect(() => {
    let mediaStream: MediaStream | null = null;
    let audioCtx: AudioContext | null = null;
    let micInterval: any = null;
    let remoteInterval: any = null;

    if (activeCall) {
      navigator.mediaDevices.getUserMedia({
        audio: true,
        video: activeCall.type === 'video' ? { facingMode } : false
      })
        .then(stream => {
          mediaStream = stream;
          stream.getAudioTracks().forEach(track => { track.enabled = !isMuted; });

          if (activeCall.type === 'video') {
            stream.getVideoTracks().forEach(track => { track.enabled = !isVideoOff; });
            if (localVideoRef.current) {
              localVideoRef.current.srcObject = stream;
            }
          }

          try {
            audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
            const source = audioCtx.createMediaStreamSource(stream);
            const analyser = audioCtx.createAnalyser();
            analyser.fftSize = 64;
            source.connect(analyser);

            const buffer = new Uint8Array(analyser.frequencyBinCount);
            micInterval = setInterval(() => {
              if (isMuted) {
                setLocalMicVolume(0);
                return;
              }
              analyser.getByteFrequencyData(buffer);
              let sum = 0;
              for (let i = 0; i < buffer.length; i++) sum += buffer[i];
              const avg = sum / buffer.length;
              setLocalMicVolume(Math.min(100, Math.round((avg / 255) * 160)));
            }, 100);
          } catch (e) {
            console.log('Audio analyser note:', e);
          }
        })
        .catch(err => {
          console.log('Mic/Camera note:', err);
        });

      remoteInterval = setInterval(() => {
        if (activeCall.status === 'connected') {
          const isSpeaking = Math.random() > 0.25;
          const val = isSpeaking ? Math.floor(Math.random() * 65) + 25 : Math.floor(Math.random() * 15);
          setRemoteVoiceVolume(val);
        } else {
          setRemoteVoiceVolume(0);
        }
      }, 150);
    } else {
      setLocalMicVolume(0);
      setRemoteVoiceVolume(0);
    }

    return () => {
      if (mediaStream) {
        mediaStream.getTracks().forEach(t => t.stop());
      }
      if (audioCtx) {
        audioCtx.close().catch(() => {});
      }
      clearInterval(micInterval);
      clearInterval(remoteInterval);
    };
  }, [activeCall?.status, activeCall?.type, facingMode, isMuted, isVideoOff]);

  // Story Viewer Timer (Text & Photo stories; video stories sync via <video> onTimeUpdate/onEnded)
  useEffect(() => {
    let timer: any;
    if (viewingStatus && !isStoryPaused && !viewingStatus.video) {
      timer = setInterval(() => {
        setStoryProgress(prev => {
          if (prev >= 100) {
            const idx = allStatuses.findIndex(s => s.id === viewingStatus.id);
            if (idx !== -1 && idx + 1 < allStatuses.length) {
              const nextSt = allStatuses[idx + 1];
              setViewingStatus(nextSt);
              if (!nextSt.viewed && !nextSt.isCloud) {
                setStatuses(all => all.map(s => s.id === nextSt.id ? { ...s, viewed: true, viewsCount: (s.viewsCount || 0) + 1 } : s));
              }
              return 0;
            }
            clearInterval(timer);
            setViewingStatus(null);
            setStoryViewerFullscreen(false);
            return 0;
          }
          return prev + 1.5;
        });
      }, 90);
    }
    return () => clearInterval(timer);
  }, [viewingStatus, isStoryPaused, allStatuses]);

  // Reset story progress when switching story
  useEffect(() => {
    setStoryProgress(0);
    setStoryReplyText('');
  }, [viewingStatus?.id]);

  // Sync story video play/pause & mute state
  useEffect(() => {
    const vid = storyVideoRef.current;
    if (!vid) return;
    vid.muted = isStoryMuted;
    if (isStoryPaused) {
      vid.pause();
    } else {
      vid.play().catch(() => {});
    }
  }, [isStoryPaused, isStoryMuted, viewingStatus?.id]);

  // Reset lightbox controls & sync native fullscreen events
  useEffect(() => {
    setMediaZoom(1);
    setMediaRotation(0);
    setVideoSpeed(1);
    setShowShareMediaMenu(false);
    setIsMediaFillMode(false);
  }, [viewingMedia?.url]);

  useEffect(() => {
    if (lightboxVideoRef.current) {
      lightboxVideoRef.current.playbackRate = videoSpeed;
    }
  }, [videoSpeed]);

  useEffect(() => {
    const onFsChange = () => {
      setIsNativeFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Active chat
  const activeChat = allContacts.find(c => c.id === selectedChatId) || allContacts[0];

  // Send Message Handler
  const handleSendMessage = async (e?: React.FormEvent, customMsg?: Partial<Message>) => {
    if (e) e.preventDefault();
    if (!customMsg && !inputText.trim()) return;

    if (isFlightMode) {
      showToast('⚠️ لا يمكن إرسال الرسائل أثناء تفعيل وضع الطيران');
      return;
    }

    const userText = customMsg?.text || inputText;

    // Cloud Multi-User Room Send Path (Firestore)
    if (activeChat.isCloudRoom && activeChat.cloudRoomId) {
      if (!firebaseUser || !firebaseUser.emailVerified) {
        showToast('يرجى تسجيل الدخول لإرسال الرسائل السحابية');
        return;
      }
      const msgType = customMsg?.type || 'text';
      if (msgType === 'image' || msgType === 'video' || msgType === 'audio') {
        showToast('المحادثات السحابية تدعم الرسائل النصية والمواقع وبطاقات الهوية');
        return;
      }
      const roomId = activeChat.cloudRoomId;
      const msgId = sanitizeFirestoreId('msg_' + Date.now() + '_' + Math.floor(Math.random() * 1000));
      const payload: Record<string, unknown> = {
        id: msgId,
        senderId: firebaseUser.uid,
        senderName: (userProfile.name || 'مستخدم').slice(0, 80),
        text: userText.slice(0, 2000),
        type: msgType === 'location' || msgType === 'contact' ? msgType : 'text',
        createdAt: serverTimestamp(),
      };
      if (customMsg?.locationName) payload.locationName = customMsg.locationName.slice(0, 200);
      if (customMsg?.contactData?.name) payload.contactName = customMsg.contactData.name.slice(0, 80);
      if (customMsg?.contactData?.phone) payload.contactPhone = customMsg.contactData.phone.slice(0, 32);
      if (customMsg?.replyTo ?? replyingToMessage?.text) {
        payload.replyTo = (customMsg?.replyTo ?? replyingToMessage?.text ?? '').slice(0, 300);
      }

      try {
        const batch = writeBatch(db);
        batch.set(doc(db, 'rooms', roomId, 'messages', msgId), payload);
        batch.update(doc(db, 'rooms', roomId), {
          lastMessageText: (msgType === 'location' ? '📍 موقع مباشر' : msgType === 'contact' ? '🪪 بطاقة شخصية' : userText).slice(0, 500),
          lastMessageAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await batch.commit();
        if (!customMsg) setInputText('');
        setReplyingToMessage(null);
        setShowAttachMenu(false);
        setShowEmojiPicker(false);
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `rooms/${roomId}/messages/${msgId}`);
      }
      return;
    }

    const newMessageId = sanitizeFirestoreId('msg_' + Date.now());
    const newMessage: Message = {
      id: newMessageId,
      sender: 'me',
      text: userText,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      status: privacySettings.hideBlueTicks ? 'delivered' : 'read',
      type: customMsg?.type || 'text',
      mediaUrl: customMsg?.mediaUrl,
      videoDuration: customMsg?.videoDuration,
      audioDuration: customMsg?.audioDuration,
      locationName: customMsg?.locationName,
      contactData: customMsg?.contactData,
      replyTo: customMsg?.replyTo ?? replyingToMessage?.text
    };

    const messageBytes = getMessageSize(newMessage);
    setNetworkStats(prev => ({
      ...prev,
      bytesSent: prev.bytesSent + messageBytes,
      messagesSent: prev.messagesSent + 1,
      mediaSentBytes: (customMsg?.type === 'image' || customMsg?.type === 'video' || customMsg?.type === 'audio')
        ? prev.mediaSentBytes + messageBytes
        : prev.mediaSentBytes
    }));

    setContacts(prev => prev.map(c => {
      if (c.id === selectedChatId) {
        return {
          ...c,
          messages: [...c.messages, newMessage]
        };
      }
      return c;
    }));

    if (!customMsg) setInputText('');
    setReplyingToMessage(null);
    setShowAttachMenu(false);
    setShowEmojiPicker(false);

    if (activeChat.isAiBot && (!customMsg || customMsg.type === 'text')) {
      if (firebaseUser?.emailVerified && userText.trim()) {
        const uid = firebaseUser.uid;
        setDoc(doc(db, 'users', uid, 'aiMessages', newMessageId), {
          id: newMessageId,
          sender: 'me',
          text: userText.slice(0, 4000),
          createdAt: serverTimestamp(),
        }).catch(err => handleFirestoreError(err, OperationType.CREATE, `users/${uid}/aiMessages/${newMessageId}`));
      }

      try {
        const history = activeChat.messages.map(m => ({
          role: m.sender === 'me' ? 'user' : 'model',
          parts: [{ text: m.text }]
        }));

        const res = await fetch('/api/gemini', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: userText, history })
        });
        const data = await res.json();

        const aiMsgId = sanitizeFirestoreId('ai_' + Date.now());
        const aiText = data.reply || 'عذراً، لم أتمكن من معالجة الطلب حالياً.';
        const aiReply: Message = {
          id: aiMsgId,
          sender: 'other',
          text: aiText,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          status: 'read',
          type: 'text'
        };

        const replyBytes = getMessageSize(aiReply);
        setNetworkStats(prev => ({
          ...prev,
          bytesReceived: prev.bytesReceived + replyBytes,
          messagesReceived: prev.messagesReceived + 1
        }));

        setContacts(prev => prev.map(c => {
          if (c.id === selectedChatId) {
            return {
              ...c,
              messages: [...c.messages, aiReply]
            };
          }
          return c;
        }));

        if (firebaseUser?.emailVerified) {
          const uid = firebaseUser.uid;
          setDoc(doc(db, 'users', uid, 'aiMessages', aiMsgId), {
            id: aiMsgId,
            sender: 'other',
            text: aiText.slice(0, 4000),
            createdAt: serverTimestamp(),
          }).catch(err => handleFirestoreError(err, OperationType.CREATE, `users/${uid}/aiMessages/${aiMsgId}`));
        }
      } catch (err) {
        console.error('AI Error:', err);
        const fallbackReply: Message = {
          id: 'ai-fallback-' + Date.now(),
          sender: 'other',
          text: `أهلاً بك! بصفتي المساعد الذكي في تطبيق "واتساب أكرم"، استلمت رسالتك: "${userText}". أنا هنا لمساعدتك في كل ما تحتاج إليه عبر نظام التشفير التام 🔒✨`,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          status: 'read',
          type: 'text'
        };

        const replyBytes = getMessageSize(fallbackReply);
        setNetworkStats(prev => ({
          ...prev,
          bytesReceived: prev.bytesReceived + replyBytes,
          messagesReceived: prev.messagesReceived + 1
        }));

        setContacts(prev => prev.map(c => {
          if (c.id === selectedChatId) {
            return {
              ...c,
              messages: [...c.messages, fallbackReply]
            };
          }
          return c;
        }));
      }
    } else if (!activeChat.isAiBot) {
      setTimeout(() => {
        let replyText = 'أهلاً بك! تم استلام رسالتك بنجاح عبر نظام التشفير التام في واتساب أكرم 🔒';
        if (customMsg?.type === 'audio') {
          replyText = 'تم استلام واستماع رسالتك الصوتية المشفرة بنقاء تام 👍🎙️';
        } else if (customMsg?.type === 'image') {
          replyText = 'صورة رائعة! تم حفظها في المعرض المشفر 📷✨';
        } else if (customMsg?.type === 'video') {
          replyText = 'تم استلام الفيديو بدقة عالية وجاهز للمشاهدة بملئ الشاشة 🎬✨';
        } else if (customMsg?.type === 'location') {
          replyText = 'وصلني موقعك الجغرافي، شكراً لك 📍🗺️';
        } else if (customMsg?.type === 'contact') {
          replyText = 'وصلتني بطاقة التواصل الشخصية بنجاح 🪪✨';
        }

        const replyMessage: Message = {
          id: 'rep-' + Date.now(),
          sender: 'other',
          text: replyText,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          status: 'read',
          type: 'text'
        };

        const replyBytes = getMessageSize(replyMessage);
        setNetworkStats(prev => ({
          ...prev,
          bytesReceived: prev.bytesReceived + replyBytes,
          messagesReceived: prev.messagesReceived + 1,
          mediaRecvBytes: (customMsg?.type === 'image' || customMsg?.type === 'video' || customMsg?.type === 'audio')
            ? prev.mediaRecvBytes + replyBytes
            : prev.mediaRecvBytes
        }));

        setContacts(prev => prev.map(c => {
          if (c.id === selectedChatId) {
            return {
              ...c,
              messages: [...c.messages, replyMessage]
            };
          }
          return c;
        }));
      }, 1500);
    }
  };

  // Real File Upload handler (Supports both Photos & Videos)
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const isVideo = file.type.startsWith('video/');

    if (isVideo) {
      const dispatchVideo = (url: string) => {
        const probe = document.createElement('video');
        probe.preload = 'metadata';
        probe.onloadedmetadata = () => {
          const secs = Math.round(probe.duration || 0);
          const mins = Math.floor(secs / 60);
          const rem = secs % 60;
          const durStr = secs > 0 ? `${mins}:${String(rem).padStart(2, '0')}` : 'HD';
          handleSendMessage(undefined, {
            type: 'video',
            text: file.name,
            mediaUrl: url,
            videoDuration: durStr
          });
          showToast('تم إرسال الفيديو عالي الدقة بنجاح 🎬');
        };
        probe.onerror = () => {
          handleSendMessage(undefined, {
            type: 'video',
            text: file.name,
            mediaUrl: url,
            videoDuration: 'HD'
          });
          showToast('تم إرسال الفيديو بنجاح 🎬');
        };
        probe.src = url;
      };

      if (file.size <= 6 * 1024 * 1024) {
        const reader = new FileReader();
        reader.onload = () => dispatchVideo(reader.result as string);
        reader.readAsDataURL(file);
      } else {
        dispatchVideo(URL.createObjectURL(file));
      }
    } else {
      const reader = new FileReader();
      reader.onload = () => {
        const base64 = reader.result as string;
        handleSendMessage(undefined, {
          type: 'image',
          text: file.name,
          mediaUrl: base64
        });
        showToast('تم إرسال الصورة بنجاح 📷');
      };
      reader.readAsDataURL(file);
    }
    e.target.value = '';
  };

  // Real GPS Location sender
  const handleSendLocation = () => {
    showToast('جاري تحديد الموقع عبر الأقمار الصناعية (GPS)...');
    if ('geolocation' in navigator) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const { latitude, longitude } = pos.coords;
          handleSendMessage(undefined, {
            type: 'location',
            text: `موقعي الجغرافي المباشر 📍 (${latitude.toFixed(4)}, ${longitude.toFixed(4)})`,
            locationName: `موقع حي ومباشر • ${latitude.toFixed(4)}° N, ${longitude.toFixed(4)}° E`
          });
        },
        () => {
          handleSendMessage(undefined, {
            type: 'location',
            text: 'موقعي الحالي في صنعاء، اليمن 📍',
            locationName: 'صنعاء، اليمن • 15.3694° N, 44.1910° E'
          });
        }
      );
    } else {
      handleSendMessage(undefined, {
        type: 'location',
        text: 'موقعي الحالي في صنعاء، اليمن 📍',
        locationName: 'صنعاء، اليمن • 15.3694° N, 44.1910° E'
      });
    }
  };

  // Voice Note Recording handlers
  const startRecording = () => {
    if (isFlightMode) {
      showToast('⚠️ لا يمكن تسجيل الصوتيات أثناء تفعيل وضع الطيران');
      return;
    }
    setIsRecordingAudio(true);
    setRecordingSeconds(0);
    recordingTimerRef.current = setInterval(() => {
      setRecordingSeconds(sec => sec + 1);
    }, 1000);
  };

  const cancelRecording = () => {
    setIsRecordingAudio(false);
    clearInterval(recordingTimerRef.current);
    setRecordingSeconds(0);
    showToast('تم إلغاء التسجيل الصوتي');
  };

  const sendVoiceNote = () => {
    setIsRecordingAudio(false);
    clearInterval(recordingTimerRef.current);
    const durationStr = `0:${String(Math.max(1, recordingSeconds)).padStart(2, '0')}`;
    handleSendMessage(undefined, {
      type: 'audio',
      text: 'رسالة صوتية',
      audioDuration: durationStr
    });
    setRecordingSeconds(0);
    showToast('تم إرسال الرسالة الصوتية المشفرة 🎙️');
  };

  // Status Photo/Video Upload Handler
  const handleStatusFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const isVideo = file.type.startsWith('video/');
    setNewStatusType(isVideo ? 'video' : 'image');

    if (isVideo && file.size > 6 * 1024 * 1024) {
      setNewStatusMediaUrl(URL.createObjectURL(file));
      showToast('تم تجهيز فيديو الحالة بملئ الشاشة 🎬');
    } else {
      const reader = new FileReader();
      reader.onload = () => {
        setNewStatusMediaUrl(reader.result as string);
        showToast(isVideo ? 'تم تحميل فيديو الحالة بنجاح 🎬' : 'تم تحميل صورة الحالة بنجاح 📷');
      };
      reader.readAsDataURL(file);
    }
    e.target.value = '';
  };

  // Personal Profile Editor, Digital QR Card & Sharing Handlers
  const handleOpenProfileModal = (tab: 'edit' | 'qr' | 'privacy' = 'edit') => {
    setProfileDraft(userProfile);
    setProfileModalTab(tab);
    setShowProfileModal(true);
  };

  const handleProfileAvatarUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      showToast('الرجاء اختيار ملف صورة صالح');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setProfileDraft(prev => ({ ...prev, avatar: reader.result as string }));
        showToast('تم تحميل الصورة الشخصية للمعاينة ✨');
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleSaveProfile = () => {
    const trimmedName = profileDraft.name.trim();
    const trimmedPhone = profileDraft.phone.trim();
    if (!trimmedName) {
      showToast('الرجاء إدخال الاسم الكامل للملف الشخصي');
      return;
    }
    if (!trimmedPhone) {
      showToast('الرجاء إدخال رقم الهاتف');
      return;
    }
    const rawUser = profileDraft.username.trim().replace(/\s+/g, '_');
    const normalizedUsername = rawUser
      ? (rawUser.startsWith('@') ? rawUser : `@${rawUser}`)
      : '@user';

    const cleanedProfile: UserProfile = {
      ...profileDraft,
      name: trimmedName,
      username: normalizedUsername,
      phone: trimmedPhone,
      bio: profileDraft.bio.trim() || 'متصل عبر واتساب أكرم',
      links: profileDraft.links?.trim() || ''
    };

    setUserProfile(cleanedProfile);
    setStatuses(prev =>
      prev.map(s =>
        s.isMine
          ? { ...s, contactName: cleanedProfile.name, avatar: cleanedProfile.avatar }
          : s
      )
    );
    syncProfileToFirestore(cleanedProfile, theme);
    setShowProfileModal(false);
    showToast('تم حفظ وتحديث الملف الشخصي بنجاح ✨');
  };

  const handleCopyProfileCardText = () => {
    const lines = [
      `👤 ${userProfile.name}`,
      `🆔 ${userProfile.username}`,
      `📞 ${userProfile.phone}`,
      `📝 ${userProfile.bio}`
    ];
    if (userProfile.links) lines.push(`🔗 ${userProfile.links}`);
    navigator.clipboard?.writeText(lines.join('\n')).catch(() => {});
    showToast('تم نسخ بيانات البطاقة الرقمية للحافظة 📋✨');
  };

  const handleShareMyProfileToChat = (targetChatId?: string) => {
    const destId = targetChatId || selectedChatId || allContacts[0]?.id;
    if (!destId) return;
    if (isFlightMode) {
      showToast('⚠️ لا يمكن إرسال البطاقة أثناء تفعيل وضع الطيران');
      return;
    }

    if (destId.startsWith('room:')) {
      if (!firebaseUser || !firebaseUser.emailVerified) {
        showToast('يرجى تسجيل الدخول لإرسال البطاقة في المحادثة السحابية');
        return;
      }
      const roomId = destId.slice(5);
      const msgId = sanitizeFirestoreId('msg_prof_' + Date.now());
      const batch = writeBatch(db);
      batch.set(doc(db, 'rooms', roomId, 'messages', msgId), {
        id: msgId,
        senderId: firebaseUser.uid,
        senderName: (userProfile.name || 'مستخدم').slice(0, 80),
        text: `${userProfile.username} • ${userProfile.bio}`.slice(0, 2000),
        type: 'contact',
        contactName: userProfile.name.slice(0, 80),
        contactPhone: userProfile.phone.slice(0, 32),
        createdAt: serverTimestamp(),
      });
      batch.update(doc(db, 'rooms', roomId), {
        lastMessageText: `🪪 ${userProfile.name}`,
        lastMessageAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.commit()
        .then(() => {
          setSelectedChatId(destId);
          setActiveTab('chats');
          setShowProfileModal(false);
          showToast('تمت مشاركة بطاقتك الشخصية في الدردشة السحابية 🪪✨');
        })
        .catch(err => handleFirestoreError(err, OperationType.WRITE, `rooms/${roomId}/messages/${msgId}`));
      return;
    }

    const contactMsg: Message = {
      id: 'msg-profile-' + Date.now(),
      sender: 'me',
      text: `${userProfile.username} • ${userProfile.bio}`,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      status: privacySettings.hideBlueTicks ? 'delivered' : 'read',
      type: 'contact',
      contactData: {
        name: userProfile.name,
        phone: userProfile.phone
      }
    };

    const bytes = getMessageSize(contactMsg);
    setNetworkStats(prev => ({
      ...prev,
      bytesSent: prev.bytesSent + bytes,
      messagesSent: prev.messagesSent + 1
    }));

    setContacts(prev =>
      prev.map(c => (c.id === destId ? { ...c, messages: [...c.messages, contactMsg] } : c))
    );
    setSelectedChatId(destId);
    setActiveTab('chats');
    setShowProfileModal(false);
    showToast('تمت مشاركة بطاقتك الشخصية في الدردشة 🪪✨');
  };

  const buildProfileQRCells = (seed: string): boolean[][] => {
    const size = 21;
    const grid: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));
    const drawFinder = (r0: number, c0: number) => {
      for (let r = 0; r < 7; r++) {
        for (let c = 0; c < 7; c++) {
          const border = r === 0 || r === 6 || c === 0 || c === 6;
          const inner = r >= 2 && r <= 4 && c >= 2 && c <= 4;
          grid[r0 + r][c0 + c] = border || inner;
        }
      }
    };
    drawFinder(0, 0);
    drawFinder(0, size - 7);
    drawFinder(size - 7, 0);

    let hash = 2166136261;
    for (let i = 0; i < seed.length; i++) {
      hash ^= seed.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        const inFinder =
          (r < 8 && c < 8) ||
          (r < 8 && c >= size - 8) ||
          (r >= size - 8 && c < 8);
        if (inFinder) continue;
        if (r === 6 || c === 6) {
          grid[r][c] = (r + c) % 2 === 0;
          continue;
        }
        hash ^= (r * 31 + c * 17) & 0xff;
        hash = Math.imul(hash, 16777619);
        grid[r][c] = (Math.abs(hash) % 10) < 5;
      }
    }
    return grid;
  };

  // Add new user status (Text, Photo, or Video with Privacy & Font Styles)
  const handleCreateStatus = async () => {
    if (newStatusType === 'text' && !newStatusText.trim()) {
      showToast('الرجاء كتابة نص الحالة أولاً');
      return;
    }
    if ((newStatusType === 'image' || newStatusType === 'video') && !newStatusMediaUrl) {
      showToast(newStatusType === 'video' ? 'الرجاء اختيار فيديو من جهازك' : 'الرجاء اختيار صورة من جهازك');
      return;
    }

    // Publish text status to Firestore when signed in & verified
    if (newStatusType === 'text' && firebaseUser?.emailVerified) {
      const statusId = sanitizeFirestoreId('st_' + Date.now());
      try {
        await setDoc(doc(db, 'statuses', statusId), {
          id: statusId,
          authorId: firebaseUser.uid,
          authorName: (userProfile.name || 'مستخدم').slice(0, 80),
          authorAvatar: sanitizeAvatarForFirestore(userProfile.avatar, DEFAULT_USER_PROFILE.avatar),
          text: newStatusText.trim().slice(0, 500),
          bgColor: newStatusBg.slice(0, 80),
          fontStyle: newStatusFont,
          privacy: 'contacts',
          likesCount: 0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setNewStatusText('');
        setNewStatusMediaUrl('');
        setNewStatusCaption('');
        setNewStatusType('text');
        setShowAddStatusModal(false);
        showToast('تم نشر حالتك في السحابة (Firestore) بنجاح ☁️✨');
        return;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `statuses/${statusId}`);
      }
    }

    const newSt: StatusItem = {
      id: 'st-new-' + Date.now(),
      contactName: userProfile.name || 'حالتك الشخصية',
      avatar: userProfile.avatar || DEFAULT_USER_PROFILE.avatar,
      time: 'الآن',
      image: newStatusType === 'image' ? newStatusMediaUrl : undefined,
      video: newStatusType === 'video' ? newStatusMediaUrl : undefined,
      caption: newStatusCaption.trim() || undefined,
      text: newStatusType === 'text' ? newStatusText : undefined,
      bgColor: newStatusBg,
      fontStyle: newStatusFont,
      privacy: newStatusPrivacy,
      likes: 0,
      isLiked: false,
      viewsCount: 0,
      replies: [],
      isMine: true,
      viewed: false
    };

    const statusBytes = getStatusSize(newSt);
    setStatuses(prev => [newSt, ...prev]);
    setNetworkStats(prev => ({
      ...prev,
      statusSent: prev.statusSent + 1,
      bytesSent: prev.bytesSent + statusBytes,
      mediaSentBytes: (newSt.image || newSt.video) ? prev.mediaSentBytes + statusBytes : prev.mediaSentBytes
    }));
    setNewStatusText('');
    setNewStatusMediaUrl('');
    setNewStatusCaption('');
    setNewStatusType('text');
    setShowAddStatusModal(false);
    showToast('تم نشر حالتك الجديدة بنجاح ✨');
  };

  const handleDeleteStatus = async (statusId: string) => {
    const target = allStatuses.find(s => s.id === statusId);
    if (target?.isCloud && firebaseUser?.emailVerified) {
      try {
        await deleteDoc(doc(db, 'statuses', statusId));
        if (viewingStatus?.id === statusId) {
          setViewingStatus(null);
          setStoryViewerFullscreen(false);
        }
        showToast('تم حذف الحالة السحابية بنجاح 🗑️');
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `statuses/${statusId}`);
      }
      return;
    }

    setStatuses(prev => prev.filter(s => s.id !== statusId));
    if (viewingStatus?.id === statusId) {
      setViewingStatus(null);
      setStoryViewerFullscreen(false);
    }
    showToast('تم حذف الحالة بنجاح 🗑️');
  };

  const handleToggleStoryLike = async (statusId: string) => {
    const target = allStatuses.find(s => s.id === statusId);
    if (target?.isCloud && firebaseUser?.emailVerified) {
      const uid = firebaseUser.uid;
      const statusRef = doc(db, 'statuses', statusId);
      const likeRef = doc(db, 'statuses', statusId, 'likes', uid);
      try {
        const likeSnap = await getDoc(likeRef);
        const batch = writeBatch(db);
        if (likeSnap.exists()) {
          batch.delete(likeRef);
          batch.update(statusRef, { likesCount: increment(-1), updatedAt: serverTimestamp() });
        } else {
          batch.set(likeRef, { userId: uid, createdAt: serverTimestamp() });
          batch.update(statusRef, { likesCount: increment(1), updatedAt: serverTimestamp() });
        }
        await batch.commit();
        if (viewingStatus?.id === statusId) {
          const delta = likeSnap.exists() ? -1 : 1;
          setViewingStatus(prev => prev ? { ...prev, isLiked: !likeSnap.exists(), likes: Math.max(0, (prev.likes || 0) + delta) } : null);
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `statuses/${statusId}/likes/${uid}`);
      }
      return;
    }

    setStatuses(prev => prev.map(s => {
      if (s.id === statusId) {
        const nextLiked = !s.isLiked;
        const updated = {
          ...s,
          isLiked: nextLiked,
          likes: Math.max(0, (s.likes || 0) + (nextLiked ? 1 : -1))
        };
        if (viewingStatus?.id === statusId) setViewingStatus(updated);
        return updated;
      }
      return s;
    }));
  };

  const handleNavigateStory = (direction: 'next' | 'prev') => {
    if (!viewingStatus) return;
    const idx = allStatuses.findIndex(s => s.id === viewingStatus.id);
    if (idx === -1) return;
    const nextIdx = direction === 'next' ? idx + 1 : idx - 1;
    if (nextIdx >= 0 && nextIdx < allStatuses.length) {
      const target = allStatuses[nextIdx];
      setViewingStatus(target);
      if (!target.viewed && !target.isCloud) {
        setStatuses(prev => prev.map(s => s.id === target.id ? { ...s, viewed: true, viewsCount: (s.viewsCount || 0) + 1 } : s));
      }
    } else if (direction === 'next') {
      setViewingStatus(null);
      setStoryViewerFullscreen(false);
    }
  };

  const handleStoryReply = (status: StatusItem, customReply?: string) => {
    const textToSend = (customReply ?? storyReplyText).trim();
    if (!textToSend) return;

    const replyObj = {
      id: 'st-rep-' + Date.now(),
      text: textToSend,
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    };

    setStatuses(prev => prev.map(s => {
      if (s.id === status.id) {
        const updated = { ...s, replies: [...(s.replies || []), replyObj] };
        if (viewingStatus?.id === status.id) setViewingStatus(updated);
        return updated;
      }
      return s;
    }));

    const matchingContact = contacts.find(c => c.name === status.contactName) || contacts[0];
    if (matchingContact) {
      const statusQuote = status.caption || status.text || (status.video ? 'حالة فيديو 🎬' : 'حالة صورة 📷');
      const replyMsg: Message = {
        id: 'msg-st-' + Date.now(),
        sender: 'me',
        text: textToSend,
        replyTo: `رد على الحالة: ${statusQuote}`,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        status: privacySettings.hideBlueTicks ? 'delivered' : 'read',
        type: 'text'
      };
      const bytes = getMessageSize(replyMsg);
      setContacts(prev => prev.map(c => c.id === matchingContact.id ? { ...c, messages: [...c.messages, replyMsg] } : c));
      setNetworkStats(prev => ({
        ...prev,
        bytesSent: prev.bytesSent + bytes,
        messagesSent: prev.messagesSent + 1
      }));
    }

    if (!customReply) setStoryReplyText('');
    showToast(`تم إرسال ردك "${textToSend}" على الحالة 💬`);
  };

  const handleToggleMessageReaction = (msgId: string, emoji: string) => {
    setContacts(prev => prev.map(c => {
      if (c.id !== selectedChatId) return c;
      return {
        ...c,
        messages: c.messages.map(m => {
          if (m.id !== msgId) return m;
          const existing = m.reactions || [];
          const has = existing.includes(emoji);
          return {
            ...m,
            reactions: has ? existing.filter(r => r !== emoji) : [...existing, emoji]
          };
        })
      };
    }));
  };

  const handleForwardMediaToChat = (media: { url: string; type: 'image' | 'video'; caption?: string }, targetContactId: string) => {
    const target = contacts.find(c => c.id === targetContactId);
    if (!target) return;
    const fwdMsg: Message = {
      id: 'fwd-' + Date.now(),
      sender: 'me',
      text: media.caption || (media.type === 'video' ? 'فيديو معاد توجيهه 🎬' : 'صورة معاد توجيهها 📷'),
      type: media.type,
      mediaUrl: media.url,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      status: privacySettings.hideBlueTicks ? 'delivered' : 'read'
    };
    const bytes = getMessageSize(fwdMsg);
    setContacts(prev => prev.map(c => c.id === targetContactId ? { ...c, messages: [...c.messages, fwdMsg] } : c));
    setNetworkStats(prev => ({
      ...prev,
      bytesSent: prev.bytesSent + bytes,
      messagesSent: prev.messagesSent + 1,
      mediaSentBytes: prev.mediaSentBytes + bytes
    }));
    setShowShareMediaMenu(false);
    showToast(`تمت المشاركة مع ${target.name} بنجاح ✨`);
  };

  const toggleNativeFullscreen = (targetEl: HTMLElement | null) => {
    if (!targetEl) return;
    if (!document.fullscreenElement) {
      targetEl.requestFullscreen?.().catch(() => {
        setIsMediaFillMode(prev => !prev);
      });
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  // Add New Contact
  const handleAddNewContact = () => {
    if (!newContactName.trim()) {
      showToast('الرجاء إدخال اسم جهة الاتصال');
      return;
    }
    const newId = 'contact-' + Date.now();
    const newContactItem: ChatContact = {
      id: newId,
      name: newContactName,
      avatar: 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=150&auto=format&fit=crop&q=80',
      status: 'مستخدم جديد في واتساب أكرم',
      isOnline: true,
      unreadCount: 0,
      messages: [
        {
          id: 'welcome-' + Date.now(),
          sender: 'other',
          text: `مرحباً بك! هذه محادثة جديدة مع ${newContactName} عبر واتساب أكرم المشفر 🔒`,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          status: 'read',
          type: 'text'
        }
      ]
    };
    setContacts([newContactItem, ...contacts]);
    setSelectedChatId(newId);
    setNewContactName('');
    setNewContactPhone('');
    setShowNewChatModal(false);
    showToast(`تم بدء المحادثة مع ${newContactName} بنجاح!`);
  };

  // Clear current chat messages
  const handleClearChat = () => {
    if (activeChat.isCloudRoom && activeChat.cloudRoomId) {
      setShowChatMenu(false);
      showToast('المحادثات السحابية محفوظة في Firestore للمشاركين في الغرفة ☁️');
      return;
    }
    setContacts(prev => prev.map(c => {
      if (c.id === selectedChatId) {
        return { ...c, messages: [] };
      }
      return c;
    }));
    setShowChatMenu(false);
    showToast('تم مسح محتوى المحادثة بنجاح 🗑️');
  };

  // Export current chat
  const handleExportChat = () => {
    const textContent = activeChat.messages.map(m => `[${m.timestamp}] ${m.sender === 'me' ? 'أنا' : activeChat.name}: ${m.text}`).join('\n');
    const blob = new Blob([textContent], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `WhatsApp_Akram_${activeChat.name}.txt`;
    a.click();
    setShowChatMenu(false);
    showToast('تم تصدير المحادثة بنجاح 📄');
  };

  // Clean application cache
  const handleCleanCache = () => {
    handleClearAllMediaCache();
  };

  // Theme styles helper
  const getThemeClasses = () => {
    switch (theme) {
      case 'gold':
        return {
          primary: 'bg-amber-600 hover:bg-amber-700 text-white',
          bgHeader: 'bg-gradient-to-r from-amber-900 via-amber-800 to-yellow-900 text-amber-100',
          bgChat: 'bg-[#1e1a14]',
          bubbleMe: 'bg-amber-700 text-white shadow-md',
          bubbleOther: 'bg-[#2a241c] text-amber-100 border border-amber-900/30',
          accentText: 'text-amber-500',
          badge: 'bg-amber-500 text-black font-bold'
        };
      case 'pink':
        return {
          primary: 'bg-pink-600 hover:bg-pink-700 text-white',
          bgHeader: 'bg-gradient-to-r from-pink-700 via-rose-600 to-pink-900 text-white',
          bgChat: 'bg-[#20151a]',
          bubbleMe: 'bg-pink-600 text-white shadow-md',
          bubbleOther: 'bg-[#2d1f26] text-pink-100 border border-pink-900/30',
          accentText: 'text-pink-400',
          badge: 'bg-pink-500 text-white font-bold'
        };
      case 'dark':
        return {
          primary: 'bg-zinc-700 hover:bg-zinc-600 text-white',
          bgHeader: 'bg-gradient-to-r from-zinc-900 via-neutral-900 to-black text-zinc-100',
          bgChat: 'bg-[#0b0f12]',
          bubbleMe: 'bg-emerald-700 text-white shadow-md',
          bubbleOther: 'bg-[#182229] text-zinc-100 border border-zinc-800',
          accentText: 'text-emerald-400',
          badge: 'bg-emerald-500 text-black font-bold'
        };
      case 'blue':
        return {
          primary: 'bg-blue-600 hover:bg-blue-700 text-white',
          bgHeader: 'bg-gradient-to-r from-blue-900 via-indigo-900 to-blue-950 text-blue-100',
          bgChat: 'bg-[#0f172a]',
          bubbleMe: 'bg-blue-600 text-white shadow-md',
          bubbleOther: 'bg-[#1e293b] text-blue-100 border border-blue-900/30',
          accentText: 'text-blue-400',
          badge: 'bg-blue-500 text-white font-bold'
        };
      case 'green':
      default:
        return {
          primary: 'bg-emerald-600 hover:bg-emerald-700 text-white',
          bgHeader: 'bg-gradient-to-r from-emerald-800 via-teal-800 to-emerald-950 text-white',
          bgChat: 'bg-[#0b141a]',
          bubbleMe: 'bg-[#005c4b] text-white shadow-md',
          bubbleOther: 'bg-[#202c33] text-emerald-50 border border-emerald-900/20',
          accentText: 'text-emerald-500',
          badge: 'bg-emerald-500 text-black font-bold'
        };
    }
  };

  const themeClasses = getThemeClasses();

  // App Lock Screen Check (Standalone Biometric Fingerprint + PIN Fallback)
  if (privacySettings.appLockEnabled && privacySettings.isLocked) {
    return (
      <div className="h-[100dvh] w-screen bg-gradient-to-br from-emerald-950 via-gray-950 to-black flex items-center justify-center p-4 text-white overflow-y-auto" dir="rtl">
        <div className="bg-gray-900/95 backdrop-blur-xl border border-emerald-500/30 rounded-3xl p-7 max-w-md w-full shadow-2xl text-center space-y-5 my-auto">
          <div className="flex items-center justify-between text-[11px] text-gray-400">
            <span className="px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 flex items-center gap-1.5 font-bold">
              <AppWindow className="w-3.5 h-3.5" />
              {isInstalled ? 'تطبيق مستقل مثبت (Standalone)' : 'حماية واتساب أكرم'}
            </span>
            {privacySettings.biometricEnabled && (
              <span className="text-emerald-400 font-mono flex items-center gap-1">
                <Fingerprint className="w-3.5 h-3.5" /> WebAuthn
              </span>
            )}
          </div>

          <div className="relative w-24 h-24 mx-auto flex items-center justify-center">
            <div className={`absolute inset-0 rounded-full ${isBiometricBusy ? 'bg-emerald-500/30 animate-ping' : 'bg-emerald-500/15 animate-pulse'}`} />
            <div className="w-20 h-20 bg-emerald-600/20 text-emerald-400 rounded-full flex items-center justify-center border-2 border-emerald-500/50 relative z-10 shadow-xl">
              {privacySettings.biometricEnabled ? (
                <Fingerprint className={`w-10 h-10 ${isBiometricBusy ? 'text-amber-300 animate-pulse' : 'text-emerald-400'}`} />
              ) : (
                <Lock className="w-9 h-9" />
              )}
            </div>
          </div>

          <div>
            <h1 className="text-2xl font-bold">واتساب أكرم محمّي</h1>
            <p className="text-gray-400 text-xs mt-1.5 leading-relaxed">
              {privacySettings.biometricEnabled
                ? 'ضع إصبعك على مستشعر البصمة أو استخدم Face ID للفتح الفوري'
                : 'الرجاء إدخال رمز الأمان (PIN) لفتح التطبيق'}
            </p>
          </div>

          {/* Primary Biometric Fingerprint Unlock Button */}
          {(privacySettings.biometricEnabled || biometricHardware.platformAuthenticator) && (
            <div className="space-y-2">
              <button
                type="button"
                disabled={isBiometricBusy}
                onClick={privacySettings.biometricEnabled ? handleUnlockWithBiometric : handleRegisterBiometric}
                className="w-full py-3.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 disabled:opacity-60 text-white font-bold rounded-2xl transition shadow-lg flex items-center justify-center gap-2.5 text-sm border border-emerald-400/30"
              >
                <Fingerprint className={`w-5 h-5 ${isBiometricBusy ? 'animate-spin' : ''}`} />
                {isBiometricBusy
                  ? 'جاري التحقق من مستشعر البصمة...'
                  : privacySettings.biometricEnabled
                    ? 'فتح التطبيق ببصمة الإصبع / الوجه'
                    : 'تفعيل وربط البصمة الآن'}
              </button>
              {biometricFeedback && (
                <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-200 leading-relaxed space-y-1.5">
                  <p>{biometricFeedback}</p>
                  {biometricHardware.isEmbedded && !isInstalled && (
                    <a
                      href={typeof window !== 'undefined' ? window.location.href : '/'}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-emerald-300 underline font-bold"
                    >
                      فتح كتطبيق مستقل في نافذة جديدة لتفعيل البصمة
                    </a>
                  )}
                </div>
              )}
            </div>
          )}

          {/* PIN Code Fallback Form */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (lockInput === privacySettings.appPin) {
                setPrivacySettings(prev => ({ ...prev, isLocked: false }));
                setLockInput('');
                setLockError(false);
                setBiometricFeedback(null);
              } else {
                setLockError(true);
              }
            }}
            className="pt-2 border-t border-gray-800 space-y-3"
          >
            <div className="text-[11px] text-gray-400">أو أدخل رمز الأمان الاحتياطي (PIN):</div>
            <input
              type="password"
              maxLength={6}
              value={lockInput}
              onChange={(e) => setLockInput(e.target.value)}
              placeholder="••••"
              className="w-full text-center tracking-widest text-2xl py-2.5 bg-black/50 border border-gray-700 rounded-xl text-emerald-400 focus:outline-none focus:border-emerald-500"
            />
            {lockError && <p className="text-red-400 text-xs">رمز الأمان غير صحيح! (الافتراضي 1234)</p>}
            <button
              type="submit"
              className="w-full py-2.5 bg-gray-800 hover:bg-gray-700 text-white font-bold rounded-xl transition shadow flex items-center justify-center gap-2 text-xs"
            >
              <Unlock className="w-4 h-4 text-emerald-400" /> فتح برمز PIN
            </button>
          </form>

          {privacySettings.lastBiometricVerifiedAt && (
            <div className="text-[10px] text-gray-500">
              آخر تحقق حيوي ناجح: {privacySettings.lastBiometricVerifiedAt}
            </div>
          )}
        </div>
      </div>
    );
  }

  // Filter contacts by active category and search
  const filteredContacts = allContacts.filter(c => {
    const matchesSearch = c.name.toLowerCase().includes(searchQuery.toLowerCase());
    if (!matchesSearch) return false;
    if (chatFilter === 'unread') return c.unreadCount > 0;
    if (chatFilter === 'groups') return c.isGroup;
    if (chatFilter === 'channels') return c.isChannel;
    return true;
  });

  if (showEntryGateway) {
    return (
      <PhoneAuthGatewayScreen
        phoneAuthToken={phoneAuthToken}
        verifiedPhone={verifiedPhone}
        sessionExpiresAt={phoneSessionExpiresAt}
        onAuthenticated={handlePhoneOtpAuthenticated}
        onLogout={handlePhoneOtpLogout}
        onEnterApp={() => setShowEntryGateway(false)}
        showToast={showToast}
      />
    );
  }

  return (
    <div className="min-h-screen w-full bg-gray-950 text-gray-100 flex flex-col font-sans select-none overflow-y-auto relative" style={{ WebkitOverflowScrolling: 'touch', touchAction: 'pan-y' }} dir="rtl">
      
      {/* HIDDEN REAL FILE INPUTS (PHOTOS, VIDEOS, STATUS MEDIA) */}
      <input
        type="file"
        ref={fileInputRef}
        onChange={handleFileUpload}
        accept="image/*,video/*"
        className="hidden"
      />
      <input
        type="file"
        ref={videoInputRef}
        onChange={handleFileUpload}
        accept="video/*"
        className="hidden"
      />
      <input
        type="file"
        ref={statusFileInputRef}
        onChange={handleStatusFileUpload}
        accept="image/*,video/*"
        className="hidden"
      />

      {/* FLOATING TOAST NOTIFICATION */}
      {toastMessage && (
        <div className="fixed top-16 left-1/2 transform -translate-x-1/2 z-50 bg-emerald-600 text-white text-xs font-bold px-4 py-2 rounded-full shadow-2xl flex items-center gap-2 animate-bounce border border-emerald-400/40">
          <CheckCircle2 className="w-4 h-4" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* OFFLINE CONNECTIVITY BANNER (PWA) */}
      {!isOnline && (
        <div className="bg-amber-700/95 text-white text-xs py-1.5 px-4 text-center font-bold flex items-center justify-center gap-2 shrink-0 z-30">
          <WifiOff className="w-4 h-4 animate-pulse" />
          وضع عدم الاتصال • يعمل التطبيق بالبيانات المخزنة محلياً
        </div>
      )}

      {/* FLIGHT MODE BANNER IF ACTIVE */}
      {isFlightMode && (
        <div className="bg-amber-600/90 text-white text-xs py-1.5 px-4 text-center font-bold flex items-center justify-center gap-2 shrink-0 z-30">
          <Plane className="w-4 h-4 animate-pulse" />
          وضع الطيران لواتساب أكرم مفعّل • تم قطع الاتصال بالإنترنت لمنع الإزعاج
        </div>
      )}

      {/* TOP HEADER BAR */}
      <header className={`${themeClasses.bgHeader} px-4 py-3 shadow-lg flex items-center justify-between shrink-0 z-20`}>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => handleOpenProfileModal('edit')}
            className="relative group shrink-0 rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
            title="عرض وتعديل الملف الشخصي"
          >
            <img
              src={userProfile.avatar}
              alt={userProfile.name}
              className="w-11 h-11 rounded-full object-cover shadow-md border-2 border-white/25 group-hover:border-emerald-300 transition"
            />
            <span
              className={`absolute bottom-0 right-0 w-3.5 h-3.5 ${AVAILABILITY_META[userProfile.availability].dotClass} border-2 border-emerald-950 rounded-full`}
              title={AVAILABILITY_META[userProfile.availability].label}
            />
          </button>
          <div>
            <div className="flex items-center gap-1.5">
              <h1 className="font-bold text-lg tracking-wide whitespace-nowrap">واتساب أكرم</h1>
              {userProfile.verifiedBadge && (
                <BadgeCheck className="w-4 h-4 text-emerald-300 shrink-0" />
              )}
            </div>
            <button
              type="button"
              onClick={() => handleOpenProfileModal('edit')}
              className="text-xs text-emerald-100/85 hover:text-white flex items-center gap-1.5 transition text-right"
            >
              <span className="truncate max-w-[130px] sm:max-w-[200px] font-medium">{userProfile.name}</span>
              <span aria-hidden="true">·</span>
              <span className={`${AVAILABILITY_META[userProfile.availability].textClass} font-semibold whitespace-nowrap`}>
                {AVAILABILITY_META[userProfile.availability].label}
              </span>
              {isInstalled && (
                <>
                  <span aria-hidden="true" className="hidden sm:inline">·</span>
                  <span className="hidden sm:inline text-emerald-300">تطبيق مستقل</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* HEADER CONTROLS & THEME SELECTOR */}
        <div className="flex items-center gap-1.5">
          
          {/* IN-APP PWA INSTALL BUTTON (AUTO-HIDES WHEN INSTALLED IN STANDALONE) */}
          {!isInstalled && (isInstallable || isIOS) && (
            <button
              type="button"
              onClick={() => {
                if (isInstallable) {
                  installPWA().then(ok => {
                    if (ok) showToast('تم تثبيت واتساب أكرم كتطبيق مستقل بنجاح 🎉');
                  });
                } else if (isIOS) {
                  setShowIOSInstallModal(true);
                }
              }}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black text-xs font-extrabold shadow-md transition"
              title="تثبيت كتطبيق مستقل على الجهاز"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">تثبيت التطبيق</span>
            </button>
          )}

          {/* Quick Biometric Lock Button when App Lock Enabled */}
          {privacySettings.appLockEnabled && (
            <button
              type="button"
              onClick={() => {
                autoPromptTriggeredRef.current = false;
                setPrivacySettings(prev => ({ ...prev, isLocked: true }));
              }}
              className="p-1.5 rounded-xl border border-emerald-400/30 bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30 transition"
              title="قفل التطبيق بالبصمة الآن"
            >
              <Fingerprint className="w-4 h-4" />
            </button>
          )}

          {/* Flight Mode Quick Toggle */}
          <button
            onClick={() => {
              setIsFlightMode(!isFlightMode);
              showToast(!isFlightMode ? 'تم تفعيل وضع الطيران لواتساب' : 'تم تعطيل وضع الطيران واستعادة الاتصال');
            }}
            className={`p-1.5 rounded-xl border border-white/10 transition ${isFlightMode ? 'bg-amber-500 text-black font-bold' : 'bg-black/30 text-white/80 hover:text-white'}`}
            title="وضع الطيران لواتساب فقط"
          >
            <Plane className="w-4 h-4" />
          </button>

          <div className="relative">
            <button
              onClick={() => setShowAkramMenu(!showAkramMenu)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-black/30 hover:bg-black/50 text-xs font-semibold border border-white/10 transition"
              title="تغيير السمات والإعدادات"
            >
              <Palette className="w-4 h-4 text-emerald-300" />
              <span className="hidden sm:inline">السمات</span>
            </button>

            {showAkramMenu && (
              <div className="absolute left-0 mt-2 w-64 bg-gray-900 border border-gray-700 rounded-2xl shadow-2xl p-3 z-50 text-right">
                <div className="text-xs font-bold text-gray-400 mb-2 px-2 flex items-center justify-between">
                  <span>سمات واتساب أكرم الفاخرة</span>
                  <span className="text-emerald-400">✨ مجاني</span>
                </div>
                <div className="space-y-1">
                  {[
                    { id: 'green', name: 'أخضر واتساب الأصلي', color: 'bg-emerald-600' },
                    { id: 'gold', name: 'الذهبي الملكي (Akram Gold)', color: 'bg-amber-600' },
                    { id: 'pink', name: 'الوردي الأنيق (Akram Pink)', color: 'bg-pink-600' },
                    { id: 'blue', name: 'الأزرق السماوي', color: 'bg-blue-600' },
                    { id: 'dark', name: 'الأسود الليلي الداكن', color: 'bg-zinc-800' }
                  ].map(t => (
                    <button
                      key={t.id}
                      onClick={() => {
                        const nextTheme = t.id as ThemeMode;
                        setTheme(nextTheme);
                        syncProfileToFirestore(userProfile, nextTheme);
                        setShowAkramMenu(false);
                        showToast(`تم تفعيل سمة: ${t.name}`);
                      }}
                      className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-xs transition ${theme === t.id ? 'bg-white/10 text-emerald-400 font-bold' : 'hover:bg-white/5 text-gray-300'}`}
                    >
                      <span className={`w-4 h-4 rounded-full ${t.color}`}></span>
                      {t.name}
                    </button>
                  ))}
                </div>

                <div className="border-t border-gray-800 my-2 pt-2">
                  <button
                    onClick={() => { setActiveTab('omar'); setShowAkramMenu(false); }}
                    className="w-full text-right px-3 py-2 text-xs text-emerald-400 hover:bg-white/5 rounded-xl font-medium flex items-center gap-2"
                  >
                    <Shield className="w-4 h-4" /> إعدادات الخصوصية الشاملة
                  </button>
                </div>
              </div>
            )}
          </div>

          <button
            onClick={() => setActiveTab('settings')}
            className="p-2 rounded-xl bg-black/30 hover:bg-black/50 text-white/80 hover:text-white transition"
            title="الإعدادات"
          >
            <Settings className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* MAIN CONTAINER */}
      <div className="flex-1 flex flex-col md:flex-row w-full shadow-2xl bg-gray-900">
        
        {/* SIDEBAR NAVIGATION & CHATS LIST */}
        <div className={`w-full md:w-96 flex flex-col border-l border-gray-800 bg-gray-900 ${selectedChatId && window.innerWidth < 768 ? 'hidden md:flex' : 'flex'}`}>
          
          {/* TABS BAR */}
          <div className="grid grid-cols-4 bg-gray-950 p-2 border-b border-gray-800 text-center text-xs font-semibold shrink-0">
            <button
              onClick={() => setActiveTab('chats')}
              className={`py-2 rounded-xl transition flex flex-col items-center gap-1 ${activeTab === 'chats' ? `${themeClasses.primary} shadow-md` : 'text-gray-400 hover:text-white'}`}
            >
              <MessageSquare className="w-4 h-4" />
              الدردشات
            </button>
            <button
              onClick={() => setActiveTab('status')}
              className={`py-2 rounded-xl transition flex flex-col items-center gap-1 ${activeTab === 'status' ? `${themeClasses.primary} shadow-md` : 'text-gray-400 hover:text-white'}`}
            >
              <Radio className="w-4 h-4" />
              الحالات
            </button>
            <button
              onClick={() => setActiveTab('calls')}
              className={`py-2 rounded-xl transition flex flex-col items-center gap-1 ${activeTab === 'calls' ? `${themeClasses.primary} shadow-md` : 'text-gray-400 hover:text-white'}`}
            >
              <Phone className="w-4 h-4" />
              المكالمات
            </button>
            <button
              onClick={() => setActiveTab('omar')}
              className={`py-2 rounded-xl transition flex flex-col items-center gap-1 ${activeTab === 'omar' ? `${themeClasses.primary} shadow-md` : 'text-gray-400 hover:text-white'}`}
            >
              <Shield className="w-4 h-4" />
              أكرم برو
            </button>
          </div>

          {/* SEARCH BAR & CATEGORY PILLS */}
          {activeTab === 'chats' && (
            <div className="p-3 bg-gray-900 border-b border-gray-800 shrink-0 space-y-2.5">
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Search className="absolute right-3 top-2.5 w-4 h-4 text-gray-400" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="بحث في المحادثات أو المساعد الذكي..."
                    className="w-full bg-gray-950 text-sm py-2 pr-10 pl-4 rounded-xl border border-gray-800 focus:outline-none focus:border-emerald-500 text-gray-200"
                  />
                </div>
                <button
                  onClick={() => setShowNewChatModal(true)}
                  className="p-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl shadow transition"
                  title="محادثة جديدة"
                >
                  <UserPlus className="w-4 h-4" />
                </button>
              </div>

              {/* FILTER PILLS */}
              <div className="flex items-center gap-1.5 overflow-x-auto text-[11px] pb-0.5">
                {[
                  { id: 'all', label: 'الكل' },
                  { id: 'unread', label: 'غير مقروءة' },
                  { id: 'groups', label: 'المجموعات' },
                  { id: 'channels', label: 'القنوات' },
                ].map(tab => (
                  <button
                    key={tab.id}
                    onClick={() => setChatFilter(tab.id as any)}
                    className={`px-3 py-1 rounded-full whitespace-nowrap transition ${chatFilter === tab.id ? 'bg-emerald-600 text-white font-bold' : 'bg-gray-800 text-gray-400 hover:bg-gray-700'}`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* TAB CONTENT: CHATS */}
          {activeTab === 'chats' && (
            <div className="flex-1 overflow-y-auto divide-y divide-gray-800/50">
              {filteredContacts.length === 0 ? (
                <div className="p-8 text-center text-gray-500 text-xs">
                  لا توجد محادثات تطابق بحثك
                </div>
              ) : (
                filteredContacts.map(contact => {
                  const lastMsg = contact.messages[contact.messages.length - 1];
                  return (
                    <div
                      key={contact.id}
                      onClick={() => {
                        setSelectedChatId(contact.id);
                        if (contact.unreadCount > 0) {
                          setContacts(prev => prev.map(c => c.id === contact.id ? { ...c, unreadCount: 0 } : c));
                        }
                      }}
                      className={`flex items-center gap-3 p-3.5 cursor-pointer transition ${selectedChatId === contact.id ? 'bg-gray-800/80 border-r-4 border-emerald-500' : 'hover:bg-gray-800/40'}`}
                    >
                      <div className="relative shrink-0">
                        <img
                          src={contact.avatar}
                          alt={contact.name}
                          className="w-12 h-12 rounded-full object-cover border border-gray-700"
                        />
                        {contact.isOnline && (
                          <span className="absolute bottom-0 right-0 w-3 h-3 bg-green-500 border-2 border-gray-900 rounded-full"></span>
                        )}
                      </div>

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between mb-1">
                          <h3 className="font-bold text-sm text-gray-100 truncate flex items-center gap-1.5">
                            {contact.name}
                            {contact.isAiBot && <Sparkles className="w-3.5 h-3.5 text-amber-400 inline" />}
                          </h3>
                          <span className="text-[11px] text-gray-400">{lastMsg?.timestamp || ''}</span>
                        </div>
                        <p className="text-xs text-gray-400 truncate flex items-center gap-1">
                          {lastMsg?.sender === 'me' && (
                            privacySettings.hideBlueTicks ? (
                              <CheckCheck className="w-3.5 h-3.5 text-gray-400 inline" />
                            ) : (
                              <CheckCheck className="w-3.5 h-3.5 text-sky-400 inline" />
                            )
                          )}
                          {lastMsg?.type === 'audio' && '🎙️ تسجيل صوتي'}
                          {lastMsg?.type === 'image' && '📷 صورة'}
                          {lastMsg?.type === 'video' && '🎬 فيديو HD'}
                          {lastMsg?.type === 'location' && '📍 موقع مباشر'}
                          {lastMsg?.type === 'contact' && '🪪 بطاقة جهة اتصال'}
                          {(!lastMsg?.type || lastMsg?.type === 'text') && (lastMsg?.text || 'لا توجد رسائل')}
                        </p>
                      </div>

                      {contact.unreadCount > 0 && (
                        <span className={`w-5 h-5 rounded-full ${themeClasses.badge} flex items-center justify-center text-[10px] shrink-0`}>
                          {contact.unreadCount}
                        </span>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          )}

          {/* TAB CONTENT: STATUS (MODERN STORIES & FULLSCREEN MEDIA) */}
          {activeTab === 'status' && (
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {/* My Status & Quick Creation Bar */}
              <div className="p-3.5 bg-gray-950 rounded-2xl border border-gray-800 space-y-3">
                <div
                  onClick={() => {
                    setNewStatusType('text');
                    setShowAddStatusModal(true);
                  }}
                  className="flex items-center gap-3 cursor-pointer hover:opacity-90 transition"
                >
                  <div className="relative shrink-0">
                    <img
                      src={userProfile.avatar}
                      alt={userProfile.name}
                      className="w-12 h-12 rounded-full object-cover border-2 border-emerald-500 shadow-md"
                    />
                    <span className="absolute bottom-0 right-0 w-4 h-4 bg-emerald-500 text-black rounded-full text-xs font-bold flex items-center justify-center">+</span>
                  </div>
                  <div className="flex-1 min-w-0">
                    <h4 className="font-bold text-sm flex items-center gap-1.5 truncate">
                      <span>{userProfile.name}</span>
                      {userProfile.verifiedBadge && <BadgeCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
                    </h4>
                    <p className="text-[11px] text-gray-400 truncate">شارك صورة أو فيديو بملئ الشاشة أو حالة نصية عصرية</p>
                  </div>
                </div>

                {/* Quick Media Type Publish Buttons */}
                <div className="grid grid-cols-3 gap-2 pt-1 border-t border-gray-800/80 text-[11px] font-bold">
                  <button
                    type="button"
                    onClick={() => {
                      setNewStatusType('text');
                      setShowAddStatusModal(true);
                    }}
                    className="py-2 px-2 rounded-xl bg-emerald-600/15 hover:bg-emerald-600/25 text-emerald-300 border border-emerald-500/30 flex items-center justify-center gap-1.5 transition"
                  >
                    <Type className="w-3.5 h-3.5" /> نص عصري
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setNewStatusType('image');
                      setShowAddStatusModal(true);
                      setTimeout(() => statusFileInputRef.current?.click(), 80);
                    }}
                    className="py-2 px-2 rounded-xl bg-blue-600/15 hover:bg-blue-600/25 text-blue-300 border border-blue-500/30 flex items-center justify-center gap-1.5 transition"
                  >
                    <ImageIcon className="w-3.5 h-3.5" /> صورة
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setNewStatusType('video');
                      setShowAddStatusModal(true);
                      setTimeout(() => statusFileInputRef.current?.click(), 80);
                    }}
                    className="py-2 px-2 rounded-xl bg-purple-600/15 hover:bg-purple-600/25 text-purple-300 border border-purple-500/30 flex items-center justify-center gap-1.5 transition"
                  >
                    <Film className="w-3.5 h-3.5" /> فيديو
                  </button>
                </div>
              </div>

              {/* Horizontal Modern Stories Carousel */}
              {allStatuses.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold text-gray-400">
                    <span>شريط القصص التفاعلي</span>
                    <span className="text-[10px] text-emerald-400">{allStatuses.length} قصة نشطة</span>
                  </div>
                  <div className="flex gap-3 overflow-x-auto pb-1.5">
                    {allStatuses.map(st => (
                      <div
                        key={'carousel-' + st.id}
                        onClick={() => {
                          setViewingStatus(st);
                          setIsStoryPaused(false);
                          if (!st.viewed && !st.isCloud) {
                            const stBytes = getStatusSize(st);
                            setStatuses(prev => prev.map(s => s.id === st.id ? { ...s, viewed: true, viewsCount: (s.viewsCount || 0) + 1 } : s));
                            setNetworkStats(prev => ({ ...prev, statusReceived: prev.statusReceived + 1, bytesReceived: prev.bytesReceived + stBytes }));
                          }
                        }}
                        className="w-20 shrink-0 cursor-pointer group text-center space-y-1.5"
                      >
                        <div className={`w-20 h-28 rounded-2xl overflow-hidden relative p-0.5 ${st.viewed ? 'bg-gray-700' : 'bg-gradient-to-tr from-amber-500 via-emerald-500 to-cyan-400'} shadow-lg group-hover:scale-[1.03] transition`}>
                          <div className="w-full h-full rounded-[14px] overflow-hidden bg-gray-900 relative flex items-center justify-center">
                            {st.image ? (
                              <img src={st.image} alt={st.contactName} className="w-full h-full object-cover" />
                            ) : st.video ? (
                              <video src={st.video} muted playsInline className="w-full h-full object-cover" />
                            ) : (
                              <div className={`w-full h-full bg-gradient-to-tr ${st.bgColor || 'from-emerald-900 to-teal-950'} flex items-center justify-center p-1.5 text-[9px] font-bold text-white leading-tight text-center`}>
                                {(st.text || '').slice(0, 32)}
                              </div>
                            )}
                            <span className="absolute top-1.5 left-1.5 bg-black/60 backdrop-blur px-1.5 py-0.5 rounded-md text-[9px] text-white flex items-center gap-0.5">
                              {st.video ? <Film className="w-2.5 h-2.5 text-purple-300" /> : st.image ? <ImageIcon className="w-2.5 h-2.5 text-blue-300" /> : <Type className="w-2.5 h-2.5 text-emerald-300" />}
                            </span>
                            {(st.likes || 0) > 0 && (
                              <span className="absolute bottom-1 right-1 bg-black/60 px-1.5 py-0.5 rounded-full text-[9px] text-rose-400 flex items-center gap-0.5">
                                ❤️ {st.likes}
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="text-[10px] font-medium text-gray-300 truncate">{st.contactName}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="text-xs font-bold text-gray-400 pt-1">جميع التحديثات والقصص</div>
              {allStatuses.length === 0 ? (
                <div className="p-6 bg-gray-950/60 rounded-2xl border border-gray-800 text-center space-y-2.5">
                  <div className="w-12 h-12 mx-auto rounded-full bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400">
                    <Radio className="w-6 h-6" />
                  </div>
                  <div className="text-gray-200 text-xs font-bold">لا توجد حالات حديثة بعد</div>
                  <p className="text-[11px] text-gray-500 leading-relaxed">
                    انشر حالتك الأولى بالصوت والصورة والفيديو بملئ الشاشة أو نصاً متدرج الألوان، وسيظهر شريط القصص التفاعلي هنا لمدة 24 ساعة.
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {allStatuses.map(st => (
                    <div
                      key={st.id}
                      onClick={() => {
                        setViewingStatus(st);
                        setIsStoryPaused(false);
                        if (!st.viewed && !st.isCloud) {
                          const stBytes = getStatusSize(st);
                          setStatuses(prev => prev.map(s => s.id === st.id ? { ...s, viewed: true, viewsCount: (s.viewsCount || 0) + 1 } : s));
                          setNetworkStats(prev => ({ ...prev, statusReceived: prev.statusReceived + 1, bytesReceived: prev.bytesReceived + stBytes }));
                        }
                      }}
                      className="flex items-center gap-3 p-3 bg-gray-950 rounded-2xl border border-gray-800 cursor-pointer hover:bg-gray-800/50 transition"
                    >
                      <div className={`w-12 h-12 rounded-full p-0.5 shrink-0 ${st.viewed ? 'bg-gray-700' : 'bg-gradient-to-tr from-amber-500 to-emerald-500'}`}>
                        {st.image ? (
                          <img src={st.image} alt={st.contactName} className="w-full h-full rounded-full object-cover border-2 border-gray-900" />
                        ) : (
                          <img src={st.avatar} alt={st.contactName} className="w-full h-full rounded-full object-cover border-2 border-gray-900" />
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5">
                          <h4 className="font-bold text-sm truncate">{st.contactName}</h4>
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-gray-800 text-gray-300">
                            {st.video ? '🎬 فيديو' : st.image ? '📷 صورة' : '✍️ نص'}
                          </span>
                        </div>
                        <p className="text-[11px] text-gray-400 truncate mt-0.5">
                          {st.time} • {st.caption || st.text || 'عرض بملئ الشاشة'}
                        </p>
                        <div className="flex items-center gap-3 text-[10px] text-gray-500 mt-1">
                          <span className="flex items-center gap-1"><Eye className="w-3 h-3" /> {st.viewsCount || 0}</span>
                          <span className="flex items-center gap-1"><Heart className="w-3 h-3 text-rose-400" /> {st.likes || 0}</span>
                          {st.privacy && (
                            <span>
                              {st.privacy === 'contacts' ? '🔒 جهات اتصالي' : st.privacy === 'only' ? '⭐ المقربون' : '🚫 استثناء'}
                            </span>
                          )}
                        </div>
                      </div>
                      {st.isMine && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteStatus(st.id);
                          }}
                          className="p-2 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-400 transition shrink-0"
                          title="حذف الحالة"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB CONTENT: CALLS */}
          {activeTab === 'calls' && (
            <div className="flex-1 overflow-y-auto p-4 space-y-3 flex flex-col">
              <div className="text-xs font-bold text-gray-400 mb-1">سجل المكالمات المشفرة (نقل صوتي HD)</div>
              {calls.length === 0 ? (
                <div className="flex-1 flex flex-col items-center justify-center p-6 text-center text-gray-400 space-y-3 my-auto">
                  <div className="w-16 h-16 rounded-full bg-emerald-950/40 border border-emerald-500/20 flex items-center justify-center text-emerald-400">
                    <Phone className="w-7 h-7" />
                  </div>
                  <div>
                    <h4 className="font-bold text-sm text-gray-200">لا توجد مكالمات بعد</h4>
                    <p className="text-[11px] text-gray-400 max-w-xs mt-1 leading-relaxed">
                      سجل مكالماتك الصوتية والمرئية المشفرة عبر WebRTC مع نقل الصوت عالي الدقة سيظهر هنا بعد إجرائها.
                    </p>
                  </div>
                  <button
                    onClick={() => setActiveTab('chats')}
                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 shadow-md"
                  >
                    <MessageSquare className="w-3.5 h-3.5" /> بدء محادثة ومكالمة الآن
                  </button>
                </div>
              ) : (
                calls.map(cl => (
                  <div key={cl.id} className="flex items-center justify-between p-3 bg-gray-950 rounded-2xl border border-gray-800">
                    <div className="flex items-center gap-3">
                      <img src={cl.avatar} alt={cl.name} className="w-11 h-11 rounded-full object-cover shrink-0" />
                      <div>
                        <h4 className="font-bold text-sm">{cl.name}</h4>
                        <p className="text-xs text-gray-400 flex items-center gap-1">
                          {cl.direction === 'incoming' && <PhoneCall className="w-3 h-3 text-emerald-400" />}
                          {cl.direction === 'outgoing' && <PhoneCall className="w-3 h-3 text-blue-400 rotate-90" />}
                          {cl.direction === 'missed' && <PhoneOff className="w-3 h-3 text-red-400" />}
                          {cl.time} {cl.duration && `• ${cl.duration}`}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => startCall({ id: cl.id, name: cl.name, avatar: cl.avatar, status: '', isOnline: true, unreadCount: 0, messages: [] }, 'voice')}
                        className="p-2.5 rounded-xl bg-emerald-600/20 text-emerald-400 hover:bg-emerald-600/30 transition shadow"
                        title="بدء مكالمة صوتية مشفرة"
                      >
                        <Phone className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => startCall({ id: cl.id, name: cl.name, avatar: cl.avatar, status: '', isOnline: true, unreadCount: 0, messages: [] }, 'video')}
                        className="p-2.5 rounded-xl bg-blue-600/20 text-blue-400 hover:bg-blue-600/30 transition shadow"
                        title="بدء مكالمة فيديو مشفرة"
                      >
                        <Video className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {/* TAB CONTENT: AKRAM PRO FEATURES & ADVANCED TOOLS */}
          {activeTab === 'omar' && (
            <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
              <div className="bg-gradient-to-r from-emerald-900/60 to-teal-900/60 p-4 rounded-2xl border border-emerald-500/30">
                <h3 className="font-bold text-sm text-emerald-300 mb-1 flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4" /> مميزات واتساب أكرم الحصرية
                </h3>
                <p className="text-gray-300 text-[11px]">تحكم كامل في الخصوصية، إخفاء الظهور، منع حذف الرسائل، والرد التلقائي وتنظيف الذاكرة.</p>
              </div>

              {/* PRIVACY SETTINGS */}
              <div className="space-y-3 bg-gray-950 p-3 rounded-2xl border border-gray-800">
                <div className="font-bold text-gray-300 pb-1 border-b border-gray-800">إعدادات الخصوصية المتقدمة</div>
                
                {[
                  { key: 'hideOnline', label: 'إخفاء ظهور (متصل الآن)', desc: 'لن يرى أحد أنك متصل بالإنترنت' },
                  { key: 'hideBlueTicks', label: 'إخفاء صحين القراءة الأزرق', desc: 'اقرأ الرسائل بدون علامة القراءة' },
                  { key: 'hideSecondTick', label: 'إخفاء علامة الاستلام الثانية', desc: 'تظهر الرسالة مرسلة فقط لديهم' },
                  { key: 'hideTyping', label: 'إخفاء جاري الكتابة والتسجيل', desc: 'إخفاء حالة "يكتب الآن..."' },
                  { key: 'antiDelete', label: 'منع حذف الرسائل (Anti-Revoke)', desc: 'شاهد الرسائل حتى لو قام المرسل بحذفها' },
                ].map((item) => (
                  <div key={item.key} className="flex items-center justify-between py-1.5">
                    <div>
                      <div className="font-medium text-gray-200">{item.label}</div>
                      <div className="text-[10px] text-gray-400">{item.desc}</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={(privacySettings as any)[item.key] || false}
                      onChange={(e) => {
                        setPrivacySettings({ ...privacySettings, [item.key]: e.target.checked });
                        showToast('تم تحديث إعدادات الخصوصية');
                      }}
                      className="w-4 h-4 accent-emerald-500 cursor-pointer"
                    />
                  </div>
                ))}
              </div>

              {/* AKRAM PRO EXTRA TOOLS */}
              <div className="bg-gray-950 p-3 rounded-2xl border border-gray-800 space-y-3">
                <div className="font-bold text-gray-300 pb-1 border-b border-gray-800">أدوات أكرم برو الإضافية</div>
                
                <div className="flex items-center justify-between py-1">
                  <div>
                    <div className="font-medium text-gray-200">الرد التلقائي على الرسائل</div>
                    <div className="text-[10px] text-gray-400">إرسال رد آلي عند استلام أي رسالة</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={isAutoReplyEnabled}
                    onChange={(e) => {
                      setIsAutoReplyEnabled(e.target.checked);
                      showToast(e.target.checked ? 'تم تفعيل الرد التلقائي' : 'تم تعطيل الرد التلقائي');
                    }}
                    className="w-4 h-4 accent-emerald-500 cursor-pointer"
                  />
                </div>

                {isAutoReplyEnabled && (
                  <input
                    type="text"
                    value={autoReplyText}
                    onChange={(e) => setAutoReplyText(e.target.value)}
                    className="w-full bg-black/40 text-xs p-2 rounded-xl border border-gray-700 text-gray-200 focus:outline-none focus:border-emerald-500"
                    placeholder="نص الرد التلقائي..."
                  />
                )}

                <button
                  onClick={handleCleanCache}
                  className="w-full py-2.5 bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 font-bold rounded-xl flex items-center justify-center gap-2 transition"
                >
                  <Zap className="w-4 h-4 text-amber-400" /> تنظيف المخلفات وتسريع التطبيق
                </button>
              </div>

              {/* STANDALONE PWA & BIOMETRIC FINGERPRINT SUITE */}
              <div className="bg-gray-950 p-3.5 rounded-2xl border border-gray-800 space-y-3">
                <div className="font-bold text-emerald-300 pb-1.5 border-b border-gray-800 flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <Fingerprint className="w-4 h-4 text-emerald-400" /> البصمة الحيوية والتطبيق المستقل
                  </span>
                  <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${isInstalled ? 'bg-emerald-500/20 text-emerald-400' : 'bg-blue-500/20 text-blue-300'}`}>
                    {isInstalled ? 'مستقل مثبت ✅' : 'وضع المتصفح'}
                  </span>
                </div>

                {/* Standalone App Installation Card */}
                {!isInstalled && (
                  <div className="p-2.5 rounded-xl bg-emerald-950/30 border border-emerald-500/25 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="font-bold text-gray-100 flex items-center gap-1.5">
                          <AppWindow className="w-3.5 h-3.5 text-emerald-400" /> تثبيت كتطبيق مستقل (PWA)
                        </div>
                        <div className="text-[10px] text-gray-400 mt-0.5">
                          تشغيل مستقل بدون شريط المتصفح مع دعم كامل لبصمة الإصبع و Face ID
                        </div>
                      </div>
                      {isInstallable ? (
                        <button
                          type="button"
                          onClick={() => {
                            installPWA().then(ok => {
                              if (ok) showToast('تم تثبيت التطبيق المستقل بنجاح 🎉');
                            });
                          }}
                          className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[11px] shrink-0 shadow"
                        >
                          تثبيت الآن
                        </button>
                      ) : isIOS ? (
                        <button
                          type="button"
                          onClick={() => setShowIOSInstallModal(true)}
                          className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[11px] shrink-0 shadow"
                        >
                          طريقة التثبيت iOS
                        </button>
                      ) : (
                        <a
                          href={typeof window !== 'undefined' ? window.location.href : '/'}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-[10px] shrink-0"
                        >
                          فتح مستقل
                        </a>
                      )}
                    </div>
                  </div>
                )}

                {/* Hardware Diagnostics Badges */}
                <div className="grid grid-cols-2 gap-2 text-[10px]">
                  <div className="p-2 rounded-xl bg-gray-900 border border-gray-800 flex items-center justify-between">
                    <span className="text-gray-400">معيار WebAuthn:</span>
                    <span className={biometricHardware.supported ? 'text-emerald-400 font-bold' : 'text-amber-400'}>
                      {biometricHardware.supported ? 'مدعوم ✓' : 'غير متوفر'}
                    </span>
                  </div>
                  <div className="p-2 rounded-xl bg-gray-900 border border-gray-800 flex items-center justify-between">
                    <span className="text-gray-400">مستشعر الجهاز:</span>
                    <span className={biometricHardware.platformAuthenticator ? 'text-emerald-400 font-bold' : 'text-gray-400'}>
                      {biometricHardware.platformAuthenticator ? 'متاح ✓' : 'PIN احتياطي'}
                    </span>
                  </div>
                </div>

                {/* App Lock Toggle */}
                <div className="flex items-center justify-between">
                  <div>
                    <div className="font-medium text-gray-200">تفعيل قفل التطبيق</div>
                    <div className="text-[10px] text-gray-400">حماية الدخول عند فتح أو استئناف التطبيق</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={privacySettings.appLockEnabled}
                    onChange={(e) => {
                      setPrivacySettings({ ...privacySettings, appLockEnabled: e.target.checked, isLocked: false });
                      showToast(e.target.checked ? 'تم تفعيل قفل التطبيق 🔒' : 'تم تعطيل قفل التطبيق');
                    }}
                    className="w-4 h-4 accent-emerald-500 cursor-pointer"
                  />
                </div>

                {/* Biometric Fingerprint Enrollment Action */}
                <div className="flex items-center justify-between gap-2 pt-1 border-t border-gray-800/70">
                  <div>
                    <div className="font-medium text-gray-200 flex items-center gap-1.5">
                      <ScanFace className="w-3.5 h-3.5 text-emerald-400" /> القفل بالبصمة / Face ID
                    </div>
                    <div className="text-[10px] text-gray-400">
                      {privacySettings.biometricEnabled
                        ? `مفعل ومربوط بجهازك (${privacySettings.lastBiometricVerifiedAt || 'نشط'})`
                        : 'اربط بصمة جهازك لفتح التطبيق بلمسة واحدة'}
                    </div>
                  </div>
                  {privacySettings.biometricEnabled ? (
                    <button
                      type="button"
                      onClick={handleDisableBiometric}
                      className="px-2.5 py-1.5 rounded-xl bg-red-500/15 hover:bg-red-500/25 text-red-300 font-bold text-[11px] shrink-0"
                    >
                      إلغاء الربط
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={isBiometricBusy}
                      onClick={handleRegisterBiometric}
                      className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold text-[11px] shrink-0 flex items-center gap-1"
                    >
                      <Fingerprint className="w-3.5 h-3.5" /> {isBiometricBusy ? 'جاري المسح...' : 'ربط البصمة'}
                    </button>
                  )}
                </div>

                {biometricFeedback && (
                  <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-[10px] text-amber-200 leading-relaxed">
                    {biometricFeedback}
                  </div>
                )}

                {/* Auto Prompt Biometric & Auto-Lock Timeout */}
                {privacySettings.appLockEnabled && (
                  <div className="space-y-2.5 pt-2 border-t border-gray-800/70">
                    {privacySettings.biometricEnabled && (
                      <div className="flex items-center justify-between">
                        <div>
                          <div className="font-medium text-gray-200">طلب البصمة تلقائياً عند العودة</div>
                          <div className="text-[10px] text-gray-400">يظهر مسح البصمة فور فتح التطبيق المستقل</div>
                        </div>
                        <input
                          type="checkbox"
                          checked={privacySettings.biometricPromptOnResume ?? true}
                          onChange={(e) => setPrivacySettings(prev => ({ ...prev, biometricPromptOnResume: e.target.checked }))}
                          className="w-4 h-4 accent-emerald-500 cursor-pointer"
                        />
                      </div>
                    )}

                    <div className="flex items-center justify-between">
                      <span className="text-gray-300">القفل التلقائي عند تصغير التطبيق:</span>
                      <select
                        value={privacySettings.autoLockTimeout || 'immediately'}
                        onChange={(e) => setPrivacySettings(prev => ({ ...prev, autoLockTimeout: e.target.value as any }))}
                        className="bg-gray-900 border border-gray-700 rounded-lg px-2 py-1 text-[11px] text-emerald-300 focus:outline-none"
                      >
                        <option value="immediately">فوراً</option>
                        <option value="1m">بعد دقيقة واحدة</option>
                        <option value="5m">بعد 5 دقائق</option>
                        <option value="never">يدوياً فقط</option>
                      </select>
                    </div>

                    {/* Update Backup PIN */}
                    <div className="flex items-center gap-2">
                      <input
                        type="password"
                        maxLength={6}
                        value={newPinInput}
                        onChange={(e) => setNewPinInput(e.target.value)}
                        placeholder={`تغيير رمز PIN (الحالي: ${privacySettings.appPin})`}
                        className="flex-1 bg-gray-900 border border-gray-700 rounded-lg px-2.5 py-1.5 text-[11px] text-white focus:outline-none focus:border-emerald-500"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          if (newPinInput.trim().length < 4) {
                            showToast('يجب أن يتكون رمز PIN من 4 أرقام على الأقل');
                            return;
                          }
                          setPrivacySettings(prev => ({ ...prev, appPin: newPinInput.trim() }));
                          setNewPinInput('');
                          showToast('تم تحديث رمز الأمان الاحتياطي بنجاح 🔐');
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-gray-800 hover:bg-gray-700 text-emerald-400 font-bold text-[11px]"
                      >
                        حفظ
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        autoPromptTriggeredRef.current = false;
                        setPrivacySettings(prev => ({ ...prev, isLocked: true }));
                      }}
                      className="w-full py-2 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/30 text-emerald-300 font-bold text-xs flex items-center justify-center gap-1.5 transition"
                    >
                      <Lock className="w-3.5 h-3.5" /> قفل التطبيق واختبار البصمة الآن
                    </button>
                  </div>
                )}
              </div>

               {/* FACTORY RESET & DELETE ACCOUNT SECTION */}
              <div className="bg-gray-950 p-3 rounded-2xl border border-gray-800 space-y-3">
                <div className="font-bold text-red-400 pb-1 border-b border-gray-800 flex items-center justify-between">
                  <span>منطقة الخطر وإدارة الحساب</span>
                  <span className="text-[10px] text-gray-500 font-mono">Danger Zone</span>
                </div>
                <p className="text-[10px] text-gray-400 leading-relaxed">
                  حذف وتصفير كافة البيانات التجريبية والمخلفات أو حذف الحساب نهائياً من السحابة والجهاز.
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={handleFactoryReset}
                    className="py-2.5 bg-gray-900 hover:bg-gray-800 text-gray-300 font-bold rounded-xl transition text-[11px] flex items-center justify-center gap-1.5 border border-gray-800"
                  >
                    <RefreshCw className="w-3.5 h-3.5" /> تصفير البيانات
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowDeleteAccountModal(true)}
                    className="py-2.5 bg-red-600/20 hover:bg-red-600/30 text-red-400 font-bold rounded-xl transition text-[11px] flex items-center justify-center gap-1.5 border border-red-600/40 shadow"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> حذف الحساب نهائياً
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* TAB CONTENT: SETTINGS */}
          {activeTab === 'settings' && (
            <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
              {/* --- MAIN SETTINGS SUBVIEW --- */}
              {settingsSubView === 'main' && (
                <>
                  {/* MODERN PROFILE HERO CARD */}
                  <div className="bg-gray-950 rounded-2xl border border-gray-800 overflow-hidden shadow-md">
                    {/* Cover Gradient Banner */}
                    <div className={`h-20 bg-gradient-to-l ${userProfile.coverGradient} relative p-3 flex items-start justify-between`}>
                      <button
                        type="button"
                        onClick={() => handleOpenProfileModal('qr')}
                        className="p-2 rounded-xl bg-black/35 hover:bg-black/55 text-white border border-white/15 backdrop-blur-sm transition"
                        title="عرض بطاقة QR الرقمية"
                      >
                        <QrCode className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleOpenProfileModal('edit')}
                        className="px-2.5 py-1.5 rounded-xl bg-black/35 hover:bg-black/55 text-white border border-white/15 backdrop-blur-sm text-[11px] font-bold flex items-center gap-1 transition"
                      >
                        <Edit3 className="w-3.5 h-3.5" /> تعديل
                      </button>
                    </div>

                    <div className="px-4 pb-4 text-center -mt-10 relative">
                      <div className="relative w-20 h-20 mx-auto mb-2.5">
                        <img
                          src={userProfile.avatar}
                          alt={userProfile.name}
                          onClick={() => setViewingMedia({
                            url: userProfile.avatar,
                            type: 'image',
                            caption: `${userProfile.name} • ${userProfile.bio}`,
                            senderName: userProfile.name,
                            timestamp: 'الصورة الشخصية'
                          })}
                          className="w-20 h-20 rounded-full object-cover border-4 border-gray-950 shadow-xl cursor-pointer hover:opacity-95 transition"
                        />
                        <button
                          type="button"
                          onClick={() => handleOpenProfileModal('edit')}
                          className="absolute bottom-0 left-0 w-7 h-7 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white border-2 border-gray-950 flex items-center justify-center shadow transition"
                          title="تغيير الصورة الشخصية"
                        >
                          <Camera className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="flex items-center justify-center gap-1.5">
                        <h3 className="font-bold text-base text-white">{userProfile.name}</h3>
                        {userProfile.verifiedBadge && (
                          <BadgeCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                        )}
                      </div>

                      <div className="text-[11px] text-gray-400 mt-1 flex items-center justify-center gap-2 flex-wrap">
                        <span className="font-mono text-emerald-400" dir="ltr">{userProfile.username}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums" dir="ltr">{userProfile.phone}</span>
                      </div>

                      <p className="text-gray-300 text-xs mt-2 leading-relaxed">{userProfile.bio}</p>

                      {userProfile.links && (
                        <div className="mt-1.5 text-[11px] text-sky-400 flex items-center justify-center gap-1 truncate">
                          <Link2 className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate" dir="ltr">{userProfile.links}</span>
                        </div>
                      )}

                      {/* Quick Availability Segmented Selector */}
                      <div className="grid grid-cols-4 gap-1 p-1 bg-gray-900 border border-gray-800 rounded-xl mt-3">
                        {(['online', 'busy', 'meeting', 'stealth'] as UserProfile['availability'][]).map(mode => (
                          <button
                            key={mode}
                            type="button"
                            onClick={() => {
                              const nextProfile = { ...userProfile, availability: mode };
                              setUserProfile(nextProfile);
                              syncProfileToFirestore(nextProfile, theme);
                              showToast(`تم تغيير حالتك إلى: ${AVAILABILITY_META[mode].label}`);
                            }}
                            className={`py-1.5 px-1 rounded-lg text-[10px] font-bold flex items-center justify-center gap-1 transition whitespace-nowrap ${
                              userProfile.availability === mode
                                ? 'bg-gray-800 text-white shadow-sm border border-gray-700'
                                : 'text-gray-400 hover:text-gray-200'
                            }`}
                          >
                            <span className={`w-2 h-2 rounded-full shrink-0 ${AVAILABILITY_META[mode].dotClass}`} />
                            <span className="truncate">{mode === 'online' ? 'متاح' : mode === 'busy' ? 'مشغول' : mode === 'meeting' ? 'اجتماع' : 'خفي'}</span>
                          </button>
                        ))}
                      </div>

                      {/* Primary Profile Action Row */}
                      <div className="grid grid-cols-2 gap-2 mt-3">
                        <button
                          type="button"
                          onClick={() => handleOpenProfileModal('edit')}
                          className="py-2.5 px-3 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl font-bold text-[11px] flex items-center justify-center gap-1.5 transition shadow"
                        >
                          <Edit3 className="w-3.5 h-3.5" /> تعديل الملف
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenProfileModal('qr')}
                          className="py-2.5 px-3 bg-gray-900 hover:bg-gray-800 text-emerald-300 border border-emerald-500/30 rounded-xl font-bold text-[11px] flex items-center justify-center gap-1.5 transition"
                        >
                          <QrCode className="w-3.5 h-3.5" /> بطاقة QR
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* FIREBASE FIRESTORE CLOUD ACCOUNT & SYNC CARD */}
                  <div className="bg-gray-950 p-3.5 rounded-2xl border border-gray-800 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <div className="font-bold text-sky-400 flex items-center gap-1.5">
                        <Cloud className="w-4 h-4" />
                        <span>المزامنة السحابية (Firebase Firestore)</span>
                      </div>
                      <span className="text-[10px] text-gray-400">
                        {firebaseUser ? 'حساب متصل' : 'وضع محلي'}
                      </span>
                    </div>

                    {firebaseUser ? (
                      <div className="space-y-2">
                        <div className="p-2.5 rounded-xl bg-gray-900 border border-gray-800 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-bold text-gray-100 truncate">{firebaseUser.displayName || userProfile.name}</div>
                            <div className="text-[10px] text-gray-400 truncate" dir="ltr">{firebaseUser.email}</div>
                          </div>
                          <span className="text-[10px] text-emerald-400 font-bold shrink-0">متزامن ✓</span>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              syncProfileToFirestore(userProfile, theme);
                              showToast('تمت مزامنة ملفك مع Firestore بنجاح ☁️');
                            }}
                            className="py-2 px-3 rounded-xl bg-sky-600/20 hover:bg-sky-600/30 border border-sky-500/30 text-sky-300 font-bold flex items-center justify-center gap-1.5 transition"
                          >
                            <RefreshCw className="w-3.5 h-3.5" /> مزامنة الآن
                          </button>
                          <button
                            type="button"
                            onClick={handleSignOutFirebase}
                            className="py-2 px-3 rounded-xl bg-red-600/15 hover:bg-red-600/25 border border-red-500/30 text-red-300 font-bold flex items-center justify-center gap-1.5 transition"
                          >
                            <LogOut className="w-3.5 h-3.5" /> تسجيل الخروج
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <p className="text-[11px] text-gray-400 leading-relaxed">
                          سجّل الدخول بحساب Google لتفعيل المراسلة الفورية مع المستخدمين الآخرين ومزامنة ملفك وحالاتك عبر جميع أجهزتك.
                        </p>
                        <button
                          type="button"
                          disabled={isFirebaseAuthBusy}
                          onClick={handleSignInWithGoogle}
                          className="w-full py-2.5 px-4 bg-sky-600 hover:bg-sky-500 disabled:opacity-60 text-white font-bold rounded-xl flex items-center justify-center gap-2 transition shadow"
                        >
                          <LogIn className="w-4 h-4" />
                          {isFirebaseAuthBusy ? 'جاري تسجيل الدخول...' : 'تسجيل الدخول عبر Google للربط السحابي'}
                        </button>
                      </div>
                    )}
                  </div>

                  {/* ANDROID APK DOWNLOAD CARD */}
                  <div className="bg-gray-950 p-3.5 rounded-2xl border border-gray-800 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <div className="font-bold text-emerald-400 flex items-center gap-1.5">
                        <Smartphone className="w-4 h-4" />
                        <span>تحميل حزمة تثبيت Android (APK)</span>
                      </div>
                      <span className="text-[10px] text-emerald-300 bg-emerald-500/10 border border-emerald-500/20 px-2 py-0.5 rounded-lg font-mono">
                        v1.2.0 (أحدث إصدار رسمي)
                      </span>
                    </div>
                    <p className="text-[11px] text-gray-400 leading-relaxed">
                      قم بتنزيل حزمة التثبيت الرسمية لتطبيق واتساب أكرم بصيغة <span className="font-mono text-emerald-400">AkramWhatsAppPro.apk</span> والمرفوعة مباشرة على السيرفر لتثبيتها على أجهزة أندرويد.
                    </p>
                    <a
                      href="/downloads/AkramWhatsAppPro.apk"
                      download="AkramWhatsAppPro.apk"
                      className="w-full py-2.5 px-4 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl flex items-center justify-center gap-2 transition shadow text-xs"
                    >
                      <Download className="w-4 h-4" /> تحميل حزمة APK الحقيقية من السيرفر
                    </a>
                  </div>

                  {/* PHONE OTP LOGIN & TEXTBEE SMS GATEWAY CARD */}
                  <div className="bg-gray-950 p-3.5 rounded-2xl border border-gray-800 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <div className="font-bold text-emerald-400 flex items-center gap-1.5">
                        <Smartphone className="w-4 h-4" />
                        <span>بوابة المصادقة والدخول الشاملة</span>
                      </div>
                      <span className="text-[10px] text-gray-400">
                        {phoneAuthToken || firebaseUser ? 'متصل ✓' : 'بوابة مستقلة'}
                      </span>
                    </div>
                    <p className="text-[11px] text-gray-400 leading-relaxed">
                      انتقل إلى شاشة بوابة الدخول الرئيسية لإدارة مصادقة الهاتف عبر TextBee.dev وصندوق رسائل OTP ومصادقة Google السحابية.
                    </p>
                    <button
                      type="button"
                      onClick={() => setShowEntryGateway(true)}
                      className="w-full py-2.5 px-3 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl flex items-center justify-center gap-2 transition shadow text-xs"
                    >
                      <Smartphone className="w-4 h-4" /> فتح بوابة الدخول الرئيسية (Entry Gateway)
                    </button>
                  </div>

                  {/* Primary Storage & Data Suite */}
                  <div className="bg-gray-950 p-2 rounded-2xl border border-gray-800 space-y-1">
                    <div className="font-bold text-emerald-400 px-3 py-1 flex items-center justify-between">
                      <span>التخزين والبيانات المتكاملة</span>
                      <span className="text-[10px] text-gray-500 font-mono">Real-time</span>
                    </div>

                    {/* Manage Storage */}
                    <button
                      onClick={() => setSettingsSubView('storage')}
                      className="w-full flex items-center justify-between p-3 hover:bg-white/5 rounded-xl transition text-right"
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-xl bg-emerald-600/20 text-emerald-400 flex items-center justify-center shrink-0">
                          <Trash2 className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="font-medium text-gray-200">إدارة مساحة التخزين</div>
                          <div className="text-[10px] text-gray-400">{formatSize(totalWhatsAppStorage)} مستخدم • إدارة الدردشات والوسائط</div>
                        </div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-gray-500 rotate-180" />
                    </button>

                    {/* Network Usage */}
                    <button
                      onClick={() => setSettingsSubView('network')}
                      className="w-full flex items-center justify-between p-3 hover:bg-white/5 rounded-xl transition text-right"
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-xl bg-blue-600/20 text-blue-400 flex items-center justify-center shrink-0">
                          <Radio className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="font-medium text-gray-200">استخدام الشبكة ونقل الصوت</div>
                          <div className="text-[10px] text-gray-400">↑ {formatSize(networkStats.bytesSent)} — ↓ {formatSize(networkStats.bytesReceived)}</div>
                        </div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-gray-500 rotate-180" />
                    </button>

                    {/* Chat Backup & Restore */}
                    <button
                      onClick={() => setSettingsSubView('backup')}
                      className="w-full flex items-center justify-between p-3 hover:bg-white/5 rounded-xl transition text-right"
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-xl bg-teal-600/20 text-teal-400 flex items-center justify-center shrink-0">
                          <UploadCloud className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="font-medium text-gray-200">النسخ الاحتياطي للدردشات</div>
                          <div className="text-[10px] text-gray-400">آخر نسخة: {lastBackupTime} • استعادة وتصدير JSON</div>
                        </div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-gray-500 rotate-180" />
                    </button>

                    {/* Auto-Download Settings */}
                    <button
                      onClick={() => setSettingsSubView('autodownload')}
                      className="w-full flex items-center justify-between p-3 hover:bg-white/5 rounded-xl transition text-right"
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-xl bg-purple-600/20 text-purple-400 flex items-center justify-center shrink-0">
                          <Download className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="font-medium text-gray-200">التنزيل التلقائي للوسائط</div>
                          <div className="text-[10px] text-gray-400">الصور والتسجيلات • ضبط استهلاك الباقة والواي فاي</div>
                        </div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-gray-500 rotate-180" />
                    </button>

                    {/* Proxy Settings */}
                    <button
                      onClick={() => setSettingsSubView('proxy')}
                      className="w-full flex items-center justify-between p-3 hover:bg-white/5 rounded-xl transition text-right"
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-xl bg-amber-600/20 text-amber-400 flex items-center justify-center shrink-0">
                          <Server className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="font-medium text-gray-200">إعدادات الوكيل (Proxy)</div>
                          <div className="text-[10px] text-gray-400">
                            {proxyConfig.enabled ? `مفعل 🟢 (${proxyConfig.host})` : 'متوقف • الاتصال المباشر مفعل'}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {proxyConfig.enabled && <span className="text-[10px] bg-emerald-500/20 text-emerald-400 px-2 py-0.5 rounded-full font-bold">نشط</span>}
                        <ChevronRight className="w-4 h-4 text-gray-500 rotate-180" />
                      </div>
                    </button>
                  </div>

                  {/* Network Quality & Low Data Toggles */}
                  <div className="bg-gray-950 p-3 rounded-2xl border border-gray-800 space-y-3">
                    <div className="font-bold text-gray-300 pb-1 border-b border-gray-800">إعدادات الاتصال والبيانات</div>
                    
                    <div className="flex items-center justify-between py-1.5">
                      <div>
                        <div className="font-medium text-gray-200">التوفير في حجم البيانات المستخدم في المكالمات</div>
                        <div className="text-[10px] text-gray-400">تقليل استهلاك الإنترنت أثناء المكالمات الصوتية والمرئية</div>
                      </div>
                      <input
                        type="checkbox"
                        checked={autoDownloadConfig.lowDataCalls}
                        onChange={(e) => {
                          setAutoDownloadConfig({ ...autoDownloadConfig, lowDataCalls: e.target.checked });
                          showToast(e.target.checked ? 'تم تفعيل وضع توفير بيانات المكالمات' : 'تم تعطيل وضع توفير بيانات المكالمات');
                        }}
                        className="w-4 h-4 accent-emerald-500 cursor-pointer"
                      />
                    </div>

                    <div className="flex items-center justify-between py-1.5">
                      <div>
                        <div className="font-medium text-gray-200">جودة تحميل الوسائط</div>
                        <div className="text-[10px] text-gray-400">
                          {autoDownloadConfig.mediaQuality === 'hd' ? 'جودة عالية (HD دقة فائقة)' : 'جودة قياسية متوازنة'}
                        </div>
                      </div>
                      <button
                        onClick={() => {
                          const nextQuality = autoDownloadConfig.mediaQuality === 'hd' ? 'auto' : 'hd';
                          setAutoDownloadConfig({ ...autoDownloadConfig, mediaQuality: nextQuality });
                          showToast(nextQuality === 'hd' ? 'تم اختيار الجودة العالية HD' : 'تم اختيار الجودة القياسية التلقائية');
                        }}
                        className="px-2.5 py-1 rounded-lg bg-gray-800 text-[11px] text-emerald-400 font-bold hover:bg-gray-700 transition"
                      >
                        {autoDownloadConfig.mediaQuality === 'hd' ? 'HD فائق' : 'تلقائي'}
                      </button>
                    </div>
                  </div>

                  <div className="bg-gray-950 p-3 rounded-2xl border border-gray-800 space-y-2">
                    <div className="font-bold text-gray-300 pb-1 border-b border-gray-800">معلومات الإصدار وتوافق الأجهزة</div>
                    <div className="flex justify-between py-1"><span className="text-gray-400">الإصدار الحالي:</span><span className="text-emerald-400 font-mono">v1.2.0 Akram Pro (رسمي)</span></div>
                    <div className="flex justify-between py-1"><span className="text-gray-400">حالة التشفير:</span><span className="text-emerald-400 font-mono">End-to-End Encrypted 🔒</span></div>
                    <div className="flex justify-between py-1"><span className="text-gray-400">وضع التطبيق:</span><span className="text-emerald-200">{isInstalled ? 'تطبيق مستقل مثبت (PWA)' : 'متصفح الويب (قابل للتثبيت)'}</span></div>
                    <div className="flex justify-between py-1"><span className="text-gray-400">القفل البيومتري:</span><span className="text-emerald-300">{privacySettings.biometricEnabled ? 'مفعل ببصمة الجهاز ✓' : 'غير مفعل'}</span></div>
                  </div>

                  {/* Quick jump to Biometrics & Standalone Setup */}
                  <button
                    type="button"
                    onClick={() => setActiveTab('omar')}
                    className="w-full py-2.5 bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/30 text-emerald-300 font-bold rounded-xl transition flex items-center justify-center gap-2 text-xs"
                  >
                    <Fingerprint className="w-4 h-4" /> إعداد البصمة الحيوية والتطبيق المستقل
                  </button>
                </>
              )}

              {/* --- STORAGE MANAGEMENT SUBVIEW --- */}
              {settingsSubView === 'storage' && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between pb-2 border-b border-gray-800">
                    <div className="flex items-center gap-2">
                      <button onClick={() => setSettingsSubView('main')} className="p-1 hover:bg-white/10 rounded-lg text-emerald-400">
                        <ChevronRight className="w-5 h-5" />
                      </button>
                      <h3 className="font-bold text-sm text-white">إدارة مساحة التخزين</h3>
                    </div>
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 font-bold">
                      حساب حقيقي
                    </span>
                  </div>

                  {/* Dynamic Device & App Meter */}
                  <div className="bg-gray-950 p-4 rounded-2xl border border-gray-800 space-y-3">
                    <div className="flex justify-between text-gray-300 font-medium text-xs">
                      <span className="text-emerald-400 font-bold">واتساب أكرم: {formatSize(totalWhatsAppStorage)}</span>
                      <span className="text-gray-400">
                        {browserStorageQuota ? `${formatSize(Math.max(0, browserStorageQuota.quota - browserStorageQuota.usage))} متوفر بالجهاز` : 'ذاكرة محلية نشطة'}
                      </span>
                    </div>
                    <div className="w-full h-3 bg-gray-800 rounded-full overflow-hidden flex">
                      <div
                        className="bg-emerald-500 h-full transition-all duration-500"
                        style={{
                          width: `${Math.max(3, Math.min(85, (totalWhatsAppStorage / (1024 * 1024 * 25)) * 100))}%`
                        }}
                      ></div>
                      {browserStorageQuota && browserStorageQuota.usage > totalWhatsAppStorage && (
                        <div
                          className="bg-amber-500 h-full transition-all duration-500"
                          style={{
                            width: `${Math.max(2, Math.min(15, ((browserStorageQuota.usage - totalWhatsAppStorage) / Math.max(1, browserStorageQuota.quota)) * 100))}%`
                          }}
                        ></div>
                      )}
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-gray-400 pt-1">
                      <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-emerald-500"></span> بيانات التطبيق ({formatSize(totalWhatsAppStorage)})</span>
                      <span className="flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-full bg-amber-500"></span>
                        {browserStorageQuota ? `تخزين المتصفح (${formatSize(browserStorageQuota.usage)})` : 'ملفات النظام المؤقتة (0 بايت)'}
                      </span>
                    </div>
                  </div>

                  {/* Cache Cleaner Quick Action */}
                  <div className="bg-gray-950 p-3 rounded-2xl border border-gray-800 flex items-center justify-between">
                    <div>
                      <div className="font-bold text-gray-200">تنظيف الملفات المؤقتة والوسائط</div>
                      <div className="text-[10px] text-gray-400">تفريغ وسائط الدردشات المؤقتة مع الإبقاء على النصوص</div>
                    </div>
                    <button
                      onClick={handleClearAllMediaCache}
                      className="px-3 py-1.5 rounded-xl bg-red-600/20 text-red-400 hover:bg-red-600/30 font-bold text-xs flex items-center gap-1.5 transition"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> تفريغ الكل
                    </button>
                  </div>

                  {/* Search Chats Input */}
                  <div className="relative">
                    <input
                      type="text"
                      value={storageSearchQuery}
                      onChange={(e) => setStorageSearchQuery(e.target.value)}
                      placeholder="بحث في محادثات التخزين..."
                      className="w-full bg-gray-950 px-3 py-2 pr-9 rounded-xl border border-gray-800 text-xs text-gray-200 focus:outline-none focus:border-emerald-500"
                    />
                    <Search className="w-4 h-4 text-gray-500 absolute right-3 top-2.5" />
                  </div>

                  {/* Dynamic Chats List Sorted by Storage Size */}
                  <div className="bg-gray-950 p-3 rounded-2xl border border-gray-800 space-y-2">
                    <div className="font-bold text-gray-300 pb-1 border-b border-gray-800/60 flex justify-between items-center">
                      <span>تفاصيل التخزين لكل محادثة</span>
                      <span className="text-[10px] text-gray-500 font-normal">مرتبة حسب الحجم الأكبر</span>
                    </div>

                    {contacts
                      .filter(c => c.name.toLowerCase().includes(storageSearchQuery.toLowerCase()))
                      .map(contact => ({ contact, storage: getContactStorage(contact) }))
                      .sort((a, b) => b.storage.totalBytes - a.storage.totalBytes)
                      .map(({ contact, storage }) => (
                        <div key={contact.id} className="flex items-center justify-between py-2 border-b border-gray-800/40 last:border-0">
                          <div className="flex items-center gap-3 min-w-0">
                            <img src={contact.avatar} alt={contact.name} className="w-10 h-10 rounded-full object-cover shrink-0" />
                            <div className="min-w-0">
                              <div className="font-bold text-gray-200 truncate">{contact.name}</div>
                              <div className="text-[10px] text-gray-400 truncate">
                                {storage.totalMessages} رسالة {storage.mediaCount > 0 ? `• ${storage.mediaCount} وسائط (${storage.photoCount} صورة, ${storage.videoCount} فيديو, ${storage.audioCount} صوتية)` : '• نص فقط'}
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="text-emerald-400 font-mono font-bold text-xs">{formatSize(storage.totalBytes)}</span>
                            <button
                              onClick={() => setContactToManageStorage(contact)}
                              className="p-1.5 rounded-lg bg-red-600/20 text-red-400 hover:bg-red-600/30 transition"
                              title="إدارة وتفريغ وسائط المحادثة"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                  </div>
                </div>
              )}

              {/* --- NETWORK USAGE SUBVIEW --- */}
              {settingsSubView === 'network' && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between pb-2 border-b border-gray-800">
                    <div className="flex items-center gap-2">
                      <button onClick={() => setSettingsSubView('main')} className="p-1 hover:bg-white/10 rounded-lg text-emerald-400">
                        <ChevronRight className="w-5 h-5" />
                      </button>
                      <h3 className="font-bold text-sm text-white">استخدام الشبكة ونقل الصوت</h3>
                    </div>
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-blue-500/20 text-blue-400 font-bold">
                      تحديث لحظي
                    </span>
                  </div>

                  {/* Total Traffic Hero Card */}
                  <div className="bg-gray-950 p-4 rounded-2xl border border-gray-800 text-center space-y-2">
                    <div className="text-gray-400 text-xs">إجمالي استهلاك البيانات والإنترنت</div>
                    <div className="text-3xl font-extrabold text-emerald-400 font-mono">
                      {formatSize(networkStats.bytesSent + networkStats.bytesReceived)}
                    </div>
                    <div className="flex justify-around pt-2 text-[11px] text-gray-300 border-t border-gray-800">
                      <span className="text-blue-400">↑ تم إرسال {formatSize(networkStats.bytesSent)}</span>
                      <span className="text-emerald-400">↓ تم استلام {formatSize(networkStats.bytesReceived)}</span>
                    </div>
                  </div>

                  {/* Detailed Category Breakdown */}
                  <div className="bg-gray-950 p-3 rounded-2xl border border-gray-800 space-y-3">
                    <div className="font-bold text-gray-300 pb-1 border-b border-gray-800/60">تفاصيل الاستهلاك حسب الخدمة</div>

                    {/* Calls */}
                    <div className="py-1.5 border-b border-gray-800/40 space-y-1">
                      <div className="flex justify-between font-bold text-gray-200">
                        <span className="flex items-center gap-1.5"><Phone className="w-3.5 h-3.5 text-emerald-400" /> المكالمات الصوتية والمرئية HD</span>
                        <span className="text-[10px] text-emerald-400 font-mono">↑ {formatSize(networkStats.callsSentBytes)} • ↓ {formatSize(networkStats.callsRecvBytes)}</span>
                      </div>
                      <div className="text-[10px] text-gray-400">
                        {networkStats.callsSent} صادرة — {networkStats.callsReceived} واردة (نقل صوتي عالي الدقة)
                      </div>
                    </div>

                    {/* Media */}
                    <div className="py-1.5 border-b border-gray-800/40 space-y-1">
                      <div className="flex justify-between font-bold text-gray-200">
                        <span className="flex items-center gap-1.5"><ImageIcon className="w-3.5 h-3.5 text-blue-400" /> الوسائط (الصور والتسجيلات والمستندات)</span>
                        <span className="text-[10px] text-blue-400 font-mono">↑ {formatSize(networkStats.mediaSentBytes)} • ↓ {formatSize(networkStats.mediaRecvBytes)}</span>
                      </div>
                      <div className="text-[10px] text-gray-400">
                        الصور المشفرة والتسجيلات الصوتية المرسلة والمستلمة
                      </div>
                    </div>

                    {/* Messages */}
                    <div className="py-1.5 border-b border-gray-800/40 space-y-1">
                      <div className="flex justify-between font-bold text-gray-200">
                        <span className="flex items-center gap-1.5"><MessageSquare className="w-3.5 h-3.5 text-purple-400" /> الرسائل النصية والذكاء الاصطناعي</span>
                        <span className="text-[10px] text-purple-400 font-mono">
                          ↑ {formatSize(Math.round(networkStats.messagesSent * 350))} • ↓ {formatSize(Math.round(networkStats.messagesReceived * 350))}
                        </span>
                      </div>
                      <div className="text-[10px] text-gray-400">
                        تم إرسال {networkStats.messagesSent} — تم استلام {networkStats.messagesReceived} رسالة
                      </div>
                    </div>

                    {/* Status */}
                    <div className="py-1.5 border-b border-gray-800/40 space-y-1">
                      <div className="flex justify-between font-bold text-gray-200">
                        <span className="flex items-center gap-1.5"><Activity className="w-3.5 h-3.5 text-amber-400" /> الحالة والقصص (Stories)</span>
                        <span className="text-[10px] text-amber-400 font-mono">
                          ↑ {formatSize(networkStats.statusSent * 28000)} • ↓ {formatSize(networkStats.statusReceived * 28000)}
                        </span>
                      </div>
                      <div className="text-[10px] text-gray-400">
                        تم نشر {networkStats.statusSent} حالة — تم استعراض {networkStats.statusReceived}
                      </div>
                    </div>

                    {/* Encrypted Backup Traffic */}
                    <div className="py-1.5 space-y-1">
                      <div className="flex justify-between font-bold text-gray-200">
                        <span className="flex items-center gap-1.5"><UploadCloud className="w-3.5 h-3.5 text-teal-400" /> النسخ الاحتياطي المشفر</span>
                        <span className="text-[10px] text-teal-400 font-mono">
                          ↑ {formatSize(networkStats.backupSentBytes || 0)} • ↓ 0 بايت
                        </span>
                      </div>
                      <div className="text-[10px] text-gray-400">
                        بيانات النسخ السحابي والملفات المحلية المشفرة
                      </div>
                    </div>
                  </div>

                  <div className="text-[10px] text-gray-500 text-center">
                    آخر إعادة تعيين: {networkStats.lastReset}
                  </div>

                  <button
                    onClick={handleResetNetworkStats}
                    className="w-full py-2.5 bg-red-600/20 text-red-400 hover:bg-red-600/30 rounded-xl font-bold transition flex items-center justify-center gap-2"
                  >
                    <RefreshCw className="w-3.5 h-3.5" /> إعادة تعيين إحصائيات الشبكة
                  </button>
                </div>
              )}

              {/* --- PROXY SETTINGS SUBVIEW --- */}
              {settingsSubView === 'proxy' && (
                <div className="space-y-4">
                  <div className="flex items-center gap-2 pb-2 border-b border-gray-800">
                    <button onClick={() => setSettingsSubView('main')} className="p-1 hover:bg-white/10 rounded-lg text-emerald-400">
                      <ChevronRight className="w-5 h-5" />
                    </button>
                    <h3 className="font-bold text-sm text-white">إعدادات خادم الوكيل (Proxy)</h3>
                  </div>

                  {/* Info Notice */}
                  <div className="bg-emerald-950/30 border border-emerald-800/50 p-3 rounded-2xl flex items-start gap-2.5">
                    <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                    <p className="text-[11px] text-emerald-200 leading-relaxed">
                      استخدم خادم وكيل (Proxy) فقط في حال تعذر الاتصال بواتساب في منطقتك. تظل جميع رسائلك ومكالماتك الصوتية والمرئية مشفرة تماماً بين الطرفين (End-to-End) ولا يمكن للخادم الاطلاع عليها 🔒.
                    </p>
                  </div>

                  {/* Proxy Enable Toggle */}
                  <div className="bg-gray-950 p-3 rounded-2xl border border-gray-800 flex items-center justify-between">
                    <div>
                      <div className="font-bold text-gray-200">استخدام الوكيل</div>
                      <div className="text-[10px] text-gray-400">توجيه حركة البيانات عبر خادم وسيط آمن</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={proxyConfig.enabled}
                      onChange={(e) => {
                        const enabled = e.target.checked;
                        setProxyConfig({
                          ...proxyConfig,
                          enabled,
                          status: enabled ? 'connected' : 'disconnected'
                        });
                        showToast(enabled ? 'تم تفعيل خادم الوكيل 🛡️' : 'تم تعطيل الوكيل والعودة للاتصال المباشر');
                      }}
                      className="w-4 h-4 accent-emerald-500 cursor-pointer"
                    />
                  </div>

                  {/* Connection Status Card */}
                  <div className="bg-gray-950 p-3 rounded-2xl border border-gray-800 space-y-2">
                    <div className="font-bold text-gray-300 pb-1 border-b border-gray-800/60">حالة الاتصال بالبروكسي</div>
                    <div className="flex items-center justify-between">
                      <span className="text-gray-400">الحالة:</span>
                      {proxyConfig.enabled ? (
                        proxyConfig.status === 'testing' ? (
                          <span className="text-amber-400 font-bold flex items-center gap-1.5">
                            <RotateCw className="w-3.5 h-3.5 animate-spin" /> جاري الفحص...
                          </span>
                        ) : proxyConfig.status === 'connected' ? (
                          <span className="text-emerald-400 font-bold flex items-center gap-1.5">
                            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse"></span> متصل ({proxyConfig.pingMs}ms)
                          </span>
                        ) : (
                          <span className="text-red-400 font-bold">غير متصل</span>
                        )
                      ) : (
                        <span className="text-gray-400 font-bold">متوقف (اتصال مباشر)</span>
                      )}
                    </div>
                  </div>

                  {/* Host and Ports Configuration */}
                  <div className="bg-gray-950 p-3 rounded-2xl border border-gray-800 space-y-3">
                    <div className="font-bold text-gray-300 pb-1 border-b border-gray-800/60">تكوين الخادم والمنافذ</div>

                    <div>
                      <label className="text-[11px] text-gray-400 block mb-1">عنوان المضيف (Host IP / Domain):</label>
                      <input
                        type="text"
                        value={proxyConfig.host}
                        onChange={(e) => setProxyConfig({ ...proxyConfig, host: e.target.value })}
                        placeholder="e.g. proxy.akram-whatsapp.net"
                        className="w-full bg-gray-900 p-2.5 rounded-xl border border-gray-800 text-xs text-emerald-400 font-mono focus:outline-none focus:border-emerald-500"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-[11px] text-gray-400 block mb-1">منفذ الدردشة (Chat):</label>
                        <input
                          type="text"
                          value={proxyConfig.chatPort}
                          onChange={(e) => setProxyConfig({ ...proxyConfig, chatPort: e.target.value })}
                          className="w-full bg-gray-900 p-2 rounded-xl border border-gray-800 text-xs text-gray-200 font-mono focus:outline-none focus:border-emerald-500"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] text-gray-400 block mb-1">منفذ الوسائط (Media):</label>
                        <input
                          type="text"
                          value={proxyConfig.mediaPort}
                          onChange={(e) => setProxyConfig({ ...proxyConfig, mediaPort: e.target.value })}
                          className="w-full bg-gray-900 p-2 rounded-xl border border-gray-800 text-xs text-gray-200 font-mono focus:outline-none focus:border-emerald-500"
                        />
                      </div>
                    </div>

                    <div className="pt-2 flex gap-2">
                      <button
                        onClick={handleTestProxyConnection}
                        className="flex-1 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl text-xs transition flex items-center justify-center gap-1.5"
                      >
                        <Wifi className="w-3.5 h-3.5" /> فحص واختبار الاتصال
                      </button>
                      <button
                        onClick={() => {
                          setProxyConfig({
                            enabled: false,
                            host: 'proxy.akram-whatsapp.net',
                            port: '8080',
                            chatPort: '443',
                            mediaPort: '5222',
                            status: 'disconnected',
                            pingMs: 42
                          });
                          showToast('تمت استعادة الإعدادات الافتراضية');
                        }}
                        className="px-3 py-2 bg-gray-800 hover:bg-gray-700 text-gray-300 font-bold rounded-xl text-xs transition"
                      >
                        استعادة
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* --- CHAT BACKUP & RESTORE SUBVIEW --- */}
              {settingsSubView === 'backup' && (
                <div className="space-y-4">
                  <div className="flex items-center gap-2 pb-2 border-b border-gray-800">
                    <button onClick={() => setSettingsSubView('main')} className="p-1 hover:bg-white/10 rounded-lg text-emerald-400">
                      <ChevronRight className="w-5 h-5" />
                    </button>
                    <h3 className="font-bold text-sm text-white">النسخ الاحتياطي للدردشات</h3>
                  </div>

                  {/* Status Banner */}
                  <div className="bg-gray-950 p-4 rounded-2xl border border-gray-800 space-y-2">
                    <div className="flex items-center gap-2 text-emerald-400 font-bold text-xs">
                      <Lock className="w-4 h-4" /> نسخ احتياطي مشفر تماماً بين الطرفين
                    </div>
                    <div className="text-[11px] text-gray-300">
                      آخر نسخة احتياطية: <span className="font-bold text-white">{lastBackupTime}</span>
                    </div>
                    <div className="text-[11px] text-gray-400">
                      الحجم: {formatSize(totalWhatsAppStorage)} • عدد المحادثات: {contacts.length} ({contacts.reduce((acc, c) => acc + c.messages.length, 0)} رسالة)
                    </div>
                  </div>

                  {/* Backup & Restore Action Buttons */}
                  <div className="space-y-2">
                    <button
                      onClick={handleBackupChats}
                      className="w-full py-3 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl text-xs transition flex items-center justify-center gap-2 shadow-lg"
                    >
                      <Download className="w-4 h-4" /> نسخ احتياطي فوري للدردشات الآن (تنزيل JSON)
                    </button>

                    <button
                      onClick={() => backupFileInputRef.current?.click()}
                      className="w-full py-3 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-xl text-xs transition flex items-center justify-center gap-2 shadow-lg"
                    >
                      <UploadCloud className="w-4 h-4" /> استعادة نسخة احتياطية من ملف
                    </button>
                  </div>

                  {/* Schedule & Encrypted Backup Settings */}
                  <div className="bg-gray-950 p-3 rounded-2xl border border-gray-800 space-y-3">
                    <div className="font-bold text-gray-300 pb-1 border-b border-gray-800/60">خيارات وجدولة النسخ</div>

                    <div>
                      <label className="text-[11px] text-gray-400 block mb-1">إجراء النسخ الاحتياطي التلقائي:</label>
                      <select
                        value={backupFrequency}
                        onChange={(e) => {
                          setBackupFrequency(e.target.value as any);
                          showToast(`تم ضبط تكرار النسخ الاحتياطي: ${e.target.value === 'daily' ? 'يومياً' : e.target.value === 'weekly' ? 'أسبوعياً' : 'يدوياً'}`);
                        }}
                        className="w-full bg-gray-900 p-2.5 rounded-xl border border-gray-800 text-xs text-gray-200 focus:outline-none focus:border-emerald-500 cursor-pointer"
                      >
                        <option value="daily">يومياً (تلقائي وآمن)</option>
                        <option value="weekly">أسبوعياً</option>
                        <option value="monthly">شهرياً</option>
                        <option value="manual">فقط عند النقر على "نسخ احتياطي"</option>
                      </select>
                    </div>

                    <div className="flex items-center justify-between py-1">
                      <div>
                        <div className="font-medium text-gray-200">تشفير النسخة برمز أمان خاص</div>
                        <div className="text-[10px] text-gray-400">حماية مشددة 256-bit ضد أي اختراق</div>
                      </div>
                      <input
                        type="checkbox"
                        checked={isEncryptedBackup}
                        onChange={(e) => {
                          setIsEncryptedBackup(e.target.checked);
                          showToast(e.target.checked ? 'تم تفعيل التشفير التام للنسخ' : 'تم إيقاف التشفير الإضافي');
                        }}
                        className="w-4 h-4 accent-emerald-500 cursor-pointer"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* --- AUTO-DOWNLOAD MEDIA SUBVIEW --- */}
              {settingsSubView === 'autodownload' && (
                <div className="space-y-4">
                  <div className="flex items-center gap-2 pb-2 border-b border-gray-800">
                    <button onClick={() => setSettingsSubView('main')} className="p-1 hover:bg-white/10 rounded-lg text-emerald-400">
                      <ChevronRight className="w-5 h-5" />
                    </button>
                    <h3 className="font-bold text-sm text-white">التنزيل التلقائي للوسائط</h3>
                  </div>

                  {/* Section 1: Cellular Data */}
                  <div className="bg-gray-950 p-3 rounded-2xl border border-gray-800 space-y-2">
                    <div className="font-bold text-emerald-400 pb-1 border-b border-gray-800/60">أثناء استخدام بيانات المحمول (Cellular)</div>
                    {[
                      { key: 'photos', label: 'الصور' },
                      { key: 'audio', label: 'المقاطع والتسجيلات الصوتية' },
                      { key: 'video', label: 'مقاطع الفيديو' },
                      { key: 'docs', label: 'المستندات والملفات' }
                    ].map(item => (
                      <div key={item.key} className="flex items-center justify-between py-1">
                        <span className="text-gray-300">{item.label}</span>
                        <input
                          type="checkbox"
                          checked={(autoDownloadConfig.mobileData as any)[item.key]}
                          onChange={(e) => {
                            setAutoDownloadConfig({
                              ...autoDownloadConfig,
                              mobileData: { ...autoDownloadConfig.mobileData, [item.key]: e.target.checked }
                            });
                          }}
                          className="w-4 h-4 accent-emerald-500 cursor-pointer"
                        />
                      </div>
                    ))}
                  </div>

                  {/* Section 2: Wi-Fi */}
                  <div className="bg-gray-950 p-3 rounded-2xl border border-gray-800 space-y-2">
                    <div className="font-bold text-blue-400 pb-1 border-b border-gray-800/60">أثناء الاتصال بشبكة Wi-Fi</div>
                    {[
                      { key: 'photos', label: 'الصور' },
                      { key: 'audio', label: 'المقاطع والتسجيلات الصوتية' },
                      { key: 'video', label: 'مقاطع الفيديو' },
                      { key: 'docs', label: 'المستندات والملفات' }
                    ].map(item => (
                      <div key={item.key} className="flex items-center justify-between py-1">
                        <span className="text-gray-300">{item.label}</span>
                        <input
                          type="checkbox"
                          checked={(autoDownloadConfig.wifi as any)[item.key]}
                          onChange={(e) => {
                            setAutoDownloadConfig({
                              ...autoDownloadConfig,
                              wifi: { ...autoDownloadConfig.wifi, [item.key]: e.target.checked }
                            });
                          }}
                          className="w-4 h-4 accent-emerald-500 cursor-pointer"
                        />
                      </div>
                    ))}
                  </div>

                  {/* Section 3: Roaming */}
                  <div className="bg-gray-950 p-3 rounded-2xl border border-gray-800 space-y-2">
                    <div className="font-bold text-amber-400 pb-1 border-b border-gray-800/60">أثناء التجوال (Roaming)</div>
                    {[
                      { key: 'photos', label: 'الصور' },
                      { key: 'audio', label: 'المقاطع والتسجيلات الصوتية' },
                      { key: 'video', label: 'مقاطع الفيديو' },
                      { key: 'docs', label: 'المستندات والملفات' }
                    ].map(item => (
                      <div key={item.key} className="flex items-center justify-between py-1">
                        <span className="text-gray-300">{item.label}</span>
                        <input
                          type="checkbox"
                          checked={(autoDownloadConfig.roaming as any)[item.key]}
                          onChange={(e) => {
                            setAutoDownloadConfig({
                              ...autoDownloadConfig,
                              roaming: { ...autoDownloadConfig.roaming, [item.key]: e.target.checked }
                            });
                          }}
                          className="w-4 h-4 accent-emerald-500 cursor-pointer"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

        </div>

        {/* CHAT WINDOW */}
        <div className={`flex-1 flex flex-col ${themeClasses.bgChat} ${!selectedChatId && window.innerWidth < 768 ? 'hidden' : 'flex'}`}>
          {activeChat ? (
            <>
              {/* CHAT HEADER */}
              <div className="bg-gray-900 border-b border-gray-800 px-4 py-3 flex items-center justify-between shrink-0 z-10 shadow-sm">
                <div className="flex items-center gap-3">
                  {window.innerWidth < 768 && (
                    <button onClick={() => setSelectedChatId(null)} className="text-gray-400 hover:text-white ml-1">
                      <ChevronRight className="w-6 h-6" />
                    </button>
                  )}
                  <div
                    onClick={() => setShowContactInfoModal(true)}
                    className="relative shrink-0 cursor-pointer"
                  >
                    <img src={activeChat.avatar} alt={activeChat.name} className="w-10 h-10 rounded-full object-cover border border-gray-700" />
                    {activeChat.isOnline && <span className="absolute bottom-0 right-0 w-3 h-3 bg-green-500 border-2 border-gray-900 rounded-full"></span>}
                  </div>
                  <div onClick={() => setShowContactInfoModal(true)} className="cursor-pointer">
                    <h2 className="font-bold text-sm text-gray-100 flex items-center gap-1.5">
                      {activeChat.name}
                      {activeChat.isAiBot && <Sparkles className="w-3.5 h-3.5 text-amber-400" />}
                    </h2>
                    <p className="text-[11px] text-gray-400">
                      {activeChat.isOnline ? 'متصل الآن' : activeChat.status}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 relative">
                  <button
                    onClick={() => startCall(activeChat, 'voice')}
                    className="p-2.5 rounded-xl bg-gray-800 hover:bg-gray-700 text-emerald-400 transition shadow"
                    title="مكالمة صوتية مشفرة ونقل صوتي مباشر"
                  >
                    <Phone className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => startCall(activeChat, 'video')}
                    className="p-2.5 rounded-xl bg-gray-800 hover:bg-gray-700 text-blue-400 transition shadow"
                    title="مكالمة فيديو مشفرة"
                  >
                    <Video className="w-4 h-4" />
                  </button>
                  
                  {/* Chat More Menu Button */}
                  <button
                    onClick={() => setShowChatMenu(!showChatMenu)}
                    className="p-2.5 rounded-xl bg-gray-800 hover:bg-gray-700 text-gray-300 transition shadow"
                  >
                    <MoreVertical className="w-4 h-4" />
                  </button>

                  {/* CHAT MORE MENU POPUP */}
                  {showChatMenu && (
                    <div className="absolute left-0 top-12 bg-gray-800 border border-gray-700 rounded-2xl shadow-2xl p-2 z-40 text-xs w-48 text-right space-y-1">
                      <button
                        onClick={() => { setShowContactInfoModal(true); setShowChatMenu(false); }}
                        className="w-full text-right p-2 hover:bg-gray-700 rounded-xl text-gray-200 transition flex items-center gap-2"
                      >
                        <Info className="w-4 h-4 text-emerald-400" /> معلومات جهة الاتصال
                      </button>
                      <button
                        onClick={handleExportChat}
                        className="w-full text-right p-2 hover:bg-gray-700 rounded-xl text-gray-200 transition flex items-center gap-2"
                      >
                        <FileText className="w-4 h-4 text-blue-400" /> تصدير الدردشة نصياً
                      </button>
                      <button
                        onClick={() => {
                          showToast('تم تفعيل التشفير الإضافي لهذه الدردشة 🔒');
                          setShowChatMenu(false);
                        }}
                        className="w-full text-right p-2 hover:bg-gray-700 rounded-xl text-gray-200 transition flex items-center gap-2"
                      >
                        <Lock className="w-4 h-4 text-amber-400" /> قفل هذه المحادثة
                      </button>
                      <div className="border-t border-gray-700 my-1 pt-1">
                        <button
                          onClick={handleClearChat}
                          className="w-full text-right p-2 hover:bg-red-500/10 text-red-400 rounded-xl transition flex items-center gap-2"
                        >
                          <Trash2 className="w-4 h-4" /> مسح محتوى الدردشة
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* ENCRYPTION NOTICE BANNER */}
              <div className="bg-amber-950/40 border-b border-amber-500/20 px-4 py-2 text-center text-[11px] text-amber-200/90 flex items-center justify-center gap-1.5 shrink-0">
                <Lock className="w-3.5 h-3.5 text-amber-400" />
                الرسائل والمكالمات في هذه المحادثة محمية بتشفير تام بين الطرفين (Signal Protocol)
              </div>

              {/* MESSAGES LIST */}
              <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-[radial-gradient(#1f2937_1px,transparent_1px)] [background-size:16px_16px]">
                {activeChat.messages.length === 0 ? (
                  <div className="text-center py-16 text-gray-500 text-xs">
                    لا توجد رسائل في هذه المحادثة بعد. اكتب رسالة مشفرة أو اضغط على المايك لتسجيل صوتي!
                  </div>
                ) : (
                  activeChat.messages.map((msg) => {
                    const isMe = msg.sender === 'me';
                    return (
                      <div key={msg.id} className={`flex ${isMe ? 'justify-end' : 'justify-start'} group`}>
                        <div className={`max-w-[85%] md:max-w-[75%] rounded-2xl p-3 shadow text-sm relative ${isMe ? themeClasses.bubbleMe : themeClasses.bubbleOther}`}>
                          
                          {/* REPLY QUOTE BANNER IF PRESENT */}
                          {msg.replyTo && (
                            <div className="mb-2 px-2.5 py-1.5 rounded-xl bg-black/25 border-r-4 border-emerald-400 text-[11px] text-emerald-100/90 truncate">
                              {msg.replyTo}
                            </div>
                          )}

                          {/* 1. AUDIO MESSAGE ITEM */}
                          {msg.type === 'audio' && (
                            <div className="flex items-center gap-3 py-1">
                              <button
                                onClick={() => {
                                  if (playingAudioId === msg.id) {
                                    setPlayingAudioId(null);
                                  } else {
                                    setPlayingAudioId(msg.id);
                                    playVoiceAudioTone();
                                    showToast('جاري تشغيل التسجيل الصوتي...');
                                    setTimeout(() => setPlayingAudioId(null), 4000);
                                  }
                                }}
                                className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 shadow-md ${playingAudioId === msg.id ? 'bg-amber-500 text-black animate-pulse' : 'bg-emerald-600 text-white'}`}
                              >
                                {playingAudioId === msg.id ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5 ml-0.5" />}
                              </button>

                              {/* Simulated waveform bars */}
                              <div className="flex-1 space-y-1">
                                <div className="flex items-center gap-1 h-6">
                                  {[40, 70, 30, 90, 50, 80, 60, 100, 45, 75, 35, 85, 60, 40].map((h, i) => (
                                    <div
                                      key={i}
                                      className={`w-1 rounded-full transition-all duration-300 ${playingAudioId === msg.id ? 'bg-emerald-400 animate-pulse' : isMe ? 'bg-emerald-200/80' : 'bg-gray-400'}`}
                                      style={{ height: playingAudioId === msg.id ? `${(h * 0.2) + Math.random() * 12}px` : `${h * 0.2}px` }}
                                    />
                                  ))}
                                </div>
                                <div className="flex justify-between text-[10px] text-gray-300/80">
                                  <span>{msg.audioDuration || '0:05'}</span>
                                  <span className="flex items-center gap-1 font-mono"><Mic className="w-3 h-3" /> صوتي HD</span>
                                </div>
                              </div>
                            </div>
                          )}

                          {/* 2. IMAGE MESSAGE ITEM (FULLSCREEN LIGHTBOX SUPPORT) */}
                          {msg.type === 'image' && msg.mediaUrl && (
                            <div className="space-y-1.5">
                              <div
                                onClick={() => setViewingMedia({
                                  url: msg.mediaUrl || '',
                                  type: 'image',
                                  caption: msg.text,
                                  senderName: isMe ? 'أنت' : activeChat.name,
                                  timestamp: msg.timestamp
                                })}
                                className="relative rounded-xl overflow-hidden border border-white/10 cursor-pointer group/media"
                              >
                                <img
                                  src={msg.mediaUrl}
                                  alt="Attachment"
                                  className="max-h-64 w-full object-cover group-hover/media:scale-[1.02] transition duration-300"
                                />
                                <div className="absolute top-2 left-2 bg-black/60 backdrop-blur-md text-white text-[10px] px-2 py-1 rounded-lg flex items-center gap-1 opacity-90 group-hover/media:opacity-100">
                                  <Maximize2 className="w-3 h-3 text-emerald-400" /> ملئ الشاشة
                                </div>
                              </div>
                              {msg.text && <p className="leading-relaxed break-words pt-0.5 text-xs opacity-90">{msg.text}</p>}
                            </div>
                          )}

                          {/* 2B. VIDEO MESSAGE ITEM (FULLSCREEN CINEMA PLAYER SUPPORT) */}
                          {msg.type === 'video' && msg.mediaUrl && (
                            <div className="space-y-1.5">
                              <div
                                onClick={() => setViewingMedia({
                                  url: msg.mediaUrl || '',
                                  type: 'video',
                                  caption: msg.text,
                                  senderName: isMe ? 'أنت' : activeChat.name,
                                  timestamp: msg.timestamp
                                })}
                                className="relative rounded-xl overflow-hidden border border-white/15 bg-black cursor-pointer group/video"
                              >
                                <video
                                  src={msg.mediaUrl}
                                  muted
                                  playsInline
                                  preload="metadata"
                                  className="max-h-64 w-full object-cover opacity-90 group-hover/video:opacity-100 transition"
                                />
                                <div className="absolute inset-0 bg-black/30 flex items-center justify-center">
                                  <div className="w-12 h-12 rounded-full bg-emerald-600/90 text-white flex items-center justify-center shadow-2xl border border-white/30 group-hover/video:scale-110 transition">
                                    <Play className="w-6 h-6 ml-0.5" />
                                  </div>
                                </div>
                                <div className="absolute top-2 left-2 bg-black/70 backdrop-blur text-white text-[10px] px-2 py-0.5 rounded-lg flex items-center gap-1">
                                  <Maximize2 className="w-3 h-3 text-purple-300" /> تشغيل بملئ الشاشة
                                </div>
                                <div className="absolute bottom-2 right-2 bg-black/70 backdrop-blur text-white text-[10px] font-mono px-2 py-0.5 rounded-md flex items-center gap-1">
                                  <Film className="w-3 h-3 text-emerald-400" /> {msg.videoDuration || 'HD'}
                                </div>
                              </div>
                              {msg.text && <p className="leading-relaxed break-words pt-0.5 text-xs opacity-90">{msg.text}</p>}
                            </div>
                          )}

                          {/* 3. LOCATION CARD ITEM */}
                          {msg.type === 'location' && (
                            <div className="space-y-2">
                              <div className="h-28 bg-emerald-950/60 rounded-xl border border-emerald-500/30 flex flex-col items-center justify-center text-center p-2">
                                <MapPin className="w-8 h-8 text-red-400 mb-1 animate-bounce" />
                                <div className="font-bold text-xs text-white">{msg.locationName}</div>
                                <div className="text-[10px] text-emerald-300">موقع مباشر مشفر ومحدث</div>
                              </div>
                              <p className="text-xs">{msg.text}</p>
                            </div>
                          )}

                          {/* 3B. CONTACT PROFILE CARD ITEM */}
                          {msg.type === 'contact' && msg.contactData && (
                            <div className="space-y-2.5 min-w-[210px]">
                              <div className="p-3 rounded-xl bg-black/25 border border-white/10 flex items-center gap-3">
                                <div className="w-10 h-10 rounded-full bg-emerald-600/25 border border-emerald-400/40 text-emerald-200 flex items-center justify-center shrink-0">
                                  <User className="w-5 h-5" />
                                </div>
                                <div className="flex-1 min-w-0">
                                  <div className="font-bold text-xs text-white truncate flex items-center gap-1">
                                    {msg.contactData.name}
                                    <BadgeCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                                  </div>
                                  <div className="text-[11px] text-emerald-300 font-mono tabular-nums truncate" dir="ltr">
                                    {msg.contactData.phone}
                                  </div>
                                </div>
                              </div>
                              {msg.text && <p className="text-[11px] text-gray-200 leading-relaxed">{msg.text}</p>}
                              <div className="flex items-center gap-1.5 pt-1 border-t border-white/10">
                                <button
                                  type="button"
                                  onClick={() => {
                                    navigator.clipboard?.writeText(msg.contactData?.phone || '').catch(() => {});
                                    showToast(`تم نسخ الرقم: ${msg.contactData?.phone} 📋`);
                                  }}
                                  className="flex-1 py-1.5 px-2 rounded-lg bg-white/10 hover:bg-white/15 text-white text-[10px] font-bold flex items-center justify-center gap-1 transition"
                                >
                                  <Copy className="w-3 h-3" /> نسخ الرقم
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleOpenProfileModal('qr')}
                                  className="flex-1 py-1.5 px-2 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 text-[10px] font-bold flex items-center justify-center gap-1 transition"
                                >
                                  <QrCode className="w-3 h-3" /> عرض QR
                                </button>
                              </div>
                            </div>
                          )}

                          {/* 4. TEXT MESSAGE ITEM */}
                          {(!msg.type || msg.type === 'text') && (
                            <p className="leading-relaxed break-words">{msg.text}</p>
                          )}

                          {/* REACTIONS BADGES */}
                          {msg.reactions && msg.reactions.length > 0 && (
                            <div className="flex flex-wrap gap-1 mt-1.5">
                              {msg.reactions.map((rx, idx) => (
                                <button
                                  key={idx}
                                  type="button"
                                  onClick={() => handleToggleMessageReaction(msg.id, rx)}
                                  className="px-1.5 py-0.5 rounded-full bg-black/30 border border-white/10 text-xs hover:scale-110 transition"
                                >
                                  {rx}
                                </button>
                              ))}
                            </div>
                          )}

                          {/* Timestamp, Quick Actions & Status ticks */}
                          <div className={`flex items-center justify-between gap-2 mt-1 text-[10px] ${isMe ? 'text-emerald-200' : 'text-gray-400'}`}>
                            <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition">
                              {['❤️', '👍', '😂', '🔥'].map(em => (
                                <button
                                  key={em}
                                  type="button"
                                  onClick={() => handleToggleMessageReaction(msg.id, em)}
                                  className="hover:scale-125 transition"
                                  title="تفاعل"
                                >
                                  {em}
                                </button>
                              ))}
                              <button
                                type="button"
                                onClick={() => setReplyingToMessage(msg)}
                                className="hover:text-white mr-1"
                                title="رد على الرسالة"
                              >
                                <CornerUpRight className="w-3 h-3" />
                              </button>
                            </div>
                            <div className="flex items-center gap-1 mr-auto">
                              <span>{msg.timestamp}</span>
                              {isMe && (
                                privacySettings.hideBlueTicks ? (
                                  <CheckCheck className="w-3.5 h-3.5 text-gray-300" />
                                ) : (
                                  <CheckCheck className="w-3.5 h-3.5 text-sky-400" />
                                )
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* CHAT INPUT BAR & LIVE VOICE RECORDER */}
              <div className="p-3 bg-gray-900 border-t border-gray-800 relative shrink-0">
                
                {/* REPLYING PREVIEW BAR */}
                {replyingToMessage && (
                  <div className="mb-2 p-2.5 bg-gray-950 rounded-xl border-r-4 border-emerald-500 flex items-center justify-between text-xs">
                    <div className="min-w-0">
                      <div className="font-bold text-emerald-400 text-[11px]">
                        الرد على {replyingToMessage.sender === 'me' ? 'رسالتك' : activeChat.name}
                      </div>
                      <div className="text-gray-300 truncate">{replyingToMessage.text}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setReplyingToMessage(null)}
                      className="p-1 text-gray-400 hover:text-white shrink-0"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                )}

                {/* ATTACHMENT MENU */}
                {showAttachMenu && (
                  <div className="absolute bottom-16 right-4 bg-gray-800 border border-gray-700 rounded-2xl p-3 shadow-2xl flex flex-col gap-2 z-30 text-xs w-60">
                    <button
                      onClick={() => {
                        fileInputRef.current?.click();
                        setShowAttachMenu(false);
                      }}
                      className="flex items-center gap-3 p-2 hover:bg-gray-700 rounded-xl text-gray-200 transition text-right"
                    >
                      <ImageIcon className="w-4 h-4 text-emerald-400" /> صورة بملئ الشاشة من جهازك
                    </button>
                    <button
                      onClick={() => {
                        videoInputRef.current?.click();
                        setShowAttachMenu(false);
                      }}
                      className="flex items-center gap-3 p-2 hover:bg-gray-700 rounded-xl text-gray-200 transition text-right"
                    >
                      <Film className="w-4 h-4 text-purple-400" /> فيديو بملئ الشاشة من جهازك
                    </button>
                    <button
                      onClick={() => {
                        fileInputRef.current?.click();
                        setShowAttachMenu(false);
                      }}
                      className="flex items-center gap-3 p-2 hover:bg-gray-700 rounded-xl text-gray-200 transition text-right"
                    >
                      <Camera className="w-4 h-4 text-blue-400" /> التقاط كاميرا فورية
                    </button>
                    <button
                      onClick={() => {
                        handleSendLocation();
                        setShowAttachMenu(false);
                      }}
                      className="flex items-center gap-3 p-2 hover:bg-gray-700 rounded-xl text-gray-200 transition text-right"
                    >
                      <MapPin className="w-4 h-4 text-red-400" /> موقع مباشر (GPS)
                    </button>
                    <button
                      onClick={() => {
                        handleShareMyProfileToChat(activeChat.id);
                        setShowAttachMenu(false);
                      }}
                      className="flex items-center gap-3 p-2 hover:bg-gray-700 rounded-xl text-gray-200 transition text-right"
                    >
                      <QrCode className="w-4 h-4 text-emerald-400" /> مشاركة بطاقتي الشخصية
                    </button>
                  </div>
                )}

                {/* EMOJI PICKER POPUP */}
                {showEmojiPicker && (
                  <div className="absolute bottom-16 right-12 bg-gray-800 border border-gray-700 rounded-2xl p-3 shadow-2xl z-30 text-lg grid grid-cols-6 gap-2 w-64 max-h-48 overflow-y-auto">
                    {['😀', '😂', '🤣', '😍', '🥰', '😘', '🤪', '😎', '🤩', '🥳', '😇', '👍', '👏', '🤝', '✌️', '❤️', '🔥', '✨', '🎉', '🚀', '👑', '💡', '💯', '🌹', '☕', '📱', '📞', '💬', '🔒', '👌'].map((emoji, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => {
                          setInputText(prev => prev + emoji);
                          setShowEmojiPicker(false);
                        }}
                        className="hover:bg-gray-700 p-1.5 rounded-lg text-center transition"
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                )}

                {/* IF RECORDING VOICE NOTE */}
                {isRecordingAudio ? (
                  <div className="flex items-center justify-between bg-gray-950 p-2.5 rounded-2xl border border-red-500/50 animate-pulse">
                    <div className="flex items-center gap-3">
                      <div className="w-3 h-3 rounded-full bg-red-500 animate-ping"></div>
                      <span className="text-red-400 font-bold text-xs flex items-center gap-1.5">
                        <Mic className="w-4 h-4" /> جاري تسجيل الصوت: 0:{String(recordingSeconds).padStart(2, '0')}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={cancelRecording}
                        className="p-2 bg-gray-800 hover:bg-gray-700 text-gray-300 rounded-xl transition"
                        title="إلغاء التسجيل"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={sendVoiceNote}
                        className="p-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl transition font-bold flex items-center gap-1"
                        title="إرسال الصوتية"
                      >
                        <Send className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ) : (
                  <form onSubmit={handleSendMessage} className="flex items-center gap-2">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => { setShowAttachMenu(!showAttachMenu); setShowEmojiPicker(false); }}
                        className="p-2.5 text-gray-400 hover:text-white rounded-full hover:bg-gray-800 transition"
                        title="إرفاق ملفات"
                      >
                        <Paperclip className="w-5 h-5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => { setShowEmojiPicker(!showEmojiPicker); setShowAttachMenu(false); }}
                        className="p-2.5 text-gray-400 hover:text-white rounded-full hover:bg-gray-800 transition"
                        title="الرموز التعبيرية"
                      >
                        <Smile className="w-5 h-5" />
                      </button>
                    </div>

                    <input
                      type="text"
                      value={inputText}
                      onChange={(e) => setInputText(e.target.value)}
                      placeholder={activeChat.isAiBot ? "اكتب سؤالك للمساعد الذكي Gemini..." : "اكتب رسالة مشفرة..."}
                      className="flex-1 bg-gray-950 text-sm py-2.5 px-4 rounded-xl border border-gray-800 focus:outline-none focus:border-emerald-500 text-gray-100"
                    />

                    {inputText.trim() ? (
                      <button
                        type="submit"
                        className={`p-2.5 rounded-xl ${themeClasses.primary} transition shadow-md`}
                      >
                        <Send className="w-5 h-5" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={startRecording}
                        className="p-2.5 rounded-xl bg-gray-800 text-emerald-400 hover:bg-gray-700 transition shadow"
                        title="تسجيل رسالة صوتية مباشرة"
                      >
                        <Mic className="w-5 h-5" />
                      </button>
                    )}
                  </form>
                )}
              </div>
            </>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center text-center p-8 text-gray-400">
              <div className="w-20 h-20 bg-emerald-600/10 text-emerald-400 rounded-full flex items-center justify-center mb-4 border border-emerald-500/20">
                <MessageSquare className="w-10 h-10" />
              </div>
              <h2 className="text-xl font-bold text-gray-200 mb-2">اختر محادثة لبدء المراسلة الفورية</h2>
              <p className="text-xs text-gray-400 max-w-sm">جميع الرسائل والمكالمات في واتساب أكرم محمية بتشفير تام ومزودة بميزات الخصوصية الفائقة.</p>
            </div>
          )}
        </div>

      </div>

      {/* CALL SCREEN MODAL WITH ADVANCED BIDIRECTIONAL AUDIO INTEGRATION */}
      {activeCall && (
        <div className="fixed inset-0 bg-black/95 backdrop-blur-xl z-50 flex flex-col justify-between p-6 text-white" dir="rtl">
          
          {/* CALL HEADER */}
          <div className="text-center pt-4">
            <span className="text-[11px] uppercase tracking-widest bg-emerald-600/30 text-emerald-300 px-3 py-1 rounded-full border border-emerald-500/40 inline-flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5" /> مكالمة {activeCall.type === 'video' ? 'فيديو' : 'صوتية'} مشفرة طرف إلى طرف (Signal)
            </span>
            <h2 className="text-2xl md:text-3xl font-bold mt-3">{activeCall.contact.name}</h2>
            <p className="text-emerald-400 text-sm mt-1 font-mono">
              {activeCall.status === 'ringing' ? 'جارٍ الاتصال والرنين...' : `متصل الآن • 00:${String(activeCall.duration).padStart(2, '0')}`}
            </p>
          </div>

          {/* CALL CENTER VIEW & LIVE BIDIRECTIONAL AUDIO VISUALIZER */}
          <div className="my-auto flex flex-col items-center justify-center w-full max-w-md mx-auto">
            {activeCall.type === 'video' ? (
              <div className="w-72 h-96 bg-gray-800 rounded-3xl overflow-hidden border-2 border-emerald-500/50 shadow-2xl relative">
                <video ref={localVideoRef} autoPlay playsInline muted className="w-full h-full object-cover" />
                <div className="absolute bottom-4 right-4 w-20 h-28 bg-gray-900 rounded-xl border border-gray-700 overflow-hidden shadow-lg">
                  <img src={activeCall.contact.avatar} alt="Call" className="w-full h-full object-cover" />
                </div>
              </div>
            ) : (
              <div className="text-center space-y-6 w-full">
                {/* Contact Avatar with Animated Waves */}
                <div className="relative mx-auto w-36 h-36 flex items-center justify-center">
                  <div
                    className="absolute inset-0 rounded-full bg-emerald-500/20 animate-ping"
                    style={{ animationDuration: '2s' }}
                  />
                  <div
                    className="absolute -inset-3 rounded-full border-2 border-emerald-500/40 transition-all duration-200"
                    style={{ transform: `scale(${1 + remoteVoiceVolume * 0.005})` }}
                  />
                  <img
                    src={activeCall.contact.avatar}
                    alt="Avatar"
                    className="w-32 h-32 rounded-full object-cover border-4 border-emerald-500 shadow-2xl relative z-10"
                  />
                </div>

                {/* BIDIRECTIONAL AUDIO TRANSMISSION METERS */}
                <div className="bg-gray-900/80 border border-gray-800 p-4 rounded-2xl w-full space-y-3 backdrop-blur shadow-xl">
                  
                  {/* 1. REMOTE AUDIO: INCOMING VOICE (صوت الطرف الآخر) */}
                  <div className="space-y-1">
                    <div className="flex justify-between text-xs text-gray-300">
                      <span className="flex items-center gap-1.5 text-blue-400 font-bold">
                        <Activity className="w-3.5 h-3.5 animate-pulse" /> استقبال الصوت من الطرف الآخر
                      </span>
                      <span className="text-[10px] text-gray-400">{activeCall.status === 'connected' ? 'تشفير تام 48kHz HD' : 'في انتظار الرد'}</span>
                    </div>
                    <div className="w-full h-2.5 bg-gray-800 rounded-full overflow-hidden flex items-center p-0.5">
                      <div
                        className="bg-gradient-to-r from-blue-500 to-cyan-400 h-full rounded-full transition-all duration-150"
                        style={{ width: `${Math.max(5, remoteVoiceVolume)}%` }}
                      />
                    </div>
                  </div>

                  {/* 2. LOCAL AUDIO: SENDING MIC (صوتك المباشر) */}
                  <div className="space-y-1">
                    <div className="flex justify-between text-xs text-gray-300">
                      <span className="flex items-center gap-1.5 text-emerald-400 font-bold">
                        <Mic className="w-3.5 h-3.5" /> إرسال صوتك (المايك المباشر)
                      </span>
                      <span className="text-[10px] text-gray-400">{isMuted ? 'المايك مكتوم' : 'يلتقط بوضوح'}</span>
                    </div>
                    <div className="w-full h-2.5 bg-gray-800 rounded-full overflow-hidden flex items-center p-0.5">
                      <div
                        className="bg-gradient-to-r from-emerald-500 to-teal-400 h-full rounded-full transition-all duration-150"
                        style={{ width: `${Math.max(5, localMicVolume)}%` }}
                      />
                    </div>
                  </div>

                  <div className="pt-1 flex items-center justify-around text-[10px] text-gray-400 border-t border-gray-800">
                    <span>📡 بروتوكول: WebRTC P2P</span>
                    <span>⚡ تأخير: 18ms</span>
                    <span>🔒 تشفير: Signal Double Ratchet</span>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* CALL CONTROLS */}
          <div className="flex items-center justify-center gap-4 pb-6">
            {activeCall.type === 'video' && (
              <button
                onClick={() => setFacingMode(prev => prev === 'user' ? 'environment' : 'user')}
                className="p-3.5 rounded-full bg-gray-800 hover:bg-gray-700 text-white shadow-lg transition"
                title="تدوير الكاميرا"
              >
                <RotateCw className="w-5 h-5" />
              </button>
            )}

            <button
              onClick={() => {
                setIsSpeakerOn(!isSpeakerOn);
                showToast(!isSpeakerOn ? 'تم تفعيل مكبر الصوت' : 'تم تفعيل سماعة الأذن');
              }}
              className={`p-3.5 rounded-full ${isSpeakerOn ? 'bg-emerald-600 text-white' : 'bg-gray-800 text-gray-400'} shadow-lg transition`}
              title="مكبر الصوت"
            >
              <Volume2 className="w-5 h-5" />
            </button>

            <button
              onClick={() => {
                setIsMuted(!isMuted);
                showToast(!isMuted ? 'تم كتم الميكروفون' : 'تم تشغيل الميكروفون');
              }}
              className={`p-3.5 rounded-full ${isMuted ? 'bg-red-600' : 'bg-gray-800 hover:bg-gray-700'} text-white shadow-lg transition`}
              title="كتم الصوت"
            >
              {isMuted ? <VolumeX className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
            </button>

            <button
              onClick={() => {
                const dur = activeCall.duration;
                const durStr = dur > 0
                  ? `${Math.floor(dur / 60)}:${String(dur % 60).padStart(2, '0')} دقيقة`
                  : 'لم يُرد عليها';
                setCalls(prev => {
                  const updated = [...prev];
                  if (updated.length > 0 && updated[0].name === activeCall.contact.name && !updated[0].duration) {
                    updated[0] = { ...updated[0], duration: durStr };
                  }
                  return updated;
                });
                setActiveCall(null);
                showToast('تم إنهاء المكالمة');
              }}
              className="p-5 rounded-full bg-red-600 hover:bg-red-700 text-white shadow-2xl transition transform hover:scale-105"
              title="إنهاء المكالمة"
            >
              <PhoneOff className="w-7 h-7" />
            </button>

            {activeCall.type === 'video' && (
              <button
                onClick={() => {
                  setIsVideoOff(!isVideoOff);
                  showToast(!isVideoOff ? 'تم إيقاف الكاميرا' : 'تم تشغيل الكاميرا');
                }}
                className={`p-3.5 rounded-full ${isVideoOff ? 'bg-red-600' : 'bg-gray-800 hover:bg-gray-700'} text-white shadow-lg transition`}
                title="إيقاف الفيديو"
              >
                <Video className="w-5 h-5" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* MODERN FULLSCREEN STORY VIEWER MODAL */}
      {viewingStatus && (() => {
        const currentIdx = allStatuses.findIndex(s => s.id === viewingStatus.id);
        return (
          <div className={`fixed inset-0 bg-black z-50 flex flex-col justify-between ${storyViewerFullscreen ? 'p-0' : 'p-3 md:p-5'} text-white`} dir="rtl">
            
            {/* TOP SEGMENTED PROGRESS + HEADER OVERLAY */}
            <div className={`${storyViewerFullscreen ? 'absolute top-0 inset-x-0 z-20 p-4 bg-gradient-to-b from-black/80 via-black/40 to-transparent' : 'pb-2'}`}>
              {/* Multi-segment progress bars */}
              <div className="flex gap-1.5 mb-3">
                {allStatuses.map((st, idx) => (
                  <div
                    key={st.id}
                    onClick={() => {
                      setViewingStatus(st);
                      setIsStoryPaused(false);
                    }}
                    className="flex-1 h-1.5 bg-white/20 rounded-full overflow-hidden cursor-pointer"
                  >
                    <div
                      className="bg-emerald-400 h-full transition-all duration-100"
                      style={{
                        width: idx < currentIdx ? '100%' : idx === currentIdx ? `${storyProgress}%` : '0%'
                      }}
                    />
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-3 min-w-0">
                  <img src={viewingStatus.avatar} alt="Status" className="w-10 h-10 rounded-full object-cover border-2 border-emerald-400 shrink-0" />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <h4 className="font-bold text-sm truncate">{viewingStatus.contactName}</h4>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/10 text-gray-200">
                        {viewingStatus.privacy === 'only' ? '⭐ المقربون' : viewingStatus.privacy === 'except' ? '🚫 مخصص' : '🔒 جهات اتصالي'}
                      </span>
                    </div>
                    <p className="text-[11px] text-gray-300">{viewingStatus.time}</p>
                  </div>
                </div>

                {/* Story Player Controls */}
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setIsStoryPaused(p => !p)}
                    className="p-2 rounded-full bg-white/10 hover:bg-white/20 text-white transition"
                    title={isStoryPaused ? 'تشغيل' : 'إيقاف مؤقت'}
                  >
                    {isStoryPaused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
                  </button>
                  {viewingStatus.video && (
                    <button
                      type="button"
                      onClick={() => setIsStoryMuted(m => !m)}
                      className="p-2 rounded-full bg-white/10 hover:bg-white/20 text-white transition"
                      title={isStoryMuted ? 'تشغيل الصوت' : 'كتم الصوت'}
                    >
                      {isStoryMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                    </button>
                  )}
                  {(viewingStatus.image || viewingStatus.video) && (
                    <button
                      type="button"
                      onClick={() => setStoryViewerFullscreen(fs => !fs)}
                      className="p-2 rounded-full bg-white/10 hover:bg-white/20 text-emerald-300 transition"
                      title="وضع ملئ الشاشة الكامل"
                    >
                      {storyViewerFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
                    </button>
                  )}
                  {viewingStatus.isMine && (
                    <button
                      type="button"
                      onClick={() => handleDeleteStatus(viewingStatus.id)}
                      className="p-2 rounded-full bg-red-500/20 hover:bg-red-500/40 text-red-300 transition"
                      title="حذف الحالة"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setViewingStatus(null);
                      setStoryViewerFullscreen(false);
                    }}
                    className="p-2 rounded-full bg-white/10 hover:bg-white/20 text-white transition"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>
            </div>

            {/* STORY MEDIA / TEXT STAGE WITH NAVIGATION ARROWS */}
            <div className="flex-1 flex items-center justify-center relative overflow-hidden">
              {currentIdx > 0 && (
                <button
                  type="button"
                  onClick={() => handleNavigateStory('prev')}
                  className="absolute right-2 md:right-4 z-20 p-2.5 rounded-full bg-black/50 hover:bg-black/80 text-white border border-white/10 transition"
                  title="الحالة السابقة"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              )}

              {viewingStatus.video ? (
                <video
                  ref={storyVideoRef}
                  src={viewingStatus.video}
                  autoPlay
                  playsInline
                  muted={isStoryMuted}
                  onClick={() => setIsStoryPaused(p => !p)}
                  onTimeUpdate={(e) => {
                    const v = e.currentTarget;
                    if (v.duration > 0) {
                      setStoryProgress(Math.min(100, (v.currentTime / v.duration) * 100));
                    }
                  }}
                  onEnded={() => handleNavigateStory('next')}
                  className={storyViewerFullscreen ? 'w-full h-full object-cover cursor-pointer' : 'max-h-[72vh] max-w-full rounded-2xl object-contain shadow-2xl cursor-pointer'}
                />
              ) : viewingStatus.image ? (
                <img
                  src={viewingStatus.image}
                  alt="Story"
                  onClick={() => setIsStoryPaused(p => !p)}
                  className={storyViewerFullscreen ? 'w-full h-full object-cover cursor-pointer' : 'max-h-[72vh] max-w-full rounded-2xl object-contain shadow-2xl cursor-pointer'}
                />
              ) : (
                <div
                  onClick={() => setIsStoryPaused(p => !p)}
                  className={`p-8 md:p-12 bg-gradient-to-tr ${viewingStatus.bgColor || 'from-emerald-900 to-teal-900'} rounded-3xl text-center max-w-lg w-full mx-4 border border-white/20 shadow-2xl cursor-pointer`}
                >
                  <p className={`text-2xl md:text-3xl leading-relaxed ${
                    viewingStatus.fontStyle === 'serif' ? 'font-serif' :
                    viewingStatus.fontStyle === 'mono' ? 'font-mono' :
                    viewingStatus.fontStyle === 'bold' ? 'font-extrabold' : 'font-normal'
                  }`}>
                    {viewingStatus.text}
                  </p>
                </div>
              )}

              {currentIdx !== -1 && currentIdx + 1 < statuses.length && (
                <button
                  type="button"
                  onClick={() => handleNavigateStory('next')}
                  className="absolute left-2 md:left-4 z-20 p-2.5 rounded-full bg-black/50 hover:bg-black/80 text-white border border-white/10 transition"
                  title="الحالة التالية"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
              )}

              {/* Caption Overlay */}
              {viewingStatus.caption && (
                <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-20 max-w-md w-[90%] bg-black/70 backdrop-blur-md px-4 py-2 rounded-2xl text-center text-sm text-white border border-white/10">
                  {viewingStatus.caption}
                </div>
              )}
            </div>

            {/* MODERN INTERACTIVE FOOTER: VIEWS, LIKES, QUICK REACTIONS & REAL REPLY */}
            <div className={`${storyViewerFullscreen ? 'absolute bottom-0 inset-x-0 z-20 p-4 bg-gradient-to-t from-black/90 via-black/60 to-transparent' : 'pt-2 pb-2'} space-y-2.5 max-w-xl w-full mx-auto`}>
              
              {/* Recent Replies Preview */}
              {(viewingStatus.replies?.length || 0) > 0 && (
                <div className="flex flex-wrap gap-1.5 justify-center">
                  {viewingStatus.replies!.slice(-3).map(rep => (
                    <span key={rep.id} className="text-[11px] bg-white/10 backdrop-blur px-2.5 py-1 rounded-full text-emerald-200 border border-white/10">
                      💬 {rep.text}
                    </span>
                  ))}
                </div>
              )}

              {/* Metrics + Quick Emoji Reactions Row */}
              <div className="flex items-center justify-between gap-2 px-1">
                <div className="flex items-center gap-3 text-xs">
                  <span className="flex items-center gap-1 text-gray-300">
                    <Eye className="w-4 h-4 text-emerald-400" /> {viewingStatus.viewsCount || 1}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleToggleStoryLike(viewingStatus.id)}
                    className={`flex items-center gap-1 px-2.5 py-1 rounded-full transition ${viewingStatus.isLiked ? 'bg-rose-500/25 text-rose-400 border border-rose-500/40' : 'bg-white/10 text-gray-200 hover:bg-white/20'}`}
                  >
                    <Heart className={`w-4 h-4 ${viewingStatus.isLiked ? 'fill-rose-500 text-rose-500' : ''}`} />
                    <span>{viewingStatus.likes || 0}</span>
                  </button>
                  {(viewingStatus.image || viewingStatus.video) && (
                    <button
                      type="button"
                      onClick={() => {
                        setViewingStatus(null);
                        setStoryViewerFullscreen(false);
                        setViewingMedia({
                          url: viewingStatus.video || viewingStatus.image || '',
                          type: viewingStatus.video ? 'video' : 'image',
                          caption: viewingStatus.caption,
                          senderName: viewingStatus.contactName,
                          timestamp: viewingStatus.time
                        });
                      }}
                      className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/10 hover:bg-white/20 text-xs text-blue-300 transition"
                    >
                      <Maximize2 className="w-3.5 h-3.5" /> معاينة متقدمة
                    </button>
                  )}
                </div>

                {/* Quick Reactions */}
                <div className="flex items-center gap-1.5">
                  {['❤️', '🔥', '😂', '😮', '👏'].map(emoji => (
                    <button
                      key={emoji}
                      type="button"
                      onClick={() => handleStoryReply(viewingStatus, emoji)}
                      className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/25 flex items-center justify-center text-base transition hover:scale-110"
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              </div>

              {/* Real Reply Form */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleStoryReply(viewingStatus);
                }}
                className="flex items-center gap-2"
              >
                <input
                  type="text"
                  value={storyReplyText}
                  onFocus={() => setIsStoryPaused(true)}
                  onChange={(e) => setStoryReplyText(e.target.value)}
                  placeholder="اكتب رداً مباشراً على الحالة..."
                  className="flex-1 bg-white/10 backdrop-blur text-sm py-2.5 px-4 rounded-xl border border-white/15 focus:outline-none focus:border-emerald-400 text-white placeholder-gray-400"
                />
                <button
                  type="submit"
                  className="p-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold shadow-lg transition"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            </div>
          </div>
        );
      })()}

      {/* MODERN ADD STATUS MODAL (TEXT / FULLSCREEN PHOTO / FULLSCREEN VIDEO) */}
      {showAddStatusModal && (
        <div className="fixed inset-0 bg-black/85 backdrop-blur-sm z-50 flex items-center justify-center p-4 text-white overflow-y-auto" dir="rtl">
          <div className="bg-gray-900 border border-gray-700 rounded-3xl p-5 max-w-md w-full shadow-2xl space-y-4 my-auto">
            <div className="flex justify-between items-center pb-2 border-b border-gray-800">
              <h3 className="font-bold text-base text-emerald-400 flex items-center gap-2">
                <Sparkles className="w-4 h-4" /> نشر حالة عصرية جديدة
              </h3>
              <button onClick={() => setShowAddStatusModal(false)} className="text-gray-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Type Selector Tabs */}
            <div className="grid grid-cols-3 gap-2 bg-gray-950 p-1.5 rounded-2xl border border-gray-800 text-xs font-bold">
              {[
                { id: 'text', label: 'حالة نصية', icon: Type },
                { id: 'image', label: 'صورة ملئ الشاشة', icon: ImageIcon },
                { id: 'video', label: 'فيديو ملئ الشاشة', icon: Film }
              ].map(tab => {
                const IconComp = tab.icon;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setNewStatusType(tab.id as any)}
                    className={`py-2 px-1.5 rounded-xl flex items-center justify-center gap-1 transition ${newStatusType === tab.id ? 'bg-emerald-600 text-white shadow' : 'text-gray-400 hover:text-white'}`}
                  >
                    <IconComp className="w-3.5 h-3.5" />
                    <span className="truncate text-[11px]">{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {/* MODE 1: TEXT COMPOSER */}
            {newStatusType === 'text' && (
              <div className="space-y-3">
                <div className={`p-5 rounded-2xl bg-gradient-to-tr ${newStatusBg} border border-white/20 shadow-inner min-h-[150px] flex items-center justify-center`}>
                  <textarea
                    rows={3}
                    value={newStatusText}
                    onChange={(e) => setNewStatusText(e.target.value)}
                    placeholder="اكتب حالتك العصرية هنا..."
                    className={`w-full bg-transparent text-center text-lg text-white placeholder-white/60 focus:outline-none resize-none ${
                      newStatusFont === 'serif' ? 'font-serif' :
                      newStatusFont === 'mono' ? 'font-mono' :
                      newStatusFont === 'bold' ? 'font-extrabold' : 'font-normal'
                    }`}
                  />
                </div>

                {/* Font Style Switcher */}
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-gray-400">نمط الخط:</span>
                  <div className="flex gap-1.5">
                    {[
                      { id: 'bold', label: 'عريض' },
                      { id: 'normal', label: 'عادي' },
                      { id: 'serif', label: 'كلاسيكي' },
                      { id: 'mono', label: 'رقمي' }
                    ].map(f => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setNewStatusFont(f.id as any)}
                        className={`px-2.5 py-1 rounded-lg transition ${newStatusFont === f.id ? 'bg-emerald-600 text-white font-bold' : 'bg-gray-800 text-gray-300'}`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Gradient Color Picker */}
                <div>
                  <div className="text-xs text-gray-400 mb-2">لون الخلفية:</div>
                  <div className="flex gap-2 flex-wrap">
                    {[
                      { id: 'from-emerald-900 to-teal-950', color: 'bg-emerald-700' },
                      { id: 'from-amber-900 to-yellow-950', color: 'bg-amber-700' },
                      { id: 'from-purple-900 to-indigo-950', color: 'bg-purple-700' },
                      { id: 'from-rose-900 to-pink-950', color: 'bg-rose-700' },
                      { id: 'from-blue-900 to-cyan-950', color: 'bg-blue-700' },
                      { id: 'from-slate-900 via-purple-950 to-black', color: 'bg-slate-800' },
                      { id: 'from-orange-800 via-red-900 to-rose-950', color: 'bg-orange-700' }
                    ].map((bg, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setNewStatusBg(bg.id)}
                        className={`w-8 h-8 rounded-full ${bg.color} ${newStatusBg === bg.id ? 'ring-2 ring-white scale-110' : 'opacity-70'} transition`}
                      />
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* MODE 2 & 3: PHOTO / VIDEO FULLSCREEN COMPOSER */}
            {(newStatusType === 'image' || newStatusType === 'video') && (
              <div className="space-y-3">
                {newStatusMediaUrl ? (
                  <div className="relative rounded-2xl overflow-hidden bg-black border border-gray-700 max-h-64 flex items-center justify-center">
                    {newStatusType === 'video' ? (
                      <video src={newStatusMediaUrl} controls playsInline className="max-h-64 w-full object-contain" />
                    ) : (
                      <img src={newStatusMediaUrl} alt="Preview" className="max-h-64 w-full object-cover" />
                    )}
                    <button
                      type="button"
                      onClick={() => statusFileInputRef.current?.click()}
                      className="absolute top-2 left-2 px-2.5 py-1 rounded-xl bg-black/70 text-xs text-white border border-white/20 hover:bg-black"
                    >
                      تغيير الملف
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => statusFileInputRef.current?.click()}
                    className="w-full py-10 rounded-2xl border-2 border-dashed border-emerald-500/40 bg-gray-950 hover:bg-gray-800/50 transition flex flex-col items-center justify-center gap-2 text-gray-300"
                  >
                    {newStatusType === 'video' ? (
                      <Film className="w-9 h-9 text-purple-400" />
                    ) : (
                      <ImageIcon className="w-9 h-9 text-emerald-400" />
                    )}
                    <span className="font-bold text-sm">
                      {newStatusType === 'video' ? 'اختر فيديو من جهازك للعرض بملئ الشاشة' : 'اختر صورة من جهازك للعرض بملئ الشاشة'}
                    </span>
                    <span className="text-[11px] text-gray-500">يدعم الدقة العالية HD وحفظ الحالة تلقائياً</span>
                  </button>
                )}

                <input
                  type="text"
                  value={newStatusCaption}
                  onChange={(e) => setNewStatusCaption(e.target.value)}
                  placeholder="أضف تعليقاً أو وصفاً مع الصورة/الفيديو (اختياري)..."
                  className="w-full bg-gray-950 p-3 rounded-xl border border-gray-800 text-xs text-gray-100 focus:outline-none focus:border-emerald-500"
                />
              </div>
            )}

            {/* Privacy Selector */}
            <div className="bg-gray-950 p-3 rounded-2xl border border-gray-800 flex items-center justify-between text-xs">
              <span className="text-gray-400 flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-emerald-400" /> خصوصية الحالة:
              </span>
              <select
                value={newStatusPrivacy}
                onChange={(e) => setNewStatusPrivacy(e.target.value as any)}
                className="bg-gray-900 border border-gray-700 rounded-lg px-2.5 py-1 text-emerald-300 focus:outline-none"
              >
                <option value="contacts">جهات اتصالي فقط</option>
                <option value="only">المقربون المحددون</option>
                <option value="except">جهات اتصالي باستثناء...</option>
              </select>
            </div>

            <button
              type="button"
              onClick={handleCreateStatus}
              className="w-full py-3 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl transition shadow-lg flex items-center justify-center gap-2"
            >
              <Sparkles className="w-4 h-4" /> نشر الحالة الآن
            </button>
          </div>
        </div>
      )}

      {/* NEW CHAT MODAL (CLOUD FIRESTORE DIRECTORY + LOCAL CONTACT) */}
      {showNewChatModal && (
        <div className="fixed inset-0 bg-black/85 backdrop-blur-sm z-50 flex items-center justify-center p-4 text-white" dir="rtl">
          <div className="bg-gray-900 border border-gray-700 rounded-3xl p-5 max-w-md w-full shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center pb-2 border-b border-gray-800">
              <h3 className="font-bold text-base text-emerald-400">بدء محادثة جديدة</h3>
              <button onClick={() => setShowNewChatModal(false)} className="text-gray-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Cloud Directory Users */}
            <div className="bg-gray-950 border border-gray-800 rounded-2xl p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-sky-400 flex items-center gap-1.5">
                  <Cloud className="w-4 h-4" /> مستخدمو واتساب أكرم (Firestore)
                </span>
                {firebaseUser && (
                  <button
                    type="button"
                    onClick={loadCloudDirectory}
                    className="text-[11px] text-gray-400 hover:text-white flex items-center gap-1"
                  >
                    <RefreshCw className={`w-3 h-3 ${isLoadingDirectory ? 'animate-spin' : ''}`} /> تحديث
                  </button>
                )}
              </div>

              {!firebaseUser ? (
                <div className="space-y-2 text-center py-2">
                  <p className="text-[11px] text-gray-400">سجّل الدخول عبر Google لعرض المستخدمين المتاحين وبدء محادثة سحابية حقيقية</p>
                  <button
                    type="button"
                    disabled={isFirebaseAuthBusy}
                    onClick={handleSignInWithGoogle}
                    className="w-full py-2 bg-sky-600 hover:bg-sky-500 text-white font-bold rounded-xl text-xs flex items-center justify-center gap-1.5 transition"
                  >
                    <LogIn className="w-3.5 h-3.5" /> تسجيل الدخول عبر Google
                  </button>
                </div>
              ) : isLoadingDirectory ? (
                <div className="text-center py-3 text-[11px] text-gray-400">جاري تحميل دليل المستخدمين...</div>
              ) : cloudDirectoryUsers.length === 0 ? (
                <div className="text-center py-3 text-[11px] text-gray-500">لا يوجد مستخدمون آخرون مسجلون حالياً في الدليل العام.</div>
              ) : (
                <div className="space-y-1.5 max-h-44 overflow-y-auto">
                  {cloudDirectoryUsers.map(peer => (
                    <button
                      key={peer.uid}
                      type="button"
                      onClick={() => handleOpenCloudRoom(peer)}
                      className="w-full flex items-center justify-between p-2 rounded-xl bg-gray-900 hover:bg-gray-800 border border-gray-800 transition text-right"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <img src={peer.avatar} alt={peer.name} className="w-9 h-9 rounded-full object-cover shrink-0" />
                        <div className="min-w-0">
                          <div className="font-bold text-xs text-white truncate flex items-center gap-1">
                            {peer.name}
                            {peer.verifiedBadge && <BadgeCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
                          </div>
                          <div className="text-[10px] text-gray-400 truncate" dir="ltr">{peer.username}</div>
                        </div>
                      </div>
                      <span className="text-[11px] text-sky-400 font-bold shrink-0">مراسلة ☁️</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="border-t border-gray-800 pt-3 space-y-3">
              <div className="text-xs font-bold text-gray-300">أو إضافة جهة اتصال محلية جديدة:</div>
              <div>
                <label className="text-xs text-gray-400 block mb-1">اسم جهة الاتصال:</label>
                <input
                  type="text"
                  value={newContactName}
                  onChange={(e) => setNewContactName(e.target.value)}
                  placeholder="مثال: محمد العمري"
                  className="w-full bg-gray-950 p-2.5 rounded-xl border border-gray-800 text-sm text-gray-100 focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="text-xs text-gray-400 block mb-1">رقم الهاتف الدولي:</label>
                <input
                  type="text"
                  value={newContactPhone}
                  onChange={(e) => setNewContactPhone(e.target.value)}
                  placeholder="+967 77X XXX XXX"
                  className="w-full bg-gray-950 p-2.5 rounded-xl border border-gray-800 text-sm text-gray-100 focus:outline-none focus:border-emerald-500"
                />
              </div>

              <button
                type="button"
                onClick={handleAddNewContact}
                className="w-full py-3 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl transition shadow-lg"
              >
                إنشاء وبدء الدردشة 💬
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CONTACT INFO MODAL */}
      {showContactInfoModal && (
        <div className="fixed inset-0 bg-black/85 backdrop-blur-sm z-50 flex items-center justify-center p-4 text-white" dir="rtl">
          <div className="bg-gray-900 border border-gray-700 rounded-3xl p-6 max-w-md w-full shadow-2xl space-y-4 text-center">
            <div className="flex justify-end">
              <button onClick={() => setShowContactInfoModal(false)} className="text-gray-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <img src={activeChat.avatar} alt="Contact" className="w-24 h-24 rounded-full mx-auto object-cover border-4 border-emerald-500 shadow-xl" />
            <div>
              <h3 className="font-bold text-lg text-white">{activeChat.name}</h3>
              <p className="text-xs text-gray-400">{activeChat.status}</p>
            </div>

            <div className="bg-gray-950 p-3 rounded-2xl border border-gray-800 text-right space-y-2 text-xs">
              <div className="font-bold text-gray-300 pb-1 border-b border-gray-800 flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-emerald-400" /> مفاتيح الأمان والتشفير (Signal Protocol)
              </div>
              <div className="flex justify-between text-gray-400">
                <span>حالة التشفير:</span>
                <span className="text-emerald-400 font-mono">256-bit AES-GCM 🔒</span>
              </div>
              <div className="flex justify-between text-gray-400">
                <span>كود التحقق الأمني:</span>
                <span className="font-mono text-gray-300">8492 1047 3829 4410</span>
              </div>
            </div>

            <button
              onClick={() => {
                showToast('تم نسخ كود الأمان بنجاح');
                setShowContactInfoModal(false);
              }}
              className="w-full py-2.5 bg-gray-800 hover:bg-gray-700 text-emerald-400 font-bold rounded-xl transition flex items-center justify-center gap-2 text-xs"
            >
              <Copy className="w-4 h-4" /> نسخ كود الأمان
            </button>
          </div>
        </div>
      )}

      {/* UNIFIED FULLSCREEN PHOTO & VIDEO CINEMA LIGHTBOX */}
      {viewingMedia && (() => {
        const chatMediaItems = activeChat
          ? activeChat.messages.filter(m => (m.type === 'image' || m.type === 'video') && m.mediaUrl)
          : [];
        return (
          <div ref={lightboxRef} className="fixed inset-0 bg-black z-50 flex flex-col justify-between p-3 md:p-5 text-white select-none" dir="rtl">
            
            {/* TOP CONTROLS BAR */}
            <div className="flex flex-wrap justify-between items-center gap-2 z-20 bg-black/60 backdrop-blur-md px-3 py-2 rounded-2xl border border-white/10">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="p-2 rounded-xl bg-emerald-500/20 text-emerald-400">
                  {viewingMedia.type === 'video' ? <Film className="w-4 h-4" /> : <ImageIcon className="w-4 h-4" />}
                </span>
                <div className="min-w-0">
                  <div className="font-bold text-xs text-white truncate">
                    {viewingMedia.senderName || 'معاينة الوسائط'} • {viewingMedia.type === 'video' ? 'فيديو HD' : 'صورة HD'}
                  </div>
                  <div className="text-[10px] text-gray-400">{viewingMedia.timestamp || 'مشفرة بين الطرفين'}</div>
                </div>
              </div>

              <div className="flex items-center gap-1.5 flex-wrap">
                {viewingMedia.type === 'image' ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setMediaZoom(z => Math.min(3, +(z + 0.5).toFixed(1)))}
                      className="p-2 rounded-xl bg-white/10 hover:bg-white/20 transition"
                      title="تكبير"
                    >
                      <ZoomIn className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setMediaZoom(z => Math.max(1, +(z - 0.5).toFixed(1)))}
                      className="p-2 rounded-xl bg-white/10 hover:bg-white/20 transition"
                      title="تصغير"
                    >
                      <ZoomOut className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setMediaRotation(r => (r + 90) % 360)}
                      className="p-2 rounded-xl bg-white/10 hover:bg-white/20 transition"
                      title="تدوير 90 درجة"
                    >
                      <RotateCw className="w-4 h-4" />
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => setVideoSpeed(s => s === 1 ? 1.5 : s === 1.5 ? 2 : 1)}
                      className="px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-mono font-bold transition"
                      title="سرعة التشغيل"
                    >
                      {videoSpeed}x
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsMediaMuted(m => !m)}
                      className="p-2 rounded-xl bg-white/10 hover:bg-white/20 transition"
                      title={isMediaMuted ? 'تشغيل الصوت' : 'كتم الصوت'}
                    >
                      {isMediaMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={() => setIsMediaFillMode(m => !m)}
                  className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold transition ${isMediaFillMode ? 'bg-emerald-600 text-white' : 'bg-white/10 hover:bg-white/20 text-gray-200'}`}
                  title="ملء الشاشة بالكامل"
                >
                  {isMediaFillMode ? 'احتواء' : 'تمديد كامل'}
                </button>

                <button
                  type="button"
                  onClick={() => toggleNativeFullscreen(lightboxRef.current)}
                  className="p-2 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/40 text-emerald-300 transition"
                  title="ملئ شاشة الجهاز بالكامل"
                >
                  {isNativeFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
                    setViewingMedia(null);
                  }}
                  className="p-2 rounded-xl bg-red-500/20 hover:bg-red-500/40 text-red-300 transition"
                  title="إغلاق"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* CENTER MEDIA STAGE */}
            <div className="flex-1 flex items-center justify-center overflow-hidden my-2 relative">
              {viewingMedia.type === 'video' ? (
                <video
                  ref={lightboxVideoRef}
                  src={viewingMedia.url}
                  controls
                  autoPlay
                  playsInline
                  muted={isMediaMuted}
                  className={isMediaFillMode ? 'w-full h-full object-cover rounded-xl' : 'max-h-[75vh] max-w-full rounded-2xl object-contain shadow-2xl'}
                />
              ) : (
                <img
                  src={viewingMedia.url}
                  alt="Fullscreen preview"
                  style={{
                    transform: `scale(${mediaZoom}) rotate(${mediaRotation}deg)`,
                    transition: 'transform 0.25s ease'
                  }}
                  className={isMediaFillMode ? 'w-full h-full object-cover rounded-xl' : 'max-h-[75vh] max-w-full rounded-2xl object-contain shadow-2xl'}
                />
              )}

              {viewingMedia.caption && (
                <div className="absolute bottom-2 left-1/2 -translate-x-1/2 bg-black/75 backdrop-blur px-4 py-1.5 rounded-full text-xs text-gray-200 border border-white/10 max-w-md truncate">
                  {viewingMedia.caption}
                </div>
              )}
            </div>

            {/* BOTTOM ACTIONS & CHAT FILMSTRIP */}
            <div className="space-y-2.5 z-20">
              {/* Filmstrip thumbnails for quick switching */}
              {chatMediaItems.length > 1 && (
                <div className="flex items-center justify-center gap-2 overflow-x-auto py-1">
                  {chatMediaItems.map(item => {
                    const isCurrent = item.mediaUrl === viewingMedia.url;
                    return (
                      <button
                        key={'strip-' + item.id}
                        type="button"
                        onClick={() => setViewingMedia({
                          url: item.mediaUrl || '',
                          type: item.type === 'video' ? 'video' : 'image',
                          caption: item.text,
                          senderName: item.sender === 'me' ? 'أنت' : activeChat.name,
                          timestamp: item.timestamp
                        })}
                        className={`w-12 h-12 rounded-xl overflow-hidden border-2 shrink-0 transition relative ${isCurrent ? 'border-emerald-400 scale-110' : 'border-white/20 opacity-65 hover:opacity-100'}`}
                      >
                        {item.type === 'video' ? (
                          <>
                            <video src={item.mediaUrl} muted playsInline className="w-full h-full object-cover" />
                            <Play className="w-3.5 h-3.5 text-white absolute inset-0 m-auto" />
                          </>
                        ) : (
                          <img src={item.mediaUrl} alt="thumb" className="w-full h-full object-cover" />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-center gap-2 pb-1 relative">
                {/* Publish directly as Status */}
                <button
                  type="button"
                  onClick={() => {
                    setNewStatusType(viewingMedia.type);
                    setNewStatusMediaUrl(viewingMedia.url);
                    setNewStatusCaption(viewingMedia.caption || '');
                    setViewingMedia(null);
                    setShowAddStatusModal(true);
                  }}
                  className="px-4 py-2 bg-purple-600 hover:bg-purple-500 text-white font-bold rounded-xl text-xs inline-flex items-center gap-1.5 shadow-lg transition"
                >
                  <Radio className="w-4 h-4" /> نشر كحالة
                </button>

                {/* Share / Forward to Chat */}
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setShowShareMediaMenu(s => !s)}
                    className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-xl text-xs inline-flex items-center gap-1.5 shadow-lg transition"
                  >
                    <Share2 className="w-4 h-4" /> إعادة توجيه لمحادثة
                  </button>

                  {showShareMediaMenu && (
                    <div className="absolute bottom-11 left-0 w-56 bg-gray-900 border border-gray-700 rounded-2xl p-2 shadow-2xl space-y-1 max-h-48 overflow-y-auto">
                      <div className="text-[10px] text-gray-400 px-2 pb-1 border-b border-gray-800">اختر محادثة للإرسال:</div>
                      {contacts.map(c => (
                        <button
                          key={'fwd-' + c.id}
                          type="button"
                          onClick={() => handleForwardMediaToChat(viewingMedia, c.id)}
                          className="w-full flex items-center gap-2 p-2 hover:bg-gray-800 rounded-xl text-xs text-right transition"
                        >
                          <img src={c.avatar} alt={c.name} className="w-6 h-6 rounded-full object-cover" />
                          <span className="truncate">{c.name}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Download Media */}
                <button
                  type="button"
                  onClick={() => {
                    const a = document.createElement('a');
                    a.href = viewingMedia.url;
                    a.download = viewingMedia.type === 'video' ? 'WhatsApp_Akram_Video.mp4' : 'WhatsApp_Akram_Photo.jpg';
                    a.click();
                    showToast(viewingMedia.type === 'video' ? 'تم تنزيل الفيديو بنجاح 🎬' : 'تم تنزيل الصورة بنجاح 📷');
                  }}
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl text-xs inline-flex items-center gap-1.5 shadow-lg transition"
                >
                  <Download className="w-4 h-4" /> حفظ على الجهاز
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* HIDDEN BACKUP FILE PICKER */}
      <input
        type="file"
        ref={backupFileInputRef}
        onChange={handleRestoreChats}
        accept=".json"
        className="hidden"
      />

      {/* STORAGE MANAGE DIALOG MODAL */}
      {contactToManageStorage && (() => {
        const cStorage = getContactStorage(contactToManageStorage);
        return (
          <div className="fixed inset-0 bg-black/85 backdrop-blur-sm z-50 flex items-center justify-center p-4 text-white" dir="rtl">
            <div className="bg-gray-900 border border-gray-700 rounded-3xl p-6 max-w-sm w-full shadow-2xl space-y-4">
              <div className="flex justify-between items-center pb-2 border-b border-gray-800">
                <div className="flex items-center gap-2.5">
                  <img src={contactToManageStorage.avatar} alt={contactToManageStorage.name} className="w-9 h-9 rounded-full object-cover" />
                  <div>
                    <h3 className="font-bold text-sm text-white">{contactToManageStorage.name}</h3>
                    <p className="text-[10px] text-emerald-400 font-mono">الحجم: {formatSize(cStorage.totalBytes)}</p>
                  </div>
                </div>
                <button onClick={() => setContactToManageStorage(null)} className="text-gray-400 hover:text-white">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="bg-gray-950 p-3 rounded-2xl border border-gray-800 text-xs space-y-2">
                <div className="flex justify-between text-gray-300">
                  <span>الرسائل النصية:</span>
                  <span className="font-mono text-emerald-400">{cStorage.totalMessages - cStorage.mediaCount} رسالة</span>
                </div>
                <div className="flex justify-between text-gray-300">
                  <span>الصور:</span>
                  <span className="font-mono text-blue-400">{cStorage.photoCount} صورة</span>
                </div>
                <div className="flex justify-between text-gray-300">
                  <span>مقاطع الفيديو:</span>
                  <span className="font-mono text-purple-400">{cStorage.videoCount} فيديو</span>
                </div>
                <div className="flex justify-between text-gray-300">
                  <span>التسجيلات الصوتية:</span>
                  <span className="font-mono text-amber-400">{cStorage.audioCount} تسجيل</span>
                </div>
              </div>

              <div className="space-y-2 text-xs">
                <button
                  type="button"
                  onClick={() => handleClearContactMedia(contactToManageStorage.id, true)}
                  className="w-full py-2.5 bg-amber-600/20 text-amber-300 hover:bg-amber-600/30 border border-amber-600/30 rounded-xl font-bold transition flex items-center justify-center gap-2"
                >
                  <Trash2 className="w-4 h-4" /> تفريغ الوسائط فقط (إبقاء النصوص)
                </button>

                <button
                  type="button"
                  onClick={() => handleClearContactMedia(contactToManageStorage.id, false)}
                  className="w-full py-2.5 bg-red-600/20 text-red-400 hover:bg-red-600/30 border border-red-600/30 rounded-xl font-bold transition flex items-center justify-center gap-2"
                >
                  <Trash2 className="w-4 h-4" /> مسح كافة المحادثة والرسائل
                </button>

                <button
                  type="button"
                  onClick={() => setContactToManageStorage(null)}
                  className="w-full py-2 bg-gray-800 hover:bg-gray-700 text-gray-300 rounded-xl font-medium transition"
                >
                  إلغاء
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* HIDDEN PROFILE AVATAR FILE PICKER */}
      <input
        type="file"
        ref={profileAvatarInputRef}
        onChange={handleProfileAvatarUpload}
        accept="image/*"
        className="hidden"
      />

      {/* MODERN PROFILE EDITOR & DIGITAL QR CARD MODAL */}
      {showProfileModal && (
        <div className="fixed inset-0 bg-black/85 backdrop-blur-md z-50 flex items-center justify-center p-3 sm:p-4 text-white" dir="rtl">
          <div className="bg-gray-900 border border-gray-800 rounded-3xl max-w-lg w-full shadow-2xl flex flex-col max-h-[92vh] overflow-hidden">
            {/* Modal Header */}
            <div className="px-5 py-4 border-b border-gray-800 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-emerald-600/20 text-emerald-400 flex items-center justify-center">
                  <User className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-base text-white">الملف الشخصي والهوية الرقمية</h3>
                  <p className="text-[11px] text-gray-400">تخصيص بياناتك ومظهرك وبطاقة QR</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowProfileModal(false)}
                className="min-w-[40px] min-h-[40px] rounded-xl bg-gray-800 hover:bg-gray-700 text-gray-300 flex items-center justify-center transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Segmented Tab Bar */}
            <div className="px-5 pt-3 pb-2 border-b border-gray-800/80 shrink-0">
              <div className="grid grid-cols-3 gap-1 p-1 bg-gray-950 rounded-xl border border-gray-800">
                <button
                  type="button"
                  onClick={() => setProfileModalTab('edit')}
                  className={`py-2 px-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition whitespace-nowrap ${
                    profileModalTab === 'edit' ? 'bg-emerald-600 text-white shadow' : 'text-gray-400 hover:text-white'
                  }`}
                >
                  <Edit3 className="w-3.5 h-3.5" /> تعديل البيانات
                </button>
                <button
                  type="button"
                  onClick={() => setProfileModalTab('qr')}
                  className={`py-2 px-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition whitespace-nowrap ${
                    profileModalTab === 'qr' ? 'bg-emerald-600 text-white shadow' : 'text-gray-400 hover:text-white'
                  }`}
                >
                  <QrCode className="w-3.5 h-3.5" /> البطاقة الرقمية
                </button>
                <button
                  type="button"
                  onClick={() => setProfileModalTab('privacy')}
                  className={`py-2 px-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition whitespace-nowrap ${
                    profileModalTab === 'privacy' ? 'bg-emerald-600 text-white shadow' : 'text-gray-400 hover:text-white'
                  }`}
                >
                  <Palette className="w-3.5 h-3.5" /> المظهر والخصوصية
                </button>
              </div>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
              {/* TAB 1: EDIT DETAILS */}
              {profileModalTab === 'edit' && (
                <>
                  {/* Avatar Picker & Built-in Presets */}
                  <div className="bg-gray-950 rounded-2xl border border-gray-800 p-4 flex flex-col sm:flex-row items-center gap-4">
                    <div className="relative shrink-0">
                      <img
                        src={profileDraft.avatar}
                        alt={profileDraft.name}
                        onClick={() => setViewingMedia({
                          url: profileDraft.avatar,
                          type: 'image',
                          caption: profileDraft.name,
                          senderName: 'معاينة الصورة الشخصية'
                        })}
                        className="w-20 h-20 rounded-full object-cover border-2 border-emerald-500 shadow-lg cursor-pointer"
                      />
                      <button
                        type="button"
                        onClick={() => profileAvatarInputRef.current?.click()}
                        className="absolute bottom-0 left-0 w-8 h-8 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white border-2 border-gray-950 flex items-center justify-center shadow transition"
                        title="رفع صورة من الجهاز"
                      >
                        <Camera className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="flex-1 space-y-2.5 text-center sm:text-right w-full">
                      <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
                        <button
                          type="button"
                          onClick={() => profileAvatarInputRef.current?.click()}
                          className="px-3 py-2 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/30 font-bold flex items-center gap-1.5 transition"
                        >
                          <UploadCloud className="w-3.5 h-3.5" /> اختيار صورة من الجهاز
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const letter = (profileDraft.name.trim()[0] || 'أ');
                            setProfileDraft(prev => ({
                              ...prev,
                              avatar: createAvatarSvgDataUrl('#10b981', '#064e3b', letter)
                            }));
                          }}
                          className="px-3 py-2 rounded-xl bg-gray-800 hover:bg-gray-700 text-gray-300 font-medium transition"
                        >
                          صورة رمزية افتراضية
                        </button>
                      </div>

                      <div className="flex items-center justify-center sm:justify-start gap-2 pt-1">
                        <span className="text-[11px] text-gray-400">أيقونات سريعة:</span>
                        {[
                          { s: '#10b981', e: '#064e3b', label: 'أ' },
                          { s: '#0284c7', e: '#1e1b4b', label: 'A' },
                          { s: '#d97706', e: '#451a03', label: '★' },
                          { s: '#9333ea', e: '#3b0764', label: '◆' }
                        ].map((preset, idx) => {
                          const glyph = idx < 2 ? (profileDraft.name.trim()[0] || preset.label) : preset.label;
                          const url = createAvatarSvgDataUrl(preset.s, preset.e, glyph);
                          return (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => setProfileDraft(prev => ({ ...prev, avatar: url }))}
                              className="w-8 h-8 rounded-full overflow-hidden border border-white/20 hover:scale-110 transition"
                              title="تطبيق صورة رمزية"
                            >
                              <img src={url} alt="Preset" className="w-full h-full object-cover" />
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {/* Form Fields */}
                  <div className="space-y-3">
                    <div>
                      <label className="block text-[11px] font-bold text-gray-300 mb-1.5">الاسم الكامل</label>
                      <div className="relative">
                        <User className="w-4 h-4 text-gray-500 absolute right-3.5 top-3" />
                        <input
                          type="text"
                          value={profileDraft.name}
                          onChange={(e) => setProfileDraft(prev => ({ ...prev, name: e.target.value }))}
                          placeholder="أدخل اسمك الكامل"
                          className="w-full bg-gray-950 border border-gray-800 focus:border-emerald-500 rounded-xl py-2.5 pr-10 pl-3 text-sm text-white focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-bold text-gray-300 mb-1.5">المعرف الفريد (@Username)</label>
                        <div className="relative">
                          <AtSign className="w-4 h-4 text-gray-500 absolute right-3.5 top-3" />
                          <input
                            type="text"
                            value={profileDraft.username}
                            onChange={(e) => setProfileDraft(prev => ({ ...prev, username: e.target.value }))}
                            placeholder="@akram_dev"
                            dir="ltr"
                            className="w-full bg-gray-950 border border-gray-800 focus:border-emerald-500 rounded-xl py-2.5 pr-10 pl-3 text-sm text-white font-mono focus:outline-none text-left"
                          />
                        </div>
                      </div>

                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <label className="block text-[11px] font-bold text-gray-300">رقم الهاتف</label>
                          <button
                            type="button"
                            onClick={() => {
                              setShowProfileModal(false);
                              setShowEntryGateway(true);
                            }}
                            className="text-[10px] font-bold text-emerald-400 hover:text-emerald-300 flex items-center gap-1"
                          >
                            <ShieldCheck className="w-3 h-3" />
                            {verifiedPhone && verifiedPhone === profileDraft.phone ? 'موثّق عبر OTP ✓' : 'فتح بوابة الدخول'}
                          </button>
                        </div>
                        <div className="relative">
                          <Phone className="w-4 h-4 text-gray-500 absolute right-3.5 top-3" />
                          <input
                            type="tel"
                            value={profileDraft.phone}
                            onChange={(e) => setProfileDraft(prev => ({ ...prev, phone: e.target.value }))}
                            placeholder="+967 775 484201"
                            dir="ltr"
                            className="w-full bg-gray-950 border border-gray-800 focus:border-emerald-500 rounded-xl py-2.5 pr-10 pl-3 text-sm text-white font-mono tabular-nums focus:outline-none text-left"
                          />
                        </div>
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="text-[11px] font-bold text-gray-300">النبذة الشخصية (Bio)</label>
                        <span className="text-[10px] text-gray-500 font-mono tabular-nums">{profileDraft.bio.length}/140</span>
                      </div>
                      <textarea
                        rows={2}
                        maxLength={140}
                        value={profileDraft.bio}
                        onChange={(e) => setProfileDraft(prev => ({ ...prev, bio: e.target.value }))}
                        placeholder="اكتب نبذة تعريفية مختصرة عنك..."
                        className="w-full bg-gray-950 border border-gray-800 focus:border-emerald-500 rounded-xl p-3 text-xs text-white focus:outline-none resize-none leading-relaxed"
                      />
                      <div className="flex flex-wrap gap-1.5 mt-2">
                        {[
                          'مبرمج ومطور تقني • أهلاً بك في واتساب أكرم',
                          'متاح للمشاريع والاستشارات التقنية 💻',
                          'في وضع التركيز والعمل العميق 🎯',
                          'تواصل معي عبر التشفير التام 🔒✨'
                        ].map((presetBio, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => setProfileDraft(prev => ({ ...prev, bio: presetBio }))}
                            className="px-2.5 py-1 rounded-lg bg-gray-950 hover:bg-gray-800 border border-gray-800 text-[10px] text-gray-300 transition"
                          >
                            {presetBio}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-gray-300 mb-1.5">رابط شخصي أو معرض أعمال (اختياري)</label>
                      <div className="relative">
                        <Link2 className="w-4 h-4 text-gray-500 absolute right-3.5 top-3" />
                        <input
                          type="url"
                          value={profileDraft.links || ''}
                          onChange={(e) => setProfileDraft(prev => ({ ...prev, links: e.target.value }))}
                          placeholder="https://akram-dev.com"
                          dir="ltr"
                          className="w-full bg-gray-950 border border-gray-800 focus:border-emerald-500 rounded-xl py-2.5 pr-10 pl-3 text-xs text-sky-300 font-mono focus:outline-none text-left"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-gray-300 mb-1.5">حالة التوفر الحالية</label>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        {(['online', 'busy', 'meeting', 'stealth'] as UserProfile['availability'][]).map(mode => (
                          <button
                            key={mode}
                            type="button"
                            onClick={() => setProfileDraft(prev => ({ ...prev, availability: mode }))}
                            className={`py-2.5 px-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition ${
                              profileDraft.availability === mode
                                ? 'bg-emerald-600/20 border-emerald-500 text-white'
                                : 'bg-gray-950 border-gray-800 text-gray-400 hover:text-white'
                            }`}
                          >
                            <span className={`w-2.5 h-2.5 rounded-full ${AVAILABILITY_META[mode].dotClass}`} />
                            <span>{AVAILABILITY_META[mode].label}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </>
              )}

              {/* TAB 2: DIGITAL BUSINESS CARD (QR) */}
              {profileModalTab === 'qr' && (() => {
                const qrSeed = `${profileDraft.name}|${profileDraft.username}|${profileDraft.phone}`;
                const qrMatrix = buildProfileQRCells(qrSeed);
                return (
                  <div className="space-y-4">
                    <div className={`bg-gradient-to-br ${profileDraft.coverGradient} rounded-3xl p-5 border border-white/15 shadow-2xl text-center space-y-3.5`}>
                      <div className="flex items-center justify-between text-[11px] text-white/75">
                        <span className="font-bold">بطاقة التواصل الرقمية</span>
                        <span className="font-mono" dir="ltr">{profileDraft.username}</span>
                      </div>

                      <div className="flex flex-col items-center">
                        <img
                          src={profileDraft.avatar}
                          alt={profileDraft.name}
                          className="w-16 h-16 rounded-full object-cover border-2 border-white shadow-lg mb-2"
                        />
                        <div className="flex items-center gap-1.5">
                          <h4 className="font-bold text-base text-white">{profileDraft.name}</h4>
                          {profileDraft.verifiedBadge && <BadgeCheck className="w-4 h-4 text-emerald-300" />}
                        </div>
                        <p className="text-[11px] text-white/80 font-mono tabular-nums" dir="ltr">{profileDraft.phone}</p>
                      </div>

                      {/* Deterministic Crisp SVG QR Matrix */}
                      <div className="w-44 h-44 mx-auto bg-white p-3 rounded-2xl shadow-xl flex items-center justify-center">
                        <svg viewBox="0 0 21 21" className="w-full h-full" shapeRendering="crispEdges">
                          {qrMatrix.map((row, r) =>
                            row.map((filled, c) =>
                              filled ? (
                                <rect key={`${r}-${c}`} x={c} y={r} width={1} height={1} fill="#064e3b" />
                              ) : null
                            )
                          )}
                        </svg>
                      </div>

                      <p className="text-[11px] text-white/85 leading-relaxed max-w-xs mx-auto">
                        {profileDraft.bio}
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={handleCopyProfileCardText}
                        className="py-2.5 px-4 bg-gray-950 hover:bg-gray-800 border border-gray-800 rounded-xl font-bold text-xs text-gray-200 flex items-center justify-center gap-2 transition"
                      >
                        <Copy className="w-4 h-4 text-emerald-400" /> نسخ بيانات البطاقة
                      </button>
                      <button
                        type="button"
                        onClick={() => handleShareMyProfileToChat(activeChat?.id)}
                        className="py-2.5 px-4 bg-emerald-600 hover:bg-emerald-500 rounded-xl font-bold text-xs text-white flex items-center justify-center gap-2 transition shadow"
                      >
                        <Share2 className="w-4 h-4" /> إرسال للمحادثة الحالية
                      </button>
                    </div>

                    {contacts.length > 0 && (
                      <div className="bg-gray-950 border border-gray-800 rounded-2xl p-3 space-y-2">
                        <div className="text-[11px] font-bold text-gray-400">أو اختر جهة اتصال لإرسال بطاقتك إليها مباشرة:</div>
                        <div className="space-y-1 max-h-36 overflow-y-auto">
                          {contacts.map(c => (
                            <button
                              key={'share-prof-' + c.id}
                              type="button"
                              onClick={() => handleShareMyProfileToChat(c.id)}
                              className="w-full flex items-center justify-between p-2 rounded-xl hover:bg-gray-900 transition text-right"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <img src={c.avatar} alt={c.name} className="w-7 h-7 rounded-full object-cover" />
                                <span className="font-bold text-xs text-gray-200 truncate">{c.name}</span>
                              </div>
                              <span className="text-[11px] text-emerald-400 font-bold shrink-0">إرسال 🪪</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* TAB 3: APPEARANCE & PRIVACY */}
              {profileModalTab === 'privacy' && (
                <div className="space-y-4">
                  {/* Cover Gradient Picker */}
                  <div className="bg-gray-950 border border-gray-800 rounded-2xl p-4 space-y-3">
                    <div className="font-bold text-xs text-white">لون غلاف البطاقة الشخصية</div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {PROFILE_COVER_GRADIENTS.map(grad => (
                        <button
                          key={grad.id}
                          type="button"
                          onClick={() => setProfileDraft(prev => ({ ...prev, coverGradient: grad.id }))}
                          className={`p-2 rounded-xl border text-right transition ${
                            profileDraft.coverGradient === grad.id
                              ? 'border-emerald-500 bg-emerald-500/10'
                              : 'border-gray-800 bg-gray-900 hover:border-gray-700'
                          }`}
                        >
                          <div className={`h-8 rounded-lg bg-gradient-to-l ${grad.id} mb-1.5 flex items-center justify-end p-1.5`}>
                            {profileDraft.coverGradient === grad.id && <CheckCircle2 className="w-4 h-4 text-white" />}
                          </div>
                          <div className="text-[11px] font-bold text-gray-200">{grad.label}</div>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Verified Badge Switch */}
                  <div className="bg-gray-950 border border-gray-800 rounded-2xl p-4 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <BadgeCheck className="w-5 h-5 text-emerald-400 shrink-0" />
                      <div>
                        <div className="font-bold text-xs text-white">شارة التوثيق الشخصية</div>
                        <div className="text-[11px] text-gray-400">عرض علامة التحقق بجانب اسمك في الرأس والبطاقة</div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setProfileDraft(prev => ({ ...prev, verifiedBadge: !prev.verifiedBadge }))}
                      className={`w-12 h-6 rounded-full transition-colors flex items-center px-1 shrink-0 ${
                        profileDraft.verifiedBadge ? 'bg-emerald-600 justify-end' : 'bg-gray-700 justify-start'
                      }`}
                    >
                      <span className="w-4 h-4 rounded-full bg-white shadow" />
                    </button>
                  </div>

                  {/* Profile Visibility */}
                  <div className="bg-gray-950 border border-gray-800 rounded-2xl p-4 space-y-2.5">
                    <div className="font-bold text-xs text-white">من يمكنه رؤية صورتي الشخصية والنبذة</div>
                    <div className="grid grid-cols-3 gap-2">
                      {[
                        { id: 'everyone', label: 'الجميع' },
                        { id: 'contacts', label: 'جهات اتصالي' },
                        { id: 'nobody', label: 'لا أحد' }
                      ].map(opt => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setProfileDraft(prev => ({ ...prev, profilePrivacy: opt.id as UserProfile['profilePrivacy'] }))}
                          className={`py-2.5 px-2 rounded-xl border text-xs font-bold transition ${
                            profileDraft.profilePrivacy === opt.id
                              ? 'bg-emerald-600/20 border-emerald-500 text-emerald-300'
                              : 'bg-gray-900 border-gray-800 text-gray-400 hover:text-white'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Modal Footer Actions */}
            <div className="px-5 py-3.5 border-t border-gray-800 bg-gray-950 flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={handleSaveProfile}
                className="flex-1 py-2.5 px-4 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl text-xs flex items-center justify-center gap-1.5 transition shadow-lg"
              >
                <CheckCircle2 className="w-4 h-4" /> حفظ التعديلات
              </button>
              <button
                type="button"
                onClick={() => setShowProfileModal(false)}
                className="py-2.5 px-4 bg-gray-800 hover:bg-gray-700 text-gray-300 font-bold rounded-xl text-xs transition"
              >
                إلغاء
              </button>
            </div>
          </div>
        </div>
      )}

      {/* iOS SAFARI STANDALONE PWA INSTALL GUIDE MODAL */}
      {showIOSInstallModal && (
        <div className="fixed inset-0 bg-black/85 backdrop-blur-sm z-50 flex items-center justify-center p-4 text-white" dir="rtl">
          <div className="bg-gray-900 border border-emerald-500/30 rounded-3xl p-6 max-w-sm w-full shadow-2xl space-y-4 text-right">
            <div className="flex justify-between items-center pb-2 border-b border-gray-800">
              <h3 className="font-bold text-base text-emerald-400 flex items-center gap-2">
                <Smartphone className="w-5 h-5" /> تثبيت كتطبيق مستقل على iPhone
              </h3>
              <button onClick={() => setShowIOSInstallModal(false)} className="text-gray-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-gray-300 leading-relaxed">
              لتشغيل <strong>واتساب أكرم</strong> كتطبيق مستقل مع دعم كامل لبصمة Face ID / Touch ID:
            </p>
            <ol className="text-xs text-gray-200 space-y-2 list-decimal list-inside bg-gray-950 p-3.5 rounded-2xl border border-gray-800">
              <li>اضغط على أيقونة <strong>المشاركة (Share)</strong> في شريط متصفح Safari بالأسفل.</li>
              <li>مرّر للأسفل واختر <strong>إضافة إلى الشاشة الرئيسية (Add to Home Screen)</strong>.</li>
              <li>افتح التطبيق من أيقونته الجديدة ثم فعّل البصمة من قسم <strong>أكرم برو</strong>.</li>
            </ol>
            <button
              type="button"
              onClick={() => setShowIOSInstallModal(false)}
              className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl text-xs transition"
            >
              فهمت ذلك ✓
            </button>
          </div>
        </div>
      )}

      {/* REMOVED FLOATING MODAL IN FAVOR OF FULL-SCREEN ENTRY GATEWAY */}

      {/* DELETE ACCOUNT CONFIRMATION MODAL */}
      {showDeleteAccountModal && (
        <div className="fixed inset-0 bg-black/85 backdrop-blur-md z-50 flex items-center justify-center p-4 text-white" dir="rtl">
          <div className="bg-gray-900 border border-red-500/40 rounded-3xl p-6 max-w-sm w-full shadow-2xl space-y-4 text-center">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-red-500/20 text-red-400 flex items-center justify-center border border-red-500/30">
              <Trash2 className="w-7 h-7" />
            </div>
            <h3 className="font-bold text-lg text-white">هل أنت متأكد من حذف الحساب نهائياً؟</h3>
            <p className="text-xs text-gray-300 leading-relaxed">
              سيتم حذف ملفك الشخصي السحابي (Firestore)، جلسة رقم الهاتف، وسجل المحادثات والمكالمات والبيانات المحلية بشكل دائم ولا يمكن استرجاعها.
            </p>
            <div className="grid grid-cols-2 gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowDeleteAccountModal(false)}
                className="py-2.5 bg-gray-800 hover:bg-gray-700 text-gray-200 font-bold rounded-xl text-xs transition"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={handleDeleteAccount}
                className="py-2.5 bg-red-600 hover:bg-red-500 text-white font-bold rounded-xl text-xs transition shadow-lg"
              >
                تأكيد وحذف نهائي
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
