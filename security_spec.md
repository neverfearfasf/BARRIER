# BARRIER Firestore Security Specification

## Data Invariants
1. Every room document `/rooms/{roomCode}` must have a valid uppercase alphanumeric ID (`^[A-Z0-9]{4,10}$`) matching `data.roomCode`.
2. Every room tracks `memberUids` (bounded `<= 4` Firebase Auth UIDs) and `players` (bounded `<= 4` seat objects). Only verified authenticated users may read or write.
3. Collection listing on `/rooms` is disabled (`allow list: if false`) so rooms cannot be scraped or enumerated; friends join strictly by room code.
4. `roomCode` and `createdAt` are immutable after room creation. `updatedAt` must always equal `request.time`.
5. Joining a room (`non-member -> member`) is allowed only when `phase == 'lobby'`, `memberUids.size() < 4`, and the incoming update strictly adds `request.auth.uid` to `memberUids` (size increases by 1).
6. Only existing room members (`request.auth.uid in existing().memberUids`) may perform gameplay/rename/leave/resign/handoff updates.
7. Only the room host (`request.auth.uid == existing().hostUid`) may change lobby settings (`mode`, `wallsEach`, `turnTimerSec`, `seriesTarget`), add/remove/swap seats, kick players, start matches, advance rounds, or restart.
8. Chat messages `/rooms/{roomCode}/messages/{messageId}` require parent room membership via `get()`, enforce `authorUid == request.auth.uid`, `createdAt == request.time`, `text.size() <= 220`, and are strictly immutable (no update/delete).
9. Zero PII (no emails, phone numbers, or addresses) is stored in any room or message document.

## Dirty Dozen Attack Payloads (All Must Fail with PERMISSION_DENIED)
1. **Unauthenticated room create:** `auth = null`, creating `/rooms/ABC123`.
2. **Unverified email write:** `auth.token.email_verified = false`, creating or updating `/rooms/ABC123`.
3. **Host UID spoofing on create:** `auth.uid = 'alice'`, `data.hostUid = 'bob'`.
4. **Shadow/ghost field injection on create:** extra field `isAdmin: true`.
5. **Room code ID poisoning:** path `/rooms/bad_id!!` or 200-char room ID.
6. **Member array overflow:** `memberUids` with 5 UIDs.
7. **Wall array overflow:** `walls` with 61 items.
8. **Room collection scraping:** `list` query on `/rooms`.
9. **Non-member hijacking live match:** `auth.uid = 'eve'` updating `phase: 'playing'` or `walls` when `eve` is not in `memberUids`.
10. **Immutable field tampering:** changing `roomCode` or `createdAt` on update.
11. **Chat spoofing / cross-room read:** reading or writing `/rooms/ABC123/messages/m1` as a non-member, or setting `authorUid` to another user's UID.
12. **Client-forged timestamp / oversized chat text:** `createdAt` set to client date instead of `request.time`, or `text` > 220 characters.
