# WOLS Firestore Security Specification

## 1. Data Invariants
1. **Verified Identity First**: No read or write is permitted without a verified Firebase Auth user (`request.auth != null && request.auth.token.email_verified == true`).
2. **No Self-Promoted Admins**: Users creating their own `/cloud_users/{uid}` document MUST set `uid == request.auth.uid`, `role == 'operator'`, and `status == 'active'`; `role` and `assignedStationId` are immutable by non-admins.
3. **Credential & PII Isolation**: `stations/{stationId}/users/{userId}` (containing station operator usernames, password hashes, and permission matrices) is strictly restricted to `isAdmin()` so operators cannot list or scrape other users' credentials or PII.
4. **Master Gate & Station Scope**: Every station subcollection checks parent station existence (`exists(/databases/$(database)/documents/stations/$(stationId))`) on creation and verifies `isAdmin() || hasStationAccess(stationId)`.
5. **Immutable Audit Trails**: `activityLogs` and equipment event logs cannot be modified via `update`; only `isAdmin()` may delete `activityLogs` or `stations`.
6. **Strict Payload & ID Hygiene**: Every single-document ID path variable satisfies `isValidId()` (`^[a-zA-Z0-9_\-]+$`, `<= 128` chars), and every string/array field enforces bounded sizes.

## 2. Adversarial ("Dirty Dozen") Payloads Rejected by Rules
1. **Unauthenticated Station Read**: `GET /stations/main-station` with `request.auth == null` -> `PERMISSION_DENIED`.
2. **Unverified Email Spoof**: `GET /stations/main-station` with `email: "belalhamdi5@gmail.com"`, `email_verified: false` -> `PERMISSION_DENIED`.
3. **Self-Assigned Admin Privilege Escalation**: `CREATE /cloud_users/attackerUid` with `role: "admin"` -> `PERMISSION_DENIED`.
4. **UID Spoofing on Profile Create**: `CREATE /cloud_users/otherUid` while signed in as `attackerUid` -> `PERMISSION_DENIED`.
5. **Privilege Escalation via Profile Update**: `UPDATE /cloud_users/attackerUid` changing `role` from `"operator"` to `"admin"` -> `PERMISSION_DENIED`.
6. **Shadow Field Injection on Profile**: `UPDATE /cloud_users/attackerUid` adding `isSuperAdmin: true` -> `PERMISSION_DENIED`.
7. **Credential Scraping**: Non-admin `LIST /stations/main-station/users` -> `PERMISSION_DENIED`.
8. **Cross-Station Unauthorized Access**: Operator assigned to `station-a` attempting `GET /stations/station-b/pumps/p1` -> `PERMISSION_DENIED`.
9. **ID Poisoning Attack**: `CREATE /stations/main-station/pumps/<2000-char-junk-id>` -> `PERMISSION_DENIED`.
10. **Denial-of-Wallet Oversized String**: `CREATE /stations/main-station/activityLogs/log1` with `details` > 1000 chars -> `PERMISSION_DENIED`.
11. **Audit Log Tampering**: `UPDATE /stations/main-station/activityLogs/log1` -> `PERMISSION_DENIED`.
12. **Orphan Subcollection Write**: `CREATE /stations/nonexistent-station/pumps/p1` -> `PERMISSION_DENIED`.
