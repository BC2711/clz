import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import type { ReactNode } from 'react'

const chartTooltipStyle = {
  border: '1px solid #e7ebe7',
  borderRadius: 8,
  boxShadow: '0 8px 24px rgb(22 48 32 / 9%)',
  fontSize: 11,
}

export interface StockLevelDatum {
  category: string
  belowMinimum: number
  atMinimum: number
  aboveMinimum: number
}

export interface CategoryStockDatum {
  category: string
  itemCount: number
  color: string
}

export interface MonthlyMovementDatum {
  month: string
  received: number
  issued: number
}

interface ChartPanelProps {
  title: string
  subtitle: string
  children: ReactNode
  className?: string
}

function ChartPanel({ title, subtitle, children, className = '' }: ChartPanelProps) {
  return (
    <article className={`panel dashboard-chart-panel ${className}`}>
      <div className="panel-heading">
        <div>
          <h2>{title}</h2>
          <p>{subtitle}</p>
        </div>
      </div>
      {children}
    </article>
  )
}

export function StockLevelsChart({ data }: { data: StockLevelDatum[] }) {
  return (
    <ChartPanel
      title="Stock levels overview"
      subtitle="Catalog items grouped by their minimum-stock status"
      className="stock-levels-panel"
    >
      {data.length === 0 ? (
        <div className="dashboard-chart-empty">No stock data for these filters.</div>
      ) : (
        <>
          <div className="dashboard-chart-legend">
            <span><i className="legend-dot legend-dot--below" /> Below minimum</span>
            <span><i className="legend-dot legend-dot--at" /> At minimum</span>
            <span><i className="legend-dot legend-dot--above" /> Above minimum</span>
          </div>
          <div className="dashboard-stock-chart" role="img" aria-label="Number of items below, at, and above minimum stock by category">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={data}
                layout="vertical"
                barGap={5}
                margin={{ top: 0, right: 12, bottom: 0, left: 3 }}
              >
                <CartesianGrid stroke="#edf0ed" horizontal={false} />
                <XAxis
                  type="number"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: '#8b948e', fontSize: 10 }}
                />
                <YAxis
                  type="category"
                  dataKey="category"
                  width={114}
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: '#6f7a72', fontSize: 9 }}
                />
                <Tooltip
                  cursor={{ fill: '#f4f7f4' }}
                  contentStyle={chartTooltipStyle}
                />
                <Bar dataKey="belowMinimum" name="Below minimum" stackId="stock" fill="#c65e54" radius={[0, 0, 0, 0]} barSize={10} />
                <Bar dataKey="atMinimum" name="At minimum" stackId="stock" fill="#c38a35" barSize={10} />
                <Bar dataKey="aboveMinimum" name="Above minimum" stackId="stock" fill="#39744c" radius={[0, 4, 4, 0]} barSize={10} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </>
      )}
    </ChartPanel>
  )
}

export function CategoryDistributionChart({
  data,
}: {
  data: CategoryStockDatum[]
}) {
  const total = data.reduce((sum, item) => sum + item.itemCount, 0)

  return (
    <ChartPanel
      title="Stock distribution by category"
      subtitle="Registered item records in the current selection"
      className="category-distribution-panel"
    >
      {data.length === 0 ? (
        <div className="dashboard-chart-empty">No stock data for these filters.</div>
      ) : (
        <>
          <div className="dashboard-donut-chart" role="img" aria-label="Registered item counts by category">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={data}
                  dataKey="itemCount"
                  nameKey="category"
                  cx="50%"
                  cy="50%"
                  innerRadius={56}
                  outerRadius={78}
                  paddingAngle={3}
                  stroke="none"
                >
                  {data.map((entry) => (
                    <Cell key={entry.category} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip contentStyle={chartTooltipStyle} />
              </PieChart>
            </ResponsiveContainer>
            <div className="category-chart__center">
              <strong>{total.toLocaleString()}</strong>
              <span>items</span>
            </div>
          </div>
          <div className="dashboard-category-legend">
            {data.map((entry) => (
              <div className="dashboard-category-legend__row" key={entry.category}>
                <span>
                  <i style={{ backgroundColor: entry.color }} />
                  {entry.category}
                </span>
                <strong>{entry.itemCount.toLocaleString()}</strong>
              </div>
            ))}
          </div>
        </>
      )}
    </ChartPanel>
  )
}

export function MonthlyMovementChart({
  data,
  periodLabel,
}: {
  data: MonthlyMovementDatum[]
  periodLabel: string
}) {
  return (
    <ChartPanel
      title="Monthly goods received vs goods issued"
      subtitle={`Transaction records · ${periodLabel.toLowerCase()}`}
      className="monthly-movement-panel"
    >
      <div className="dashboard-chart-legend">
        <span><i className="legend-dot legend-dot--received" /> Goods received</span>
        <span><i className="legend-dot legend-dot--issued" /> Goods issued</span>
      </div>
      <div className="dashboard-monthly-chart" role="img" aria-label={`Goods received and issued for ${periodLabel}`}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} barGap={8} barSize={15}>
            <CartesianGrid stroke="#edf0ed" vertical={false} />
            <XAxis
              dataKey="month"
              axisLine={false}
              tickLine={false}
              tick={{ fill: '#8b948e', fontSize: 10 }}
              dy={8}
            />
            <YAxis
              axisLine={false}
              tickLine={false}
              tick={{ fill: '#8b948e', fontSize: 10 }}
              width={30}
            />
            <Tooltip contentStyle={chartTooltipStyle} />
            <Bar dataKey="received" name="Goods receipt records" fill="#39744c" radius={[4, 4, 0, 0]} />
            <Bar dataKey="issued" name="Goods issue records" fill="#b9cbbd" radius={[4, 4, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </ChartPanel>
  )
}
