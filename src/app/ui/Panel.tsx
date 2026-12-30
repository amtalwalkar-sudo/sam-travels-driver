import type { HTMLAttributes } from 'react'

/** Semantic content panel; visual treatment is supplied by its owner. */
export function Panel(props: HTMLAttributes<HTMLElement>) {
  return <section {...props} data-ui-component="panel" />
}
