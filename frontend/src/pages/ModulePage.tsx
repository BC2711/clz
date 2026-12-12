import { ArrowLeft, CircleHelp } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { ModuleDefinition } from '../data/navigation'
import { PageState } from '../components/ui/PageState'

type ModulePageProps = {
  module: ModuleDefinition
}

export function ModulePage({ module }: ModulePageProps) {
  const Icon = module.icon

  return (
    <div className="page module-page">
      <div className="page-heading">
        <div>
          <div className="eyebrow">{module.group}</div>
          <h1>{module.title}</h1>
          <p>{module.description}</p>
        </div>
        <div className="module-heading-icon" aria-hidden="true">
          <Icon size={23} />
        </div>
      </div>

      <div className="module-placeholder panel">
        <PageState
          kind="empty"
          title={`${module.title} is not connected yet`}
          description="This page is part of the interface preview. It does not read or change live records."
        />
        <div className="module-placeholder__note">
          <CircleHelp size={17} />
          <p>
            Connect the CLZ stores API to display real {module.title.toLowerCase()}{' '}
            records and enable approved workflows.
          </p>
        </div>
        <Link className="button button--secondary" to="/">
          <ArrowLeft size={16} /> Return to dashboard
        </Link>
      </div>
    </div>
  )
}
