import type { StocktakeStatus } from '../../data/mockStockControls'

export function StocktakeStatusBadge({ status }: { status: StocktakeStatus }) {
  const modifier =
    status === 'Completed'
      ? 'complete'
      : status === 'Verification'
        ? 'verification'
        : 'counting'

  return (
    <span className={`stocktake-status stocktake-status--${modifier}`}>
      {status}
    </span>
  )
}
