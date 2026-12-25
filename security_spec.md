# SATGuard AI — Security Specification (Phase 0)

## 1. Data Invariants
1. A `UserProfile` document at `/users/{userId}` can only be created by the authenticated user matching `userId`, with `role` fixed to `telemetry_analyst` on self-registration. Initial Flight Director privileges are granted via Firestore console/admin role assignment (never hardcoded personal emails in source code or rules).
2. A `telemetry_analyst` cannot read another user's profile, list `/users`, mutate `/satellites`, or escalate their own `role`.
3. Every `telemetry_log`, `operational_log`, and `ai_incident` record must specify a valid `fleet_id == "orbitalguard-main"`, an `owner`/`creator` UID strictly matching `request.auth.uid`, and server-enforced `request.time` timestamps.
4. Every `ai_incident` must reference an existing satellite ID (`/satellites/{satellite_id}`) when created, bound `recommended_actions` to at most 10 items, enforce the state machine (`OPEN → INVESTIGATING → AWAITING_APPROVAL → RECOVERY_EXECUTED → RESOLVED`, plus `AWAITING_APPROVAL → INVESTIGATING` on Director rejection and `RESOLVED → OPEN` for Director reopen), and lock terminal `status: "RESOLVED"` records against modification by non-Flight Directors.
5. Every `incident_events` and `ai_diagnostics` document is append-only (no update/delete by analysts) and requires `fleet_id == "orbitalguard-main"`, creator UID matching `request.auth.uid`, and server-enforced `request.time`.
6. Every `approval_history` document is strictly immutable (never updated or deleted), may only be created by a verified `flight_director` recording `APPROVED` or `REJECTED` with their own `operator_uid`, and requires a non-empty `comment` (>= 4 chars) whenever `decision == "REJECTED"`.
7. Every `allow list` query evaluates `resource.data` (or `isFlightDirector()` for `/users`) instead of delegating filtering to client code.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Self-Role Escalation (Create)**: Analyst creates `/users/{uid}` with `{ role: "flight_director" }` -> `PERMISSION_DENIED`.
2. **Self-Role Escalation (Update)**: Analyst updates `/users/{uid}` changing `role` from `telemetry_analyst` to `flight_director` -> `PERMISSION_DENIED`.
3. **PII Cross-Read**: Analyst attempts `get` on `/users/other_uid` -> `PERMISSION_DENIED`.
4. **PII Collection Scrape**: Analyst attempts `list` on `/users` -> `PERMISSION_DENIED`.
5. **Unverified Director Spoofing**: Unverified user attempts Flight Director write -> `PERMISSION_DENIED`.
6. **Shadow Field Injection**: Client writes `/ai_incidents/{id}` with extra field `{ isVerified: true }` -> `PERMISSION_DENIED`.
7. **Orphaned Incident Record**: Client writes `/ai_incidents/{id}` with non-existent `satellite_id: "SAT-GHOST-99"` -> `PERMISSION_DENIED`.
8. **Identity Spoofing**: Client creates `/operational_logs/{id}` with `created_by: "other_uid"` -> `PERMISSION_DENIED`.
9. **Client Timestamp Tampering**: Client creates `/ai_incidents/{id}` with forged `created_at` not matching `request.time` -> `PERMISSION_DENIED`.
10. **Terminal State Bypass**: Analyst updates an `ai_incident` with `status: "RESOLVED"` back to `status: "OPEN"` -> `PERMISSION_DENIED`.
11. **Array Flood (DoW)**: Client creates `/ai_incidents/{id}` with 100 items in `recommended_actions` -> `PERMISSION_DENIED`.
12. **Reasonless Rejection / Forged Approval**: Analyst creates `/approval_history/{id}`, or Flight Director records `REJECTED` with empty `comment` -> `PERMISSION_DENIED`.
