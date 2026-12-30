export interface DurableStub {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>
}
export interface DurableNamespace {
  idFromName(name: string): unknown
  get(id: unknown): DurableStub
}
export interface RateLimitBinding {
  limit(options: { key: string; delta?: number }): Promise<{ success: boolean }>
}
export interface Env {
  OAUTH_RATE_LIMITER: RateLimitBinding
  API_RATE_LIMITER: RateLimitBinding
  OWNER_GUARD: DurableNamespace
  APP_ENVIRONMENT: 'production' | 'test'
  DROPBOX_APP_KEY: string
  DROPBOX_APP_SECRET: string
  DROPBOX_REDIRECT_URI: string
  APP_RETURN_URI_ANDROID: string
  APP_RETURN_URI_PWA: string
  ALLOWED_APP_ORIGINS: string
  TOKEN_ENCRYPTION_KEY: string
  BACKUP_KEYRING_JSON: string
  ACTIVE_BACKUP_KEY_ID: string
  BACKUP_ROOT_PATH: string
}
export interface DropboxToken {
  access_token: string
  refresh_token?: string
  token_type: string
  expires_in: number
}
export interface DropboxAccount {
  account_id: string
}
