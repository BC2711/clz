# CLZ Integrated Stores Management System

Responsive React + TypeScript frontend foundation for the Conservation Lower
Zambezi stores management system.

## Run locally

Configure the API URL before starting Vite:

```powershell
Copy-Item .env.example .env.local
```

By default, `.env.example` points to the local FastAPI server at
`http://localhost:8000/api/v1`. Override `VITE_API_BASE_URL` in `.env.local`
when the backend runs elsewhere. The shared Axios client appends endpoint paths
such as `/health`; do not include an individual endpoint in the base URL.

Start the backend from `backend/` in a separate terminal, after configuring its
database and environment:

```powershell
.\.venv\Scripts\Activate.ps1
uvicorn app.main:app --reload
```

Then start the frontend from `frontend/`:

```sh
npm install
npm run dev
```

Run `npm run build` to type-check and create a production build, or `npm run lint`
to run Oxlint. With the backend running, `npm run test:api` makes an HTTP
request to the configured health endpoint. The backend allows the Vite
development origin `http://localhost:5173` by default through `CORS_ORIGINS`;
set that variable in `backend/.env` if you use a different frontend origin.
For production preparation and safe database migration, see the
[fuel deployment checklist](../backend/docs/fuel-deployment-checklist.md).

## Frontend architecture

- `src/App.tsx` configures React Router and the TanStack Query client.
- `src/components/layout/` contains the responsive application shell, sidebar,
  top navigation, profile menu, notifications panel, and breadcrumbs.
- `src/components/auth/ProtectedRoute.tsx` protects application routes and
  redirects signed-out users to `/login`.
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
- `src/pages/fuel/` contains the integrated fuel workspace, operational forms,
  dashboards, reports, and transaction history.
- `src/pages/admin/` connects supported user, inventory catalog, inventory
  settings, and audit-log screens. Pages without a corresponding backend route
  are explicitly marked as unavailable instead of using fake persistence.
- `src/context/InventoryContext.tsx`, `RequisitionContext.tsx`,
  `StocktakeContext.tsx`, and `StockAdjustmentContext.tsx` expose the existing
  API-backed query and mutation workflows.
- `src/context/AuthContext.tsx` manages the authenticated user and in-memory
  JWT session; `src/context/DemoRoleContext.tsx` uses the account's assigned
  role for existing demo UI controls.
- `src/services/api/stockOperations.ts` contains the return, transfer,
  quarantine, disposal, history, and stock-ledger API contracts.
- `src/services/api/fuel.ts` connects the fuel workspace to the fuel API and
  downloads server-generated reports.
- `src/services/api/adminUsers.ts` and `auditLogs.ts` cover account
  administration and persisted audit-log search/export.
- `src/data/` contains navigation definitions and explicitly illustrative
  dashboard, inventory, requisition, and stock transaction data.
- `src/data/reportDefinitions.ts` and `src/data/reportRows.ts` define the twelve
  report views and their presentation metadata.
- `src/services/reports/exportReport.ts` provides CSV, PDF, and XLSX downloads.
- `src/services/api/client.ts` is the shared Axios client, with normalized
  errors and `VITE_API_BASE_URL` configuration. `src/services/api/health.ts`
  and `src/components/layout/ApiConnectionStatus.tsx` provide the periodic API
  health check shown in the top bar.
- `src/services/api/login.ts` and `src/services/api/currentUser.ts` call the
  backend login and current-user endpoints.
- `src/index.css` defines Tailwind theme tokens and global styles; `src/App.css`
  contains the application component styles and responsive breakpoints.

Routes `/requisitions`, `/procurement-approvals`, and `/stock-issuing` connect to
the requisition, procurement, and stock-issue APIs. Users can build multi-item
requests, save drafts, submit them, track statuses, approve or reject requests
(with a required rejection reason), and record partial or full physical issues.
Procurement approval never changes inventory; stock is reduced only when Stores
confirms the actual quantities issued. Fully issued requests can then be
completed through the API.

Routes `/goods-receiving`, `/stock-returns`, and `/stock-transfers` connect to
the backend receiving, return, and transfer workflows. Return and transfer
records are loaded from the API; confirmations post ledger movements and
refresh inventory balances. Stock returns are linked to posted issue lines.

Routes `/stocktakes`, `/stocktakes/new`, `/stocktakes/:stocktakeId`,
`/stocktakes/:stocktakeId/blind-count`,
`/stocktakes/:stocktakeId/verify`, and
`/stocktakes/:stocktakeId/report` provide session setup, assigned counters,
progress, blind first counts, second-count verification, and reports. The blind
count screen does not display system quantities. First counts, verification
counts, history, and completion are persisted by the backend. Variance is the
second physical count minus the captured system quantity. Completing a stocktake
records a report and does not adjust an inventory balance.

Routes `/stock-adjustments`, `/stock-adjustments/new`,
`/stock-adjustments/review`, `/stock-adjustments/approvals`, and
`/stock-adjustments/history` provide separate preparation, review,
authorisation, posting, and audit-history screens. Approval records
authorisation but does not change stock. Posting requires explicit confirmation,
checks the current balance against the request's previous balance, and updates
the backend stock ledger. Supporting-document names are metadata only; files
are not uploaded.

Routes `/low-stock`, `/purchase-requests`, `/purchase-requests/new`,
`/purchase-requests/:purchaseRequestId`,
`/purchase-requests/:purchaseRequestId/finance-review`, `/purchase-orders`,
and `/purchase-orders/:purchaseOrderId` provide a replenishment report,
purchase request and Finance review screens, supplier quotations, outstanding
order tracking, and detail views. The backend provides reorder formula and
replenishment endpoints; purchase request and purchase-order transitions use
the persisted procurement API. PO tracking never confirms receipt or changes
stock; receipt processing remains separate.

Routes `/quarantine-disposal`, `/quarantine-disposal/new`, and
`/quarantine-disposal/:recordId` use the backend quarantine and disposal APIs.
Creating a quarantine record immediately moves stock to a quarantine bin;
inspection, independent disposal approval, completion, history, and stock
ledger movements are persisted by the backend.

Routes `/reports` and `/reports/:reportId` provide the twelve requested stock,
transaction, requisition, variance, quarantine/disposal, and activity reports.
Report views support search, date filters, applicable category/department/store
filters, pagination, CSV/PDF/XLSX export, and printing. Departmental stock is
limited to issued quantities because department-held balances are not present
in the sample data. Store filters are omitted where the source records do not
contain a store field. Pending receipts remain distinguishable from confirmed
receipts; reports do not imply unconfirmed stock movements.

The Fuel Management navigation opens `/fuel` and its dashboard, types, drums,
pumps, assignments, receipts, requests, approvals, issuing, vehicle and boat
registers, reconciliations, adjustments, reports, and history sections. These
screens require the fuel backend and its migrations and seed data. Navigation
and actions use the account's fuel permissions; user activity reports also
require audit-log permissions. Procurement's limited stock-report and Finance's
aggregate-usage-report permissions do not grant full operational fuel access.
Supplier selection uses the existing supplier
catalog when authorized, otherwise an existing supplier ID must be entered.
Approvals and corrections remain subject to the backend's separation-of-duties
checks. A reconciliation captures a fresh ledger snapshot before counting;
stock changes only through an approved adjustment. Dispensing drafts must be
explicitly posted, and manual measurements require a reason. Meter timestamps
include seconds and can be set to the current time explicitly.

Fuel reports are calculated by the backend, distinguish measured consumption
from fuel issued, and export the selected page as CSV, Excel, or PDF. The local
page search does not filter downloads. Report and transaction tables support
pagination; page-local search is labeled accordingly.

Routes `/users`, `/stores`, `/categories`, `/units`, `/bin-locations`,
`/settings`, and `/audit-logs` connect to backend account, inventory catalog,
inventory conventions, reorder formula, and audit APIs. Departments, role and
permission catalog editing, general settings, and backup history remain
unavailable because the backend does not expose corresponding endpoints.

The profile menu shows the authenticated user's name and assigned backend
roles, provides sign-out, and submits password changes to the backend.
Authorization is enforced by backend permissions; the UI also uses returned
permission claims to hide or disable unsupported actions.

The `/login` page validates a username or email and password, calls
`POST /api/v1/auth/login`, then retrieves the account through
`GET /api/v1/auth/me`. The bearer token is kept in memory only, attached to
Axios requests, and cleared on sign-out, expiry, or an unauthorized response.
It is not written to local or session storage; refreshing the page requires
signing in again. The backend currently issues stateless access tokens without
a revocation endpoint, so signing out clears this browser's session but does
not revoke a copied token before its expiry. Serve the frontend and API over
HTTPS in production. In-memory storage avoids persistent token exposure but
does not protect a token from same-origin script execution.

Dashboard summaries and any pages explicitly marked as illustrative may still
use sample data. Operational workflows documented above read and write through
their backend API services; API errors are shown to the user rather than
replaced with demo success states.

The API connection indicator and smoke test verify backend reachability only;
they do not replace endpoint-level authorization or workflow validation.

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
