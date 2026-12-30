import type { ButtonHTMLAttributes } from 'react'

export type ActionButtonVariant = 'primary' | 'secondary' | 'quiet' | 'danger'

export interface ActionButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ActionButtonVariant
}

/** Shared native button contract; feature styles remain with the owning feature. */
export function ActionButton({
  type = 'button',
  variant = 'secondary',
  ...props
}: ActionButtonProps) {
  return (
    <button
      {...props}
      type={type}
      data-ui-component="action-button"
      data-variant={variant}
    />
  )
}
