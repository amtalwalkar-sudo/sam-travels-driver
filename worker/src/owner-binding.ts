import type { Envelope } from './crypto'

interface Transaction {
  get<T>(key: string): Promise<T | undefined>
  put<T>(key: string, value: T): Promise<void>
  delete(key: string): Promise<boolean>
}
interface DurableState {
  storage: {
    transaction<T>(callback: (tx: Transaction) => Promise<T>): Promise<T>
  }
}
interface OAuthState {
  verifier: string
  returnUri: string
  expiresAt: number
}
interface Ticket {
  accountId: string
  expiresAt: number
}
interface Session {
  accountId: string
  expiresAt: number
  epoch: number
}
interface StoredToken {
  accountId: string
  boundAt: string
  refreshToken: Envelope
}

export class OwnerBinding {
  constructor(private readonly state: DurableState) {}

  async fetch(request: Request): Promise<Response> {
    if (request.method !== 'POST') {
      return Response.json({ error: 'method_not_allowed' }, { status: 405 })
    }
    const path = new URL(request.url).pathname
    let body: Record<string, unknown>
    try {
      body = (await request.json()) as Record<string, unknown>
    } catch {
      return Response.json({ error: 'invalid_request' }, { status: 400 })
    }

    if (path === '/bind') {
      const accountId = body.accountId
      if (
        typeof accountId !== 'string' ||
        accountId.length < 4 ||
        accountId.length > 128
      ) {
        return Response.json({ error: 'invalid_account' }, { status: 400 })
      }
      const result = await this.state.storage.transaction(async (tx) => {
        const existing = await tx.get<string>('owner')
        if (existing && existing !== accountId) return 'conflict'
        if (existing === accountId) return 'same'
        await tx.put('owner', accountId)
        await tx.put('boundAt', new Date().toISOString())
        await tx.put('sessionEpoch', 0)
        return 'bound'
      })
      return Response.json(
        { result },
        { status: result === 'conflict' ? 409 : 200 },
      )
    }

    if (path === '/issue-state') {
      const { stateHash, verifier, returnUri, expiresAt } = body
      if (
        typeof stateHash !== 'string' ||
        !/^[a-f0-9]{64}$/.test(stateHash) ||
        typeof verifier !== 'string' ||
        verifier.length < 40 ||
        typeof returnUri !== 'string' ||
        typeof expiresAt !== 'number'
      ) {
        return Response.json({ error: 'invalid_request' }, { status: 400 })
      }
      await this.state.storage.transaction(async (tx) => {
        await tx.put<OAuthState>(`oauth:${stateHash}`, {
          verifier,
          returnUri,
          expiresAt,
        })
      })
      return Response.json({ issued: true })
    }

    if (path === '/consume-state') {
      const hash = body.stateHash
      if (typeof hash !== 'string' || !/^[a-f0-9]{64}$/.test(hash)) {
        return Response.json({ error: 'invalid_request' }, { status: 400 })
      }
      const saved = await this.state.storage.transaction(async (tx) => {
        const key = `oauth:${hash}`
        const value = await tx.get<OAuthState>(key)
        if (!value) return null
        await tx.delete(key)
        return value.expiresAt > Date.now() ? value : null
      })
      return saved
        ? Response.json({
            verifier: saved.verifier,
            returnUri: saved.returnUri,
          })
        : Response.json({ error: 'invalid_state' }, { status: 401 })
    }

    if (path === '/issue-ticket') {
      const { ticketHash, accountId, expiresAt } = body
      if (
        typeof ticketHash !== 'string' ||
        !/^[a-f0-9]{64}$/.test(ticketHash) ||
        typeof accountId !== 'string' ||
        typeof expiresAt !== 'number'
      ) {
        return Response.json({ error: 'invalid_request' }, { status: 400 })
      }
      const issued = await this.state.storage.transaction(async (tx) => {
        if ((await tx.get<string>('owner')) !== accountId) return false
        await tx.put<Ticket>(`ticket:${ticketHash}`, {
          accountId,
          expiresAt,
        })
        return true
      })
      return issued
        ? Response.json({ issued: true })
        : Response.json({ error: 'owner_conflict' }, { status: 409 })
    }

    if (path === '/consume-ticket') {
      const hash = body.ticketHash
      if (typeof hash !== 'string' || !/^[a-f0-9]{64}$/.test(hash)) {
        return Response.json({ error: 'invalid_request' }, { status: 400 })
      }
      const ticket = await this.state.storage.transaction(async (tx) => {
        const key = `ticket:${hash}`
        const value = await tx.get<Ticket>(key)
        if (!value) return null
        await tx.delete(key)
        if (
          value.expiresAt <= Date.now() ||
          (await tx.get<string>('owner')) !== value.accountId
        ) {
          return null
        }
        return value
      })
      return ticket
        ? Response.json({ accountId: ticket.accountId })
        : Response.json({ error: 'invalid_ticket' }, { status: 401 })
    }

    if (path === '/save-token') {
      const { accountId, boundAt, refreshToken } = body
      if (
        typeof accountId !== 'string' ||
        typeof boundAt !== 'string' ||
        !refreshToken ||
        typeof refreshToken !== 'object'
      ) {
        return Response.json({ error: 'invalid_request' }, { status: 400 })
      }
      const saved = await this.state.storage.transaction(async (tx) => {
        if ((await tx.get<string>('owner')) !== accountId) return false
        await tx.put<StoredToken>('dropbox-token', {
          accountId,
          boundAt,
          refreshToken: refreshToken as Envelope,
        })
        return true
      })
      return saved
        ? Response.json({ saved: true })
        : Response.json({ error: 'owner_conflict' }, { status: 409 })
    }

    if (path === '/get-token') {
      const accountId = body.accountId
      if (typeof accountId !== 'string')
        return Response.json({ error: 'invalid_request' }, { status: 400 })
      const token = await this.state.storage.transaction(async (tx) => {
        if ((await tx.get<string>('owner')) !== accountId) return null
        return tx.get<StoredToken>('dropbox-token')
      })
      return token
        ? Response.json({ refreshToken: token.refreshToken })
        : Response.json({ error: 'connection_missing' }, { status: 404 })
    }

    if (path === '/update-token') {
      const { accountId, refreshToken } = body
      if (
        typeof accountId !== 'string' ||
        !refreshToken ||
        typeof refreshToken !== 'object'
      ) {
        return Response.json({ error: 'invalid_request' }, { status: 400 })
      }
      const updated = await this.state.storage.transaction(async (tx) => {
        if ((await tx.get<string>('owner')) !== accountId) return false
        const existing = await tx.get<StoredToken>('dropbox-token')
        if (!existing) return false
        await tx.put<StoredToken>('dropbox-token', {
          ...existing,
          refreshToken: refreshToken as Envelope,
        })
        return true
      })
      return updated
        ? Response.json({ updated: true })
        : Response.json({ error: 'owner_conflict' }, { status: 409 })
    }

    if (path === '/connection') {
      const token = await this.state.storage.transaction((tx) =>
        tx.get<StoredToken>('dropbox-token'),
      )
      return Response.json(
        token
          ? {
              connected: true,
              accountId: token.accountId,
              boundAt: token.boundAt,
            }
          : { connected: false },
      )
    }

    if (path === '/issue-session') {
      const { tokenHash, accountId, expiresAt } = body
      if (
        typeof tokenHash !== 'string' ||
        !/^[a-f0-9]{64}$/.test(tokenHash) ||
        typeof accountId !== 'string' ||
        typeof expiresAt !== 'number'
      ) {
        return Response.json({ error: 'invalid_request' }, { status: 400 })
      }
      const issued = await this.state.storage.transaction(async (tx) => {
        if ((await tx.get<string>('owner')) !== accountId) return false
        const epoch = (await tx.get<number>('sessionEpoch')) ?? 0
        await tx.put<Session>(`session:${tokenHash}`, {
          accountId,
          expiresAt,
          epoch,
        })
        return true
      })
      return issued
        ? Response.json({ issued: true })
        : Response.json({ error: 'owner_conflict' }, { status: 409 })
    }

    if (path === '/validate-session') {
      const tokenHash = body.tokenHash
      if (typeof tokenHash !== 'string' || !/^[a-f0-9]{64}$/.test(tokenHash)) {
        return Response.json({ error: 'invalid_session' }, { status: 401 })
      }
      const accountId = await this.state.storage.transaction(async (tx) => {
        const key = `session:${tokenHash}`
        const session = await tx.get<Session>(key)
        if (!session) return null
        const owner = await tx.get<string>('owner')
        const epoch = (await tx.get<number>('sessionEpoch')) ?? 0
        if (
          session.expiresAt <= Date.now() ||
          session.epoch !== epoch ||
          session.accountId !== owner
        ) {
          await tx.delete(key)
          return null
        }
        return session.accountId
      })
      return accountId
        ? Response.json({ accountId })
        : Response.json({ error: 'invalid_session' }, { status: 401 })
    }

    if (path === '/disconnect') {
      const accountId = body.accountId
      if (typeof accountId !== 'string') {
        return Response.json({ error: 'invalid_request' }, { status: 400 })
      }
      const disconnected = await this.state.storage.transaction(async (tx) => {
        if ((await tx.get<string>('owner')) !== accountId) return false
        await tx.delete('dropbox-token')
        const epoch = (await tx.get<number>('sessionEpoch')) ?? 0
        await tx.put('sessionEpoch', epoch + 1)
        return true
      })
      return disconnected
        ? Response.json({ disconnected: true })
        : Response.json({ error: 'owner_conflict' }, { status: 409 })
    }

    return Response.json({ error: 'not_found' }, { status: 404 })
  }
}
