import { ArrowRight, BarChart3, Database, FileText } from 'lucide-react'
import { Link } from 'react-router-dom'
import { PageState } from '../../components/ui/PageState'
import { useDemoRole } from '../../context/useDemoRole'
import { reportDefinitions } from '../../data/reportDefinitions'

export function ReportsPage() {
  const { can } = useDemoRole()
  const availableReports = Object.values(reportDefinitions).filter((report) =>
    can(report.permission),
  )

  return (
    <div className="page workflow-page reports-page">
      <div className="page-heading workflow-page-heading">
        <div>
          <div className="eyebrow">INSIGHT · REPORTING</div>
          <h1>Reports</h1>
          <p>Explore stock, transaction, requisition, and activity reports.</p>
        </div>
      </div>

      <PageState
        kind="success"
        title="Illustrative reporting workspace"
        description="Reports use the current tab’s sample data and temporary demo edits. They are not connected to a live reporting API."
      />

      {availableReports.length ? (
        <div className="report-card-grid">
          {availableReports.map((report) => (
            <Link
              className="report-card"
              key={report.id}
              to={`/reports/${report.id}`}
            >
              <span className="report-card__icon" aria-hidden="true">
                <BarChart3 size={18} />
              </span>
              <span className="report-card__copy">
                <strong>{report.title}</strong>
                <span>{report.description}</span>
              </span>
              <ArrowRight
                className="report-card__arrow"
                size={17}
                aria-hidden="true"
              />
            </Link>
          ))}
        </div>
      ) : (
        <section className="transaction-panel">
          <PageState
            kind="empty"
            title="No reports are assigned to this demo role"
            description="Ask a system administrator to review the role’s illustrative report permissions."
          />
        </section>
      )}

      <section className="report-footnote transaction-panel">
        <div className="report-footnote__item">
          <FileText size={17} aria-hidden="true" />
          <p>Export and print actions apply to the currently filtered report rows.</p>
        </div>
        <div className="report-footnote__item">
          <Database size={17} aria-hidden="true" />
          <p>Administrative audit entries exist only in this browser session.</p>
        </div>
      </section>
    </div>
  )
}
