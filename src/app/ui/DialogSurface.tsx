import type { HTMLAttributes } from 'react'

export type DialogSurfaceProps = HTMLAttributes<HTMLElement> & {
  labelledBy: string
}

export function DialogSurface({ labelledBy, ...props }: DialogSurfaceProps) {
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
