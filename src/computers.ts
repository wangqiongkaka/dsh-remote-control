/** Desktop pairing on the same HTTPS relay. The host-to-host secret never enters a browser. */
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'
import { MACHINE_LIMIT, MACHINE_NAME_LIMIT } from './machines.ts'

export const COMPUTER_ROUTE = '/_dsh/computer'
const TOKEN = /^[\w-]{43}$/u
const token = (): string => randomBytes(32).toString('base64url')

export interface Computer { name: string; origin: string }
interface Pair extends Computer { key: string }

export function equalToken(actual: string | undefined, expected: string): boolean {
  if (actual === undefined) return false
  const a = Buffer.from(actual)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

function validName(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '' && value.length <= MACHINE_NAME_LIMIT
}

async function exchange(origin: string, secret: string, body: object): Promise<Record<string, unknown>> {
  const response = await fetch(origin + COMPUTER_ROUTE, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10_000),
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + secret },
    body: JSON.stringify(body),
  })
  const json = response.headers.get('content-type')?.startsWith('application/json')
  if (!response.ok || !json) {
    if (response.status === 409 && json) {
      const error = (await response.json().catch(() => null) as { error?: unknown } | null)?.error
      if (error === 'limit') throw new Error('limit')
    } else await response.body?.cancel()
    throw new Error(response.status === 401 ? 'unauthorized' : 'unreachable')
  }
  const result: unknown = await response.json()
  if (!result || typeof result !== 'object' || Array.isArray(result)) throw new Error('unreachable')
  return result as Record<string, unknown>
}

export function computerPairs(
  directory: string, publicUrl: string | undefined, name: string, ttl: number,
  disconnect: (origin: string) => void, idle: () => void,
) {
  const base = URL.parse(publicUrl ?? '')
  const origin = base?.origin
  const file = join(directory, 'computers.json')
  let pairs: Pair[] = []
  let invitation: { ticket: string; expiresAt: number; claiming: boolean } | undefined
  let expiry: ReturnType<typeof setTimeout> | undefined
  let pending: { origin: string; nonce: string; key: string } | undefined
  const other = (value: unknown): value is string => {
    if (typeof value !== 'string' || value === origin) return false
    const url = URL.parse(value)
    return url?.protocol === 'https:' && url.hostname === base?.hostname && url.origin === value
  }
  try {
    const stored = JSON.parse(readFileSync(file, 'utf8'))
    if (origin && stored.origin === origin && Array.isArray(stored.computers)) {
      pairs = stored.computers.filter((p: Pair) => p && other(p.origin) && validName(p.name)
        && typeof p.key === 'string' && TOKEN.test(p.key)).slice(0, MACHINE_LIMIT)
    }
  } catch { /* Unreadable records grant no access. */ }

  const state = () => ({
    name, origin, computers: pairs.map(({ name, origin }) => ({ name, origin })),
    ...invitation && Date.now() < invitation.expiresAt
      ? { url: origin + '/#computer=' + invitation.ticket, expiresAt: invitation.expiresAt } : {},
  })

  const save = (next: Pair[]): void => {
    if (next.length > MACHINE_LIMIT) throw new Error('limit')
    try {
      if (next.length === 0) rmSync(file, { force: true })
      else {
        mkdirSync(directory, { recursive: true, mode: 0o700 })
        const temp = file + '.' + token()
        try {
          writeFileSync(temp, JSON.stringify({ origin, computers: next }), { mode: 0o600, flag: 'wx' })
          renameSync(temp, file)
        } finally { rmSync(temp, { force: true }) }
      }
    } catch { throw new Error('saveFailed') }
    pairs = next
  }
  const remember = (peer: Pair): void => {
    save([...pairs.filter(p => p.origin !== peer.origin), peer])
    disconnect(peer.origin)
  }
  const remove = (peer: Pair): void => {
    save(pairs.filter(p => p !== peer))
    disconnect(peer.origin)
  }
  const cancel = (): void => {
    clearTimeout(expiry)
    invitation = undefined
  }
  const invite = () => {
    cancel()
    invitation = { ticket: token(), expiresAt: Date.now() + ttl, claiming: false }
    expiry = setTimeout(() => { cancel(); idle() }, ttl).unref()
    return state()
  }
  const pair = async (link: string, start: () => Promise<unknown>): Promise<void> => {
    const url = URL.parse(link.trim())
    const ticket = url?.hash.slice('#computer='.length)
    if (!url || !other(url.origin) || !ticket || !TOKEN.test(ticket)
      || link.trim() !== url.origin + '/#computer=' + ticket) throw new Error('invalidInvitation')
    if (pairs.length >= MACHINE_LIMIT && !pairs.some(p => p.origin === url.origin)) throw new Error('limit')
    await start()
    // Only the plugin at the claimed address can return this key on the callback.
    pending = { origin: url.origin, nonce: token(), key: token() }
    try {
      const peer = await exchange(url.origin, ticket, { action: 'pair', name, origin, nonce: pending.nonce })
      if (!validName(peer.name) || typeof peer.key !== 'string' || !equalToken(peer.key, pending.key)) {
        throw new Error('unauthorized')
      }
      try {
        remember({ origin: url.origin, name: peer.name, key: pending.key })
      } catch (error) {
        await exchange(url.origin, pending.key, { action: 'remove', origin }).catch(() => {})
        throw error
      }
    } finally { pending = undefined }
  }

  const open = async (address: string) => {
    const peer = pairs.find(p => p.origin === address)
    if (!peer) throw new Error('unauthorized')
    const result = await exchange(address, peer.key, { action: 'open', origin })
    if (typeof result.ticket !== 'string' || !TOKEN.test(result.ticket)) throw new Error('unauthorized')
    return { url: address + '/?desktop=' + result.ticket }
  }

  const unpair = async (address: string): Promise<boolean> => {
    const peer = pairs.find(p => p.origin === address)
    if (!peer) return true
    remove(peer)
    try {
      return (await exchange(address, peer.key, { action: 'remove', origin })).removed === true
    } catch { return false }
  }

  const receive = async (req: IncomingMessage, res: ServerResponse, grant: (address: string) => string): Promise<void> => {
    res.setHeader('cache-control', 'no-store')
    const auth = /^Bearer ([\w-]{43})$/u.exec(req.headers.authorization ?? '')?.[1]
    if (!auth || req.method !== 'POST' || req.headers.origin !== undefined || req.headers['sec-fetch-site']
      || req.headers['content-type'] !== 'application/json') { res.writeHead(403).end(); return }
    try {
      const chunks: Buffer[] = []
      let size = 0
      for await (const chunk of req) {
        size += chunk.length
        if (size > 2048) { res.writeHead(413).end(); return }
        chunks.push(chunk)
      }
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
      if (!other(body?.origin)) { res.writeHead(400).end(); return }
      const reply = (value: object): void => {
        res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(value))
      }
      if (body.action === 'confirm' && pending && pending.origin === body.origin && equalToken(auth, pending.nonce)) {
        reply({ key: pending.key })
        return
      }
      if (body.action === 'pair' && invitation && !invitation.claiming && Date.now() < invitation.expiresAt
        && equalToken(auth, invitation.ticket) && validName(body.name)
        && typeof body.nonce === 'string' && TOKEN.test(body.nonce)) {
        if (pairs.length >= MACHINE_LIMIT && !pairs.some(p => p.origin === body.origin)) {
          res.writeHead(409, { 'content-type': 'application/json' }).end(JSON.stringify({ error: 'limit' }))
          return
        }
        const current = invitation
        current.claiming = true
        try {
          const proof = await exchange(body.origin, body.nonce, { action: 'confirm', origin })
          if (invitation !== current || Date.now() >= current.expiresAt
            || typeof proof.key !== 'string' || !TOKEN.test(proof.key)) throw new Error('unauthorized')
          remember({ origin: body.origin, name: body.name, key: proof.key })
          cancel()
          reply({ name, key: proof.key })
        } finally { current.claiming = false }
        return
      }
      const peer = pairs.find(p => p.origin === body.origin)
      if (peer && equalToken(auth, peer.key)) {
        if (body.action === 'open') { reply({ ticket: grant(peer.origin) }); return }
        if (body.action === 'remove') {
          remove(peer)
          res.once('finish', idle)
          reply({ removed: true })
          return
        }
      }
      res.writeHead(401).end()
    } catch (error) {
      const code = error instanceof Error ? error.message : ''
      if (code === 'unauthorized') res.writeHead(401).end()
      else if (code === 'limit') res.writeHead(409, { 'content-type': 'application/json' }).end(JSON.stringify({ error: 'limit' }))
      else res.writeHead(409).end()
    }
  }

  return { state, invite, cancel, pair, open, unpair, receive, hasPairs: () => pairs.length > 0 }
}
