export interface KV {
  get(key: string): Promise<string | null>
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>
  delete(key: string): Promise<void>
}
export interface DurableStub { fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> }
export interface DurableNamespace { idFromName(name: string): unknown; get(id: unknown): DurableStub }
export interface Env {
  BACKUP_KV: KV
  OWNER_GUARD: DurableNamespace
  DROPBOX_APP_KEY: string
  DROPBOX_APP_SECRET: string
  DROPBOX_REDIRECT_URI: string
  APP_RETURN_URI: string
  ALLOWED_APP_ORIGINS: string
  TOKEN_ENCRYPTION_KEY: string
  BACKUP_KEYRING_JSON: string
  ACTIVE_BACKUP_KEY_ID: string
}
export interface OAuthState { verifier: string; createdAt: number }
export interface DropboxToken { access_token: string; refresh_token?: string; token_type: string; expires_in: number }
export interface DropboxAccount { account_id: string }
