import type { StocktakeRecord } from '../../services/api/stockControl'

export function StocktakeStatusBadge({
  status,
}: {
  status: StocktakeRecord['status']
}) {
  const modifier =
    status === 'Completed'
      ? 'complete'
      : status === 'Draft'
        ? 'draft'
        : 'counting'

  return (
    <span className={`stocktake-status stocktake-status--${modifier}`}>
      {status}
    </span>
  )
}
