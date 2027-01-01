import type { BackupRemoteGateway } from '../../application/backup/BackupPorts'
import { APP_ENVIRONMENT } from './BackupEnvironment'

export interface SnapshotSummary {
  snapshotId: string
  createdAt: string
  sizeBytes: number
}

export class BackupWorkerGateway implements BackupRemoteGateway {
  readonly baseUrl: string

  constructor(baseUrl = import.meta.env.VITE_BACKUP_WORKER_URL || '') {
    this.baseUrl = baseUrl.replace(/\/$/, '')
  }

  get isConfigured(): boolean {
    return Boolean(this.baseUrl)
  }

  async publicRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
    return this.send<T>(path, undefined, init)
  }

  async request<T>(
    path: string,
    token: string,
    init: RequestInit = {},
  ): Promise<T> {
    return this.send<T>(path, token, init)
  }

  async getStatus(token: string): Promise<{ connected: boolean }> {
    return this.request<{ connected: boolean }>('/v1/backup/status', token)
  }

  async listSnapshots(token: string): Promise<SnapshotSummary[]> {
    const result = await this.request<{ snapshots: SnapshotSummary[] }>(
      '/v1/backups',
      token,
    )
    return result.snapshots
  }

  async startAuthorization(platform: 'android' | 'pwa'): Promise<string> {
    const result = await this.publicRequest<{ authorizationUrl: string }>(
      `/oauth/dropbox/start?platform=${platform}`,
    )
    if (!result.authorizationUrl.startsWith('https://www.dropbox.com/')) {
      throw new Error('Invalid Dropbox authorization URL.')
    }
    return result.authorizationUrl
  }

  async completeAuthorization(ticket: string): Promise<string> {
    const result = await this.publicRequest<{
      sessionToken?: string
      error?: string
    }>('/oauth/dropbox/complete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ticket }),
    })
    if (!result.sessionToken) {
      throw new Error(result.error ?? 'Dropbox connection failed.')
    }
    return result.sessionToken
  }

  async uploadSnapshot(
    token: string,
    snapshot: unknown,
  ): Promise<{ verified: true; retainedCount: number }> {
    return this.request<{ verified: true; retainedCount: number }>(
      '/v1/backups',
      token,
      {
        method: 'POST',
        body: JSON.stringify({ snapshot }),
      },
    )
  }

  async getSnapshot<T>(token: string, id: string): Promise<T> {
    return this.request(
      `/v1/backups/${encodeURIComponent(id)}`,
      token,
    )
  }

  async disconnect(token: string): Promise<void> {
    await this.request<unknown>('/v1/dropbox/connection', token, {
      method: 'DELETE',
    })
  }

  async checkHealth(): Promise<void> {
    await this.publicRequest('/health')
  }

  private async send<T>(
    path: string,
    token: string | undefined,
    init: RequestInit,
  ): Promise<T> {
    if (!this.baseUrl) {
      throw new Error('Backup Worker URL is not configured.')
    }
    const response = await fetch(this.baseUrl + path, {
      ...init,
      cache: 'no-store',
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...init.headers,
      },
    })
    if (
      response.headers.get('X-Sam-Travels-Environment') !== APP_ENVIRONMENT
    ) {
      throw new Error(
        'Backup environment mismatch. Refusing to access cloud data.',
      )
    }
    const body = (await response.json().catch(() => ({}))) as {
      error?: string
    } & T
    if (!response.ok) {
      if (
        body.error === 'unauthorized' ||
        body.error === 'dropbox_reauthorization_required'
      ) {
        throw new Error('Dropbox authorization expired. Connect Dropbox again.')
      }
      throw new Error(
        (body.error ?? 'backup_operation_failed').replaceAll('_', ' '),
      )
    }
    return body
  }
}
