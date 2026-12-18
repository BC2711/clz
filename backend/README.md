# CLZ Stores API

FastAPI backend for the CLZ Integrated Stores Management System. The initial
database schema is split into domain model packages and includes a permanent
stock movement ledger. Authentication and role-based authorization are implemented for identity,
inventory, receiving, requisition, approval, and issuing endpoints. Other
operational domains include procurement, stock controls, reporting, audit logs,
and database-backed notifications.

## Requirements

- Python 3.12
- PostgreSQL

## Local setup

From this directory, create and activate a virtual environment, then install
the project and development dependencies:

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
Copy-Item .env.example .env
```

Set `DATABASE_URL` in `.env` to a PostgreSQL database and user that you have
created. Replace the example password and generate a unique signing key with:

```powershell
python -c "import secrets; print(secrets.token_hex(32))"
```

Set the generated value as `JWT_SECRET_KEY`. Access tokens expire after
`ACCESS_TOKEN_EXPIRE_MINUTES` (30 minutes by default); changing a password,
changing role/department assignments, or deactivating an account revokes
existing tokens. Never use the example signing key outside local development.
The current security defaults require passwords of at least 12 characters and
use a 30-minute, non-renewing access-token lifetime. Confirm these thresholds
with CLZ before production rollout.
Start the API with:

```powershell
uvicorn app.main:app --reload
```

For local React development, set `CORS_ORIGINS=["http://localhost:5173"]` in
`backend/.env` (the example configuration already allows Vite's default
origin). Keep the list restricted to trusted frontend origins.

Interactive OpenAPI documentation is available at `/docs`; the schema is at
`/openapi.json`.

The [fuel database design](docs/fuel-database.md) describes the separate fuel
ledger and operational APIs. See the [fuel deployment checklist](docs/fuel-deployment-checklist.md)
before deploying or migrating an existing installation.

## Health checks

- `GET /api/v1/health` is a liveness check and does not require the database.
- `GET /api/v1/health/ready` checks PostgreSQL connectivity and returns `503`
  with the standard error shape when the database is unavailable or not
  configured.

API errors use the `{"error": {"code", "message", "details"}}` envelope.
Request validation failures return `422` with code `VALIDATION_ERROR`;
OpenAPI documents the shared authentication and validation error schemas.

## Authentication and authorization

- `POST /api/v1/auth/login` accepts a username or registered email address and
  issues a signed bearer token.
- `GET /api/v1/auth/me` returns the authenticated user's roles, permissions,
  and assigned department IDs.
- `POST /api/v1/auth/change-password` changes the current user's password.
- `/api/v1/admin/users` supports authorized account creation, listing, role and
  department assignment, password reset, and activation/deactivation.
- `/api/v1/admin/roles` supports listing, creating, updating, activating or
  deactivating roles, and replacing a role's permission grants.
- `/api/v1/admin/permissions` supports listing, creating custom permission
  codes, updating descriptions, and deleting unassigned custom permissions.
  Built-in permission codes cannot be deleted or renamed. Custom codes take
  effect in authorization only when an API endpoint explicitly checks them.
  Role and permission changes are audited. At least one active user must retain
  each of `roles:manage` and
  `permissions:manage`; changes that would violate either requirement are
  rejected.
- `GET /api/v1/departments/{department_id}` is limited to assigned departments
  for department users; administrators with department-management permission
  can view any active department.

The initial role-to-permission policy lives in
`app.modules.identity.policies`. Permission and department-scope dependencies
are reusable by domain routers. Stores has no requisition-review permission;
the requester-ownership guard is also available for approval workflows.
Authentication and administrative actions, including denied permission and
department access, are recorded in `audit_logs`. Password values and hashes are
never included in API responses or audit payloads.

## Inventory APIs

Inventory master data is served under `/api/v1/inventory`:

- `/items` supports create, search/list, detail, update, and soft-deactivation.
  Lists accept `search`, `category_id`, `store_id`, `stock_status`, and
  pagination parameters.
- `/categories`, `/units`, `/stores`, and store-scoped
  `/stores/{store_id}/bin-locations` provide CRUD with soft-deactivation.
- `/stock-balances` and `/stock-balances/low-stock` are read-only; filter
  balances by item, store, or bin. Low-stock results include zero-stock items
  at or below their minimum, while retaining the `out_of_stock` status.
- `/stock-transactions` and `/items/{item_id}/movements` expose the permanent
  movement ledger, including decimal in/out quantities, reference, actor,
  timestamp, and before/after balances.
- `/conventions` lets administrators configure optional full-match regular
  expressions for part numbers and bin-location codes. No convention is
  enforced until CLZ configures one.
- `/reorder-formula` lets a system administrator configure or clear the
  replenishment expression. There is intentionally no default formula:
  `/replenishment` returns `409` until CLZ approves and configures one. The
  expression supports decimal arithmetic, `min`/`max`, and the variables
  `current_quantity` and `minimum_level`; it is parsed by a restricted evaluator
  and never passed to Python `eval`. Replenishment reports are paginated,
  filterable by category/store/search, include bin-level quantities, and are
  audited.

There are deliberately no stock-balance or stock-transaction write endpoints.
Receipt, issue, return, transfer, adjustment, and disposal workflows must post
their source document and call `record_stock_movements` in one SQLAlchemy
transaction. PostgreSQL locks the item while capturing before/after balances,
applies the ledger delta to the balance, rejects negative results, and rejects
ledger updates/deletes. The responsible user is required by the posting helper.
The inventory migration backfills snapshot balances for existing ledger rows in
timestamp/UUID order; new rows capture their exact serialized balance under the
database lock.

Stock status is currently calculated as out-of-stock at zero or below, low-stock
above zero and at or below the configured item minimum, and in-stock above the
minimum. New items default to a zero minimum. CLZ should confirm whether expiry
belongs on the item master as implemented or on individual received lots before
lot-level tracking is designed.

## Stocktakes, adjustments, and replenishment

- `/api/v1/stocktakes` creates and lists stocktake sessions. Categories and
  counters are selected at creation; `/start` snapshots each item/store/bin
  balance, `/assignments` assigns individual count lines, `/blind-counts`
  omits system quantities, and `/counts/{count_id}` records first counts.
  Users with verification permission can view `/verification-counts` and
  record a second count; variance is physical quantity minus the snapshotted
  system quantity. Closing requires all first and verification counts. A discrepancy never
  writes a stock balance or creates an adjustment automatically.
- `/api/v1/stock-adjustments` creates a pending request with the current
  balance snapshot, proposed balance, reason, and optional supporting-document
  reference. Approval is separate from preparation. Posting re-locks the item,
  rejects a stale snapshot, and records the balance delta through the permanent
  ledger in the same transaction. Repeated posting is rejected.
- The initial permission mapping gives stocktake management and adjustment
  preparation/posting to Stores, and stocktake verification and adjustment
  approval to System Administrators. This is a conservative implementation
  choice and requires CLZ approval before production role assignments.
- No reorder calculation is preselected. CLZ must approve a formula before
  replenishment reports can be generated. The currently exposed formula inputs
  are total current quantity (all stores, or a selected store) and the item
  minimum. CLZ should confirm whether additional inputs such as lead time,
  safety stock, pack size, or open purchase orders are required.
- CLZ should also confirm whether every stocktake discrepancy requires a
  verification count before closing, and whether a session may be closed with
  first counts only. The current implementation requires all first and second
  counts before close; neither count stage adjusts stock.

## Receiving, requisitions, approvals, and issuing

- `POST /api/v1/goods-received-notes` creates a draft GRN with supplier, PO,
  delivery reference, receiving store, received date, and multiple item lines.
  `POST /goods-received-notes/{id}/confirm` posts only the accepted quantity
  (`received - damaged`) to the stock ledger. PO lines are locked while posting
  and cumulative posted receipts cannot exceed ordered quantity.
- `POST /api/v1/requisitions` creates a department-scoped draft. Submit moves it
  to `Pending Approval`; requester-owned listing, detail, history, and
  cancellation are enforced on the server. Procurement can review pending
  requests, and requester self-approval is rejected.
- Approval changes only the requisition and appends an approval/audit record; it
  never changes stock. Stores can create a draft issue for an approved
  requisition. `POST /stock-issues/{id}/confirm` revalidates the remaining
  approved quantity and available balance, then posts actual issued quantities
  and ledger entries atomically. Duplicate posting and insufficient stock are
  rejected.
- A partial issue remains `Partially Issued`, with only the issued quantity
  deducted. The system does not cancel or discard unissued quantities; CLZ must
  confirm whether the remainder stays open for later issue or may be closed.
- Receiving currently records missing quantities per GRN line, permits multiple
  receipts against a PO line, and blocks cumulative receipts above the ordered
  quantity. CLZ should confirm over-delivery handling, how later deliveries
  reconcile an earlier reported shortage, and which purchase-order statuses are
  eligible for receiving. Until confirmed, the API validates supplier/PO/item
  relationships and ordered quantities but does not impose a PO-status policy.

## Procurement APIs

- `/api/v1/suppliers` supports supplier creation, search/list, detail, update,
  soft deactivation, audit history, and paginated supplier transaction history.
- `/api/v1/purchase-requests` supports draft creation, item addition, submit,
  request listing/detail, approval history, and audit history. Submitting a
  purchase request moves it to `Pending Finance Approval`; Finance decisions
  use `/purchase-requests/{id}/finance-decision` and the separate
  `expenditure_requests:review` permission. This workflow does not use or
  change departmental stock requisition approvals.
- `/api/v1/purchase-requests/{id}/quotations` records supplier quotations and
  links quote lines to request lines.
- `/api/v1/purchase-orders` supports draft creation, item addition, placement,
  detail/history, outstanding-order tracking, and purchasing commitments.
  Placement is rejected unless the linked purchase request is Finance
  approved, and placed quantities cannot exceed the approved request lines.

## Returns, transfers, quarantine, and disposal

- `/api/v1/stock-returns` records department, responsible authenticated user,
  return date, condition, item quantities, and remarks. Confirmation accepts a
  quantity per return line and posts only accepted quantities to the immutable
  ledger. Linked returns cannot exceed the original issued quantity.
- `/api/v1/stock-transfers` creates a draft and confirms it by posting paired
  source-out and destination-in ledger rows in one database transaction.
  Confirmation rechecks source balances and rejects same-location transfers.
- Mark approved quarantine destinations with `is_quarantine: true` when
  creating or updating an inventory bin location. `/api/v1/quarantine-records`
  transfers stock from its source to that bin, records a reason type, condition,
  inspection findings, and recommendation, and links the transfer ledger.
  Stock in quarantine bins is excluded from issuing and cannot be changed back
  to a regular bin while undisposed quarantine quantity remains.
- `/api/v1/disposal-requests` reserves quarantined quantities, records a request
  and its reason, and requires inspection/recommendation before approval.
  System Administrators have the initial `disposals:approve` grant; Stores can
  prepare and complete approved requests. Completion updates the quarantine
  quantity and posts negative disposal movements atomically. Disposal never
  deletes an item or its ledger history.
- Returns, transfers, quarantine moves, and disposals expose document history;
  transfer, return, and disposal documents also expose their ledger movements.
  All create, confirm, inspection, approval, and completion actions are audited.

## Reporting, audit logs, and notifications

- `GET /api/v1/reports/{report_name}` exposes `current-stock`,
  `departmental-stock`, `stock-movements`, `goods-received`, `stock-issuing`,
  `outstanding-requisitions`, `approved-rejected-requisitions`, `low-stock`,
  `stocktake-variance`, `expired-damaged-stock`, `disposals`, and
  `user-activity`.
- Reports return JSON by default. Set `format=csv`, `format=xlsx`, or
  `format=pdf` for downloads (CSV uses UTF-8 with a BOM). ReportLab and
  OpenPyXL are installed as backend dependencies. Applicable filters are
  `start_date`, `end_date`, `category_id`, `department_id`, `store_id`,
  `item_id`, and `transaction_type`; unsupported filters for a report return
  `422`. Results support `offset` and `limit` (default 10,000, maximum
  50,000); JSON includes the total matching row count. Set `export_all=true`
  for a download of all matching rows rather than a single page.
- The departmental stock report is based on posted stock issues less accepted
  returns in the selected date range. It reports net movement, not the
  department's physical on-hand balance, which the current data model does not
  track.
- `GET /api/v1/audit-logs` is read-only and filterable by date, actor, module,
  action, and record reference. CSV export requires `audit_logs:export`;
  `format=csv&export_all=true` exports all matching entries in one request.
  ordinary API routes do not permit updating or deleting audit events.
  Records include the actor, action/module, polymorphic record reference,
  before/after values, remote address, and request method/path, request ID, and
  user agent when the event came through an API request.
- `GET /api/v1/notifications` lists the authenticated user's notifications;
  `unread_only=true` filters to unread entries. `PATCH
  /api/v1/notifications/{notification_id}/read` marks an entry read and enforces
  user ownership. Requisition and approval notifications are created in the
  same database transaction as their audit event. Low-stock, expiring-item,
  pending Finance approval, and stocktake discrepancy alerts are refreshed
  from local database state when a user opens the notification list. No
  internet-connected notification provider is required.

## Database schema and migrations

The initial schema and its Mermaid entity relationship diagram are documented
in [docs/database-schema.md](docs/database-schema.md). Alembic reads
`DATABASE_URL` and the model registry in `app.db.models`. Apply the schema with:

```powershell
alembic upgrade head
```

The authentication migration creates the initial `Stores`, `Procurement`,
`Finance`, `Department User`, and `System Administrator` roles and their
least-privilege permission grants.

After applying migrations, provision the first administrator from the backend
directory. The password is requested through a hidden terminal prompt:

```powershell
python -m app.modules.identity.bootstrap_admin --username admin --email admin@example.org --display-name "System Administrator"
```

The bootstrap command only runs when no user has the System Administrator role.
Administrators can create accounts, assign predefined roles and departments,
reset passwords, and activate or deactivate accounts through the `/docs` API.
Audit records are append-only application records; administrative endpoints do
not expose an operation to edit or delete them.

For later model changes, create and review a new revision before applying it:

```powershell
alembic revision --autogenerate -m "describe schema change"
alembic upgrade head
```

Stock balance rows are maintained by PostgreSQL triggers when immutable
`stock_transactions` are inserted. Posting code must set the source document's
`posted_at` and insert its ledger rows within the same SQLAlchemy transaction.

## Module boundaries

Authentication and authorization, users, and department-scoped reads belong
to identity; inventory, categories, units, stores, and bin locations to
inventory/catalog; receiving, requisitions, approvals, issuing, returns,
transfers, stocktakes, adjustments, quarantine, and disposal to stock
operations; suppliers, purchase requests, and purchase orders to procurement;
reports to reporting; and notifications, audit logs, and system settings to
platform services. Each implemented domain owns its router, schemas, service,
and models as needed.

Department users can only read department information for departments assigned
to their account. Requisition access helpers also enforce requester ownership for department
users and approved-only visibility for Stores. New workflow audit records
include the actor, action, timestamp, and status or decision data.
