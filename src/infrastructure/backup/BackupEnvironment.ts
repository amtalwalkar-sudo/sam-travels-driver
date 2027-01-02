export const APP_ENVIRONMENT =
  import.meta.env.VITE_APP_ENV === 'test' ? 'test' : 'production'

export const BACKUP_METADATA_KEYS = {
  lastSuccess:
    APP_ENVIRONMENT === 'test'
      ? 'sam-travels-driver:test:backup:last-success:v1'
      : 'sam-travels-driver:backup:last-success:v1',
  cleanReset:
    APP_ENVIRONMENT === 'test'
      ? 'sam-travels-driver:test:backup:clean-reset:v1'
      : 'sam-travels-driver:backup:clean-reset:v1',
} as const

export const BACKUP_INTERVAL_MS = 86400000
