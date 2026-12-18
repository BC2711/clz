# Fuel module installation and deployment checklist

This is a release checklist, not evidence of deployment. Do not migrate a
shared database or deploy until CLZ identifies the target and authorizes the
change window, backup, recovery plan and release. See the
[test report](fuel-test-report.md), [fuel database design](fuel-database.md)
and [offline-sync limitations](fuel-offline-sync.md).

## Preparation and installation

- [ ] Record release commit, target hosts/database, owners, maintenance window,
      baseline health, current migration and head. Review every pending Alembic
      migration, including its data-dependent upgrade and downgrade guards.
- [ ] Rehearse on an isolated restored copy of the actual target; resolve any
      historical ledger, pump assignment or reconciliation conflicts. Stop if
      a migration refuses the data: do not bypass its checks.
- [ ] Agree acceptance criteria and role grants with CLZ. Diesel and petrol
      are seeded; fuel-type registration is not available. Offline sync and
      fuel accounting/expenditure reporting are not implemented.
- [ ] Install Python 3.12 and PostgreSQL supported by the deployment, create a
      backend virtual environment and install `backend/requirements.txt`.
      Install frontend dependencies with `npm ci` in `frontend/`; set
      `VITE_API_BASE_URL` to the externally reachable HTTPS API base ending in
      `/api/v1` **before** `npm run build`.
- [ ] Configure the backend from `backend/.env.example` using securely supplied
      real credentials and a unique JWT signing secret, not the examples.
      Restrict `CORS_ORIGINS` to the actual trusted frontend origin(s).
      Configure TLS at a trusted reverse proxy, firewall the database, and
      restrict service and database accounts to necessary access. Do not expose
      Vite's development server or Uvicorn's reload mode in production.
- [ ] Use existing identity accounts and departments. Provision a first admin
      only if none exists, using the guarded bootstrap procedure in the
      [backend README](../README.md); never create a second authentication
      system. Configure actual roles using least privilege. Verify Procurement's
      stock-only and Finance's aggregate-usage-only report permissions, and
      separately authorize audit read/export where needed. Custom management
      and auditor roles require explicit grants.
- [ ] Record verified physical drum capacities and meter configurations only
      after independent verification. Configure per-type or per-drum
      low-stock thresholds and agree reconciliation, reversal and approval
      procedures.

## Backup and restore rehearsal

- [ ] Take a consistent, encrypted, access-controlled backup of the actual
      target immediately before migration, retain it off-host, and confirm its
      completion. Include database globals/roles, deployment configuration,
      secrets recovery and any externally stored data in the wider backup
      plan. Arrange WAL archiving and point-in-time recovery if required.
- [ ] Example logical database backup, using approved values and PostgreSQL's
      secure password-file or credential mechanism (do not put passwords in
      commands or logs):

  ```powershell
  pg_dump --format=custom --host $env:CLZ_DB_HOST --port $env:CLZ_DB_PORT --username $env:CLZ_DB_USER --file $env:CLZ_BACKUP_PATH $env:CLZ_DB_NAME
  if ($LASTEXITCODE -ne 0) { throw "Backup failed" }
  pg_restore --list $env:CLZ_BACKUP_PATH
  if ($LASTEXITCODE -ne 0) { throw "Backup inspection failed" }
  ```

- [ ] Create a **separate, empty, explicitly identified** restore database
      with compatible PostgreSQL, roles and extensions. Restore the backup
      there, never over the live database:

  ```powershell
  pg_restore --exit-on-error --no-owner --no-acl --host $env:CLZ_RESTORE_HOST --port $env:CLZ_RESTORE_PORT --username $env:CLZ_RESTORE_USER --dbname $env:CLZ_RESTORE_DB $env:CLZ_BACKUP_PATH
  if ($LASTEXITCODE -ne 0) { throw "Restore failed" }
  ```

- [ ] Verify restored migration revision, user access, representative Stores
      data, fuel ledger balances, and application health. Document restore
      timing and evidence. `--no-owner --no-acl` requires permissions to be
      provisioned and checked separately. Do not treat listing the archive as a
      successful restore test.

## Migration and validation

- [ ] Obtain change approval; pause writes and background integrations, confirm
      no active writers, and take the approved backup. From `backend/`, with
      the intended `DATABASE_URL` securely configured, inspect
      `alembic current` and `alembic heads`. Confirm the target and reviewed
      upgrade path before running `alembic upgrade head`; check exit status and
      confirm `alembic current` matches the reviewed head.
- [ ] Start the production API and serve the frontend build through the approved
      web server. Check `/api/v1/health`, `/api/v1/health/ready`, HTTPS,
      restricted CORS, logs and network access from an actual authorized LAN
      device. Verify backup monitoring and database connectivity.
- [ ] In an approved test environment or with explicitly authorized test
      records, exercise receipt allocation, approval/rejection, all applicable
      meter types, partial issue, reconciliation, independent adjustment
      approval, audit, exports and every configured role. Verify balances and
      source references against the ledger. Do not create test transactions in
      production without authorization.
- [ ] Verify existing Stores login, stock, receiving, requisition, issuing and
      reporting workflows, and obtain Stores, Procurement, Finance, security
      and operational owner sign-off before resuming normal work.

## Recovery and sign-off

- [ ] If migration or validation fails, stop writes and notify the change
      owner. Preserve logs and determine whether any post-backup writes occurred.
      Restore only under the approved recovery plan, including reconciliation
      of any subsequent transactions; a restore can otherwise lose legitimate
      work. Validate the restored application and ledger before reopening.
- [ ] Do not use Alembic downgrade as routine rollback: fuel migrations may
      deliberately refuse to discard historical records. Never delete ledger
      data to force a downgrade.
- [ ] Record backup location, restore rehearsal results, migration revision,
      test evidence, residual risks, approvers, timestamps and final
      go/no-go decision. Keep offline synchronization disabled until it is
      implemented and separately tested.
