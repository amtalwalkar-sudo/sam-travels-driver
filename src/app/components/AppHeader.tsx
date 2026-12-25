import type { ReactNode } from 'react'

interface Props {
  leadingSlots: ReactNode[]
  centerSlots: ReactNode[]
  trailingSlots: ReactNode[]
  globalControls: ReactNode[]
}

export function AppHeader({
  leadingSlots,
  centerSlots,
  trailingSlots,
  globalControls,
}: Props) {
  return (
    <header className="app-header">
      <div className="header-slot-region header-slot-region--leading">
        {leadingSlots}
      </div>
      <div className="header-slot-region header-slot-region--center">
        {centerSlots}
      </div>
      <div className="header-slot-region header-slot-region--trailing">
        {trailingSlots}
        {globalControls.length > 0 && (
          <div
            className="global-controls"
            role="group"
            aria-label="Global controls"
          >
            {globalControls}
          </div>
        )}
      </div>
    </header>
  )
}
