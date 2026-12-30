import type { LabelHTMLAttributes } from 'react'

/** Shared label contract with native label semantics and feature-owned styling. */
export function FieldLabel(props: LabelHTMLAttributes<HTMLLabelElement>) {
  return <label {...props} data-ui-component="field-label" />
}
