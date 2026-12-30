import type { HTMLAttributes } from 'react'

export interface DialogSurfaceProps
  extends HTMLAttributes<HTMLElement> {
  labelledBy: string
}

/** Shared accessible dialog surface; backdrop, focus and dismissal stay with its controller. */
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
