# HubBarber Security Specification (Firestore Rules TDD)

## Data Invariants
1. **PII Isolation**: User profiles (`/users/{userId}`), appointments (`/units/{unitId}/appointments/{appointmentId}`), and loyalty cards (`/units/{unitId}/loyalty/{loyaltyId}`) are never publicly readable; reads/lists are scoped to `clientUid == request.auth.uid`, the unit's `ownerUid`, or the verified Super Admin (`enikersom2020@gmail.com` / `/admins/{uid}`).
2. **Public Catalog Separation**: Storefront units (`/units`), services, barbers, promotions, and non-PII `occupiedSlots` contain zero customer PII.
3. **Immutable Ownership & Timestamps**: `id`, `unitId`, `createdAt`, and `clientUid` cannot be forged or overwritten post-creation; `createdAt == request.time` and `updatedAt == request.time` are enforced server-side.
4. **Terminal State Locking**: Once an appointment transitions to `completed`, `cancelled`, or `no_show`, only Super Admin can override it. Clients can only cancel their own `confirmed` appointment.
5. **Loyalty Integrity**: Clients cannot self-award loyalty points (`points == 0` on create; only unit owners or Super Admin can increment points). Clients may only deduct `loyaltyTarget` points to redeem a free cut when `points >= loyaltyTarget`.
6. **Trial & License Enforcement**: Newly provisioned units start with a 20-day free trial (`licenseType: 'trial'`, `trialEndsAt`). Once `request.time > trialEndsAt`, operational reads/writes for appointments, slots, services, barbers, promotions, and unit config are automatically blocked until Super Admin activates `'rental'` (Aluguel) or `'lifetime'` (Compra Vitalícia R$ 4.000,00). Unit owners can only submit `requestedLicenseType` / `requestedPlan` / `requestedAt` and can never self-activate `licenseType`.
7. **Strict Barbershop Allowlist**: A barbershop owner can only authenticate and claim/access a unit when the Super Admin has explicitly registered their verified Google e-mail in `/unitAccess/{unitId}` (`ownerAuthorized: true`). Revoking or changing `ownerEmail` immediately clears `ownerUid` and `unitOwnerUid` across the unit and its subcollections.
8. **Non-PII Email Lookup Index**: `/unitEmailIndex/{emailHash}` maps SHA-256 hashes of normalized owner emails to bounded `unitIds` arrays (`<= 20`) with `allow list: if isAdmin()`, allowing single-document automatic barbershop lookup on the login form without exposing owner emails to unauthenticated users.

## Dirty Dozen Adversarial Payloads (Expected: PERMISSION_DENIED)
1. Unauthenticated write to `/units/barbearia-vikings`.
2. Unverified email (`email_verified: false`) attempting `create` on `/users/{uid}`.
3. Client setting `points: 99` during `/units/{unitId}/loyalty/{uid}` creation.
4. Client attempting `list` on `/users` or `/units/{unitId}/appointments` without matching `clientUid == request.auth.uid`.
5. Ghost field injection (`{ ...validPayload, isAdmin: true }`) on `/users/{uid}` or `/units/{unitId}/appointments/{id}`.
6. Oversized document ID (`1500` chars) on `/units/{unitId}/appointments/{hugeId}`.
7. Client changing `status` of a `confirmed` appointment directly to `completed` (state shortcutting).
8. Client modifying an appointment after terminal `status: 'completed'`.
9. Non-owner user attempting to hijack `ownerUid` on an already-claimed `/units/{unitId}` document.
10. Client spoofing `unitOwnerUid` during appointment creation to bypass owner checks.
11. Unbounded `registeredUnitIds` list (`> 20` items) in `/users/{uid}`.
12. Client-supplied fake past/future timestamp for `createdAt` or `updatedAt` instead of `request.time`.
