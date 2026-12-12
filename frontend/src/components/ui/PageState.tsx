import { AlertCircle, Inbox, LoaderCircle } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

type PageStateProps = {
  kind: 'loading' | 'empty' | 'error' | 'success'
  title?: string
  description?: string
  children?: ReactNode
}

const stateIcons: Record<Exclude<PageStateProps['kind'], 'success'>, LucideIcon> =
  {
    loading: LoaderCircle,
    empty: Inbox,
    error: AlertCircle,
  }

const defaultCopy = {
  loading: {
    title: 'Loading information',
    description: 'Please wait while this page loads.',
  },
  empty: {
    title: 'Nothing to show yet',
    description: 'There are no records available for this view.',
  },
  error: {
    title: 'We could not load this page',
    description: 'Please try again later or contact your system administrator.',
  },
  success: {
    title: 'Information is up to date',
    description: 'The latest available information is shown below.',
  },
} satisfies Record<PageStateProps['kind'], { title: string; description: string }>

export function PageState({
  kind,
  title,
  description,
  children,
}: PageStateProps) {
  const copy = defaultCopy[kind]
  const Icon = kind === 'success' ? null : stateIcons[kind]

  return (
    <div className={`page-state page-state--${kind}`} role="status">
      {Icon && (
        <span className="page-state__icon">
          <Icon size={20} aria-hidden="true" />
        </span>
      )}
      <div>
        <h2>{title ?? copy.title}</h2>
        <p>{description ?? copy.description}</p>
        {children}
      </div>
    </div>
  )
}
