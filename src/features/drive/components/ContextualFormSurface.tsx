import type { ReactNode } from 'react'

interface Props {
  title: string
  children: ReactNode
}

export function ContextualFormSurface({ title, children }: Props) {
  return (
    <div className="driver-form-backdrop">
      <section
        className="driver-form-surface"
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        {children}
      </section>
    </div>
  )
}
