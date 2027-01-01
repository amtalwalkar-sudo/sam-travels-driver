import type { ReactNode } from 'react'

interface Props {
  title: string
  children: ReactNode
  className?: string
}

export function ContextualFormSurface({ title, children, className }: Props) {
  return (
    <div
      className={
        className
          ? 'driver-form-backdrop ' + className + '-backdrop'
          : 'driver-form-backdrop'
      }
    >
      <section
        className={
          className ? 'driver-form-surface ' + className : 'driver-form-surface'
        }
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        {children}
      </section>
    </div>
  )
}
