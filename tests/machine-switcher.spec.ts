// @vitest-environment jsdom
// @vitest-environment-options {"url": "https://203.0.113.10:8443/session/s1"}
import { createElement, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react-dom/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { RemoteControlAction } from '../dist/client/RemoteControlAction.js'
import { cookieValue, machinesCookie, parseMachines } from '../dist/machines.js'

vi.mock('@deepseek-ai/dsh-client-ui-primitives', () => ({
  Modal: ({ open, title, description, footer, children }: {
    open: boolean; title: string; description: string; footer: ReactNode; children: ReactNode
  }) => open ? createElement('div', { role: 'dialog' }, title, description, children, footer) : null,
  Button: ({ children, onClick, 'aria-label': label }: { children: ReactNode; onClick: () => void; 'aria-label'?: string }) =>
    createElement('button', { onClick, 'aria-label': label }, children),
  Input: () => null,
  IconCheckOutlineRegular: () => null,
  IconCopyOutlineRegular: () => null,
  StateDot: () => null,
}))

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
let root: Root
let mount: HTMLElement
const start = vi.fn()
const listed = (): unknown => parseMachines(cookieValue(document.cookie, 'dsh-remote-machines'))

function render(): void {
  act(() => {
    root.render(createElement(RemoteControlAction as never, {
      t: (key: string) => key, wide: true, start, stop: vi.fn(), status: vi.fn(),
    }))
  })
}

async function openSwitcher(): Promise<HTMLElement> {
  await act(async () => { document.querySelector<HTMLButtonElement>('button[aria-label="machines.title"]')!.click() })
  return document.querySelector<HTMLElement>('[role="dialog"]')!
}

beforeEach(() => {
  // The proxy's patch layer marks a page that came through the remote entry.
  const marker = document.createElement('style')
  marker.setAttribute('data-dsh-remote-control', '')
  document.head.append(marker)
  document.cookie = machinesCookie([[443, 'MacBook'], [8443, 'Mac mini'], [9443, 'Studio']])
  mount = document.createElement('div')
  document.body.append(mount)
  root = createRoot(mount)
})

afterEach(() => {
  act(() => { root.unmount() })
  document.body.replaceChildren()
  document.head.replaceChildren()
  document.cookie = 'dsh-remote-machines=; Max-Age=0; Path=/; Secure'
  delete (window as { webkit?: unknown }).webkit
})

it('offers the paired computers on the phone instead of the pairing entry, marking this one', async () => {
  render()
  expect(document.querySelector('svg[data-remote-control-phone]')).toBeNull()
  expect(document.querySelector('svg[data-remote-control-machines]')).not.toBeNull()
  expect(start).not.toHaveBeenCalled()
  const dialog = await openSwitcher()
  expect(dialog.querySelector('[aria-current="true"]')?.textContent).toBe('Mac mini · machines.current203.0.113.10:8443')
  const links = [...dialog.querySelectorAll('a')].map(link => [link.textContent, link.getAttribute('href')])
  expect(links).toEqual([
    ['MacBook203.0.113.10', 'https://203.0.113.10/'],
    ['Studio203.0.113.10:9443', 'https://203.0.113.10:9443/'],
  ])
  // This computer cannot be removed from under the page that lists it.
  expect(dialog.querySelector('button[aria-label="machines.remove Mac mini"]')).toBeNull()
})

it('lists this computer even before its first listing arrives', async () => {
  document.cookie = 'dsh-remote-machines=; Max-Age=0; Path=/; Secure'
  render()
  const dialog = await openSwitcher()
  expect(dialog.querySelector('[aria-current="true"]')?.textContent).toContain('203.0.113.10:8443')
  expect(dialog.querySelectorAll('a')).toHaveLength(0)
})

it('forgets another computer in the shared list and tells the iOS app', async () => {
  const machines = vi.fn()
  Object.assign(window, { webkit: { messageHandlers: { machines: { postMessage: machines } } } })
  render()
  expect(machines).toHaveBeenLastCalledWith([
    { origin: 'https://203.0.113.10', name: 'MacBook' },
    { origin: 'https://203.0.113.10:8443', name: 'Mac mini' },
    { origin: 'https://203.0.113.10:9443', name: 'Studio' },
  ])
  const dialog = await openSwitcher()
  await act(async () => { dialog.querySelector<HTMLButtonElement>('button[aria-label="machines.remove MacBook"]')!.click() })
  expect(listed()).toEqual([[8443, 'Mac mini'], [9443, 'Studio']])
  expect(document.querySelector('[role="dialog"]')!.querySelectorAll('a')).toHaveLength(1)
  expect(machines).toHaveBeenLastCalledWith([
    { origin: 'https://203.0.113.10:8443', name: 'Mac mini' },
    { origin: 'https://203.0.113.10:9443', name: 'Studio' },
  ])
})

it('explains how to add a computer in a browser and opens the scanner in the iOS app', async () => {
  render()
  let dialog = await openSwitcher()
  expect(dialog.textContent).not.toContain('machines.addHint')
  await act(async () => { [...dialog.querySelectorAll('button')].find(b => b.textContent === 'machines.add')!.click() })
  expect(document.querySelector('[role="status"]')?.textContent).toBe('machines.addHint')

  const addMachine = vi.fn()
  Object.assign(window, { webkit: { messageHandlers: { addMachine: { postMessage: addMachine } } } })
  await act(async () => { document.querySelector<HTMLButtonElement>('button[aria-label="machines.title"]')!.click() })
  dialog = document.querySelector<HTMLElement>('[role="dialog"]')!
  await act(async () => { [...dialog.querySelectorAll('button')].find(b => b.textContent === 'machines.add')!.click() })
  expect(addMachine).toHaveBeenCalledWith(null)
  expect(document.querySelector('[role="dialog"]')).toBeNull()
})
