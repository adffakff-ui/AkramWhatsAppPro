# Firestore Security Specification (Phase 0)

## 1. Core Data Invariants
1. **PII Isolation**: Email addresses and phone numbers live strictly in `/users/{userId}` and are readable/writable ONLY by `request.auth.uid == userId`. Collection listing on `/users` is denied.
2. **Public Directory Safety**: `/publicProfiles/{userId}` contains non-PII identity fields (`uid`, `name`, `username`, `bio`, `avatar`, `coverGradient`, `availability`, `verifiedBadge`, `links`, `updatedAt`) and may only be created/updated by the matching verified owner (`userId == request.auth.uid`).
3. **Room Membership Gate**: `/rooms/{roomId}` strictly bounds `participantIds` to 2 valid UID strings including `request.auth.uid`. Messages under `/rooms/{roomId}/messages/{messageId}` enforce parent `get()` membership check (`request.auth.uid in room.data.participantIds`) and `senderId == request.auth.uid`.
4. **Atomic Likes Integrity**: Creating `/statuses/{statusId}/likes/{likerId}` requires `likerId == request.auth.uid`, existence of parent status, and atomic `getAfter()` verification that `likesCount` increments by `+1`. Deleting a like verifies atomic `-1` decrement via `getAfter()`. Updating `likesCount` on `/statuses/{statusId}` requires corresponding `existsAfter` / `!existsAfter` on `likes/{request.auth.uid}`.
5. **Verified Identity & Strict Timestamps**: All writes require `request.auth != null && request.auth.token.email_verified == true` and `request.time` server timestamps.
6. **Payload Bounds**: All string fields have strict `.size()` caps; all IDs match `^[a-zA-Z0-9_\-]+$` (1..128 chars).

## 2. The "Dirty Dozen" Attack Payloads (All Must Return PERMISSION_DENIED)
1. **Unauthenticated Read/Write**: Reading `/publicProfiles/u1` or creating `/statuses/s1` when `request.auth == null`.
2. **Unverified Email Spoof**: Creating `/publicProfiles/u1` with `email_verified: false`.
3. **PII Cross-User Read**: User `u2` reading `/users/u1` (contains `phone` & `email`).
4. **Users Collection Scrape**: Calling `list` on `/users`.
5. **Identity Spoofing in Public Profile**: User `u2` creating `/publicProfiles/u1` or setting `uid: "u1"`.
6. **Shadow Field Injection**: Updating `/publicProfiles/u1` with an extra unlisted key `{"admin": true}`.
7. **ID Poisoning**: Creating `/statuses/invalid$id_with_1500_chars...` violating `isValidId()`.
8. **Room Hijack / Third Participant**: Creating `/rooms/r1` with `participantIds: ["u1", "u2", "u3"]` (`size() != 2`) or without `request.auth.uid`.
9. **Immutable Field Tamper**: Updating `/rooms/r1` to alter `createdBy`, `createdAt`, or `participantIds`.
10. **Message Spoofing in Non-Member Room**: User `u3` creating `/rooms/r1/messages/m1` where `r1.participantIds` is `["u1", "u2"]`.
11. **Non-Atomic Likes Inflation**: Updating `/statuses/s1` `likesCount` directly by `+50` without matching `/statuses/s1/likes/{uid}` atomic batch write.
12. **Client-Forged Timestamp / Oversized Blob**: Creating a message with client `createdAt` != `request.time` or `text.size() > 2000`.
