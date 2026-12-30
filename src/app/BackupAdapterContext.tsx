import { createContext, useContext, type ReactNode } from 'react'
import type { BackupRestoreAdapter } from '../application/backup'

const BackupAdapterContext = createContext<BackupRestoreAdapter | null>(null)

export function BackupAdapterProvider({
  adapter,
  children,
}: {
  adapter: BackupRestoreAdapter
  children: ReactNode
}) {
  return (
    <BackupAdapterContext.Provider value={adapter}>
      {children}
    </BackupAdapterContext.Provider>
  )
}

export function useBackupAdapter(): BackupRestoreAdapter {
  const adapter = useContext(BackupAdapterContext)
  if (!adapter) throw new Error('Backup adapter is not available.')
  return adapter
}
