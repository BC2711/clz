import {
  Archive,
  ArrowLeftRight,
  Boxes,
  Building2,
  ChartNoAxesCombined,
  ClipboardCheck,
  ClipboardList,
  FileClock,
  FileText,
  DatabaseBackup,
  KeyRound,
  LayoutDashboard,
  MapPinned,
  PackageCheck,
  PackageSearch,
  RotateCcw,
  Ruler,
  Settings2,
  Shield,
  ShieldCheck,
  ShoppingCart,
  SlidersHorizontal,
  Tags,
  Truck,
  Users,
  Warehouse,
  type LucideIcon,
} from 'lucide-react'

export type ModuleGroup = 'Inventory' | 'Procurement' | 'Administration'

export interface ModuleDefinition {
  path: string
  title: string
  description: string
  group: ModuleGroup
  icon: LucideIcon
}

export const dashboardNavigation = {
  path: '/',
  title: 'Dashboard',
  icon: LayoutDashboard,
}

export const moduleGroups: ModuleGroup[] = [
  'Inventory',
  'Procurement',
  'Administration',
]

export const modules: ModuleDefinition[] = [
  {
    path: '/inventory',
    title: 'Inventory',
    description: 'View and manage stock records across CLZ stores.',
    group: 'Inventory',
    icon: Boxes,
  },
  {
    path: '/categories',
    title: 'Categories',
    description: 'Organize store items into manageable categories.',
    group: 'Administration',
    icon: Tags,
  },
  {
    path: '/stores',
    title: 'Stores and Locations',
    description: 'Manage stores and their operating locations.',
    group: 'Administration',
    icon: Warehouse,
  },
  {
    path: '/bin-locations',
    title: 'Bin Locations',
    description: 'View the bin and shelf locations used within stores.',
    group: 'Administration',
    icon: MapPinned,
  },
  {
    path: '/goods-receiving',
    title: 'Goods Receiving',
    description: 'Track goods received into CLZ stores.',
    group: 'Inventory',
    icon: PackageCheck,
  },
  {
    path: '/requisitions',
    title: 'Requisitions',
    description: 'Review internal requests for store items.',
    group: 'Inventory',
    icon: ClipboardList,
  },
  {
    path: '/procurement-approvals',
    title: 'Procurement Approvals',
    description: 'Review procurement requests awaiting authorization.',
    group: 'Inventory',
    icon: ShieldCheck,
  },
  {
    path: '/stock-issuing',
    title: 'Stock Issuing',
    description: 'Track items issued from store inventory.',
    group: 'Inventory',
    icon: PackageSearch,
  },
  {
    path: '/stock-returns',
    title: 'Stock Returns',
    description: 'Track stock returned to store locations.',
    group: 'Inventory',
    icon: RotateCcw,
  },
  {
    path: '/stock-transfers',
    title: 'Stock Transfers',
    description: 'View transfers between stores and locations.',
    group: 'Inventory',
    icon: ArrowLeftRight,
  },
  {
    path: '/stocktakes',
    title: 'Stocktakes',
    description: 'Review physical stock counts and reconciliations.',
    group: 'Inventory',
    icon: ClipboardCheck,
  },
  {
    path: '/stock-adjustments',
    title: 'Stock Adjustments',
    description: 'Review adjustments made to recorded stock levels.',
    group: 'Inventory',
    icon: SlidersHorizontal,
  },
  {
    path: '/low-stock',
    title: 'Low Stock and Replenishment',
    description: 'Identify items that may need replenishment.',
    group: 'Inventory',
    icon: PackageSearch,
  },
  {
    path: '/suppliers',
    title: 'Suppliers',
    description: 'View supplier records and contact information.',
    group: 'Procurement',
    icon: Truck,
  },
  {
    path: '/purchase-requests',
    title: 'Purchase Requests',
    description: 'Review requests to procure goods and services.',
    group: 'Procurement',
    icon: FileText,
  },
  {
    path: '/purchase-orders',
    title: 'Purchase Orders',
    description: 'Track purchase orders and their current status.',
    group: 'Procurement',
    icon: ShoppingCart,
  },
  {
    path: '/quarantine-disposal',
    title: 'Quarantine and Disposal',
    description: 'Track quarantined stock and disposal records.',
    group: 'Inventory',
    icon: Archive,
  },
  {
    path: '/reports',
    title: 'Reports',
    description: 'Explore inventory, procurement, and stores reporting.',
    group: 'Administration',
    icon: ChartNoAxesCombined,
  },
  {
    path: '/users',
    title: 'User Management',
    description: 'View users with access to the stores system.',
    group: 'Administration',
    icon: Users,
  },
  {
    path: '/departments',
    title: 'Departments',
    description: 'Manage organizational department records.',
    group: 'Administration',
    icon: Building2,
  },
  {
    path: '/roles',
    title: 'Roles and Permissions',
    description: 'Review system roles and assigned permissions.',
    group: 'Administration',
    icon: Shield,
  },
  {
    path: '/permissions',
    title: 'Permission Management',
    description: 'Assign report and application permissions to roles.',
    group: 'Administration',
    icon: KeyRound,
  },
  {
    path: '/units',
    title: 'Units of Measure',
    description: 'Manage the unit labels used by inventory records.',
    group: 'Administration',
    icon: Ruler,
  },
  {
    path: '/audit-logs',
    title: 'Audit Logs',
    description: 'Review a traceable history of system activity.',
    group: 'Administration',
    icon: FileClock,
  },
  {
    path: '/settings',
    title: 'System Settings',
    description: 'View configuration for the stores management system.',
    group: 'Administration',
    icon: Settings2,
  },
  {
    path: '/backups',
    title: 'Backup History',
    description: 'Review recorded system backup activity.',
    group: 'Administration',
    icon: DatabaseBackup,
  },
]
