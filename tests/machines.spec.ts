import { expect, it } from 'vitest'
import {
  cookieValue, machineOrigin, machinesCookie, MACHINE_LIMIT, parseMachines, publicPort, withMachine,
} from '../dist/machines.js'

const encode = (value: unknown): string => encodeURIComponent(JSON.stringify(value))

it('reads only well-formed, distinct computers from a cookie any page may write', () => {
  expect(parseMachines(undefined)).toEqual([])
  expect(parseMachines('%E0%A4%A')).toEqual([])
  expect(parseMachines(encode({ 443: 'a' }))).toEqual([])
  expect(parseMachines(encode([[443, 'MacBook'], [0, 'zero'], [65_536, 'big'], [8443.5, 'half'], ['9443', 'text'],
    [9443, ''], [9443, '  '], [9443, 'x'.repeat(33)], [9443], [443, 'again'], [9443, 'Studio']])))
    .toEqual([[443, 'MacBook'], [9443, 'Studio']])
  const many = Array.from({ length: MACHINE_LIMIT + 4 }, (_, index) => [1000 + index, 'm' + String(index)])
  expect(parseMachines(encode(many))).toHaveLength(MACHINE_LIMIT)
  expect(parseMachines(encode(many))[0]).toEqual([1004, 'm4'])
})

it('records a computer in place, renaming it, or appends it as the newest', () => {
  const list: [number, string][] = [[443, 'MacBook'], [8443, 'old']]
  expect(withMachine(list, 8443, 'Mac mini')).toEqual([[443, 'MacBook'], [8443, 'Mac mini']])
  expect(withMachine(list, 9443, 'Studio')).toEqual([...list, [9443, 'Studio']])
  expect(withMachine([], 443, 'n'.repeat(80))[0]![1]).toHaveLength(32)
  const full = Array.from({ length: MACHINE_LIMIT }, (_, index): [number, string] => [1000 + index, 'm'])
  expect(withMachine(full, 443, 'new').at(-1)).toEqual([443, 'new'])
  expect(withMachine(full, 443, 'new')).toHaveLength(MACHINE_LIMIT)
})

it('stays under the 4 KB a browser keeps even at the limits with CJK names', () => {
  const worst = Array.from({ length: MACHINE_LIMIT + 3 }, (_, index): [number, string] => [60_000 + index, '电'.repeat(40)])
  const cookie = machinesCookie(worst.reduce((list, [port, name]) => withMachine(list, port, name), [] as [number, string][]))
  expect(cookie.split(';', 1)[0]!.length).toBeLessThan(4_000)
  expect(parseMachines(cookieValue(cookie, 'dsh-remote-machines'))).toHaveLength(MACHINE_LIMIT)
})

it('writes a script-readable cookie that reads back the same list', () => {
  const cookie = machinesCookie([[443, 'Mac; mini = "1"'], [8443, '工作站']])
  expect(cookie).toMatch(/^dsh-remote-machines=[^;\s,"]+; Max-Age=34560000; Path=\/; Secure; SameSite=Lax$/u)
  expect(cookie).not.toContain('HttpOnly')
  expect(parseMachines(cookieValue(cookie, 'dsh-remote-machines'))).toEqual([[443, 'Mac; mini = "1"'], [8443, '工作站']])
})

it('matches cookie names exactly so one computer never reads another computer\'s credential', () => {
  const header = 'dsh-remote-control-8443=b; dsh-remote-control=a;dsh-remote-control-84430=c'
  expect(cookieValue(header, 'dsh-remote-control')).toBe('a')
  expect(cookieValue(header, 'dsh-remote-control-8443')).toBe('b')
  expect(cookieValue(header, 'dsh-remote-control-9443')).toBeUndefined()
  expect(cookieValue(undefined, 'dsh-remote-control')).toBeUndefined()
})

it('derives each computer\'s origin from the open page and its port', () => {
  const base = new URL('https://203.0.113.10:8443/session/x?y=1')
  expect(publicPort(base)).toBe(8443)
  expect(publicPort(new URL('https://203.0.113.10/'))).toBe(443)
  expect(machineOrigin(base, 443)).toBe('https://203.0.113.10')
  expect(machineOrigin(base, 9443)).toBe('https://203.0.113.10:9443')
})
