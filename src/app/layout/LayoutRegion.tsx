import type { CSSProperties, ReactNode } from 'react'
export interface RegionColumns {
  mobile?: number
  tablet?: number
  desktop?: number
}
interface Props {
  children: ReactNode
  columns?: RegionColumns
  className?: string
  regionId: string
}
export function LayoutRegion({
  children,
  columns = {},
  className = '',
  regionId,
}: Props) {
  const style = {
    '--region-mobile': columns.mobile ?? 12,
    '--region-tablet': columns.tablet ?? 12,
    '--region-desktop': columns.desktop ?? 12,
  } as CSSProperties
  return (
    <section
      className={['layout-region', className].filter(Boolean).join(' ')}
      data-region={regionId}
      style={style}
    >
      {children}
    </section>
  )
}
