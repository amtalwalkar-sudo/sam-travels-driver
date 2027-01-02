import { createContext, useContext, type ReactNode } from 'react'
import type { BackupRuntime } from '../application/backup/BackupPorts'

const BackupRuntimeContext = createContext<BackupRuntime | null>(null)

export function BackupRuntimeProvider({
  value,
  children,
}: {
  value: BackupRuntime
  children: ReactNode
}) {
  return (
    <BackupRuntimeContext.Provider value={value}>
      {children}
    </BackupRuntimeContext.Provider>
  )
}

export function useBackupRuntime(): BackupRuntime {
  const runtime = useContext(BackupRuntimeContext)
  if (!runtime) throw new Error('Backup runtime is not available.')
  return runtime
}
