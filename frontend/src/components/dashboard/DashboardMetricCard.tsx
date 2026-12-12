import { ArrowUpRight } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { Link } from 'react-router-dom'

interface DashboardMetricCardProps {
  label: string
  value: string
  detail: string
  href: string
  icon: LucideIcon
  tone: 'green' | 'amber' | 'blue' | 'purple'
}

export function DashboardMetricCard({
  label,
  value,
  detail,
  href,
  icon: Icon,
  tone,
}: DashboardMetricCardProps) {
  return (
    <Link
      className="dashboard-metric-card"
      to={href}
      aria-label={`${label}: ${value}. View ${label.toLowerCase()}.`}
    >
      <span className={`dashboard-metric-card__icon dashboard-metric-card__icon--${tone}`}>
        <Icon size={18} aria-hidden="true" />
      </span>
      <span className="dashboard-metric-card__label">{label}</span>
      <span className="dashboard-metric-card__value">{value}</span>
      <span className="dashboard-metric-card__detail">{detail}</span>
      <ArrowUpRight
        className="dashboard-metric-card__arrow"
        size={16}
        aria-hidden="true"
      />
    </Link>
  )
}
