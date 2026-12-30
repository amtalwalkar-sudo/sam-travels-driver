/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_GEOAPIFY_API_KEY?: string
  readonly VITE_APP_ENV?: 'production' | 'test'
  readonly VITE_BACKUP_WORKER_URL?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
