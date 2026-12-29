interface Tx {
  get<T>(key: string): Promise<T | undefined>
  put<T>(key: string, value: T): Promise<void>
  delete(key: string): Promise<boolean>
}
interface State {
  storage: { transaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> }
}
interface Ticket {
  accountId: string
  expiresAt: number
}
export class OwnerBinding {
  constructor(private readonly state: State) {}
  async fetch(request: Request): Promise<Response> {
    if (request.method !== 'POST')
      return Response.json({ error: 'method_not_allowed' }, { status: 405 })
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
      )
        return Response.json({ error: 'invalid_account' }, { status: 400 })
      const result = await this.state.storage.transaction(async (tx) => {
        const current = await tx.get<string>('owner')
        if (current && current !== accountId) return 'conflict'
        if (current === accountId) return 'same'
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
    if (path === '/issue-ticket') {
      const { ticketHash, accountId, expiresAt } = body
      if (
        typeof ticketHash !== 'string' ||
        !/^[a-f0-9]{64}$/.test(ticketHash) ||
        typeof accountId !== 'string' ||
        typeof expiresAt !== 'number'
      )
        return Response.json({ error: 'invalid_request' }, { status: 400 })
      const ok = await this.state.storage.transaction(async (tx) => {
        if ((await tx.get<string>('owner')) !== accountId) return false
        await tx.put<Ticket>(`ticket:${ticketHash}`, { accountId, expiresAt })
        return true
      })
      return ok
        ? Response.json({ issued: true })
        : Response.json({ error: 'owner_conflict' }, { status: 409 })
    }
    if (path === '/consume-ticket') {
      const hash = body.ticketHash
      if (typeof hash !== 'string' || !/^[a-f0-9]{64}$/.test(hash))
        return Response.json({ error: 'invalid_request' }, { status: 400 })
      const result = await this.state.storage.transaction(async (tx) => {
        const key = `ticket:${hash}`
        const ticket = await tx.get<Ticket>(key)
        if (!ticket) return null
        await tx.delete(key)
        if (
          ticket.expiresAt <= Date.now() ||
          (await tx.get<string>('owner')) !== ticket.accountId
        )
          return null
        return { accountId: ticket.accountId }
      })
      return result
        ? Response.json(result)
        : Response.json({ error: 'invalid_ticket' }, { status: 401 })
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
      )
        return Response.json({ error: 'invalid_request' }, { status: 400 })
      await this.state.storage.transaction(async (tx) => {
        await tx.put(`oauth:${stateHash}`, { verifier, returnUri, expiresAt })
      })
      return Response.json({ issued: true })
    }
    if (path === '/consume-state') {
      const hash = body.stateHash
      if (typeof hash !== 'string' || !/^[a-f0-9]{64}$/.test(hash))
        return Response.json({ error: 'invalid_request' }, { status: 400 })
      const result = await this.state.storage.transaction(async (tx) => {
        const key = `oauth:${hash}`
        const saved = await tx.get<{
          verifier: string
          returnUri: string
          expiresAt: number
        }>(key)
        if (!saved) return null
        await tx.delete(key)
        return saved.expiresAt > Date.now()
          ? { verifier: saved.verifier, returnUri: saved.returnUri }
          : null
      })
      return result
        ? Response.json(result)
        : Response.json({ error: 'invalid_state' }, { status: 401 })
    }
    if (path === '/issue-state') {
      const { stateHash, verifier, expiresAt } = body
      if (
        typeof stateHash !== 'string' ||
        !/^[a-f0-9]{64}$/.test(stateHash) ||
        typeof verifier !== 'string' ||
        verifier.length < 40 ||
        typeof expiresAt !== 'number'
      )
        return Response.json({ error: 'invalid_request' }, { status: 400 })
      await this.state.storage.transaction(async (tx) => {
        await tx.put(`oauth:${stateHash}`, { verifier, expiresAt })
      })
      return Response.json({ issued: true })
    }
    if (path === '/consume-state') {
      const hash = body.stateHash
      if (typeof hash !== 'string' || !/^[a-f0-9]{64}$/.test(hash))
        return Response.json({ error: 'invalid_request' }, { status: 400 })
      const result = await this.state.storage.transaction(async (tx) => {
        const key = `oauth:${hash}`
        const saved = await tx.get<{ verifier: string; expiresAt: number }>(key)
        if (!saved) return null
        await tx.delete(key)
        return saved.expiresAt > Date.now()
          ? { verifier: saved.verifier }
          : null
      })
      return result
        ? Response.json(result)
        : Response.json({ error: 'invalid_state' }, { status: 401 })
    }
    if (path === '/session-epoch' || path === '/revoke-sessions') {
      const epoch = await this.state.storage.transaction(async (tx) => {
        const owner = await tx.get<string>('owner')
        if (!owner) return null
        const current = (await tx.get<number>('sessionEpoch')) ?? 0
        const next = path === '/revoke-sessions' ? current + 1 : current
        if (next !== current) await tx.put('sessionEpoch', next)
        return next
      })
      return epoch === null
        ? Response.json({ error: 'not_connected' }, { status: 404 })
        : Response.json({ epoch })
    }
    return Response.json({ error: 'not_found' }, { status: 404 })
  }
}
