# IBO IPTV 4K Security Specification (Phase 0 TDD)

## Data Invariants
1. Only a verified admin (`request.auth.token.email == 'ibrahemnozad213@gmail.com' && request.auth.token.email_verified == true` or `/admins/$(request.auth.uid)` exists) can create, update, or delete `channels`, `media`, `sources`, and create/list/delete `activationCodes`.
2. Private credentials (Xtream passwords, Forever codes) are isolated inside `/sources/{sourceId}`, which has zero public read access.
3. Unauthenticated Smart TV / Mobile viewers can only `get` a specific `/activationCodes/{codeId}` or `/devices/{deviceId}` by exact ID (never `list` or scrape all codes or devices).
4. Redeeming an activation code updates `/activationCodes/{codeId}` only from `status == 'unused'` to `status == 'active'`, only modifying `['status', 'activatedDeviceId', 'activatedAt', 'expiresAt']`, and requires `activatedAt == request.time`.
5. Per-device preferences (`/devicePrefs/{deviceId}`) store only `channelOrder` (max 500 IDs), `favorites` (max 500 IDs), `deviceId`, and `updatedAt == request.time` — cannot grant subscription status.
6. Every single document write enforces strict `keys().hasAll(...)` and `keys().hasOnly(...)` allowlists, `isValidId()` path validation, and `.size()` caps on every string and array.

## Dirty Dozen Adversarial Payloads
1. Unauthenticated create on `/channels/ch1` -> PERMISSION_DENIED
2. Non-admin spoofed email (`email_verified: false`) writing `/media/m1` -> PERMISSION_DENIED
3. Public read/list on `/sources` (Xtream passwords) -> PERMISSION_DENIED
4. Public list/scrape on `/activationCodes` -> PERMISSION_DENIED
5. Public list/scrape on `/devices` -> PERMISSION_DENIED
6. Shadow field injection (`isAdmin: true`) on `/devicePrefs/IBO-1234-5678` -> PERMISSION_DENIED
7. Oversized ID poisoning (200-char doc ID) on `/devicePrefs/<long>` -> PERMISSION_DENIED
8. Re-redeeming an already `active` or `revoked` activation code -> PERMISSION_DENIED
9. Mutating `plan` or `durationDays` during code redemption -> PERMISSION_DENIED
10. Client-forged `activatedAt` timestamp during redemption -> PERMISSION_DENIED
11. Unbounded `channelOrder` list (>500 items) on `/devicePrefs/IBO-1234-5678` -> PERMISSION_DENIED
12. Creating `/presence/s1` with extra `role: "admin"` shadow field -> PERMISSION_DENIED
