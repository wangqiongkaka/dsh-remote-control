/** Links on the phone: open them here, or on the computer's network and operate the page from here. */

import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import { createPortal } from 'react-dom'
import type { Context } from '@deepseek-ai/cordis'
import {
  Button, IconChevronLeftOutlineRegular, IconCloseOutlineRegular, IconRefreshOutlineRegular, Input, Modal,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import { NS } from './locales.ts'
import { computerFrame, proxiedFrame } from './SidebarToggle.tsx'

const ROUTE = '/api/remote-control/browser'
const RETRY_MS = 2_000
/** About what the page takes to redraw at its new zoom. */
const ZOOM_MS = 300

type T = PropsLocale<typeof NS>['t']
type Action = { type: string; [field: string]: unknown }

interface PageState {
  url: string
  title: string
  back: boolean
  dialog: { message: string; confirm: boolean } | null
}

function post(body: object): Promise<Response> {
  return fetch(ROUTE, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
}

/** Send input in order, one request at a time; what piles up meanwhile travels together. */
function sender(id: string, onClosed: () => void, onSent: (sent: boolean) => void) {
  let acks: number[] = []
  let actions: Action[] = []
  let busy = false
  let stopped = false
  const pump = async (): Promise<void> => {
    if (busy) return
    busy = true
    while (!stopped && (acks.length > 0 || actions.length > 0)) {
      const batch = { id, acks, actions }
      acks = []
      actions = []
      try {
        const response = await post(batch)
        if (response.status === 404) { stopped = true; onClosed(); break }
        if (!response.ok) throw new Error(String(response.status))
        if (batch.actions.length > 0) onSent(true)
      } catch {
        // Replaying a tap or text that did arrive would repeat it; only drawn frames are safe to resend.
        acks = [...batch.acks, ...acks]
        if (batch.actions.length > 0) onSent(false)
        await new Promise(resolve => setTimeout(resolve, RETRY_MS))
      }
    }
    busy = false
  }
  return {
    ack: (frame: number): void => { acks.push(frame); void pump() },
    act: (action: Action): void => {
      const last = actions.at(-1)
      if (action.type === 'touchMove' && last?.type === 'touchMove') actions.pop()
      else if (action.type === 'wheel' && last?.type === 'wheel') {
        last.x = action.x
        last.y = action.y
        last.deltaX = Math.max(-4096, Math.min(4096, Number(last.deltaX) + Number(action.deltaX)))
        last.deltaY = Math.max(-4096, Math.min(4096, Number(last.deltaY) + Number(action.deltaY)))
        void pump()
        return
      }
      actions.push(action)
      void pump()
    },
    stop: (): void => { stopped = true },
  }
}

const styles: Record<string, CSSProperties> = {
  view: {
    position: 'fixed', left: 0, right: 0, top: 'var(--dsh-remote-keyboard-shift,0px)',
    height: 'var(--dsh-remote-keyboard-height,100dvh)', zIndex: 999, boxSizing: 'border-box', display: 'flex',
    flexDirection: 'column', background: 'var(--dsw-alias-bg-layer-2)', color: 'var(--dsw-alias-label-primary)',
    padding: 'var(--dsh-remote-top-clearance,0px) env(safe-area-inset-right,0px) var(--dsh-remote-bottom-clearance,0px) env(safe-area-inset-left,0px)',
    outline: 'none', pointerEvents: 'auto',
  },
  bar: { flex: 'none', display: 'flex', alignItems: 'center', gap: 4, padding: '4px 8px' },
  icon: { flex: 'none', width: 44, height: 44, padding: 0 },
  address: { flex: '1 1 0', minWidth: 0, display: 'flex', flexDirection: 'column' },
  line: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 14, lineHeight: '20px' },
  host: { fontSize: 12, lineHeight: '16px', color: 'var(--dsw-alias-label-secondary)' },
  stage: {
    flex: '1 1 0', minHeight: 0, position: 'relative', overflow: 'hidden', touchAction: 'none', userSelect: 'none',
    WebkitUserSelect: 'none', WebkitTouchCallout: 'none', background: 'var(--dsw-alias-bg-layer-1)',
  },
  picture: { display: 'block', width: '100%', height: '100%', objectFit: 'contain', objectPosition: 'top', pointerEvents: 'none' },
  notice: {
    position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
    gap: 16, padding: 24, textAlign: 'center', fontSize: 14, lineHeight: '22px', background: 'var(--dsw-alias-bg-layer-2)',
  },
  status: {
    position: 'absolute', left: 8, right: 8, top: 8, padding: '8px 12px', borderRadius: 'var(--dsw-radius-md)',
    background: 'var(--dsw-alias-bg-layer-2)', boxShadow: 'var(--dsw-elevation-prominent)', fontSize: 13, lineHeight: '20px',
    pointerEvents: 'none',
  },
  url: { margin: 0, fontSize: 14, lineHeight: '22px', overflowWrap: 'anywhere', maxHeight: 110, overflowY: 'auto' },
  choice: { minHeight: 44 },
}

/** Ask where each outside link opens, then show the computer's page over the shell. */
export function RemoteBrowser({ t }: PropsLocale<typeof NS>): React.JSX.Element {
  const [link, setLink] = useState<string>()
  const [page, setPage] = useState<{ url: string; attempt: number }>()
  useEffect(() => {
    const onClick = (event: MouseEvent): void => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      const anchor = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[target="_blank"][href]') : null
      if (anchor === null) return
      if (!['http:', 'https:'].includes(anchor.protocol) || anchor.origin === location.origin) return
      event.preventDefault()
      event.stopImmediatePropagation()
      setLink(anchor.href)
    }
    document.addEventListener('click', onClick, true)
    return () => { document.removeEventListener('click', onClick, true) }
  }, [])
  const dismiss = (): void => { setLink(undefined) }
  const desktop = computerFrame()
  return <>
    <Modal open={link !== undefined} onClose={dismiss} title={t('browser.choose')} closeLabel={t('close')}
      description={t(desktop ? 'computer.browserHint' : 'browser.chooseHint')}>
      <div style={{ display: 'grid', gap: 12 }}>
        <p style={styles.url}>{link}</p>
        <Button type="button" variant="primary" style={styles.choice} onClick={() => {
          dismiss()
          if (link !== undefined) setPage({ url: link, attempt: 0 })
        }}>{t(desktop ? 'computer.browserRemote' : 'browser.computer')}</Button>
        <Button type="button" variant="outline" style={styles.choice} onClick={() => {
          dismiss()
          window.open(link, '_blank', 'noopener,noreferrer')
        }}>{t(desktop ? 'computer.browserLocal' : 'browser.phone')}</Button>
      </div>
    </Modal>
    {page !== undefined && createPortal(<PageView key={page.attempt} url={page.url} desktop={desktop} t={t}
      onClose={() => { setPage(undefined) }}
      onReopen={(url) => { setPage({ url, attempt: page.attempt + 1 }) }} />, document.body)}
  </>
}

function PageView({ url, desktop, t, onClose, onReopen }: {
  url: string; desktop: boolean; t: T; onClose: () => void; onReopen: (url: string) => void
}): React.JSX.Element {
  const view = useRef<HTMLDivElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const picture = useRef<HTMLImageElement>(null)
  const remote = useRef<ReturnType<typeof sender>>()
  const points = useRef(new Map<number, { x: number; y: number }>())
  const pinch = useRef<{ x: number; y: number; distance: number; factor: number }>()
  const [state, setState] = useState<PageState>({ url, title: '', back: false, dialog: null })
  const [drawn, setDrawn] = useState(false)
  const [ended, setEnded] = useState<'browser.closed' | 'browser.failed' | 'browser.noBrowser'>()
  const [offline, setOffline] = useState(false)
  const [unsent, setUnsent] = useState(false)
  const [text, setText] = useState('')

  useEffect(() => {
    const area = stage.current
    if (area === null) return
    let disposed = false
    let id: string | undefined
    let stream: EventSource | undefined
    let retry: ReturnType<typeof setTimeout> | undefined
    let settle: ReturnType<typeof setTimeout> | undefined
    const size = () => ({
      width: area.clientWidth, height: area.clientHeight, scale: Math.min(Math.max(window.devicePixelRatio, 1), 2),
    })
    const finish = (reason: 'browser.closed' | 'browser.failed' | 'browser.noBrowser'): void => {
      stream?.close()
      clearTimeout(retry)
      remote.current?.stop()
      remote.current = undefined
      id = undefined
      if (!disposed) setEnded(reason)
    }
    const watch = (): void => {
      if (id === undefined) return
      clearTimeout(retry)
      stream?.close()
      const source = new EventSource(ROUTE + '?id=' + id)
      stream = source
      source.addEventListener('open', () => { setOffline(false) })
      source.addEventListener('state', (event) => { setState(JSON.parse((event as MessageEvent<string>).data) as PageState) })
      source.addEventListener('frame', (event) => {
        const frame = JSON.parse((event as MessageEvent<string>).data) as { id: number; data: string }
        const image = picture.current
        if (image === null) return
        image.onload = image.onerror = () => { setDrawn(true); remote.current?.ack(frame.id) }
        image.src = 'data:image/jpeg;base64,' + frame.data
      })
      source.addEventListener('closed', () => { finish('browser.closed') })
      source.onerror = () => {
        if (stream !== source) return
        setOffline(true)
        source.close()
        retry = setTimeout(watch, RETRY_MS)
      }
    }
    // A phone waking up may hold a dead stream that never reports an error.
    const wake = (): void => { if (document.visibilityState === 'visible') watch() }
    const resized = new ResizeObserver(() => {
      clearTimeout(settle)
      settle = setTimeout(() => { if (area.clientHeight > 0) remote.current?.act({ type: 'resize', ...size() }) }, 200)
    })
    const open = async (): Promise<void> => {
      try {
        const response = await post({ url, ...size(), ...(desktop ? { mobile: false } : {}) })
        if (!response.ok) { finish(await response.text() === 'no-browser' ? 'browser.noBrowser' : 'browser.failed'); return }
        const opened = (await response.json() as { id: string }).id
        if (disposed) { void post({ id: opened, close: true }).catch(() => {}); return }
        id = opened
        remote.current = sender(opened, () => { finish('browser.closed') }, (sent) => { setUnsent(!sent) })
        resized.observe(area)
        watch()
      } catch { finish('browser.failed') }
    }
    void open()
    document.addEventListener('visibilitychange', wake)
    view.current?.focus()
    return () => {
      disposed = true
      document.removeEventListener('visibilitychange', wake)
      resized.disconnect()
      clearTimeout(retry)
      clearTimeout(settle)
      stream?.close()
      remote.current?.stop()
      if (id !== undefined) void post({ id, close: true }).catch(() => {})
    }
  }, [url, desktop])

  const act = (type: string, more: object = {}): void => { remote.current?.act({ type, ...more }) }
  const live = drawn && ended === undefined
  const liveRef = useRef(live)
  liveRef.current = live

  useEffect(() => {
    const area = stage.current
    if (area === null) return
    const onWheel = (event: WheelEvent): void => {
      if (!liveRef.current) return
      event.preventDefault()
      const box = area.getBoundingClientRect()
      const clamp = (value: number): number => Math.max(-4096, Math.min(4096, value))
      remote.current?.act({
        type: 'wheel', x: event.clientX - box.left, y: event.clientY - box.top,
        deltaX: clamp(event.deltaX), deltaY: clamp(event.deltaY),
      })
    }
    area.addEventListener('wheel', onWheel, { passive: false })
    return () => { area.removeEventListener('wheel', onWheel) }
  }, [])

  const track = (event: PointerEvent<HTMLDivElement>): { x: number; y: number } => {
    const box = event.currentTarget.getBoundingClientRect()
    const point = { x: event.clientX - box.left, y: event.clientY - box.top }
    points.current.set(event.pointerId, point)
    return point
  }
  /** Distance between the first two fingers and the point midway. */
  const spread = () => {
    const [a, b] = [...points.current.values()]
    return a === undefined || b === undefined ? undefined
      : { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, distance: Math.max(Math.hypot(a.x - b.x, a.y - b.y), 1) }
  }
  const down = (event: PointerEvent<HTMLDivElement>): void => {
    if (!live || event.button !== 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    const point = track(event)
    if (points.current.size === 1) act('touchStart', point)
    else if (points.current.size === 2) {
      act('touchCancel')
      pinch.current = { ...spread()!, factor: 1 }
    }
  }
  const move = (event: PointerEvent<HTMLDivElement>): void => {
    if (!points.current.has(event.pointerId)) return
    const point = track(event)
    const zoom = pinch.current
    if (zoom === undefined) { act('touchMove', point); return }
    const now = spread()
    if (now === undefined || picture.current === null) return
    // Zoom the last picture at once; the page itself follows when the fingers lift.
    zoom.factor = Math.min(Math.max(now.distance / zoom.distance, 0.1), 10)
    picture.current.style.transformOrigin = `${zoom.x}px ${zoom.y}px`
    picture.current.style.transform = `scale(${zoom.factor})`
  }
  const lift = (event: PointerEvent<HTMLDivElement>): void => {
    if (!points.current.has(event.pointerId)) return
    const zoom = pinch.current
    if (zoom === undefined) act(event.type === 'pointercancel' ? 'touchCancel' : 'touchEnd')
    else if (points.current.size === 2) {
      act('zoom', { x: zoom.x, y: zoom.y, factor: zoom.factor })
      setTimeout(() => { picture.current?.style.removeProperty('transform') }, ZOOM_MS)
    }
    points.current.delete(event.pointerId)
    if (points.current.size === 0) pinch.current = undefined
  }

  return <div ref={view} style={styles.view} role="dialog" aria-modal="true" aria-label={t('browser.title')} tabIndex={-1}
    data-remote-browser>
    <div style={styles.bar}>
      <Button type="button" variant="ghost" style={styles.icon} aria-label={t('browser.back')} disabled={!live || !state.back}
        onClick={() => { act('back') }}><IconChevronLeftOutlineRegular size={20} /></Button>
      <div style={styles.address}>
        <span style={styles.line}>{state.title || t('browser.title')}</span>
        <span style={{ ...styles.line, ...styles.host }}>{state.url}</span>
      </div>
      <Button type="button" variant="ghost" style={styles.icon} aria-label={t('browser.reload')} disabled={!live}
        onClick={() => { act('reload') }}><IconRefreshOutlineRegular size={20} /></Button>
      <Button type="button" variant="ghost" style={styles.icon} aria-label={t('close')}
        onClick={onClose}><IconCloseOutlineRegular size={20} /></Button>
    </div>
    <div ref={stage} style={styles.stage} data-remote-browser-stage
      onContextMenu={(event) => { event.preventDefault() }}
      onPointerDown={down} onPointerMove={move}
      onPointerUp={lift} onPointerCancel={lift}>
      <img ref={picture} alt="" draggable={false} style={{ ...styles.picture, visibility: drawn ? 'visible' : 'hidden' }} />
      {!drawn && ended === undefined && <div role="status" style={styles.notice}>{t('browser.opening')}</div>}
      {ended !== undefined && <div role="alert" style={styles.notice}>
        <span>{t(ended)}</span>
        <Button type="button" variant="outline" style={styles.choice} onClick={() => { onReopen(state.url) }}>{t('browser.reopen')}</Button>
      </div>}
      {live && (offline || unsent) && <div role="status" style={styles.status}>
        {t(offline ? 'browser.reconnecting' : 'browser.unsent')}</div>}
    </div>
    <form style={styles.bar} onSubmit={(event) => {
      event.preventDefault()
      if (text === '') return
      act('text', { text })
      setText('')
    }}>
      <div style={{ flex: '1 1 0', minWidth: 0, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)' }}>
        <Input value={text} disabled={!live} placeholder={t('browser.text')} aria-label={t('browser.text')} maxLength={10_000}
          autoComplete="off" autoCorrect="off" autoCapitalize="none" spellCheck={false}
          style={{ minHeight: 44, width: 0, fontSize: 16 }} onChange={(event) => { setText(event.target.value) }} />
      </div>
      <Button type="submit" variant="ghost" style={styles.choice} disabled={!live || text === ''}>{t('browser.insert')}</Button>
      <Button type="button" variant="ghost" style={styles.icon} disabled={!live} aria-label={t('browser.backspace')}
        onClick={() => { act('key', { key: 'Backspace' }) }}>⌫</Button>
      <Button type="button" variant="ghost" style={styles.icon} disabled={!live} aria-label={t('browser.enter')}
        onClick={() => { act('key', { key: 'Enter' }) }}>⏎</Button>
    </form>
    <Modal open={live && state.dialog !== null} onClose={() => { act('dialog', { accept: false }) }} title={t('browser.dialog')}
      closeLabel={t('close')} footer={<>
        {state.dialog?.confirm === true && <Button type="button" variant="outline" style={styles.choice}
          onClick={() => { act('dialog', { accept: false }) }}>{t('browser.dismiss')}</Button>}
        <Button type="button" variant="primary" style={styles.choice}
          onClick={() => { act('dialog', { accept: true }) }}>{t('browser.accept')}</Button>
      </>}>
      <p style={{ ...styles.url, whiteSpace: 'pre-wrap' }}>{state.dialog?.message}</p>
    </Modal>
  </div>
}

export function registerRemoteBrowser(ctx: Context): void {
  if (!proxiedFrame() && !computerFrame()) return
  ctx.slots.inject('shell.overlay', () => ctx.slots.register({
    name: 'shell.overlay', id: 'remote-control.browser', locale: NS,
  }, RemoteBrowser))
}
