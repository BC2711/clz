# CLZ database schema

The initial schema is a UUID-keyed PostgreSQL relational model split by domain
under `app/modules`. `alembic upgrade head` applies the initial revision.
`app.db.models` imports each domain model so Alembic sees all metadata.

## Entity relationship diagram

```mermaid
erDiagram
    users {
        uuid id PK
        string username UK
        string email
        string password_hash
    }
    roles {
        uuid id PK
        string code UK
        string name
    }
    permissions {
        uuid id PK
        string code UK
    }
    user_roles {
        uuid id PK
        uuid user_id FK
        uuid role_id FK
    }
    role_permissions {
        uuid id PK
        uuid role_id FK
        uuid permission_id FK
    }
    departments {
        uuid id PK
        string code UK
        string name
    }
    user_departments {
        uuid id PK
        uuid user_id FK
        uuid department_id FK
    }
    categories {
        uuid id PK
        uuid parent_id FK
        string code UK
        boolean is_active
    }
    units {
        uuid id PK
        string code UK
        boolean is_active
    }
    items {
        uuid id PK
        string part_number UK
        uuid category_id FK
        uuid unit_id FK
        uuid supplier_id FK
        decimal minimum_stock_level
        decimal maximum_stock_level
        date expiry_date
    }
    stores {
        uuid id PK
        string code UK
    }
    bin_locations {
        uuid id PK
        uuid store_id FK
        string code
        boolean is_quarantine
    }
    stock_balances {
        uuid id PK
        uuid item_id FK
        uuid store_id FK
        uuid bin_location_id FK
        decimal quantity_on_hand
    }
    stock_transactions {
        uuid id PK
        string movement_type
        uuid item_id FK
        uuid store_id FK
        uuid bin_location_id FK
        decimal quantity_delta
        decimal previous_balance
        decimal new_balance
        string reference_number
    }
    requisitions {
        uuid id PK
        string reference UK
        uuid requested_by_id FK
        uuid department_id FK
    }
    requisition_items {
        uuid id PK
        uuid requisition_id FK
        uuid item_id FK
        decimal quantity_requested
    }
    approval_records {
        uuid id PK
        uuid requisition_id FK
        uuid purchase_request_id FK
        uuid purchase_order_id FK
        uuid approver_id FK
    }
    stock_issues {
        uuid id PK
        string reference UK
        uuid requisition_id FK
        uuid department_id FK
        timestamptz posted_at
    }
    stock_issue_items {
        uuid id PK
        uuid stock_issue_id FK
        uuid requisition_item_id FK
        uuid item_id FK
        uuid store_id FK
        uuid bin_location_id FK
        decimal quantity_issued
    }
    suppliers {
        uuid id PK
        string code UK
        string name
    }
    purchase_requests {
        uuid id PK
        string reference UK
        uuid requested_by_id FK
        uuid department_id FK
    }
    purchase_request_items {
        uuid id PK
        uuid purchase_request_id FK
        uuid item_id FK
        decimal quantity_requested
        decimal estimated_unit_price
        string currency_code
    }
    purchase_orders {
        uuid id PK
        string reference UK
        uuid supplier_id FK
        uuid purchase_request_id FK
    }
    purchase_order_items {
        uuid id PK
        uuid purchase_order_id FK
        uuid item_id FK
        decimal quantity_ordered
        decimal unit_price
        string currency_code
    }
    goods_received_notes {
        uuid id PK
        string reference UK
        uuid supplier_id FK
        uuid purchase_order_id FK
        uuid receiving_store_id FK
        timestamptz posted_at
    }
    goods_received_items {
        uuid id PK
        uuid goods_received_note_id FK
        uuid purchase_order_item_id FK
        uuid item_id FK
        uuid receiving_store_id FK
        uuid bin_location_id FK
        decimal quantity_ordered
        decimal quantity_delivered
        decimal quantity_accepted
        decimal quantity_rejected
        decimal quantity_missing
    }
    stock_returns {
        uuid id PK
        string reference UK
        uuid stock_issue_id FK
        timestamptz posted_at
    }
    stock_return_items {
        uuid id PK
        uuid stock_return_id FK
        uuid stock_issue_item_id FK
        uuid item_id FK
        uuid store_id FK
        uuid bin_location_id FK
        decimal quantity_returned
        decimal quantity_accepted
    }
    stock_transfers {
        uuid id PK
        string reference UK
        timestamptz posted_at
    }
    stock_transfer_items {
        uuid id PK
        uuid stock_transfer_id FK
        uuid item_id FK
        uuid from_store_id FK
        uuid from_bin_location_id FK
        uuid to_store_id FK
        uuid to_bin_location_id FK
        decimal quantity_transferred
    }
    stocktakes {
        uuid id PK
        string reference UK
        uuid store_id FK
        string status
    }
    stocktake_categories {
        uuid id PK
        uuid stocktake_id FK
        uuid category_id FK
    }
    stocktake_counters {
        uuid id PK
        uuid stocktake_id FK
        uuid user_id FK
    }
    stocktake_counts {
        uuid id PK
        uuid stocktake_id FK
        uuid store_id FK
        uuid item_id FK
        uuid bin_location_id FK
        decimal quantity_expected
        decimal quantity_counted
        uuid assigned_counter_id FK
        decimal quantity_verified
        uuid verified_by_id FK
    }
    stock_adjustments {
        uuid id PK
        uuid item_id FK
        uuid store_id FK
        uuid bin_location_id FK
        decimal quantity_delta
        decimal previous_balance
        decimal proposed_balance
        string status
        uuid approved_by_id FK
        timestamptz approved_at
        timestamptz posted_at
    }
    quarantine_records {
        uuid id PK
        uuid item_id FK
        uuid store_id FK
        uuid bin_location_id FK
        string reason_type
        decimal quantity_quarantined
    }
    disposal_requests {
        uuid id PK
        string reference UK
        timestamptz posted_at
    }
    disposal_items {
        uuid id PK
        uuid disposal_request_id FK
        uuid quarantine_record_id FK
        uuid item_id FK
        uuid store_id FK
        uuid bin_location_id FK
        decimal quantity_to_dispose
    }
    disposal_approvals {
        uuid id PK
        uuid disposal_request_id FK
        uuid approver_id FK
    }
    audit_logs {
        uuid id PK
        uuid actor_id FK
        string module
        string action
        string entity_type
        uuid entity_id
        json before_data
        json after_data
        json request_metadata
    }
    notifications {
        uuid id PK
        uuid user_id FK
        string notification_type
        string dedupe_key
        timestamptz read_at
    }
    system_settings {
        uuid id PK
        string key UK
        json value
    }
    backup_logs {
        uuid id PK
        uuid initiated_by_id FK
        string status
    }

    users ||--o{ user_roles : receives
    roles ||--o{ user_roles : assigned
    roles ||--o{ role_permissions : grants
    permissions ||--o{ role_permissions : included
    users ||--o{ user_departments : belongs_to
    departments ||--o{ user_departments : has
    categories o|--o{ categories : parent_of
    categories o|--o{ items : classifies
    units ||--o{ items : measures
    suppliers o|--o{ items : preferred_supplier
    stores ||--o{ bin_locations : contains
    items ||--o{ stock_balances : balanced
    stores ||--o{ stock_balances : holds
    bin_locations o|--o{ stock_balances : locates
    items ||--o{ stock_transactions : moved
    stores ||--o{ stock_transactions : movement_store
    bin_locations o|--o{ stock_transactions : movement_bin
    users o|--o{ stock_transactions : responsible_actor
    departments ||--o{ requisitions : requested_for
    users ||--o{ requisitions : requests
    requisitions ||--o{ requisition_items : contains
    items ||--o{ requisition_items : requested
    requisitions o|--o{ approval_records : approved_by
    purchase_requests o|--o{ approval_records : approved_by
    purchase_orders o|--o{ approval_records : approved_by
    users ||--o{ approval_records : approves
    requisitions o|--o{ stock_issues : fulfilled_by
    departments ||--o{ stock_issues : issued_for
    users ||--o{ stock_issues : issues
    stock_issues ||--o{ stock_issue_items : contains
    requisition_items o|--o{ stock_issue_items : fulfilled
    items ||--o{ stock_issue_items : issued
    stores ||--o{ stock_issue_items : issue_store
    bin_locations o|--o{ stock_issue_items : issue_bin
    suppliers ||--o{ purchase_orders : supplies
    purchase_requests o|--o{ purchase_orders : sourced_from
    users ||--o{ purchase_requests : requests
    departments o|--o{ purchase_requests : requests_for
    purchase_requests ||--o{ purchase_request_items : contains
    items o|--o{ purchase_request_items : requested
    purchase_orders ||--o{ purchase_order_items : contains
    items o|--o{ purchase_order_items : ordered
    suppliers ||--o{ goods_received_notes : delivered_by
    purchase_orders o|--o{ goods_received_notes : received_against
    stores ||--o{ goods_received_notes : receives_into
    purchase_order_items ||--o{ goods_received_items : received_against
    goods_received_notes ||--o{ goods_received_items : contains
    items ||--o{ goods_received_items : received
    bin_locations o|--o{ goods_received_items : received_bin
    stock_issues o|--o{ stock_returns : returned_from
    stock_returns ||--o{ stock_return_items : contains
    stock_issue_items o|--o{ stock_return_items : return_against
    items ||--o{ stock_return_items : returned
    stores ||--o{ stock_return_items : return_store
    bin_locations o|--o{ stock_return_items : return_bin
    stock_transfers ||--o{ stock_transfer_items : contains
    items ||--o{ stock_transfer_items : transferred
    stores ||--o{ stock_transfer_items : transfer_source
    stores ||--o{ stock_transfer_items : transfer_destination
    bin_locations o|--o{ stock_transfer_items : source_bin
    bin_locations o|--o{ stock_transfer_items : destination_bin
    stores ||--o{ stocktakes : counted_at
    stocktakes ||--o{ stocktake_categories : category_scope
    categories ||--o{ stocktake_categories : selected_for_count
    stocktakes ||--o{ stocktake_counters : assigned_counters
    users ||--o{ stocktake_counters : counts
    stocktakes ||--o{ stocktake_counts : contains
    items ||--o{ stocktake_counts : counted
    bin_locations o|--o{ stocktake_counts : count_bin
    users o|--o{ stocktake_counts : assigned_counter
    users o|--o{ stocktake_counts : verifies
    items ||--o{ stock_adjustments : adjusted
    stores ||--o{ stock_adjustments : adjustment_store
    bin_locations o|--o{ stock_adjustments : adjustment_bin
    items ||--o{ quarantine_records : quarantined
    stores ||--o{ quarantine_records : quarantine_store
    bin_locations o|--o{ quarantine_records : quarantine_bin
    disposal_requests ||--o{ disposal_items : contains
    quarantine_records o|--o{ disposal_items : disposed_from
    items ||--o{ disposal_items : disposed
    stores ||--o{ disposal_items : disposal_store
    bin_locations o|--o{ disposal_items : disposal_bin
    disposal_requests ||--o{ disposal_approvals : reviewed
    users ||--o{ disposal_approvals : approves
    users ||--o{ audit_logs : acts
    users ||--o{ notifications : receives
    users ||--o{ backup_logs : initiates

    goods_received_items o|--o{ stock_transactions : receipt_ledger
    stock_issue_items o|--o{ stock_transactions : issue_ledger
    stock_return_items o|--o{ stock_transactions : return_ledger
    stock_transfer_items o|--o{ stock_transactions : two_transfer_entries
    stock_adjustments o|--o{ stock_transactions : adjustment_ledger
    disposal_items o|--o{ stock_transactions : disposal_ledger
```

Audit columns `created_by_id` and `updated_by_id` on audited records also
reference `users.id`. `audit_logs.entity_id` is intentionally polymorphic; its
entity type is recorded alongside it rather than using an unenforceable
cross-table foreign key. Audit records include the request method, path,
request ID, and user agent where the event was generated by an API request.
Audit read APIs do not expose update or delete operations. Notification
deduplication is scoped to the recipient and `dedupe_key`; a null key is
permitted for non-deduplicated messages.

## Stock ledger guarantees

- `stock_transactions.quantity_delta` is signed. Receipts increase stock;
  issues and disposals decrease it. A transfer has exactly one source-side
  negative row and one destination-side positive row per transfer item.
- The database validates each ledger row against its source line's item,
  location, and quantity. Source references are foreign keys, with one source
  per ledger row and uniqueness preventing duplicate postings.
- Deferred PostgreSQL constraint triggers require posted receipt, issue,
  return, transfer, adjustment, and disposal documents to have the matching
  ledger entries in the same commit. `posted_at` is the posting marker; status
  vocabularies remain application-defined.
- An insert trigger locks the item row, applies the signed delta to
  `stock_balances`, and rejects a negative result. The ledger row and balance
  update therefore commit or roll back together. The item lock serializes
  concurrent first movements for the same item.
- Direct balance writes and ledger updates/deletes are rejected. Referenced
  source lines cannot be edited or deleted after posting. Foreign keys use
  restrictive deletes to preserve historical references.
- Balances are keyed by item/store/bin. Bin/store composite foreign keys
  prevent assigning a bin to a different store. Bin is nullable for inventory
  not assigned to a specific bin.

## Decisions for CLZ confirmation

The source requirements are proposals and identify several policies for later
approval. The schema deliberately does not constrain status/approval
vocabularies. Confirm at least:

- The supported status transitions, approver roles, approval sequence, and
  whether purchase-order approval is required.
- Quantity precision and rounding. Quantities use `NUMERIC(20, 6)` for now;
  confirm the maximum required fractional precision for litres and other units.
- How opening balances are imported and authorized. The balance table is
  ledger-derived, so opening quantities need an approved source transaction.
- Whether quarantined stock is part of on-hand balances, unavailable stock, or
  a separate balance class. Quarantine records do not currently move balances.
- The distinction between total returned quantity and quantity accepted back
  into stock. Only `quantity_accepted` creates a positive return movement.
- Whether rejected/damaged receipts and returns require quarantine records and
  how those records are released or disposed.
- Whether transfers can be partial or in-transit. A posted transfer currently
  requires its outgoing and incoming ledger entries atomically.
- Whether stocktake counts generate adjustments automatically or require
  approval, and whether batch, serial, or expiry tracking is needed by item.
- Currency codes, exchange-rate handling, and whether purchase line prices are
  required. Price and currency are optional together per line; the schema does
  not prescribe a supported currency list or exchange-rate policy.
- Whether an accepted-plus-rejected receipt quantity may exceed the delivered
  amount; the current constraint prevents it while allowing short delivery.
- User identity rules, role/permission ownership, and archival/retention policy.
