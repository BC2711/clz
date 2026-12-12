# CLZ Integrated Stores Management System

Responsive React + TypeScript frontend foundation for the Conservation Lower
Zambezi stores management system.

## Run locally

```sh
npm install
npm run dev
```

Run `npm run build` to type-check and create a production build, or `npm run lint`
to run Oxlint.

## Frontend architecture

- `src/App.tsx` configures React Router and the TanStack Query client.
- `src/components/layout/` contains the responsive application shell, sidebar,
  top navigation, profile menu, notifications panel, and breadcrumbs.
- `src/components/ui/` contains reusable interface states.
- `src/components/inventory/` contains reusable inventory tables, filters,
  status badges, and confirmation dialogs.
- `src/components/requisitions/` contains shared requisition status and timeline
  components.
- `src/components/transactions/` contains shared stock transaction status UI.
- `src/pages/` contains the dashboard, inventory list/form/detail pages, and
  the requisition, procurement, issuing, receiving, return, and transfer pages.
- `src/pages/stocktakes/` contains session setup, blind counting, second-count
  verification, progress, and stocktake report screens.
- `src/pages/stock-adjustments/` contains adjustment preparation, review,
  approval/posting, register, and history screens.
- `src/pages/reports/` contains the report directory and filtered report views.
- `src/pages/admin/` contains user, catalog, role, permission, settings, audit,
  and backup-history screens.
- `src/context/InventoryContext.tsx` provides temporary in-memory demo edits
  for inventory item forms and validated stock deductions after physical issue.
- `src/context/RequisitionContext.tsx` manages the temporary requisition
  workflow state.
- `src/context/StockTransactionsContext.tsx` holds current-tab demo GRNs,
  returns, and transfers.
- `src/context/StocktakeContext.tsx` manages current-tab count sessions; count
  completion records results but never changes stock.
- `src/context/StockAdjustmentContext.tsx` manages temporary drafts, approvals,
  and explicit posting. Posting checks the expected previous balance.
- `src/context/DemoRoleContext.tsx` provides a selectable, in-memory role
  preview for the newly added Procurement, low-stock, quarantine, and disposal
  screens. It is not authentication or a production permission boundary.
- `src/context/ProcurementContext.tsx` manages the temporary purchase request,
  quotation, and purchase-order tracking workflows.
- `src/context/QuarantineContext.tsx` manages quarantine identification,
  confirmed transfers, inspections, disposal authorization, and final disposal
  recording without deleting inventory items.
- `src/context/AdminContext.tsx` provides temporary user, catalog, settings,
  permission, and administrative audit state.
- `src/data/` contains navigation definitions and explicitly illustrative
  dashboard, inventory, requisition, and stock transaction data.
- `src/data/reportDefinitions.ts` and `src/data/reportRows.ts` define the twelve
  reports and build their rows from the current mock contexts.
- `src/services/reports/exportReport.ts` provides CSV, PDF, and XLSX downloads.
- `src/services/api/client.ts` is the shared Axios client. Set
  `VITE_API_BASE_URL` to the backend base URL when an API is available.
- `src/index.css` defines Tailwind theme tokens and global styles; `src/App.css`
  contains the application component styles and responsive breakpoints.

Routes `/requisitions`, `/procurement-approvals`, and `/stock-issuing` provide
demo department requests, procurement decisions, and stores issuing. Users can
build multi-item requests, save drafts, submit them, track statuses, approve or
reject requests (with a required rejection reason), and record partial or full
physical issues. Procurement approval never changes inventory; stock is reduced
only when Stores confirms the actual quantities issued. Fully issued requests
can then be marked completed.

Routes `/goods-receiving`, `/stock-returns`, and `/stock-transfers` provide GRN,
department return, and location transfer forms, history lists, detail views,
validation, and explicit confirmation states. The Goods Receiving API contract
has not been provided, so new GRNs remain pending and receipt confirmation is
disabled; no receipt increases stock. Returns and transfers allow clearly
marked, current-tab demo confirmations only; they do not update stock balances.
All demo transaction records reset after reload. Sample historical transactions
are illustrative and are not applied to the initial balances.

Routes `/stocktakes`, `/stocktakes/new`, `/stocktakes/:stocktakeId`,
`/stocktakes/:stocktakeId/blind-count`,
`/stocktakes/:stocktakeId/verify`, and
`/stocktakes/:stocktakeId/report` provide session setup, assigned counters,
progress, blind first counts, second-count verification, and reports. The blind
count screen does not display system quantities. After submitting the first
count, the demo captures system balances for verification. Variance is second
physical count minus the captured system quantity. Completing a stocktake
records a report only and never adjusts an inventory balance.

Routes `/stock-adjustments`, `/stock-adjustments/new`,
`/stock-adjustments/review`, `/stock-adjustments/approvals`, and
`/stock-adjustments/history` provide separate preparation, review,
authorisation, posting, and audit-history screens. Approval records
authorisation but does not change stock. Posting requires an explicit
confirmation, checks that the current balance still matches the request's
previous balance, and only then updates the current-tab demo inventory.
Approver-name matching and all stock-control records are illustrative client
behavior, not production authorisation or persistence. Supporting document
names can be selected in the form but are not uploaded or persisted. Seeded
stocktake and adjustment history is illustrative and does not change initial
inventory balances.

Routes `/low-stock`, `/purchase-requests`, `/purchase-requests/new`,
`/purchase-requests/:purchaseRequestId`,
`/purchase-requests/:purchaseRequestId/finance-review`, `/purchase-orders`,
and `/purchase-orders/:purchaseOrderId` provide a replenishment report,
purchase request and Finance review screens, supplier quotations, outstanding
order tracking, and detail views. Low stock is determined by
`currentQuantity <= minimumLevel`; suggested reorder quantities remain unset
because CLZ has not confirmed a formula. Purchase request status changes and
order tracking are in-memory demo behavior. The illustrative request sequence
is Draft → Finance review → Procurement decision and is not established CLZ
policy. PO tracking never confirms receipt or changes stock; receipt processing
remains separate.

Routes `/quarantine-disposal`, `/quarantine-disposal/new`, and
`/quarantine-disposal/:recordId` provide an explicit identification, confirmed
quarantine transfer, inspection, approval, and final disposal-record flow.
Confirming transfer reduces available inventory and records the held quantity
in the quarantine register. Disposal authorization alone does not close that
record; the authorized final-record step is distinct. Inventory records are
never deleted as a substitute for disposal. Seeded quarantine examples have
not applied to starting balances. New records and actions are temporary
current-tab demos, not API transactions or production authorization.

Routes `/reports` and `/reports/:reportId` provide the twelve requested stock,
transaction, requisition, variance, quarantine/disposal, and activity reports.
Report views support search, date filters, applicable category/department/store
filters, pagination, CSV/PDF/XLSX export, and printing. Departmental stock is
limited to issued quantities because department-held balances are not present
in the sample data. Store filters are omitted where the source records do not
contain a store field. Pending receipts remain distinguishable from confirmed
receipts; reports do not imply unconfirmed stock movements.

Routes `/users`, `/departments`, `/roles`, `/permissions`, `/stores`,
`/categories`, `/units`, `/bin-locations`, `/settings`, `/audit-logs`, and
`/backups` provide administration screens. User, catalog, settings, and
permission changes are temporary demo state and appear in the in-memory audit
view for the current tab. Backup history is illustrative and read-only; no
backup operation is connected.

The profile menu previews the Stores, Procurement, Finance, Department User,
and System Administrator roles. Navigation, route checks, and action guards
are UI demonstrations only. They are not authentication or a production
security boundary; the backend must enforce identity and permissions, and
persist complete audit records, before deployment. `inventory:view` is separate
from `inventory:manage`; only System Administrator has item create/edit
permission by default in the demo role matrix.

Dashboard figures, inventory records, requisitions, and notification examples
are illustrative mock data and are labeled as such. Inventory edits and
requisition workflow actions only update temporary in-memory demo state in the
current tab. They are not sent to an API and reset after reload. Other module
routes show an honest “not connected” state until their backend data and
workflows are defined.

The dashboard date, category, and store filters recalculate the displayed sample
summaries and sections; its search filters dashboard table rows. Summary cards
and table actions link to their corresponding modules. The stock valuation card
is controlled by `stockValuationEnabled` and is enabled only for this demo
dataset. No live API data is combined with the mock records.

Recharts powers the dashboard visualizations. React Hook Form and Zod validate
inventory item forms, including part-number uniqueness. Inventory CSV export,
browser printing, filters, sorting, pagination, and sample item histories
operate on the illustrative dataset. No additional stock control rules are
assumed.
