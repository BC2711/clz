# Fuel management database

Fuel stock is separate from the Stores stock ledger. `fuel_stock_movements` is
the authoritative fuel balance: sum its signed litres per storage unit. Do not
post the same physical receipt to both ledgers. Procurement links are references,
not automatic transfers or accounting integration.

```mermaid
erDiagram
    USERS ||--o{ FUEL_REQUESTS : requests_or_decides
    DEPARTMENTS ||--o{ FUEL_ASSETS : owns
    DEPARTMENTS ||--o{ FUEL_REQUESTS : requests
    SUPPLIERS o|--o{ FUEL_RECEIPTS : supplies
    PURCHASE_ORDERS o|--o{ FUEL_RECEIPTS : references
    GOODS_RECEIVED_NOTES o|--o{ FUEL_RECEIPTS : references
    FUEL_TYPES ||--o{ FUEL_STORAGE_UNITS : contains
    FUEL_TYPES ||--o{ FUEL_REQUESTS : requested
    FUEL_PUMPS ||--o{ FUEL_PUMP_ASSIGNMENTS : history
    FUEL_STORAGE_UNITS ||--o{ FUEL_PUMP_ASSIGNMENTS : serves
    FUEL_ASSETS ||--o{ FUEL_REQUESTS : consumes
    FUEL_RECEIPTS ||--|{ FUEL_RECEIPT_LINES : allocates
    FUEL_STORAGE_UNITS ||--o{ FUEL_RECEIPT_LINES : receives
    FUEL_REQUESTS ||--o{ FUEL_ISSUES : authorizes
    FUEL_ISSUES ||--|{ FUEL_ISSUE_LINES : dispenses
    FUEL_STORAGE_UNITS ||--o{ FUEL_ISSUE_LINES : supplies
    FUEL_PUMP_ASSIGNMENTS o|--o{ FUEL_ISSUE_LINES : used
    FUEL_PUMP_ASSIGNMENTS ||--o{ FUEL_METER_READINGS : measured
    FUEL_ISSUE_LINES o|--o{ FUEL_METER_READINGS : records
    FUEL_STORAGE_UNITS ||--o{ FUEL_RECONCILIATIONS : counted
    FUEL_RECONCILIATIONS o|--o{ FUEL_ADJUSTMENTS : explains
    FUEL_STORAGE_UNITS ||--o{ FUEL_ADJUSTMENTS : adjusts
    FUEL_STORAGE_UNITS ||--o{ FUEL_STOCK_MOVEMENTS : balance
    FUEL_RECEIPT_LINES o|--o| FUEL_STOCK_MOVEMENTS : source
    FUEL_ISSUE_LINES o|--o| FUEL_STOCK_MOVEMENTS : source
    FUEL_ADJUSTMENTS o|--o| FUEL_STOCK_MOVEMENTS : source
    FUEL_STOCK_MOVEMENTS ||--o| FUEL_REVERSALS : original
    FUEL_REVERSALS o|--o| FUEL_STOCK_MOVEMENTS : source
```

Diesel and petrol are seeded; storage capacity remains null until both verifier
and verification time are recorded. Unknown meter types are explicitly marked
`unknown`. Pump assignments are half-open intervals `[starts_at, ends_at)`; a
null end is open-ended. PostgreSQL prevents overlapping assignments per pump.
Fuel quantities and readings use `NUMERIC(20, 6)`.

PostgreSQL validates each movement against a posted source, locks the storage
unit while checking the ledger balance, prevents negative balances and verified
capacity overflows, and rejects edits or deletes of ledger rows. A reversal is
an approved, posted document linked to one original movement; its movement must
exactly negate the original. Finalized source documents and posted lines are
protected. Meter readings are immutable.
Reconciliation measurements are also immutable; record a new count to correct one.

Storage and pump APIs are available under `/api/v1/fuel`: `/types`,
`/storage-units`, `/storage-units/{id}/movements`, `/pumps`,
`/pumps/{id}/assignments`, and `/pumps/{id}/readings`. List endpoints accept
`offset` and `limit`. Stores and System Administrator initially receive
`fuel:read` and `fuel:manage`; role grants remain configurable.

Use `POST /types` to register fuel types and `POST` to register storage units,
pumps, assignments and readings; use
`PATCH` on a storage unit or pump to update its details or `is_active` status.
Close an open assignment with `POST /pumps/{pump_id}/assignments/{id}/close`.
Readings and assignments require timezone-aware timestamps. A meter type
change requires `meter_change_reason`. The meter-reading response includes the
configuration snapshot and `delta_litres`, which is null when no reliable
comparison exists.

Capacity entered through the API is recorded as verified by the authenticated
user at the time of entry. A pump remains restricted to one fuel type across
its assignment history. Receipt allocations cannot mix fuel types. PostgreSQL
also rejects deletion of assignments and issuing through inactive equipment
or an ineffective assignment. The migration stops for review if existing
assignment or receipt history already mixes fuel types.

Readings are chronological. Cumulative meters require matching opening and
closing readings; the difference must equal the issued litres. A resettable
meter's issue closing reading is the volume for that issue, not a difference
from the previous issue. Standalone decreases require a recorded reset with a
reason; no rollover amount is inferred. Unknown meters have no calculated
delta and require manual measurement with a reason. Changes and readings are
audited. Older readings created before the pump-management migration retain an
unknown configuration snapshot.

`/receipts` creates a draft with a supplier, delivery reference, fuel type,
quantity and drum allocations. `POST /receipts/{id}/post` posts all allocations
atomically. The database additionally checks completeness at transaction
commit. Reposting is rejected; client transaction IDs support safe retries of
receipt creation as described in [fuel-offline-sync.md](fuel-offline-sync.md).

`/assets` registers vehicles and boats. Department users submit `/requests`
for their own departments; an authorized reviewer decides them via
`/requests/{id}/decision`. Requesters can list and view their own requests;
reviewers and Stores can list requests and filter by `status`, including
`approved`. Submission and decision trigger the existing notification and
audit mechanisms. New submissions include `submitted_at`; older records
without a reliably recorded submission time retain a null value. Procurement
approval does not change stock. No approval-limit policy currently exists in
CLZ, so no additional fuel-specific limit is imposed.

New vehicle records require a department, description (`name`) and
`registration_number`; boats require a department, description and
`boat_identifier`, with an optional `engine_identifier`. Use
`PATCH /assets/{id}` to update details or deactivate an asset. Historical
assets retain null identifiers until explicitly updated. Inactive assets
cannot receive new requests or issues. A vehicle issue may record an odometer
reading; a boat issue may record engine hours.

`GET /assets/{id}/issues` returns posted issue history, including driver or
operator, route, purpose, readings, issued litres and separately reversed
litres. These are **not consumption figures**.
`POST /assets/{id}/consumption` records independently measured litres,
an odometer or engine-hour interval, dates, fuel type and an evidence
reference. Its response calculates litres per 100 km for vehicles or litres
per engine hour for boats, rounded to four decimal places. The application
records the supplied evidence but does not independently verify it. Each
measurement is an immutable individual observation; overlapping observations
are not automatically combined or inferred from fuel issues.
`GET /assets/{id}/consumption` lists those measurements and rates. Recording
consumption does not change drum balances.

Stores create `/issues` with a driver or operator, add `/issues/{id}/lines`
with a drum and pump assignment, record pump readings where applicable, then
confirm via `/issues/{id}/post`. `GET /issues/{id}` includes the approved
request, pump, meter configuration snapshot and readings. Posted issues cannot
exceed available stock or the remaining approved quantity. A draft can be
cancelled with a reason via `/issues/{id}/cancel`; posted movements instead
require an independently approved reversal.

Existing issues are preserved without inventing operators or meter
configuration snapshots. Old drafts missing those details must be cancelled
and recreated before posting. The dispensing migration refuses to discard
recorded operator or meter snapshot data on downgrade.

`/adjustments` submits openings, adjustments, losses or spillage;
`/reversals` submits a reversal of one movement. A different user with
`fuel:approve_corrections` approves or rejects via `/{id}/decision`.
Approval posts the correction and ledger entry together. Openings must be the
first movement for a drum. Movement history exposes source references, type,
actor and before/after balances.

For a physical count, first retrieve the drum's `balance_litres` and
`ledger_entries_count`. Physically count the drum after obtaining that snapshot,
then `POST /reconciliations` with the measured litres, count time, and
`expected_ledger_entries` from the snapshot. The service locks the drum and
rejects the submission if any ledger movement occurred since that snapshot.
The immutable submission records the system balance, counter, time and
`variance_litres` (physical minus system). A nonzero variance requires notes
and is submitted for investigation; submitting it does not change stock.
List or inspect counts with `GET /reconciliations` and
`GET /reconciliations/{id}`. The system cannot independently verify when the
physical count occurred or prevent unrecorded physical movements.

After investigation, submit a linked `/adjustments` document with the
reconciliation ID, a reason and the exact nonzero variance. Use `loss` or
`spillage` for those negative variances and `adjustment` for meter or other
count differences and corrections. Only one non-rejected adjustment may be
linked to a count. A separate authorized approver must approve it; before
posting, the service again rejects it if any ledger movement has occurred
since the count. Reject a stale adjustment and record a new count. Posted
adjustments are corrected through the existing approved reversal workflow.
Historical counts without a ledger snapshot cannot support linked adjustments,
including approval of previously submitted ones; record a fresh count instead.

`PATCH /types/{id}/threshold` configures or clears a per-drum default for a
fuel type. A drum's `low_stock_threshold_litres` overrides that default; clear
the drum value to inherit it. Drum responses expose the effective threshold
and `is_low_stock`, which is true when the balance is at or below it. A null
effective threshold disables the indicator. These are per-drum indicators,
not aggregate fuel-type stock alerts.

`GET /dashboard` returns current diesel and petrol balances, all drum balances,
active equipment counts, low-stock alerts, submitted request count and the ten
most recent ledger movements. Received and issued totals are lifetime gross
quantities; separate net totals account for approved reversals. Inactive drums
remain in balances, but do not produce low-stock alerts.

`GET /reports/{name}` supports `format=json|csv|xlsx|pdf` and database-level
pagination with `offset` and `limit` (default 100, maximum 5,000). Exports
contain the requested page, with the total and pagination in response headers;
request subsequent pages for a larger export. CSV and XLSX use the existing
formula-injection protections. Fuel XLSX decimal values are text so that
quantities are not rounded to Excel's floating-point precision.
XLSX exports reject values exceeding Excel's cell length limit rather than
truncating them; use CSV or PDF for those records.

Available names are `receipts`, `issues`, `daily-issues`, `weekly-issues`,
`monthly-issues`, `stock`, `drum-movements`, `departmental-usage`,
`vehicle-issues`, `vehicle-consumption`, `boat-issues`, `boat-consumption`,
`reconciliations`, `variances`, `adjustments`, and `user-activity`.
Issue and receipt rows represent posted ledger allocations, not drafts.
Issue summaries and departmental usage are **fuel issued**, not consumption.
They include gross, reversed and net issued litres; reversal quantities are
as of the inclusive report end date, or current if no end date is provided.
Daily, weekly and monthly issue totals group by fuel type; weeks start Monday.
Consumption reports use only independently recorded measured consumption,
never fuel issues. Their date is the measurement period end; the evidence is
user-supplied. Filtering them by department uses the asset's current
department, not a historical department snapshot.

Date ranges are inclusive UTC calendar dates. Receipts filter on delivery
time, issues on issue time, movements and adjustments on ledger time, counts
on count time, and activity on audit time. Stock is a current snapshot and
does not accept date filters. Fuel type and drum filters apply to receipts,
issues, stock, movements, reconciliations, variances and adjustments.
Department and asset filters apply to issues and consumption; consumption
does not support a drum filter because measurements are not linked to drums.
The activity report accepts only dates. Unsupported filters return an error
rather than being silently ignored.

Dashboard and general report access require `fuel:read` or `fuel:manage`.
`fuel:stock_read` permits the stock report only, while
`fuel:usage_reports_read` permits daily, weekly, monthly and departmental
aggregate issue reports. User activity additionally requires `audit_logs:read`,
and its exports require `audit_logs:export`; its entries include fuel approval
decision audit details. Report generation and denied audit-report access are
audited.

The report UI exports all records matching the server-side filters, up to 5,000
rows. Refine filters for larger reports. Its local page search applies only to
the current page and must be cleared before export. API clients may set
`require_complete=true` for a non-JSON export to reject truncated results;
without it the existing offset/limit export behavior is unchanged.

The application posts source documents and movements in one transaction.
Unlike receipts, the database does not independently check completeness of
all other posted documents. Linked Stores receipts require an explicit
accounting process to prevent double counting. SQLite tests do not exercise
PostgreSQL triggers.

Migration `20261217_0011` refuses to upgrade if fuel movements or posted
receipts already exist: historical snapshots must first be reconstructed and
verified, not guessed. Existing draft receipts without delivery details cannot
be posted by the new workflow. The migration also refuses to downgrade while
new ledger data exists.
The submission-time migration refuses downgrade when submission times exist.
The asset migration refuses downgrade while new identifiers or consumption
measurements exist.
The reconciliation migration refuses downgrade if count snapshots or type
thresholds exist. It also requires existing data to have at most one
non-rejected adjustment per reconciliation; review any conflicts before
upgrading.

The migration refuses to downgrade while fuel records exist. Back up and plan
any data removal separately; downgrading an empty fuel schema removes its
seeded fuel types. The pump-management downgrade also refuses to discard
recorded readings or serial numbers; permission records remain in place.

PostgreSQL tests use `FUEL_TEST_DATABASE_URL` only when explicitly supplied and
require an isolated, migrated database named `clz_fuel_test_*`. Never point them
at an application or shared database.
