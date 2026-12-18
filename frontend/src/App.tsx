import { lazy, Suspense } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { ProtectedRoute } from './components/auth/ProtectedRoute'
import { AppLayout } from './components/layout/AppLayout'
import { PageState } from './components/ui/PageState'
import { AuthProvider } from './context/AuthContext'
import { DemoRoleProvider } from './context/DemoRoleContext'
import { InventoryProvider } from './context/InventoryContext'
import { ProcurementProvider } from './context/ProcurementContext'
import { RequisitionProvider } from './context/RequisitionContext'
import { StockAdjustmentProvider } from './context/StockAdjustmentContext'
import { StocktakeProvider } from './context/StocktakeContext'
import { modules } from './data/navigation'

const DashboardPage = lazy(() =>
  import('./pages/DashboardPage').then((page) => ({
    default: page.DashboardPage,
  })),
)
const FuelPage = lazy(() =>
  import('./pages/fuel/FuelPage').then((page) => ({ default: page.FuelPage })),
)
const ModulePage = lazy(() =>
  import('./pages/ModulePage').then((page) => ({
    default: page.ModulePage,
  })),
)
const InventoryListPage = lazy(() =>
  import('./pages/inventory/InventoryListPage').then((page) => ({
    default: page.InventoryListPage,
  })),
)
const InventoryFormPage = lazy(() =>
  import('./pages/inventory/InventoryFormPage').then((page) => ({
    default: page.InventoryFormPage,
  })),
)
const InventoryDetailPage = lazy(() =>
  import('./pages/inventory/InventoryDetailPage').then((page) => ({
    default: page.InventoryDetailPage,
  })),
)
const RequisitionsPage = lazy(() =>
  import('./pages/requisitions/RequisitionsPage').then((page) => ({
    default: page.RequisitionsPage,
  })),
)
const ProcurementApprovalsPage = lazy(() =>
  import('./pages/requisitions/ProcurementApprovalsPage').then((page) => ({
    default: page.ProcurementApprovalsPage,
  })),
)
const StockIssuingPage = lazy(() =>
  import('./pages/requisitions/StockIssuingPage').then((page) => ({
    default: page.StockIssuingPage,
  })),
)
const GoodsReceivingPage = lazy(() =>
  import('./pages/stock/GoodsReceivingPage').then((page) => ({
    default: page.GoodsReceivingPage,
  })),
)
const StockReturnsPage = lazy(() =>
  import('./pages/stock/StockReturnsPage').then((page) => ({
    default: page.StockReturnsPage,
  })),
)
const StockTransfersPage = lazy(() =>
  import('./pages/stock/StockTransfersPage').then((page) => ({
    default: page.StockTransfersPage,
  })),
)
const StocktakeListPage = lazy(() =>
  import('./pages/stocktakes/StocktakeListPage').then((page) => ({
    default: page.StocktakeListPage,
  })),
)
const StocktakeCreatePage = lazy(() =>
  import('./pages/stocktakes/StocktakeCreatePage').then((page) => ({
    default: page.StocktakeCreatePage,
  })),
)
const StocktakeSessionPage = lazy(() =>
  import('./pages/stocktakes/StocktakeSessionPage').then((page) => ({
    default: page.StocktakeSessionPage,
  })),
)
const BlindStocktakePage = lazy(() =>
  import('./pages/stocktakes/BlindStocktakePage').then((page) => ({
    default: page.BlindStocktakePage,
  })),
)
const StocktakeVerificationPage = lazy(() =>
  import('./pages/stocktakes/StocktakeVerificationPage').then((page) => ({
    default: page.StocktakeVerificationPage,
  })),
)
const StocktakeReportPage = lazy(() =>
  import('./pages/stocktakes/StocktakeReportPage').then((page) => ({
    default: page.StocktakeReportPage,
  })),
)
const StockAdjustmentsPage = lazy(() =>
  import('./pages/stock-adjustments/StockAdjustmentsPage').then((page) => ({
    default: page.StockAdjustmentsPage,
  })),
)
const StockAdjustmentCreatePage = lazy(() =>
  import('./pages/stock-adjustments/StockAdjustmentCreatePage').then((page) => ({
    default: page.StockAdjustmentCreatePage,
  })),
)
const StockAdjustmentReviewPage = lazy(() =>
  import('./pages/stock-adjustments/StockAdjustmentReviewPage').then((page) => ({
    default: page.StockAdjustmentReviewPage,
  })),
)
const StockAdjustmentApprovalsPage = lazy(() =>
  import('./pages/stock-adjustments/StockAdjustmentApprovalsPage').then((page) => ({
    default: page.StockAdjustmentApprovalsPage,
  })),
)
const StockAdjustmentHistoryPage = lazy(() =>
  import('./pages/stock-adjustments/StockAdjustmentHistoryPage').then((page) => ({
    default: page.StockAdjustmentHistoryPage,
  })),
)
const LowStockPage = lazy(() =>
  import('./pages/low-stock/LowStockPage').then((page) => ({
    default: page.LowStockPage,
  })),
)
const PurchaseRequestsPage = lazy(() =>
  import('./pages/procurement/PurchaseRequestsPage').then((page) => ({
    default: page.PurchaseRequestsPage,
  })),
)
const PurchaseRequestCreatePage = lazy(() =>
  import('./pages/procurement/PurchaseRequestCreatePage').then((page) => ({
    default: page.PurchaseRequestCreatePage,
  })),
)
const PurchaseRequestDetailPage = lazy(() =>
  import('./pages/procurement/PurchaseRequestDetailPage').then((page) => ({
    default: page.PurchaseRequestDetailPage,
  })),
)
const PurchaseRequestFinanceReviewPage = lazy(() =>
  import('./pages/procurement/PurchaseRequestFinanceReviewPage').then((page) => ({
    default: page.PurchaseRequestFinanceReviewPage,
  })),
)
const PurchaseOrdersPage = lazy(() =>
  import('./pages/procurement/PurchaseOrdersPage').then((page) => ({
    default: page.PurchaseOrdersPage,
  })),
)
const PurchaseOrderDetailPage = lazy(() =>
  import('./pages/procurement/PurchaseOrderDetailPage').then((page) => ({
    default: page.PurchaseOrderDetailPage,
  })),
)
const PurchaseOrderCreatePage = lazy(() =>
  import('./pages/procurement/PurchaseOrderCreatePage').then((page) => ({
    default: page.PurchaseOrderCreatePage,
  })),
)
const SuppliersPage = lazy(() =>
  import('./pages/procurement/SuppliersPage').then((page) => ({
    default: page.SuppliersPage,
  })),
)
const QuarantineDisposalPage = lazy(() =>
  import('./pages/quarantine/QuarantineDisposalPage').then((page) => ({
    default: page.QuarantineDisposalPage,
  })),
)
const QuarantineCreatePage = lazy(() =>
  import('./pages/quarantine/QuarantineCreatePage').then((page) => ({
    default: page.QuarantineCreatePage,
  })),
)
const QuarantineDetailPage = lazy(() =>
  import('./pages/quarantine/QuarantineDetailPage').then((page) => ({
    default: page.QuarantineDetailPage,
  })),
)
const ReportsPage = lazy(() =>
  import('./pages/reports/ReportsPage').then((page) => ({
    default: page.ReportsPage,
  })),
)
const ReportDetailPage = lazy(() =>
  import('./pages/reports/ReportDetailPage').then((page) => ({
    default: page.ReportDetailPage,
  })),
)
const AdminPage = lazy(() =>
  import('./pages/admin/AdminPage').then((page) => ({
    default: page.AdminPage,
  })),
)
const AccessControlPage = lazy(() =>
  import('./pages/admin/AccessControlPage').then((page) => ({
    default: page.AccessControlPage,
  })),
)
const LoginPage = lazy(() =>
  import('./pages/LoginPage').then((page) => ({
    default: page.LoginPage,
  })),
)

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
})

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AuthProvider>
          <DemoRoleProvider>
            <InventoryProvider>
              <StocktakeProvider>
                <StockAdjustmentProvider>
                  <RequisitionProvider>
                      <ProcurementProvider>
                        <Routes>
                              <Route
                                path="/login"
                                element={
                                  <Suspense fallback={<PageState kind="loading" />}>
                                    <LoginPage />
                                  </Suspense>
                                }
                              />
                              <Route element={<ProtectedRoute />}>
                                <Route element={<AppLayout />}>
                                  <Route index element={<DashboardPage />} />
                                  <Route path="/fuel/:section?" element={<FuelPage />} />
                                  <Route path="/reports" element={<ReportsPage />} />
                                  <Route path="/reports/:reportId" element={<ReportDetailPage />} />
                                  <Route path="/users" element={<AdminPage />} />
                                  <Route path="/departments" element={<AdminPage />} />
                                  <Route path="/roles" element={<AccessControlPage />} />
                                  <Route path="/permissions" element={<AccessControlPage />} />
                                  <Route path="/stores" element={<AdminPage />} />
                                  <Route path="/categories" element={<AdminPage />} />
                                  <Route path="/units" element={<AdminPage />} />
                                  <Route path="/bin-locations" element={<AdminPage />} />
                                  <Route path="/settings" element={<AdminPage />} />
                                  <Route path="/audit-logs" element={<AdminPage />} />
                                  <Route path="/backups" element={<AdminPage />} />
                                  <Route path="/low-stock" element={<LowStockPage />} />
                                  <Route path="/suppliers" element={<SuppliersPage />} />
                                  <Route
                                    path="/purchase-requests"
                                    element={<PurchaseRequestsPage />}
                                  />
                                  <Route
                                    path="/purchase-requests/new"
                                    element={<PurchaseRequestCreatePage />}
                                  />
                                  <Route
                                    path="/purchase-requests/:purchaseRequestId/finance-review"
                                    element={<PurchaseRequestFinanceReviewPage />}
                                  />
                                  <Route
                                    path="/purchase-requests/:purchaseRequestId"
                                    element={<PurchaseRequestDetailPage />}
                                  />
                                  <Route path="/purchase-orders" element={<PurchaseOrdersPage />} />
                                  <Route
                                    path="/purchase-orders/new"
                                    element={<PurchaseOrderCreatePage />}
                                  />
                                  <Route
                                    path="/purchase-orders/:purchaseOrderId"
                                    element={<PurchaseOrderDetailPage />}
                                  />
                                  <Route
                                    path="/quarantine-disposal"
                                    element={<QuarantineDisposalPage />}
                                  />
                                  <Route
                                    path="/quarantine-disposal/new"
                                    element={<QuarantineCreatePage />}
                                  />
                                  <Route
                                    path="/quarantine-disposal/:recordId"
                                    element={<QuarantineDetailPage />}
                                  />
                                  <Route path="/inventory" element={<InventoryListPage />} />
                                  <Route path="/inventory/new" element={<InventoryFormPage />} />
                                  <Route
                                    path="/inventory/:itemId/edit"
                                    element={<InventoryFormPage />}
                                  />
                                  <Route
                                    path="/inventory/:itemId"
                                    element={<InventoryDetailPage />}
                                  />
                                  <Route path="/requisitions" element={<RequisitionsPage />} />
                                  <Route
                                    path="/procurement-approvals"
                                    element={<ProcurementApprovalsPage />}
                                  />
                                  <Route path="/stock-issuing" element={<StockIssuingPage />} />
                                  <Route path="/goods-receiving" element={<GoodsReceivingPage />} />
                                  <Route path="/stock-returns" element={<StockReturnsPage />} />
                                  <Route path="/stock-transfers" element={<StockTransfersPage />} />
                                  <Route path="/stocktakes" element={<StocktakeListPage />} />
                                  <Route
                                    path="/stocktakes/new"
                                    element={<StocktakeCreatePage />}
                                  />
                                  <Route
                                    path="/stocktakes/:stocktakeId"
                                    element={<StocktakeSessionPage />}
                                  />
                                  <Route
                                    path="/stocktakes/:stocktakeId/blind-count"
                                    element={<BlindStocktakePage />}
                                  />
                                  <Route
                                    path="/stocktakes/:stocktakeId/verify"
                                    element={<StocktakeVerificationPage />}
                                  />
                                  <Route
                                    path="/stocktakes/:stocktakeId/report"
                                    element={<StocktakeReportPage />}
                                  />
                                  <Route
                                    path="/stock-adjustments"
                                    element={<StockAdjustmentsPage />}
                                  />
                                  <Route
                                    path="/stock-adjustments/new"
                                    element={<StockAdjustmentCreatePage />}
                                  />
                                  <Route
                                    path="/stock-adjustments/review"
                                    element={<StockAdjustmentReviewPage />}
                                  />
                                  <Route
                                    path="/stock-adjustments/approvals"
                                    element={<StockAdjustmentApprovalsPage />}
                                  />
                                  <Route
                                    path="/stock-adjustments/history"
                                    element={<StockAdjustmentHistoryPage />}
                                  />
                                  {modules
                                    .filter(
                                      (module) =>
                                        ![
                                          '/fuel',
                                          '/inventory',
                                          '/requisitions',
                                          '/procurement-approvals',
                                          '/stock-issuing',
                                          '/goods-receiving',
                                          '/stock-returns',
                                          '/stock-transfers',
                                          '/stocktakes',
                                          '/stock-adjustments',
                                          '/low-stock',
                                          '/purchase-requests',
                                          '/purchase-orders',
                                          '/quarantine-disposal',
                                          '/reports',
                                          '/users',
                                          '/departments',
                                          '/roles',
                                          '/permissions',
                                          '/stores',
                                          '/categories',
                                          '/units',
                                          '/bin-locations',
                                          '/suppliers',
                                          '/settings',
                                          '/audit-logs',
                                          '/backups',
                                        ].includes(module.path),
                                    )
                                    .map((module) => (
                                      <Route
                                        key={module.path}
                                        path={module.path}
                                        element={<ModulePage module={module} />}
                                      />
                                    ))}
                                  <Route path="*" element={<Navigate to="/" replace />} />
                                </Route>
                              </Route>
                        </Routes>
                      </ProcurementProvider>
                  </RequisitionProvider>
                </StockAdjustmentProvider>
              </StocktakeProvider>
            </InventoryProvider>
          </DemoRoleProvider>
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  )
}

export default App
