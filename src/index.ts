/** Paired phone and computer access to DSH Web through a managed SSH reverse tunnel. */

import { spawn, type ChildProcess } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import {
  createServer, request as httpRequest, STATUS_CODES,
  type IncomingHttpHeaders, type IncomingMessage, type Server, type ServerResponse,
} from 'node:http'
import type { AddressInfo } from 'node:net'
import { homedir, hostname } from 'node:os'
import { dirname, isAbsolute, join } from 'node:path'
import type { Duplex } from 'node:stream'
import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import type {} from '@deepseek-ai/dsh-client-connection'
import type { WebEntryUrl } from '@deepseek-ai/dsh-host-webserver'
import type { WorkspaceId } from '@deepseek-ai/dsh-workspace'
import { DEFAULT_AGENT_BOARD_ROWS, phoneDocument, remoteErrorDocument } from './phone-document.ts'
import { computerPairs, COMPUTER_ROUTE, equalToken } from './computers.ts'
import { remoteBrowser } from './remote-browser.ts'
import { computerFiles } from './remote-files.ts'
import { notificationSettings, pushBark, watchSessions, type BarkConfig } from './notify.ts'
import {
  cookieValue, machineOrigin, machinesCookie, MACHINE_NAME_LIMIT, MACHINES_COOKIE, parseMachines, publicPort, withMachine,
} from './machines.ts'

export const name = 'dsh-remote-control'
export const inject = ['connection', 'webServer', 'workspaceRegistry']

/** An explicit SSH reverse tunnel to an HTTPS reverse proxy on the server. */
interface SshConfig {
  destination: string
  publicUrl: string
  binary: string
  port: number
  remotePort: number
  identityFile?: string
}

/** Tunnel and pairing settings. */
export interface Config {
  /** SSH reverse tunnel to the public server; credentials stay in OpenSSH. */
  ssh?: SshConfig | undefined
  /** When set, push waiting and finished Sessions to the phone through Bark. */
  bark?: BarkConfig | undefined
  invitationTtlMs: number
  /** Phone access lifetime; 0 disables time-based expiry. */
  browserTtlMs: number
  startupTimeoutMs: number
  stopTimeoutMs: number
  /** How long a phone's live stream may send nothing before it counts as gone. */
  phoneSilenceMs: number
  /** Maximum visible rows in the phone Agent board list before scrolling inside. */
  agentBoardRows: number
  /** This computer's name in switchers; defaults to the host name. */
  machineName?: string
  /** Chromium-based browser that opens links on this computer; defaults to an installed Chrome, Edge or Chromium. */
  browserBinary?: string
}

const SSH_DESTINATION = /^(?:[A-Za-z0-9_][A-Za-z0-9_.-]*@)?(?:[A-Za-z0-9_][A-Za-z0-9_.-]*|[A-Fa-f0-9:]+|\[[A-Fa-f0-9:]+\])$/u

export const Config: z<Config> = z.object({
  ssh: z.union([z.object({
    destination: z.string().pattern(SSH_DESTINATION).required(),
    publicUrl: z.string().min(1).required(),
    binary: z.string().min(1).default('ssh'),
    port: z.natural().min(1).max(65_535).default(22),
    remotePort: z.natural().min(1).max(65_535).default(18_080),
    identityFile: z.string().min(1),
  }), z.const(undefined)]),
  bark: z.union([z.object({
    key: z.string().min(1).required(),
    server: z.string().pattern(/^https?:\/\/[^\s]+$/u).default('https://api.day.app'),
  }), z.const(undefined)]),
  invitationTtlMs: z.natural().min(1_000).default(5 * 60_000),
  browserTtlMs: z.union([z.const(0), z.natural().min(1_000).max(24 * 60 * 60_000)]).default(0),
  startupTimeoutMs: z.natural().min(1_000).default(30_000),
  stopTimeoutMs: z.natural().min(1_000).default(5_000),
  phoneSilenceMs: z.natural().min(1_000).default(60_000),
  agentBoardRows: z.natural().min(1).default(DEFAULT_AGENT_BOARD_ROWS),
  machineName: z.string().min(1).max(MACHINE_NAME_LIMIT),
  browserBinary: z.string().min(1),
})

/** Public proxy plus the upgraded sockets `closeAllConnections()` does not reach. */
interface Proxy {
  server: Server
  closeStreams: () => void
}

interface Tunnel {
  child: ChildProcess
  exited: Promise<void>
  proxy: Proxy & {
    invite: (refresh?: boolean) => Invitation
    paired: () => boolean
    phoneInvitationUntil: () => number
    disconnect: (origin: string) => void
    disconnectPhone: () => void
    /** Access expiry, -1 for unlimited access, or 0 while nobody is paired. */
    pairedUntil: () => number
  }
}

/** A usable pairing link and phone access expiry (-1 unlimited, 0 unpaired). */
type Invitation = { url: string; expiresAt: number; pairedUntil: number }

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function cliEnv(): Record<string, string> {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name, value]) =>
    value !== undefined && !/KEY|PASSWORD|SECRET|TOKEN/i.test(name)
    && !name.toUpperCase().startsWith('DSH_'))) as Record<string, string>
  // Apps launched from Finder or the Dock get /usr/bin:/bin:/usr/sbin:/sbin, which misses
  // Homebrew CLIs; spawn looks the binary up in this PATH.
  env.PATH = [env.PATH, '/usr/local/bin', '/opt/homebrew/bin'].filter(Boolean).join(':')
  return env
}

/** Keep the public origin usable by Secure cookies and the existing Host/Origin fence. */
function sshPublicUrl(ssh: SshConfig): string {
  if (!SSH_DESTINATION.test(ssh.destination)) throw new Error('Invalid SSH destination')
  if (![ssh.port, ssh.remotePort].every(port => Number.isSafeInteger(port) && port >= 1 && port <= 65_535)) {
    throw new Error('Invalid SSH port')
  }
  if (ssh.identityFile !== undefined && !isAbsolute(ssh.identityFile) && !ssh.identityFile.startsWith('~/')) {
    throw new Error('SSH identityFile must be absolute or start with ~/')
  }
  let url: URL
  try { url = new URL(ssh.publicUrl) } catch { throw new Error('Invalid SSH publicUrl') }
  if (url.protocol !== 'https:' || url.username !== '' || url.password !== ''
    || url.pathname !== '/' || url.search !== '' || url.hash !== '') {
    throw new Error('SSH publicUrl must be an HTTPS origin without credentials, path, query or fragment')
  }
  return url.origin + '/'
}

function sshArguments(ssh: SshConfig, proxyPort: number): string[] {
  const args = ['-N', '-T', '-v',
    '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes', '-o', 'ExitOnForwardFailure=yes',
    '-o', 'ControlMaster=no', '-o', 'ControlPath=none', '-o', 'ForkAfterAuthentication=no',
    '-o', 'ServerAliveInterval=15', '-o', 'ServerAliveCountMax=3', '-p', String(ssh.port),
    '-R', '127.0.0.1:' + String(ssh.remotePort) + ':127.0.0.1:' + String(proxyPort)]
  if (ssh.identityFile !== undefined) {
    const file = ssh.identityFile.startsWith('~/') ? join(homedir(), ssh.identityFile.slice(2)) : ssh.identityFile
    args.push('-i', file, '-o', 'IdentitiesOnly=yes')
  }
  return [...args, ssh.destination]
}

/** Exchange DSH's process token on loopback; this cookie never reaches the phone. */
async function localCookie(ctx: Context, port: number): Promise<string> {
  const base = new URL(`http://127.0.0.1:${port}/`)
  let url: string | undefined
  if ('authenticatedUrl' in ctx.connection && typeof ctx.connection.authenticatedUrl === 'function') {
    url = ctx.connection.authenticatedUrl(base.href)
  } else {
    const entries: WebEntryUrl[] = []
    ctx.emit(ctx.webServer, 'webserver/entry-url', base.href, entries)
    url = entries.find(entry => {
      const candidate = URL.parse(entry.url)
      if (candidate?.origin !== base.origin || candidate.pathname !== '/') return false
      const tokens = candidate.searchParams.getAll('token')
      return tokens.length === 1 && Boolean(tokens[0])
    })?.url
  }
  if (!url) throw new Error('DSH Web browser authentication is unavailable')
  const response = await fetch(url, { redirect: 'manual' })
  const cookie = response.headers.get('set-cookie')?.split(';', 1)[0]
  await response.body?.cancel()
  if (response.status !== 303 || cookie === undefined || cookie === '') {
    throw new Error('DSH Web browser authentication is unavailable')
  }
  return cookie
}

/** A paired phone's access as it outlives the plugin instance: its cookie's hash and expiry (-1 unlimited). */
interface Pairing { hash: string; expiresAt: number }

/** DSH keeps user data under `$DSH_HOME`, or `~/.dsh` when that is unset or blank. */
function pairingFile(): string {
  const home = process.env.DSH_HOME?.trim()
  return join(home === undefined || home === '' ? join(homedir(), '.dsh') : home, 'dsh-remote-control', 'pairing.json')
}

/** The stored pairing while it still grants access. */
function loadPairing(file: string): Pairing | undefined {
  try {
    const value: unknown = JSON.parse(readFileSync(file, 'utf8'))
    if (record(value) && typeof value.hash === 'string' && typeof value.expiresAt === 'number'
      && (value.expiresAt === -1 || Date.now() < value.expiresAt)) return { hash: value.hash, expiresAt: value.expiresAt }
  } catch { /* never paired, stopped, or unreadable */ }
  return undefined
}

function savePairing(file: string, pairing: Pairing | undefined): void {
  if (pairing === undefined) { rmSync(file, { force: true }); return }
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  rmSync(file, { force: true })
  writeFileSync(file, JSON.stringify(pairing), { mode: 0o600 })
}

function tokenHash(token: string): string {
  return createHash('sha256').update(token).digest('base64url')
}

/** Present an admitted request to DSH as its own loopback browser. */
function loopbackHeaders(headers: IncomingHttpHeaders, port: number, dshCookie: string): IncomingHttpHeaders {
  delete headers['x-forwarded-host']
  delete headers['x-forwarded-proto']
  headers.host = '127.0.0.1:' + String(port)
  headers.cookie = dshCookie
  if (headers.origin !== undefined) headers.origin = 'http://127.0.0.1:' + String(port)
  return headers
}

/** Largest HTML document worth rewriting; anything bigger streams through untouched. */
const HTML_LIMIT = 512 * 1024
const DESKTOP_PARENTS = 'frame-ancestors dsh-app://app http://127.0.0.1:* http://localhost:* https://localhost:*'

/** Mark the remote layout before the DSH client starts. */
function sendHtml(
  reply: IncomingMessage, res: ServerResponse, headers: IncomingHttpHeaders, agentBoardRows: number, desktop: boolean,
): void {
  const chunks: Buffer[] = []
  let size = 0
  let streamed = false
  reply.on('data', (chunk: Buffer) => {
    if (streamed) return
    size += chunk.length
    if (size <= HTML_LIMIT) { chunks.push(chunk); return }
    // Too large to rewrite: hand the document over as it arrives instead.
    streamed = true
    const passthrough = { ...headers }
    delete passthrough['content-length']
    res.writeHead(reply.statusCode ?? 502, passthrough)
    for (const buffered of chunks) res.write(buffered)
    chunks.length = 0
    reply.pipe(res)
  })
  reply.on('error', () => { res.destroy() })
  reply.on('end', () => {
    if (streamed) return
    const encoding = reply.headers['content-encoding']
    if (encoding !== undefined && encoding !== 'identity') {
      // Rewriting bytes this function cannot read would corrupt the document.
      res.writeHead(reply.statusCode ?? 502, headers)
      res.end(Buffer.concat(chunks))
      return
    }
    const body = Buffer.concat(chunks).toString('utf8')
    const out = Buffer.from(desktop
      ? body.replace(/<head[^>]*>/iu, '$&<meta data-dsh-remote-computer>')
      : phoneDocument(body, { agentBoardRows }), 'utf8')
    const rewritten: IncomingHttpHeaders = { ...headers, 'content-length': String(out.length) }
    delete rewritten['transfer-encoding']
    res.writeHead(reply.statusCode ?? 502, rewritten)
    res.end(out)
  })
}

/** Forward an admitted browser request to the existing loopback Web server. */
function forward(
  req: IncomingMessage, res: ServerResponse, port: number, dshCookie: string, agentBoardRows: number, desktop: boolean,
): void {
  const headers = { ...req.headers }
  for (const field of req.headers.connection?.split(',') ?? []) delete headers[field.trim().toLowerCase()]
  delete headers.connection
  delete headers['proxy-connection']
  delete headers['keep-alive']
  delete headers.te
  delete headers.trailer
  delete headers.upgrade
  if (String(req.headers.accept ?? '').includes('text/html')) {
    // Documents are rewritten for narrow screens, so they have to arrive uncompressed.
    delete headers['accept-encoding']
  }
  const upstream = httpRequest({
    hostname: '127.0.0.1', port, method: req.method, path: req.url,
    headers: loopbackHeaders(headers, port, dshCookie),
  }, (reply) => {
    const responseHeaders = { ...reply.headers }
    delete responseHeaders['set-cookie']
    delete responseHeaders.connection
    if (req.method === 'GET' && String(reply.headers['content-type'] ?? '').includes('text/html')) {
      if (desktop) {
        const policy = responseHeaders['content-security-policy']
        responseHeaders['content-security-policy'] = policy ? policy + ', ' + DESKTOP_PARENTS : DESKTOP_PARENTS
      }
      sendHtml(reply, res, responseHeaders, agentBoardRows, desktop)
      return
    }
    res.writeHead(reply.statusCode ?? 502, responseHeaders)
    reply.pipe(res)
  })
  upstream.on('error', () => {
    // A cut stream must not look complete to the phone.
    if (res.headersSent) res.destroy()
    else res.writeHead(502).end()
  })
  // Streaming responses otherwise keep the loopback request open after the phone leaves or is revoked.
  res.on('close', () => { if (!res.writableFinished) upstream.destroy() })
  req.pipe(upstream)
}

function refuseUpgrade(socket: Duplex, status: number): void {
  socket.end('HTTP/1.1 ' + String(status) + ' ' + (STATUS_CODES[status] ?? '')
    + '\r\nConnection: close\r\nContent-Length: 0\r\n\r\n')
}

/** An empty masked Pong: a client frame DSH accepts at any time as proof of life. */
const PONG = Buffer.from([0x8a, 0x80, 0, 0, 0, 0])

/** Follow a client's WebSocket byte stream; each call reports whether it now rests between two frames. */
function frameBoundary(): (chunk: Buffer) => boolean {
  let header = Buffer.alloc(0)
  let payload = 0
  return (chunk) => {
    for (let offset = 0; offset < chunk.length;) {
      if (payload > 0) {
        const skipped = Math.min(payload, chunk.length - offset)
        payload -= skipped
        offset += skipped
        continue
      }
      header = Buffer.concat([header, chunk.subarray(offset, ++offset)])
      if (header.length < 2) continue
      const short = (header[1] ?? 0) & 0x7f
      const extended = short === 126 ? 2 : short === 127 ? 8 : 0
      if (header.length < 2 + extended) continue
      // The mask key counts as payload here: only where the frame ends matters.
      payload = (((header[1] ?? 0) & 0x80) === 0 ? 0 : 4)
        + (extended === 0 ? short : extended === 2 ? header.readUInt16BE(2) : Number(header.readBigUInt64BE(2)))
      header = Buffer.alloc(0)
    }
    return payload === 0 && header.length === 0
  }
}

/** Splice an admitted WebSocket handshake (DSH live streams) onto the loopback Web server. */
function tunnel(
  req: IncomingMessage, socket: Duplex, head: Buffer, port: number, dshCookie: string, sockets: Set<Duplex>,
  phoneSilenceMs: number,
): void {
  sockets.add(socket)
  const upstream = httpRequest({
    hostname: '127.0.0.1', port, method: req.method, path: req.url,
    headers: loopbackHeaders({ ...req.headers }, port, dshCookie),
  })
  socket.once('close', () => { sockets.delete(socket); upstream.destroy() })
  upstream.on('error', () => { socket.destroy() })
  upstream.on('response', (reply) => {
    reply.resume()
    refuseUpgrade(socket, reply.statusCode ?? 502)
  })
  upstream.on('upgrade', (reply, upSocket, upHead) => {
    upSocket.on('error', () => { socket.destroy() })
    socket.once('close', () => { upSocket.destroy() })
    upSocket.once('close', () => { socket.destroy() })
    const lines = ['HTTP/1.1 101 Switching Protocols']
    for (const [field, value] of Object.entries(reply.headers)) {
      if (field === 'set-cookie' || value === undefined) continue
      for (const item of Array.isArray(value) ? value : [value]) lines.push(field + ': ' + item)
    }
    socket.write(lines.join('\r\n') + '\r\n\r\n')
    if (upHead.length > 0) socket.write(upHead)
    // DSH ends a stream that leaves two Pings, sent two seconds apart, unanswered. On a relayed
    // tunnel the phone's Pong can spend longer than that queued behind a session snapshot, so a
    // healthy phone was cut off and made to fetch the snapshot again. Answer DSH from here, where
    // the answer cannot be delayed, and judge the phone by a silence a slow link does not reach.
    const between = frameBoundary()
    let idle = head.length === 0 || between(head)
    // A Pong may only go between two of the phone's frames. One frame in flight for longer than
    // DSH waits still ends the stream, as it did before.
    const pongs = setInterval(() => { if (idle) upSocket.write(PONG) }, 1_000)
    // The phone answers the Pings forwarded to it, so it is never this quiet while it is reachable.
    const silence = setTimeout(() => { socket.destroy() }, phoneSilenceMs)
    socket.on('data', (chunk: Buffer) => { idle = between(chunk); silence.refresh() })
    socket.once('close', () => { clearInterval(pongs); clearTimeout(silence) })
    if (head.length > 0) upSocket.write(head)
    upSocket.pipe(socket)
    socket.pipe(upSocket)
  })
  upstream.end()
}

/** Explain a refused page without exposing the scanned token or loading protected assets. */
function remoteFailure(
  res: ServerResponse, status: number, reason: string, others: { name: string; url: string }[] = [],
): void {
  res.writeHead(status, {
    'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store',
    'referrer-policy': 'no-referrer', 'x-dsh-remote-control': status === 401 ? 'unpaired' : 'refused',
    'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
  }).end(remoteErrorDocument(reason, others))
}

/** The display name sent to other devices. */
function machineName(config: Config): string {
  return config.machineName ?? (hostname().replace(/\.local$/u, '').slice(0, MACHINE_NAME_LIMIT) || 'DSH')
}

/** Each controller owns its streams so revocation never interrupts another one. */
function streams() {
  const sockets = new Set<Duplex>()
  const responses = new Set<ServerResponse>()
  const close = (): void => {
    for (const socket of sockets) socket.destroy()
    for (const response of responses) response.destroy()
  }
  return { sockets, responses, close }
}

/** The phone and each paired computer use separate browser credentials. */
function browserProxy(
  baseUrl: string, dshPort: number, dshCookie: string, config: Config,
  phoneFile: string, computers: ReturnType<typeof computerPairs>,
) {
  const phone = streams()
  const desktops = new Map<string, {
    ticket: string; expiresAt: number; hash: string; streams: ReturnType<typeof streams>
  }>()
  const grant = (origin: string): string => {
    const access = desktops.get(origin) ?? { ticket: '', expiresAt: 0, hash: '', streams: streams() }
    access.ticket = randomBytes(32).toString('base64url')
    access.expiresAt = Date.now() + 30_000
    desktops.set(origin, access)
    return access.ticket
  }
  const closeStreams = (): void => {
    phone.close()
    for (const access of desktops.values()) access.streams.close()
    desktops.clear()
  }
  const disconnect = (origin: string): void => {
    desktops.get(origin)?.streams.close()
    desktops.delete(origin)
  }
  let ticket = ''
  // Only the hash is kept, so the stored pairing cannot be replayed as the phone's cookie.
  const restored = loadPairing(phoneFile)
  let browserHash = restored?.hash ?? ''
  let inviteExpiresAt = 0
  let browserExpiresAt = restored === undefined ? 0 : restored.expiresAt === -1 ? Infinity : restored.expiresAt
  let used = false
  const paired = (): boolean => browserHash !== '' && Date.now() < browserExpiresAt
  const disconnectPhone = (): void => {
    ticket = ''
    inviteExpiresAt = 0
    browserHash = ''
    browserExpiresAt = 0
    phone.close()
  }
  const base = new URL(baseUrl)
  const port = publicPort(base)
  const desktopCookie = '__Host-dsh-computer-' + String(port)
  // Cookies ignore ports, so computers sharing one public host each need their own credential name.
  // Port 443 keeps the original name, so a phone paired before stays paired.
  const credential = port === 443 ? 'dsh-remote-control' : 'dsh-remote-control-' + String(port)
  /** The presented credential; the original name counts until this computer renews it under its own. */
  const presented = (req: IncomingMessage): string | undefined =>
    cookieValue(req.headers.cookie, credential) ?? cookieValue(req.headers.cookie, 'dsh-remote-control')
  /** Other computers this phone has opened on the same public host, for refused pages. */
  const others = (req: IncomingMessage): { name: string; url: string }[] =>
    parseMachines(cookieValue(req.headers.cookie, MACHINES_COOKIE)).filter(([listed]) => listed !== port)
      .map(([listed, name]) => ({ name, url: machineOrigin(base, listed) + '/' }))
  const fail = (req: IncomingMessage, res: ServerResponse, status: number, reason: string): void => {
    remoteFailure(res, status, reason, others(req))
  }
  // Browsers cap persistent cookies at 400 days. Renew the same credential on phone visits
  // without imposing an expiry on server authorization or keeping it after revocation.
  const browserCookie = (browserToken: string): string => credential + '=' + browserToken + '; Max-Age='
    + String(config.browserTtlMs === 0 ? 400 * 24 * 60 * 60 : Math.floor(config.browserTtlMs / 1000))
    + '; Path=/; HttpOnly; Secure; SameSite=Lax'
  /** Renew invitations on request, expiry, or use without disturbing the current phone. */
  const invite = (refresh = false): Invitation => {
    if (refresh || used || Date.now() >= inviteExpiresAt) {
      ticket = randomBytes(32).toString('base64url')
      inviteExpiresAt = Date.now() + config.invitationTtlMs
      used = false
    }
    return { url: baseUrl + '?pair=' + ticket, expiresAt: inviteExpiresAt, pairedUntil: pairedUntil() }
  }
  /** The dialog follows the pairing state without being reopened. */
  const pairedUntil = (): number => paired() ? (browserExpiresAt === Infinity ? -1 : browserExpiresAt) : 0
  /** Host/Origin fence: the request URL on the public origin, or undefined to refuse with 403. */
  const target = (req: IncomingMessage): URL | undefined => {
    const { host: authority, origin } = new URL(baseUrl)
    if (req.headers.host !== authority || req.url === undefined || !req.url.startsWith('/')) return undefined
    if (req.headers.origin !== undefined && req.headers.origin !== origin) return undefined
    const url = new URL(req.url, baseUrl)
    return url.origin === origin ? url : undefined
  }
  const admit = (req: IncomingMessage, url: URL): number | ReturnType<typeof streams> => {
    // Other computers on this host are same-site (ports do not count): like any other site, their
    // pages may only open this computer's home page, never call it with this phone's credential.
    const site = req.headers['sec-fetch-site']
    if ((site === 'cross-site' || site === 'same-site') && (req.method !== 'GET' || url.pathname !== '/')) return 403
    const desktop = cookieValue(req.headers.cookie, desktopCookie)
    if (desktop) {
      const hash = tokenHash(desktop)
      for (const access of desktops.values()) {
        if (equalToken(hash, access.hash)) return url.pathname === '/api/remote-control' ? 403 : access.streams
      }
    }
    const browserToken = presented(req)
    if (Date.now() >= browserExpiresAt || browserToken === undefined
      || !equalToken(tokenHash(browserToken), browserHash)) return 401
    return url.pathname === '/api/remote-control' ? 403 : phone
  }
  const server = createServer((req, res) => {
    const url = target(req)
    if (url === undefined) {
      if (req.method === 'GET' && String(req.headers.accept ?? '').includes('text/html')) {
        remoteFailure(res, 403, '请求来源不符合远程入口要求，请直接用手机浏览器打开二维码链接。')
      } else res.writeHead(403).end()
      return
    }
    if (url.pathname === COMPUTER_ROUTE) {
      void computers.receive(req, res, grant)
      return
    }
    if (url.searchParams.has('desktop')) {
      const code = url.searchParams.get('desktop')
      const access = code && [...desktops.values()].find(item => equalToken(code, item.ticket))
      if (req.method !== 'GET' || url.pathname !== '/' || url.searchParams.size !== 1
        || !access || Date.now() >= access.expiresAt) {
        res.writeHead(401, { 'cache-control': 'no-store' }).end()
        return
      }
      access.ticket = ''
      access.streams.close()
      const value = randomBytes(32).toString('base64url')
      access.hash = tokenHash(value)
      // Start a same-origin navigation after load. A 303 retains the cross-site initiator.
      const nonce = randomBytes(16).toString('base64url')
      res.writeHead(200, {
        'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer',
        'content-security-policy': `default-src 'none'; base-uri 'none'; script-src 'nonce-${nonce}'; ${DESKTOP_PARENTS}`,
        'set-cookie': desktopCookie + '=' + value + '; Path=/; HttpOnly; Secure; SameSite=None; Partitioned',
      }).end(`<!doctype html><body><script nonce="${nonce}">window.addEventListener("load",()=>location.replace("/"))</script>`)
      return
    }
    if (url.searchParams.has('pair')) {
      const pair = url.searchParams.getAll('pair')
      if (req.method !== 'GET' || url.pathname !== '/' || url.searchParams.size !== 1
        || pair.length !== 1 || pair[0] === '') {
        fail(req, res, 401, '二维码链接格式不正确，请使用完整的二维码链接。')
        return
      }
      const invalid = !equalToken(pair[0], ticket)
      if (used || Date.now() >= inviteExpiresAt || invalid) {
        // A spent QR may still be on screen before the desktop polls. Reopening it in the
        // paired browser uses its existing access; the invitation still admits nobody else.
        if (admit(req, url) === phone) {
          res.writeHead(303, {
            'cache-control': 'no-store', 'referrer-policy': 'no-referrer', location: '/',
          }).end()
        } else {
          fail(req, res, 401, invalid ? '二维码链接无效或已更新，旧链接不能用于新的配对。'
            : used ? '二维码已使用，只能配对一次。' : '二维码已过期。')
        }
        return
      }
      used = true
      const browserToken = randomBytes(32).toString('base64url')
      browserHash = tokenHash(browserToken)
      browserExpiresAt = config.browserTtlMs === 0 ? Infinity : Date.now() + config.browserTtlMs
      // Without the record this phone still works; it only has to pair again after a reload.
      try {
        savePairing(phoneFile, { hash: browserHash, expiresAt: browserExpiresAt === Infinity ? -1 : browserExpiresAt })
      } catch { /* unwritable DSH home */ }
      // Replace only admitted old-phone streams; the new pairing response must remain open.
      phone.close()
      res.writeHead(303, {
        'cache-control': 'no-store',
        'referrer-policy': 'no-referrer',
        location: '/',
        'set-cookie': browserCookie(browserToken),
      }).end()
      return
    }
    const viewer = admit(req, url)
    if (typeof viewer === 'number') {
      const status = viewer
      if (req.method === 'GET' && url.pathname === '/') {
        fail(req, res, status, presented(req) === undefined
          ? '浏览器未提供访问凭据，请允许保存网站数据，并在同一手机浏览器里重新扫码。'
          : browserHash !== '' && Date.now() >= browserExpiresAt ? '手机访问权限已过期。'
            : '访问凭据无效或配对已被替换，需要重新扫码。')
        return
      }
      res.writeHead(status, {
        'cache-control': 'no-store', 'x-dsh-remote-control': status === 401 ? 'unpaired' : 'refused',
      }).end()
      return
    }
    // Admitted, so the presented cookie is the credential itself.
    const cookies = viewer === phone && config.browserTtlMs === 0 ? [browserCookie(presented(req) ?? '')] : []
    // Each page load lists this computer for the phone's switcher on every port of the host.
    if (viewer === phone && req.method === 'GET' && String(req.headers.accept ?? '').includes('text/html')) {
      cookies.push(machinesCookie(withMachine(
        parseMachines(cookieValue(req.headers.cookie, MACHINES_COOKIE)), port, machineName(config))))
    }
    if (cookies.length > 0) res.setHeader('set-cookie', cookies)
    viewer.responses.add(res)
    res.once('close', () => { viewer.responses.delete(res) })
    forward(req, res, dshPort, dshCookie, config.agentBoardRows, viewer !== phone)
  })
  server.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    socket.on('error', () => { socket.destroy() })
    const url = target(req)
    const viewer = url === undefined || req.headers.upgrade?.toLowerCase() !== 'websocket' ? 403 : admit(req, url)
    if (typeof viewer === 'number') refuseUpgrade(socket, viewer)
    else tunnel(req, socket, head, dshPort, dshCookie, viewer.sockets, config.phoneSilenceMs)
  })
  return { server, closeStreams, disconnect, disconnectPhone, invite, paired, pairedUntil,
    phoneInvitationUntil: () => used ? 0 : inviteExpiresAt }
}

async function listen(server: Server): Promise<number> {
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => { server.off('error', reject); resolve() })
  })
  return (server.address() as AddressInfo).port
}

/** Keep the detached SSH group tied to the host even when it cannot run disposal. */
function spawnTunnel(ssh: SshConfig, proxyPort: number): ChildProcess {
  const args = sshArguments(ssh, proxyPort)
  const options = { env: cliEnv(), detached: true }
  if (process.platform === 'win32') return spawn(ssh.binary, args, { ...options, stdio: ['ignore', 'pipe', 'pipe'] })

  // Only the guard reads the host pipe. EOF on host death (or SSH exit) releases this group alone.
  const guard = `exec 3<&0
    (read -r line <&3; kill -TERM -$$) >/dev/null 2>&1 &
    exec "$@" </dev/null 3<&-`
  return spawn('/bin/sh', ['-c', guard, 'dsh-remote-control', ssh.binary, ...args], options)
}

/** Keep startup diagnostics bounded. */
function captureOutput(child: ChildProcess): () => string {
  let text = ''
  const append = (chunk: Buffer): void => { text = (text + chunk.toString()).slice(-2_000) }
  child.stdout?.on('data', append)
  child.stderr?.on('data', append)
  return () => text.replace(/\s+/gu, ' ').trim()
}

/**
 * Signal the child's whole process group so a wrapper script or ProxyCommand grandchild is not
 * left running when the tunnel stops.
 */
function killTree(child: ChildProcess, signal: NodeJS.Signals): void {
  if (child.pid === undefined) return
  try { process.kill(-child.pid, signal) } catch { child.kill(signal) }
}

function settled(exited: Promise<void>, timeoutMs: number): Promise<boolean> {
  return Promise.race([
    exited.then(() => true),
    new Promise<boolean>((resolve) => { setTimeout(() => { resolve(false) }, timeoutMs).unref() }),
  ])
}

async function stopChild(child: ChildProcess, exited: Promise<void>, timeoutMs: number): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return
  killTree(child, 'SIGTERM')
  if (await settled(exited, timeoutMs)) return
  killTree(child, 'SIGKILL')
  // A surviving grandchild holding the pipes must not keep `exited` pending.
  child.stdout?.destroy()
  child.stderr?.destroy()
  await settled(exited, timeoutMs)
}

async function closeProxy({ server, closeStreams }: Proxy): Promise<void> {
  closeStreams()
  if (!server.listening) return
  const closed = new Promise<void>((resolve) => { server.close(() => { resolve() }) })
  server.closeAllConnections()
  await closed
}

export function apply(ctx: Context, config: Config): void {
  const phoneFile = pairingFile()
  let active: Tunnel | undefined
  let disposed = false
  let recoveryEpoch = 0
  let deferredStop: ReturnType<typeof setTimeout> | undefined
  let operation: Promise<void> = Promise.resolve()
  const serialize = <T>(run: () => Promise<T>): Promise<T> => {
    const result = operation.then(run)
    operation = result.then(() => {}, () => {})
    return result
  }
  const stop = async (): Promise<void> => {
    recoveryEpoch++
    clearTimeout(deferredStop)
    computers.cancel()
    const current = active
    active = undefined
    if (current === undefined) return
    await closeProxy(current.proxy)
    await stopChild(current.child, current.exited, config.stopTimeoutMs)
  }
  const stopIfIdle = async (): Promise<void> => {
    clearTimeout(deferredStop)
    const phone = active ? active.proxy.paired() : loadPairing(phoneFile) !== undefined
    if (phone || computers.hasPairs() || computers.state().url) return
    // Revoking a computer must not interrupt a phone that's about to scan its QR.
    const remaining = (active?.proxy.phoneInvitationUntil() ?? 0) - Date.now()
    if (remaining > 0) deferredStop = setTimeout(checkIdle, remaining).unref()
    else await stop()
  }
  const checkIdle = (): void => { void serialize(stopIfIdle) }
  const computers = computerPairs(dirname(phoneFile), config.ssh?.publicUrl, machineName(config), config.invitationTtlMs,
    origin => active?.proxy.disconnect(origin), checkIdle)
  // The tunnel serves every Workspace; a paired phone stays connected when the desktop changes Workspace.
  const start = async (workspaceId?: string, refresh = false): Promise<Invitation & { workspaceId?: string }> => {
    if (workspaceId !== undefined && ctx.workspaceRegistry.get(workspaceId as WorkspaceId) === undefined) {
      throw new Error('Unknown workspace')
    }
    const invitation = (await open()).invite(refresh)
    return workspaceId === undefined ? invitation : { ...invitation, workspaceId }
  }
  const open = async (): Promise<Tunnel['proxy']> => {
    if (active !== undefined) return active.proxy
    const ssh = config.ssh ?? undefined
    if (ssh === undefined) throw new Error('SSH tunnel is not configured')
    const baseUrl = sshPublicUrl(ssh)
    const { port } = ctx.webServer
    // `port` is undefined until the listener binds; the tunnel cannot forward to an unbound server.
    if (port === undefined) throw new Error('DSH Web server has not bound a port')
    const dshCookie = await localCookie(ctx, port)
    const pairing = browserProxy(baseUrl, port, dshCookie, config, phoneFile, computers)
    const proxyPort = await listen(pairing.server)
    const child = spawnTunnel(ssh, proxyPort)
    let sshReady = false
    // OpenSSH emits this only after the server acknowledges the requested reverse listener.
    const confirmation = 'debug1: remote forward success for: listen 127.0.0.1:' + String(ssh.remotePort) + ','
    let pending = ''
    child.stderr?.on('data', (chunk: Buffer) => {
      const text = pending + chunk.toString('utf8')
      sshReady ||= text.includes(confirmation)
      pending = text.slice(-confirmation.length)
    })
    const output = captureOutput(child)
    const failure = (message: string): Error => {
      const detail = output()
      return new Error(detail === '' ? message : message + ' — ' + detail)
    }
    let exitReason: Error | undefined
    const exited = new Promise<void>((resolve) => {
      child.once('error', (error) => { exitReason = failure(error.message); resolve() })
      child.once('close', (code, signal) => {
        exitReason ??= failure('SSH tunnel exited (' + String(code ?? signal) + ')')
        resolve()
      })
    })
    void exited.then(async () => {
      if (active?.child === child) {
        const current = active
        const epoch = recoveryEpoch
        active = undefined
        await closeProxy(current.proxy)
        void restore(epoch)
      }
    })
    try {
      const deadline = Date.now() + config.startupTimeoutMs
      while (Date.now() < deadline && exitReason === undefined) {
        if (sshReady) {
          active = { child, exited, proxy: pairing }
          return pairing
        }
        await new Promise(resolve => setTimeout(resolve, 250))
      }
      throw exitReason ?? failure('SSH tunnel did not become ready before the startup timeout')
    } catch (error) {
      await closeProxy(pairing)
      await stopChild(child, exited, config.stopTimeoutMs)
      throw error
    }
  }
  // Keep recovering across network changes while any device is paired.
  const restore = async (epoch: number): Promise<void> => {
    while (!disposed && epoch === recoveryEpoch) {
      try {
        await serialize(async () => {
          if (!disposed && epoch === recoveryEpoch && (computers.hasPairs() || loadPairing(phoneFile) !== undefined)) await open()
        })
        return
      } catch { /* not ready yet */ }
      await new Promise((resolve) => { setTimeout(resolve, 2_000).unref() })
    }
  }
  const bark = config.bark ?? undefined
  const notifications = notificationSettings(join(dirname(phoneFile), 'notifications.json'))
  if (bark !== undefined) watchSessions(ctx, (notice) => {
    if (notifications.allows(notice.sessionId, notice.kind)) void pushBark(bark, notice, config.ssh?.publicUrl)
  })
  ctx.effect(() => ctx.connection.fetch.register({
    path: '/api/remote-control/notifications', methods: ['GET', 'POST'], requestBody: 'buffered', fetch: notifications.fetch,
  }), 'remote-control: session notifications')
  const browser = remoteBrowser(join(dirname(phoneFile), 'browser'), config.browserBinary)
  ctx.effect(() => () => browser.close(), 'remote-control: computer browser shutdown')
  ctx.effect(() => ctx.connection.fetch.register({
    path: '/api/remote-control/browser', methods: ['GET', 'POST'], requestBody: 'buffered', fetch: browser.fetch,
  }), 'remote-control: computer browser route')
  ctx.effect(() => ctx.connection.fetch.register({
    path: '/api/remote-control/files', methods: ['GET'], requestBody: 'buffered', fetch: computerFiles,
  }), 'remote-control: computer directory route')
  ctx.effect(() => ctx.connection.fetch.register({
    path: '/api/remote-control', methods: ['GET', 'POST'], requestBody: 'buffered',
    fetch: async (request) => {
      if (request.method === 'GET') return Response.json(active === undefined
        ? { active: false }
        : { active: true, paired: active.proxy.paired(), pairedUntil: active.proxy.pairedUntil() })
      let body: unknown
      try { body = await request.json() } catch { return new Response('Invalid JSON', { status: 400 }) }
      if (!record(body)) return new Response('Invalid request', { status: 400 })
      try {
        if (body.action === 'computers') return Response.json(computers.state())
        if (body.action === 'openComputer' && typeof body.origin === 'string') {
          return Response.json(await computers.open(body.origin))
        }
        if (body.action === 'inviteComputer') return Response.json(await serialize(async () => {
          await open()
          return computers.invite()
        }))
        if (body.action === 'pairComputer' && typeof body.url === 'string') {
          const link = body.url
          await serialize(async () => {
            const wasOpen = active !== undefined
            try { await computers.pair(link, open) }
            catch (error) { if (!wasOpen && active) await stopIfIdle(); throw error }
          })
          return Response.json(computers.state())
        }
        if (body.action === 'cancelComputer') {
          await serialize(async () => { computers.cancel(); await stopIfIdle() })
          return Response.json(computers.state())
        }
        if (body.action === 'unpairComputer' && typeof body.origin === 'string') {
          const address = body.origin
          const notified = await serialize(async () => {
            const removed = await computers.unpair(address)
            await stopIfIdle()
            return removed
          })
          return Response.json({ ...computers.state(), notified })
        }
        if ((body.action === 'start' || body.action === 'refresh')
          && (body.workspaceId === undefined || typeof body.workspaceId === 'string')) {
          return Response.json(await serialize(() => start(body.workspaceId as string | undefined, body.action === 'refresh')))
        }
        if (body.action === 'stop') {
          await serialize(async () => {
            active?.proxy.disconnectPhone()
            savePairing(phoneFile, undefined)
            await stopIfIdle()
            await browser.close()
          })
          return Response.json({ active: active !== undefined })
        }
        return new Response('Invalid request', { status: 400 })
      } catch (error) {
        return new Response(error instanceof Error ? error.message : String(error), { status: 409 })
      }
    },
  }), 'remote-control: local control route')
  ctx.effect(() => () => { disposed = true; return serialize(stop) }, 'remote-control: tunnel shutdown')
  // A reload or DSH restart closes the tunnel, usually while nobody is at the desktop to reopen it.
  // Reopen it for paired devices. The previous instance may still hold the remote
  // port or the network may still be coming up, so retry while the pairing is valid.
  if (config.ssh !== undefined) void restore(recoveryEpoch)
}
