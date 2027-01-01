import type { ReactNode } from 'react'

interface Props {
  title: string
  children: ReactNode
  className?: string
}

export function ContextualFormSurface({ title, children, className }: Props) {
  return (
    <div className="driver-form-backdrop">
      <section
        className={"driver-form-surface " + (className ?? "")}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        {children}
      </section>
    </div>
  )
}
