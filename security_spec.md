# Security Specification (Phase 0 TDD) — MeloDix & MeloDix Together

## 1. Data Invariants
1. **Strict Ownership (`/users/{userId}`)**: Every document inside `/users/{userId}` and its subcollections (`playlists`, `libraryTracks`, `playEvents`) belongs strictly to the authenticated user whose `request.auth.uid == userId`.
2. **PII & Email Isolation**: Raw email addresses live ONLY inside `/users/{userId}` (`get`/`create`/`update` owner-only, `list` denied). Friend discovery uses `/friendCodes/{code}` and `/emailHandles/{sha256Hash}` with `allow list: if false` so user accounts and emails can never be scraped or enumerated.
3. **Verified Admin Role (`jose.manuel.dob@gmail.com`, `carla.macias2622@gmail.com`)**: Admin privileges (`isAdmin()`) require `request.auth != null && request.auth.token.email in ['jose.manuel.dob@gmail.com', 'carla.macias2622@gmail.com'] && request.auth.token.email_verified == true`.
4. **Private Social Graph (`/friendRequests`, `/friendships`, `/togetherInvites`)**:
   - Friend requests and invites are readable ONLY by sender (`fromUid`) or recipient (`toUid`).
   - Friendships require an accepted `friendRequest` (`getAfter` check) and strict canonical ordering (`uid1 < uid2`).
   - Room/Playlist invites can only be sent between established friends (`exists` check on `/friendships/{pairId}`).
5. **Private Room & Collaborative Playlist Access (`/sharedPlaylists`, `/togetherRooms`)**:
   - Only listed members (`request.auth.uid in resource.data.memberUids` or `ownerId == request.auth.uid`) can read or query a room or shared playlist.
   - Creator (`ownerId`) governs playback permissions (`host_only` | `everyone`), queue permissions (`host_only` | `everyone` | `suggest_only`), playlist member roles (`editor` | `viewer`), reorder/delete/invite permissions.
   - Users can add themselves to `memberUids` ONLY if they hold an accepted `/togetherInvites/{uid}__...` record (`getAfter` verification).
   - Shared playlist track document IDs equal `trackId` so duplicate tracks are prevented structurally.
6. **Immutable Ownership, Timestamps & Strict Bounds**: `ownerId`/`createdAt`/`addedAt` cannot be mutated; every create/update validates `request.time`, strict key allowlists (`hasAll`/`hasOnly`/`affectedKeys().hasOnly`), regex IDs (`^[a-zA-Z0-9_-]+$`), and bounded `.size()` on all strings and lists.

## 2. Adversarial "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. Unauthenticated read or write on any collection (`/users`, `/friendCodes`, `/friendships`, `/sharedPlaylists`, `/togetherRooms`).
2. Listing `/users`, `/friendCodes`, or `/emailHandles` to enumerate users.
3. Reading or listing a `/sharedPlaylists/{id}` or `/togetherRooms/{id}` when `request.auth.uid` is not in `memberUids`.
4. Spoofing `isAdmin` via unverified email (`email_verified: false`).
5. Forging a `/friendships/{pairId}` directly without an accepted `/friendRequests` document.
6. Sending a `/togetherInvites` document to someone who is not in `/friendships`.
7. Self-joining `/sharedPlaylists/{id}` or `/togetherRooms/{id}` by adding own UID to `memberUids` without an accepted invite.
8. Non-host member controlling playback (`currentTrack`, `isPlaying`, `positionSec`) inside a room with `playbackPermission == 'host_only'`.
9. Suggest-only room member writing `status: 'queued'` directly into `/togetherRooms/{id}/queue` when `queuePermission == 'suggest_only'`.
10. Viewer member adding or deleting tracks in `/sharedPlaylists/{id}/tracks` (`role == 'viewer'`).
11. Injecting shadow keys (`isAdmin: true`, `role: "superadmin"`) or oversized strings/arrays into any document.
12. Mutating `addedByUid`, `addedAt`, `ownerId`, `createdAt`, or omitting `request.time` on `updatedAt`.
