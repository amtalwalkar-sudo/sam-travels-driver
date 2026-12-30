import type { HTMLAttributes } from 'react'

export interface DialogSurfaceProps extends HTMLAttributes<HTMLElement> {
  labelledBy: string
}

/**
 * Shared accessible dialog surface.
 * The controller owns dismissal and focus.
 */
export function DialogSurface({
  labelledBy,
  ...props
}: DialogSurfaceProps) {
  return (
    <section
      {...props}
      role="dialog"
      aria-modal="true"
      aria-labelledby={labelledBy}
      data-ui-component="dialog-surface"
    />
  )
}
