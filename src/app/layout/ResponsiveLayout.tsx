import type { ReactNode } from 'react'
interface Props {
  children: ReactNode
  className?: string
}
export function ResponsiveLayout({ children, className = '' }: Props) {
  return (
    <div className={['responsive-layout', className].filter(Boolean).join(' ')}>
      {children}
    </div>
  )
}
