from enum import StrEnum


class RoleCode(StrEnum):
    STORES = "stores"
    PROCUREMENT = "procurement"
    FINANCE = "finance"
    DEPARTMENT_USER = "department_user"
    SYSTEM_ADMINISTRATOR = "system_administrator"


class PermissionCode(StrEnum):
    FUEL_READ = "fuel:read"
    FUEL_STOCK_READ = "fuel:stock_read"
    FUEL_USAGE_REPORTS_READ = "fuel:usage_reports_read"
    FUEL_MANAGE = "fuel:manage"
    FUEL_REQUEST = "fuel:request"
    FUEL_REVIEW_REQUESTS = "fuel:review_requests"
    FUEL_APPROVE_CORRECTIONS = "fuel:approve_corrections"
    INVENTORY_READ = "inventory:read"
    INVENTORY_SEARCH = "inventory:search"
    INVENTORY_MANAGE = "inventory:manage"
    GOODS_RECEIVING_MANAGE = "goods_receiving:manage"
    REQUISITIONS_READ = "requisitions:read"
    REQUISITIONS_READ_APPROVED = "requisitions:read_approved"
    REQUISITIONS_REVIEW = "requisitions:review"
    REQUISITIONS_CREATE = "requisitions:create"
    REQUISITIONS_READ_OWN = "requisitions:read_own"
    STOCK_ISSUES_POST = "stock_issues:post"
    STOCK_RETURNS_MANAGE = "stock_returns:manage"
    STOCK_TRANSFERS_MANAGE = "stock_transfers:manage"
    STOCKTAKES_MANAGE = "stocktakes:manage"
    STOCKTAKES_VERIFY = "stocktakes:verify"
    STOCK_ADJUSTMENTS_MANAGE = "stock_adjustments:manage"
    STOCK_ADJUSTMENTS_APPROVE = "stock_adjustments:approve"
    STOCK_REPORTS_READ = "stock_reports:read"
    QUARANTINE_MANAGE = "quarantine:manage"
    DISPOSALS_MANAGE = "disposals:manage"
    DISPOSALS_APPROVE = "disposals:approve"
    STOCK_BALANCES_WRITE = "stock_balances:write"
    LOW_STOCK_READ = "low_stock:read"
    PURCHASE_REQUESTS_MANAGE = "purchase_requests:manage"
    SUPPLIERS_MANAGE = "suppliers:manage"
    SUPPLIERS_READ = "suppliers:read"
    SUPPLIER_QUOTATIONS_MANAGE = "supplier_quotations:manage"
    PURCHASE_ORDERS_MANAGE = "purchase_orders:manage"
    PURCHASE_ORDERS_READ = "purchase_orders:read"
    PURCHASE_ORDERS_READ_OUTSTANDING = "purchase_orders:read_outstanding"
    EXPENDITURE_REQUESTS_READ = "expenditure_requests:read"
    EXPENDITURE_REQUESTS_REVIEW = "expenditure_requests:review"
    FINANCE_REPORTS_READ = "finance_reports:read"
    DEPARTMENT_CATALOG_READ = "department_catalog:read"
    USERS_MANAGE = "users:manage"
    ROLES_MANAGE = "roles:manage"
    DEPARTMENTS_MANAGE = "departments:manage"
    PERMISSIONS_MANAGE = "permissions:manage"
    SETTINGS_MANAGE = "settings:manage"
    BACKUPS_MANAGE = "backups:manage"
    AUDIT_LOGS_READ = "audit_logs:read"
    AUDIT_LOGS_EXPORT = "audit_logs:export"


ROLE_NAMES = {
    RoleCode.STORES: "Stores",
    RoleCode.PROCUREMENT: "Procurement",
    RoleCode.FINANCE: "Finance",
    RoleCode.DEPARTMENT_USER: "Department User",
    RoleCode.SYSTEM_ADMINISTRATOR: "System Administrator",
}

ROLE_PERMISSIONS: dict[RoleCode, frozenset[PermissionCode]] = {
    RoleCode.STORES: frozenset(
        {
            PermissionCode.FUEL_READ,
            PermissionCode.FUEL_MANAGE,
            PermissionCode.INVENTORY_READ,
            PermissionCode.INVENTORY_MANAGE,
            PermissionCode.GOODS_RECEIVING_MANAGE,
            PermissionCode.REQUISITIONS_READ_APPROVED,
            PermissionCode.STOCK_ISSUES_POST,
            PermissionCode.STOCK_RETURNS_MANAGE,
            PermissionCode.STOCK_TRANSFERS_MANAGE,
            PermissionCode.STOCKTAKES_MANAGE,
            PermissionCode.STOCK_ADJUSTMENTS_MANAGE,
            PermissionCode.QUARANTINE_MANAGE,
            PermissionCode.DISPOSALS_MANAGE,
            PermissionCode.STOCK_REPORTS_READ,
        }
    ),
    RoleCode.PROCUREMENT: frozenset(
        {
            PermissionCode.FUEL_REVIEW_REQUESTS,
            PermissionCode.FUEL_STOCK_READ,
            PermissionCode.REQUISITIONS_READ,
            PermissionCode.REQUISITIONS_REVIEW,
            PermissionCode.LOW_STOCK_READ,
            PermissionCode.PURCHASE_REQUESTS_MANAGE,
            PermissionCode.SUPPLIERS_MANAGE,
            PermissionCode.SUPPLIERS_READ,
            PermissionCode.SUPPLIER_QUOTATIONS_MANAGE,
            PermissionCode.PURCHASE_ORDERS_MANAGE,
            PermissionCode.PURCHASE_ORDERS_READ,
            PermissionCode.PURCHASE_ORDERS_READ_OUTSTANDING,
        }
    ),
    RoleCode.FINANCE: frozenset(
        {
            PermissionCode.FUEL_USAGE_REPORTS_READ,
            PermissionCode.EXPENDITURE_REQUESTS_READ,
            PermissionCode.EXPENDITURE_REQUESTS_REVIEW,
            PermissionCode.PURCHASE_ORDERS_READ,
            PermissionCode.FINANCE_REPORTS_READ,
        }
    ),
    RoleCode.DEPARTMENT_USER: frozenset(
        {
            PermissionCode.FUEL_REQUEST,
            PermissionCode.DEPARTMENT_CATALOG_READ,
            PermissionCode.INVENTORY_SEARCH,
            PermissionCode.REQUISITIONS_CREATE,
            PermissionCode.REQUISITIONS_READ_OWN,
        }
    ),
    RoleCode.SYSTEM_ADMINISTRATOR: frozenset(
        {
            PermissionCode.FUEL_READ,
            PermissionCode.FUEL_MANAGE,
            PermissionCode.FUEL_REVIEW_REQUESTS,
            PermissionCode.FUEL_APPROVE_CORRECTIONS,
            PermissionCode.DEPARTMENT_CATALOG_READ,
            PermissionCode.USERS_MANAGE,
            PermissionCode.ROLES_MANAGE,
            PermissionCode.DEPARTMENTS_MANAGE,
            PermissionCode.PERMISSIONS_MANAGE,
            PermissionCode.SETTINGS_MANAGE,
            PermissionCode.STOCKTAKES_VERIFY,
            PermissionCode.STOCK_ADJUSTMENTS_MANAGE,
            PermissionCode.STOCK_ADJUSTMENTS_APPROVE,
            PermissionCode.DISPOSALS_APPROVE,
            PermissionCode.BACKUPS_MANAGE,
            PermissionCode.AUDIT_LOGS_READ,
            PermissionCode.AUDIT_LOGS_EXPORT,
        }
    ),
}

PERMISSION_DESCRIPTIONS = {
    PermissionCode.FUEL_READ: "View fuel storage, pumps, readings, and movements.",
    PermissionCode.FUEL_STOCK_READ: "View the fuel stock report.",
    PermissionCode.FUEL_USAGE_REPORTS_READ: "View aggregate fuel issue and usage reports.",
    PermissionCode.FUEL_MANAGE: "Manage fuel storage, pumps, assignments, and meter readings.",
    PermissionCode.FUEL_REQUEST: "Create and view own fuel requests.",
    PermissionCode.FUEL_REVIEW_REQUESTS: "Review fuel requests.",
    PermissionCode.FUEL_APPROVE_CORRECTIONS: (
        "Approve fuel openings, adjustments, losses, and reversals."
    ),
    PermissionCode.INVENTORY_READ: "View inventory records.",
    PermissionCode.INVENTORY_SEARCH: "Search stock items.",
    PermissionCode.INVENTORY_MANAGE: "Create and update inventory master records.",
    PermissionCode.GOODS_RECEIVING_MANAGE: "Manage goods receiving.",
    PermissionCode.REQUISITIONS_READ: "View departmental requisitions.",
    PermissionCode.REQUISITIONS_READ_APPROVED: "View approved requisitions for issuing.",
    PermissionCode.REQUISITIONS_REVIEW: "Approve or reject departmental requisitions.",
    PermissionCode.REQUISITIONS_CREATE: "Submit departmental requisitions.",
    PermissionCode.REQUISITIONS_READ_OWN: "View requisitions submitted by the current user.",
    PermissionCode.STOCK_ISSUES_POST: "Physically issue stock against approved requisitions.",
    PermissionCode.STOCK_RETURNS_MANAGE: "Manage stock returns.",
    PermissionCode.STOCK_TRANSFERS_MANAGE: "Manage stock transfers.",
    PermissionCode.STOCKTAKES_MANAGE: "Manage stocktakes.",
    PermissionCode.STOCKTAKES_VERIFY: "View and record stocktake verification counts.",
    PermissionCode.STOCK_ADJUSTMENTS_MANAGE: "Prepare and post approved stock adjustments.",
    PermissionCode.STOCK_ADJUSTMENTS_APPROVE: "Approve stock adjustment requests.",
    PermissionCode.STOCK_REPORTS_READ: "View stock reports.",
    PermissionCode.QUARANTINE_MANAGE: "Quarantine and inspect stock.",
    PermissionCode.DISPOSALS_MANAGE: "Prepare and post approved stock disposals.",
    PermissionCode.DISPOSALS_APPROVE: "Approve or reject stock disposals.",
    PermissionCode.STOCK_BALANCES_WRITE: "Directly modify stock balances.",
    PermissionCode.LOW_STOCK_READ: "View low-stock items.",
    PermissionCode.PURCHASE_REQUESTS_MANAGE: "Prepare purchase requests.",
    PermissionCode.SUPPLIERS_MANAGE: "Register and update suppliers.",
    PermissionCode.SUPPLIERS_READ: "View suppliers.",
    PermissionCode.SUPPLIER_QUOTATIONS_MANAGE: "Manage supplier quotations.",
    PermissionCode.PURCHASE_ORDERS_MANAGE: "Manage purchase orders.",
    PermissionCode.PURCHASE_ORDERS_READ: "View purchase orders and commitments.",
    PermissionCode.PURCHASE_ORDERS_READ_OUTSTANDING: "Monitor outstanding purchase orders.",
    PermissionCode.EXPENDITURE_REQUESTS_READ: "View purchasing expenditure requests.",
    PermissionCode.EXPENDITURE_REQUESTS_REVIEW: "Approve or reject purchasing expenditure.",
    PermissionCode.FINANCE_REPORTS_READ: "View finance reports.",
    PermissionCode.DEPARTMENT_CATALOG_READ: "View permitted department information.",
    PermissionCode.USERS_MANAGE: "Create and administer user accounts.",
    PermissionCode.ROLES_MANAGE: "Assign predefined roles to users.",
    PermissionCode.DEPARTMENTS_MANAGE: "Manage departments.",
    PermissionCode.PERMISSIONS_MANAGE: "Manage permissions.",
    PermissionCode.SETTINGS_MANAGE: "Manage system settings.",
    PermissionCode.BACKUPS_MANAGE: "Manage database backups.",
    PermissionCode.AUDIT_LOGS_READ: "View audit records.",
    PermissionCode.AUDIT_LOGS_EXPORT: "Export audit records.",
}
