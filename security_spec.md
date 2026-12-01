# Security Specification — Real Account Leads

## 1. Data Invariants
1. Public clients may ONLY `create` documents in `/leads/{leadId}` using a valid reference ID (`^RA-[A-Z0-9]+-[A-Z0-9]+$`, max 40 chars) matching `referenceId`.
2. Public clients may NEVER `get`, `list`, `update`, or `delete` any `/leads/{leadId}` document (PII isolation: names, emails, phones, salaries, monthly revenue, and bank counts remain hidden).
3. On lead creation, `status` MUST equal `'Novo'`, `consentimento` MUST equal `'Sim'`, `sheetsSynced` MUST be `false`, `emailSent` MUST be `false`, `sheetsError` and `emailError` MUST be `''`, and `createdAt == request.time && updatedAt == request.time`.
4. Only verified team members (`request.auth.token.email_verified == true` and email in allowlist) may `get`, `list`, or `update` `/leads/{leadId}`.
5. Team updates on `/leads/{leadId}` MUST preserve `referenceId` and `createdAt`, update `updatedAt == request.time`, and restrict mutations strictly to either `['status', 'updatedAt']` or `['sheetsSynced', 'sheetsError', 'emailSent', 'emailError', 'updatedAt']`.
6. `/app_settings/sheets` is strictly restricted (`get`, `create`, `update`) to verified team members; `list` and `delete` are denied.
7. Default-deny catch-all blocks all other paths and operations.

## 2. Dirty Dozen Adversarial Payloads
1. Unauthenticated `get` on `/leads/RA-TEST-0001` -> `PERMISSION_DENIED`.
2. Unauthenticated `list` on `/leads` -> `PERMISSION_DENIED`.
3. Non-team signed-in user `get` or `list` on `/leads` -> `PERMISSION_DENIED`.
4. Team user with `email_verified: false` reading `/leads` -> `PERMISSION_DENIED`.
5. Public `create` on `/leads/RA-TEST-0001` with shadow field `{ ..., isAdmin: true }` -> `PERMISSION_DENIED` (`hasOnly` rejection).
6. Public `create` on `/leads/RA-TEST-0001` with `status: 'Cliente'` -> `PERMISSION_DENIED`.
7. Public `create` on `/leads/RA-TEST-0001` with `sheetsSynced: true` -> `PERMISSION_DENIED`.
8. Public `create` on `/leads/invalid-id` or mismatched `referenceId` -> `PERMISSION_DENIED`.
9. Public `create` on `/leads/RA-TEST-0001` with client-forged `createdAt` (`!= request.time`) -> `PERMISSION_DENIED`.
10. Public `create` on `/leads/RA-TEST-0001` with oversized `objecto` (> 1000 chars) -> `PERMISSION_DENIED`.
11. Team `update` on `/leads/RA-TEST-0001` attempting to alter `empresa` or `createdAt` -> `PERMISSION_DENIED`.
12. Unauthenticated or non-team read/write on `/app_settings/sheets` -> `PERMISSION_DENIED`.
