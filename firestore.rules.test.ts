/**
 * Phase 0 Adversarial Security Rule Verification Payloads (Dirty Dozen)
 * Validates that every insecure or malformed mutation is rejected by firestore.rules.
 */

export interface SecurityTestCase {
  id: number;
  name: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  auth: { uid: string; email_verified: boolean } | null;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_PAYLOADS: SecurityTestCase[] = [
  {
    id: 1,
    name: 'Unauthenticated read/write attempt',
    operation: 'create',
    path: '/statuses/st_1',
    auth: null,
    payload: { id: 'st_1', authorId: 'u1', text: 'hello' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Unverified email spoofing write',
    operation: 'create',
    path: '/publicProfiles/u1',
    auth: { uid: 'u1', email_verified: false },
    payload: {
      uid: 'u1',
      name: 'User One',
      username: '@user1',
      bio: '',
      avatar: 'https://example.com/a.png',
      coverGradient: 'from-emerald-900 to-emerald-950',
      availability: 'online',
      verifiedBadge: false,
      updatedAt: 'SERVER_TIMESTAMP',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Cross-user PII read on /users/{userId}',
    operation: 'get',
    path: '/users/u1',
    auth: { uid: 'u2', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Blanket collection list scrape on /users',
    operation: 'list',
    path: '/users',
    auth: { uid: 'u2', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Identity spoofing in publicProfiles',
    operation: 'create',
    path: '/publicProfiles/u1',
    auth: { uid: 'u2', email_verified: true },
    payload: { uid: 'u1', name: 'Spoofer', username: '@spoofer' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Shadow ghost field injection (isAdmin: true)',
    operation: 'update',
    path: '/publicProfiles/u1',
    auth: { uid: 'u1', email_verified: true },
    payload: { name: 'Updated', isAdmin: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Document ID poisoning with invalid characters',
    operation: 'create',
    path: '/statuses/invalid$id_poisoning',
    auth: { uid: 'u1', email_verified: true },
    payload: { id: 'invalid$id_poisoning', authorId: 'u1', text: 'bad id' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Room creation with >2 participants or missing caller',
    operation: 'create',
    path: '/rooms/r_1',
    auth: { uid: 'u3', email_verified: true },
    payload: {
      id: 'r_1',
      participantIds: ['u1', 'u2', 'u3'],
      participantAName: 'A',
      participantBName: 'B',
      lastMessageText: '',
      createdBy: 'u3',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Immutable createdBy / participantIds tamper on room update',
    operation: 'update',
    path: '/rooms/r_1',
    auth: { uid: 'u1', email_verified: true },
    payload: { participantIds: ['u1', 'u3'], createdBy: 'u3' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Non-member message injection into private room',
    operation: 'create',
    path: '/rooms/r_1/messages/m_1',
    auth: { uid: 'u3', email_verified: true },
    payload: {
      id: 'm_1',
      senderId: 'u3',
      senderName: 'Intruder',
      text: 'Injected',
      type: 'text',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Non-atomic status likesCount inflation without batch like doc',
    operation: 'update',
    path: '/statuses/st_1',
    auth: { uid: 'u2', email_verified: true },
    payload: { likesCount: 999 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Client-forged timestamp / oversized message blob',
    operation: 'create',
    path: '/rooms/r_1/messages/m_2',
    auth: { uid: 'u1', email_verified: true },
    payload: {
      id: 'm_2',
      senderId: 'u1',
      senderName: 'U1',
      text: 'x'.repeat(2500),
      type: 'text',
      createdAt: '2020-01-01T00:00:00Z',
    },
    expected: 'PERMISSION_DENIED',
  },
];
