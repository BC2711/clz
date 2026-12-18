# Fuel module test report

Date: 2026-12-18. **Release decision: not production-ready or deployed.**
This report distinguishes automated checks from operational acceptance; a
passing isolated test is not a production deployment or CLZ sign-off.

## Environment and evidence

- Fresh disposable PostgreSQL 19 database, migrated from empty to Alembic
  `20261218_0016`; backend automated API tests use isolated SQLite fixtures,
  while the PostgreSQL tests explicitly use the disposable database.
- A custom-format dump of the isolated database was restored into a separate
  empty database in the disposable cluster. The restored revision was
  `20261218_0016` and both seeded fuel types were present. This does not
  replace restoring and validating the actual target backup.
- `backend`: `python -m pytest -q`, with `FUEL_TEST_DATABASE_URL` and
  `DATABASE_URL` pointing only to that database: **99 passed, 1 failed**.
  The failure was a consistency test that omitted migration `20261218_0016`
  from its expected grants. The test was corrected and its focused rerun
  passed; the complete suite was not rerun after that correction.
- `frontend`: `npm run build`, `npm run lint`, and `npm run test:exports`
  passed. Lint reported one existing unrelated warning in
  `InventoryListPage.tsx`. The export client tests use a mock adapter and cover
  Stores exports, not real fuel browser downloads.
- The new independent asset-history and concurrent-issue tests passed together
  (2 tests), as did the separately rerun asset-consumption test. The corrected
  RBAC migration-grant consistency test passed in a focused rerun.
  `ruff format --check` and `ruff check` passed for the three changed test files.
- On the same host, the frontend, API readiness endpoint and CORS preflight
  returned HTTP 200 on the selected network interface. An integrated browser
  signed in using seven synthetic isolated-database accounts and opened fuel
  navigation for Stores, Procurement, Finance, Department User, System
  Administrator and two custom read-only management/auditor configurations.
  This is a navigation smoke test, not a complete role/permission acceptance
  test. No second device or external LAN path was tested.
- A prior isolated SQLite browser smoke test created a drum, posted a 100 L
  receipt, checked the dashboard and count, and observed CSV/XLSX/PDF report
  responses. It is not a production or complete browser end-to-end test.

## Requested workflow coverage

The following references are automated tests in
[`test_fuel_api.py`](../tests/test_fuel_api.py) (API/SQLite) and
[`test_fuel_database.py`](../tests/test_fuel_database.py) (PostgreSQL), unless
otherwise noted. Results are limited to the cases actually asserted.

| # | Workflow | Evidence / limitation |
|---|---|---|
| 1 | Fuel type registration | **Not available**: diesel and petrol are seeded; no registration endpoint or UI. PostgreSQL seed test checks initial types. |
| 2 | Drum registration | API storage permissions, capacity, balance and history test. |
| 3 | Pump registration | API assignment and meter tests register pumps. |
| 4 | Pump-to-drum assignment | API assignment history and PostgreSQL non-overlap tests. |
| 5 | Receipt posting | API receipt atomicity test and PostgreSQL serialized receipt posting test. |
| 6 | Multi-drum allocation | API receipt posting test. |
| 7 | Request submission | API request approval and issue workflow test. |
| 8 | Approval and rejection | API request review authorization, history and notifications test; PostgreSQL concurrent decisions test. |
| 9 | Dispensing | API request approval and issue workflow and PostgreSQL opening, issue and reversal test. |
| 10 | Cumulative meter | API meter issue matching and PostgreSQL meter validation tests. |
| 11 | Resettable meter | API resettable dispensing and PostgreSQL resettable issue tests. |
| 12 | Manual entry and reasons | API issue workflow and schema validation tests. |
| 13 | Vehicle and boat histories | API independent histories and separate measured consumption tests. |
| 14 | Reconciliation | API reconciliation and stale-count tests; PostgreSQL stale-posting test. |
| 15 | Adjustment approval | API reconciliation approval and independently approved corrections tests. |
| 16 | Low-stock alerts | API reconciliation and thresholds test. |
| 17 | Reports and exports | API report assertions and CSV/XLSX/PDF checks in issue, consumption and reconciliation tests; selected paginated page only. Full browser download and every report/filter combination were not independently tested. |
| 18 | Permissions and audit | API authentication, limited-report, self-review denial and correction tests; PostgreSQL seeded grants test; browser role navigation smoke above. Complete CLZ policy and every custom grant remain to be accepted. |
| 19 | Duplicate prevention | API actor/payload-bound retry and duplicate posting checks; PostgreSQL concurrent receipt replay/posting tests. Only specified creation operations have replayable IDs. |
| 20 | Concurrent dispensing | PostgreSQL competing issue test and concurrent withdrawal test; no physical pumps or multi-device field test. |

## Acceptance criteria

| Criterion | Evidence / status |
|---|---|
| Receipt increases correct drum | Receipt allocation and posting tests. |
| Diesel and petrol remain separate | API mixed-fuel receipt/assignment tests and PostgreSQL mixed-fuel guard. |
| Meter calculations validated | Cumulative/resettable/manual API and PostgreSQL tests above. |
| Unapproved requests cannot be issued | API request approval and issue workflow test. |
| Drum cannot be overdrawn | API issue and PostgreSQL concurrency/ledger tests. |
| Stock deducted exactly once | API duplicate posting and PostgreSQL issue/ledger tests. |
| Independent vehicle and boat histories | API independent histories test. |
| Variances recorded and reviewed | API count and adjustment approval tests; CLZ operational investigation remains to be verified. |
| Posted transactions cannot be silently changed or deleted | PostgreSQL ledger, source and reversal guards; corrections use approved reversals. |
| Concurrent issues cannot overdraw | PostgreSQL competing issue test. |
| Retried offline transactions do not duplicate | **Not met**: offline queue/sync is not implemented. Limited online creation retries are tested; posting/decisions reject duplicates rather than replaying success. |

## Outstanding release gates

- Test the actual target installation and data with approved migration
  rehearsal, backup and verified restore; no shared database was migrated.
- Complete real device/LAN and production-configuration testing, operational
  role and policy sign-off, full fuel browser workflow/export checks, and
  existing Stores user acceptance.
- Resolve or explicitly accept the unavailable fuel-type registration and
  missing offline synchronization and expenditure/accounting integration.
  User-supplied consumption evidence is not independently verified.
- Exports are paginated; a download covers the selected backend page and not
  local client-side search. No actual production rollout or recovery drill was
  performed.

Follow the [deployment checklist](fuel-deployment-checklist.md) for the release
and recovery gates.
