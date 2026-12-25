import type { ReactNode } from 'react'
import { AppHeader } from './components/AppHeader'
import { AppNavigation } from './components/AppNavigation'
import './shell.css'

interface AppShellProps {
  children: ReactNode
}

export function AppShell({ children }: AppShellProps) {
  return (
    <div className="app-shell">
      <AppHeader />
      <main className="app-content">{children}</main>
      <AppNavigation />
    </div>
  )
}
