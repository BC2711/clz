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

This migration provides **database structure**, not API endpoints or posting
services. Future services must atomically set document status and insert all
corresponding movements, authorize users and departments, enforce separation
of duties, validate requested versus issued quantities and meter readings,
check assignment effectiveness, and implement idempotent retry handling. The
database does not guarantee that a posted document has all its movements.
Audit events and notifications must be recorded through existing services.
Linked Stores receipts require an explicit accounting process to prevent double
counting. SQLite tests do not exercise PostgreSQL triggers.

The migration refuses to downgrade while fuel records exist. Back up and plan
any data removal separately; downgrading an empty fuel schema removes its
seeded fuel types.

PostgreSQL tests use `FUEL_TEST_DATABASE_URL` only when explicitly supplied and
require an isolated, migrated database named `clz_fuel_test_*`. Never point them
at an application or shared database.
