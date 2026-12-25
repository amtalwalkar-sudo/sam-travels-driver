import type { ReactNode } from 'react'
import { LayoutRegion } from './LayoutRegion'
import type { RegionColumns } from './LayoutRegion'

export const LAYOUT_BREAKPOINTS = {
  tablet: 760,
  desktop: 1040,
} as const

export type LayoutBreakpoint = 'mobile' | 'tablet' | 'desktop'

export interface ResponsiveRegion {
  /** Stable identity; array order controls visual and reading order. */
  id: string
  content: ReactNode
  columns?: RegionColumns
  className?: string
}

interface Props {
  regions: readonly ResponsiveRegion[]
  className?: string
}

export function resolveLayoutBreakpoint(width: number): LayoutBreakpoint {
  if (!Number.isFinite(width) || width < 0) {
    throw new Error('Viewport width must be a non-negative finite number.')
  }
  if (width >= LAYOUT_BREAKPOINTS.desktop) return 'desktop'
  if (width >= LAYOUT_BREAKPOINTS.tablet) return 'tablet'
  return 'mobile'
}

export function getRegionColumnSpan(
  columns: RegionColumns | undefined,
  breakpoint: LayoutBreakpoint,
): number {
  const span = columns?.[breakpoint] ?? 12
  if (!Number.isInteger(span) || span < 1 || span > 12) {
    throw new Error(
      `Region column span for ${breakpoint} must be an integer from 1 to 12.`,
    )
  }
  return span
}

export function validateResponsiveRegions(
  regions: readonly ResponsiveRegion[],
): void {
  const ids = new Set<string>()
  for (const region of regions) {
    if (!region.id.trim() || region.id !== region.id.trim()) {
      throw new Error(
        'Region ids must be non-empty and have no surrounding whitespace.',
      )
    }
    if (ids.has(region.id)) {
      throw new Error(`Duplicate layout region id: ${region.id}`)
    }
    ids.add(region.id)
    for (const breakpoint of ['mobile', 'tablet', 'desktop'] as const) {
      getRegionColumnSpan(region.columns, breakpoint)
    }
  }
}

/**
 * Regions are deliberately data-driven: append, filter, or reorder the array
 * to compose a different screen without changing the shell or its neighbours.
 */
export function ResponsiveLayout({ regions, className = '' }: Props) {
  validateResponsiveRegions(regions)
  return (
    <div className={['responsive-layout', className].filter(Boolean).join(' ')}>
      {regions.map((region) => (
        <LayoutRegion
          key={region.id}
          regionId={region.id}
          columns={region.columns}
          className={region.className}
        >
          {region.content}
        </LayoutRegion>
      ))}
    </div>
  )
}
