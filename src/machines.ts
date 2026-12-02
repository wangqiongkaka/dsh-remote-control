/**
 * The computers a phone has opened behind one public host. Every computer answers on its own HTTPS
 * port of that host; cookies ignore ports, so one cookie lists them all for whichever page is open.
 * Pure, shared by the proxy (which records itself) and the phone page (which switches and removes).
 */

/** Shared, script-readable list cookie: URI-encoded JSON `[[port, name], ...]`. */
export const MACHINES_COOKIE = 'dsh-remote-machines'

/** Browsers drop a cookie over 4 KB whole; even 12 names of 32 CJK characters (9 bytes each once
 * URI-encoded) stay near 3.6 KB. */
export const MACHINE_LIMIT = 12
export const MACHINE_NAME_LIMIT = 32

/** Browsers cap persistent cookies at 400 days. */
export const MACHINES_MAX_AGE = 400 * 24 * 60 * 60

export type Machine = [port: number, name: string]

/** The HTTPS port an origin answers on. */
export function publicPort(url: URL): number {
  return Number(url.port || 443)
}

/** Machines listed in a cookie value; anything malformed is dropped, since any page may write it. */
export function parseMachines(value: string | undefined): Machine[] {
  let list: unknown
  try { list = JSON.parse(decodeURIComponent(value ?? '')) } catch { return [] }
  if (!Array.isArray(list)) return []
  const ports = new Set<number>()
  return list.filter((item): item is Machine => {
    if (!Array.isArray(item) || item.length !== 2) return false
    const [port, name] = item as unknown[]
    if (!Number.isInteger(port) || (port as number) < 1 || (port as number) > 65_535 || ports.has(port as number)
      || typeof name !== 'string' || name.trim() === '' || name.length > MACHINE_NAME_LIMIT) return false
    ports.add(port as number)
    return true
  }).slice(-MACHINE_LIMIT)
}

/** A `Set-Cookie` / `document.cookie` assignment for the list. */
export function machinesCookie(machines: Machine[]): string {
  return MACHINES_COOKIE + '=' + encodeURIComponent(JSON.stringify(machines.slice(-MACHINE_LIMIT)))
    + '; Max-Age=' + String(MACHINES_MAX_AGE) + '; Path=/; Secure; SameSite=Lax'
}

/** The list with this machine recorded under its current name, keeping everyone's place. */
export function withMachine(machines: Machine[], port: number, name: string): Machine[] {
  const own: Machine = [port, name.slice(0, MACHINE_NAME_LIMIT)]
  const at = machines.findIndex(([listed]) => listed === port)
  if (at === -1) return [...machines, own].slice(-MACHINE_LIMIT)
  return machines.map((machine, index) => index === at ? own : machine)
}

/** The value of one cookie by exact name, from a `Cookie` header or `document.cookie`. */
export function cookieValue(raw: string | undefined, name: string): string | undefined {
  for (const part of raw?.split(';') ?? []) {
    const at = part.indexOf('=')
    if (at !== -1 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim()
  }
  return undefined
}

/** The origin of a listed machine on the given public host. */
export function machineOrigin(base: URL, port: number): string {
  const url = new URL(base.origin)
  url.port = String(port)
  return url.origin
}
