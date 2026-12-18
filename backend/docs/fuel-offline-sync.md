# Fuel security and future offline synchronization

Offline synchronization is **not implemented**. There is no Android queue,
sync API, offline authorization, or tested offline reconciliation process.

## Current safeguards

JWT authentication and current database-backed permissions apply on every
request. `fuel:manage` controls operational writes, `fuel:request` controls
departmental submissions, and `fuel:review_requests` and
`fuel:approve_corrections` control independent decisions. `fuel:read` permits
fuel operational reports and history. `fuel:stock_read` permits only the stock
report; `fuel:usage_reports_read` permits the daily, weekly, monthly and
departmental aggregate issue reports. Procurement and Finance receive these
respective limited report permissions in migration `20261218_0016`. Grants
remain configurable. Detailed audit history additionally requires
`audit_logs:read`, and its export requires `audit_logs:export`. Custom
management and auditor roles can be granted the relevant read permissions.
There is no fuel expenditure report or automatic accounting integration.

Stock is the server ledger, not a writable balance field. Posting locks and
validates current stock, approvals and equipment; finalized transactions are
protected and corrections use separately approved reversals. Successful fuel
operations and decisions are audited with the authenticated actor and UTC
timestamps. Permission denials and attempted self-review are also audited.
Validation failures generally roll back and are not all audit events.

Requests, receipt drafts, issue drafts and consumption measurements accept an
optional client-generated UUID `client_transaction_id`. Uniqueness is scoped
to each entity type. An authorized retry by the same actor with the same
validated payload returns the existing record in its **current** state, with
the normal creation response status. A different actor, changed payload, or
an existing record whose original audit data is unavailable receives HTTP 409.
Consumption retries are also bound to the asset ID. The original creation and
audit record commit together; database uniqueness prevents concurrent inserts
of the same ID. Existing records without an ID have no retry guarantee.
Audits must be retained for replay verification.

Posting, decisions, issue lines, meter readings, counts, adjustments and
reversals do **not** have replayable client IDs. Their existing state and
uniqueness checks reject repeated operations rather than returning a prior
success. A client must inspect authorized server state after an uncertain
response; it must not blindly retry a stock-changing action or infer that a
conflict means success.

## Proposed future protocol

1. Authenticate online using the existing user and current permissions. Bind
   each durable queue item to that account, an operation, a UUID, and an
   immutable canonical payload; store it encrypted on the device. Never queue
   access tokens or let one user submit another user's queue.
2. Upload in dependency order. A lost response is resolved using the same UUID
   and unchanged payload only for the four supported creation endpoints.
   Record the returned server ID and current status before processing dependent
   items. Surface conflicts and authorization failures for human review.
3. Before supporting queued posting or decisions, design and test a durable,
   actor- and operation-bound idempotency record with payload fingerprint,
   atomic transaction boundaries, concurrent retries and a status lookup.
   Current IDs do not cover those operations.
4. Revalidate request approval, separation of duties, drum balance, meter
   assignment, physical-count snapshot, capacity and all permissions on the
   server at execution time. Stale counts or insufficient stock require
   investigation; never silently overwrite ledger entries or auto-approve.
5. Preserve capture time separately from server receipt and posting times,
   with timezone-aware UTC values and an explicit device-clock trust policy.
   Support revocation, secure device enrollment, encryption-key lifecycle,
   retention, recovery and operator-visible conflict resolution before rollout.

Before any rollout, test real Android reconnects, expired/revoked access,
account switching, duplicate and concurrent submissions, partial failures,
out-of-order dependencies, clock skew and competing stock transactions
against isolated PostgreSQL with the production migrations. Offline balances
are informational and cannot authorize physical dispensing.
