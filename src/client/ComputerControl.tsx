import { useEffect, useRef, useState } from 'react'
import {
  Button, IconChevronLeftOutlineRegular, IconChevronRightOutlineRegular, IconRefreshOutlineRegular, Input, Modal,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import type { Computer } from '../computers.ts'
import { command, PairingError } from './Pairing.tsx'
import { ComputerIcon, machineStyles as styles } from './MachineSwitcher.tsx'
import type { NS, RemoteControlKey } from './locales.ts'

type Locale = Pick<PropsLocale<typeof NS>, 't'>
interface List { name: string; origin?: string; computers: Computer[]; invitation?: { url: string; expiresAt: number } }

const STYLE = `
.rc-local-entries{display:flex;flex-direction:column;align-items:center}
.rc-local-entries[data-wide="true"]{display:contents}
.rc-pair-entry[data-computers][data-wide="true"]{right:38px}
[class*="_footArea"]:has(.rc-pair-entry[data-computers][data-wide="true"]) [class*="_triggerRow"]{padding-right:82px}
.rc-computers{display:flex;flex-direction:column;gap:12px;min-width:0;overflow-wrap:anywhere}
.rc-computers .rc-computer-pick+button{flex-shrink:0;white-space:nowrap}
.rc-computer-pick svg{position:absolute;right:10px;top:calc(50% - 8px);color:var(--dsw-alias-label-secondary)}
.rc-computers .rc-computer-pick:hover{background:var(--dsw-alias-interactive-bg-hover)!important}
.rc-computer-meta{display:flex;align-items:center;gap:8px;min-width:0;font-size:14px;line-height:22px}
.rc-computer-meta svg{flex:none;color:var(--dsw-alias-label-secondary)}
.rc-computer-meta strong{font-weight:500}
.rc-computer-form{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px;align-items:center}
.rc-computer-frame[role=dialog]{position:fixed;inset:var(--dsh-frame-chrome-top,0px) 0 0;gap:0;padding:0;width:auto;border-radius:0;box-shadow:none}
.rc-computer-bar{display:flex;flex:none;align-items:center;gap:8px;padding:6px 12px;border-bottom:1px solid var(--dsw-alias-border-l2);-webkit-app-region:drag}
.rc-computer-bar button{-webkit-app-region:no-drag;flex:none}
[data-platform="darwin"]:not([data-fullscreen]) .rc-computer-bar{padding-left:88px}
.rc-computer-bar .rc-computer-meta{flex:1;justify-content:center}
.rc-computer-bar strong{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rc-computer-body{position:relative;flex:1;display:grid;place-items:center;min-height:0}
.rc-computer-body iframe{position:absolute;inset:0;width:100%;height:100%;border:0;background:var(--dsw-alias-bg-layer-1)}
`

function readList(value: Record<string, unknown>): List {
  if (typeof value.name !== 'string' || !Array.isArray(value.computers)
    || !value.computers.every(peer => peer && typeof peer.name === 'string' && typeof peer.origin === 'string'
      && peer.origin.startsWith('https://') && new URL(peer.origin).origin === peer.origin)) throw new Error('invalid list')
  return { name: value.name, computers: value.computers,
    ...typeof value.url === 'string' && typeof value.expiresAt === 'number'
      ? { invitation: { url: value.url, expiresAt: value.expiresAt } } : {},
    ...typeof value.origin === 'string' ? { origin: value.origin } : {} }
}

function ComputerDialog({ t, current, close, select }: Locale & {
  current: Computer | undefined; close: () => void; select: (peer?: Computer) => void
}): React.JSX.Element {
  const [list, setList] = useState<List>()
  const [link, setLink] = useState('')
  const invitation = current ? undefined : list?.invitation
  const [copied, setCopied] = useState(false)
  const [removing, setRemoving] = useState<Computer>()
  const [adding, setAdding] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<RemoteControlKey | Error>()
  const [reload, setReload] = useState(0)

  useEffect(() => {
    if (busy || (list && !invitation)) return
    let alive = true
    let timer: ReturnType<typeof setTimeout>
    const load = async (): Promise<void> => {
      try {
        const next = readList(await command('computers'))
        if (!alive) return
        setList(next)
        if (invitation && !next.invitation) {
          const expired = Date.now() >= invitation.expiresAt
          setAdding(expired)
          if (expired) setError('computer.inviteExpired')
        }
      } catch { if (alive) setError('computer.failed') }
    }
    if (list) timer = setTimeout(() => { void load() }, 2_000)
    else void load()
    return () => { alive = false; clearTimeout(timer) }
  }, [busy, list, reload])

  const run = async (action: 'inviteComputer' | 'pairComputer' | 'cancelComputer' | 'unpairComputer'): Promise<void> => {
    setBusy(true)
    setError(undefined)
    try {
      const result = await command(action, removing ? { origin: removing.origin }
        : action === 'pairComputer' ? { url: link.trim() } : {})
      setList(readList(result))
      if (result.notified === false) setError('computer.notifiedFailed')
      setRemoving(undefined)
      setLink('')
      setCopied(false)
      if (action !== 'inviteComputer') setAdding(false)
    } catch (reason) {
      const code = reason instanceof Error ? reason.message : ''
      if (action === 'inviteComputer' || /^(?:Invalid SSH |SSH |DSH Web )/u.test(code)) {
        setError(new Error(code))
        return
      }
      setError(code === 'invalidInvitation' ? 'computer.invalidInvitation'
        : code === 'unauthorized' ? 'computer.expired' : code === 'limit' ? 'computer.limit'
          : code === 'saveFailed' || action === 'unpairComputer' ? 'computer.saveFailed' : 'computer.offline')
    } finally { setBusy(false) }
  }
  const form = list && !current && (adding || list.computers.length === 0 || invitation)
  const cancel = (): void => { if (!busy) { setError(undefined); setRemoving(undefined); setAdding(false) } }
  const footer = removing ? <>
    <Button variant="outline" disabled={busy} onClick={cancel}>{t('computer.cancel')}</Button>
    <Button variant="primary" aria-label={t('computer.remove')} disabled={busy}
      onClick={() => { void run('unpairComputer') }}>{t('computer.remove')}</Button>
  </> : list?.origin && !current && (!form
    ? <Button variant="primary" onClick={() => { setAdding(true); setError(undefined) }}>{t('machines.add')}</Button>
    : invitation
      ? <Button variant="outline" disabled={busy} onClick={() => { void run('cancelComputer') }}>{t('computer.cancelInvite')}</Button>
      : <>
        {adding && list.computers.length > 0 && <Button variant="outline" disabled={busy} onClick={cancel}>{t('computer.cancel')}</Button>}
        <Button variant="outline" disabled={busy} onClick={() => { void run('inviteComputer') }}>{t('computer.invite')}</Button>
      </>)

  return <Modal open title={t(removing ? 'computer.remove' : current ? 'machines.title' : 'computer.title')}
    {...(removing ? { tone: 'warning' as const } : {})} className="rc-pair-dialog" contentClassName="rc-pair-content"
    onClose={() => { if (!busy) { if (removing || (adding && !invitation)) cancel(); else close() } }} closeLabel={t('close')} footer={footer}>
    <div className="rc-computers">
      {removing ? <>
        <div className="rc-computer-meta"><ComputerIcon /><strong>{removing.name}</strong></div>
        <p style={styles.hint}>{t('computer.confirm')}</p>
      </> : list ? <>
        {current ? <Button variant="outline" onClick={() => { select() }}>{t('computer.back')} · {list.name}</Button>
          : <div className="rc-computer-meta"><ComputerIcon /><strong>{list.name}</strong>
            <span style={styles.address}>{t('computer.local')}</span></div>}
        {!list.origin && <p role="alert" style={styles.hint}>{t('computer.missing')}</p>}
        {list.computers.length > 0 && !adding && <ul style={styles.list}>
          {list.computers.map(peer => {
            const here = peer.origin === current?.origin
            return <li key={peer.origin} style={styles.row}>
              <button className="rc-computer-pick" type="button" aria-current={here || undefined}
                style={{ ...styles.pick, position: 'relative', paddingRight: 32 }}
                aria-label={t('computer.open') + ' ' + peer.name} onClick={() => { if (here) close(); else select(peer) }}>
                <span style={styles.name}>{peer.name}{here ? ' · ' + t('machines.current') : ''}</span>
                <span style={styles.address}>{new URL(peer.origin).host}</span>
                {!here && <IconChevronRightOutlineRegular size={16} aria-hidden="true" />}
              </button>
              {!current && <Button size="sm" disabled={busy} aria-label={t('computer.remove') + ' ' + peer.name}
                onClick={() => { setRemoving(peer); setError(undefined) }}>{t('computer.remove')}</Button>}
            </li>
          })}
        </ul>}
        {form && list.origin && <>
          <p style={styles.hint}>{t('computer.addHint')}</p>
          {invitation ? <>
            <p role="status" style={styles.hint}>{t('computer.inviteHint')}</p>
            <div className="rc-computer-form">
              <Input readOnly aria-label={t('computer.invite')} value={invitation.url}
                onFocus={event => { event.currentTarget.select() }} />
              <Button variant="primary" aria-label={t('copy')} onClick={async () => {
                try { await navigator.clipboard.writeText(invitation.url); setCopied(true); setError(undefined) }
                catch { setError('computer.copyFailed') }
              }}>{t(copied ? 'copied' : 'copy')}</Button>
            </div>
            <span style={styles.address}>{t('computer.expires')} {new Date(invitation.expiresAt).toLocaleTimeString()}</span>
          </> : <div className="rc-computer-form">
            <Input aria-label={t('computer.link')} placeholder={t('computer.paste')} value={link} autoComplete="off"
              disabled={busy} onChange={event => { setLink(event.target.value); setError(undefined) }}
              onKeyDown={event => { if (event.key === 'Enter' && link.trim() && !busy) void run('pairComputer') }} />
            <Button variant="primary" aria-label={t('computer.pair')} disabled={busy || !link.trim()}
              onClick={() => { void run('pairComputer') }}>{t('computer.pair')}</Button>
          </div>}
        </>}
      </> : !error && <p style={styles.hint} role="status">{t('statusLoading')}</p>}
      {busy && <p style={styles.hint} role="status">{t(removing ? 'statusLoading' : 'computer.pairing')}</p>}
      {error instanceof Error ? <PairingError message={error.message} t={t} />
        : error && <p role="alert" style={styles.hint}>{t(error)}</p>}
      {error === 'computer.failed' && <Button variant="outline" onClick={() => {
        setError(undefined); setReload(value => value + 1)
      }}>{t('retry')}</Button>}
    </div>
  </Modal>
}

function RemoteComputer({ t, peer, close, switcher }: Locale & {
  peer: Computer; close: () => void; switcher: () => void
}): React.JSX.Element {
  const frame = useRef<HTMLIFrameElement>(null)
  const [url, setUrl] = useState<string>()
  const [ready, setReady] = useState(false)
  const [error, setError] = useState<RemoteControlKey>()
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let alive = true
    const timer = setTimeout(() => { if (alive) setError('computer.offline') }, 20_000)
    const receive = (event: MessageEvent): void => {
      if (event.source !== frame.current?.contentWindow || event.origin !== peer.origin || event.data !== 'dsh-computer-ready') return
      clearTimeout(timer)
      setReady(true)
    }
    window.addEventListener('message', receive)
    void command('openComputer', { origin: peer.origin }).then(result => {
      if (!alive) return
      if (typeof result.url !== 'string' || !result.url.startsWith(peer.origin + '/?desktop=')
        || !/^[\w-]{43}$/u.test(result.url.slice((peer.origin + '/?desktop=').length))) throw new Error('unauthorized')
      setUrl(result.url)
    }).catch(reason => {
      clearTimeout(timer)
      if (alive) setError(reason instanceof Error && reason.message === 'unauthorized' ? 'computer.unauthorized' : 'computer.offline')
    })
    return () => { alive = false; clearTimeout(timer); window.removeEventListener('message', receive) }
  }, [peer.origin, attempt])

  const retry = (): void => { setReady(false); setUrl(undefined); setError(undefined); setAttempt(n => n + 1) }
  return <Modal open headless className="rc-computer-frame" title={peer.name}
    onClose={() => { if (!ready || error) close() }} backdropBlur={false}>
    <div className="rc-computer-bar">
      <Button size="sm" aria-label={t('computer.back')} onClick={close} icon={<IconChevronLeftOutlineRegular size={16} />}>
        {t('computer.back')}
      </Button>
      <div className="rc-computer-meta" title={peer.origin}><ComputerIcon /><strong>{peer.name}</strong></div>
      <Button size="sm" aria-label={t('computer.reload')} title={t('computer.reload')} disabled={!ready && !error}
        onClick={retry} icon={<IconRefreshOutlineRegular size={16} />} />
      <Button size="sm" variant="outline" aria-label={t('machines.title')} onClick={switcher}>{t('machines.title')}</Button>
    </div>
    <div className="rc-computer-body">
      {error ? <div className="rc-computers" style={{ alignItems: 'center', padding: 24 }}>
        <p role="alert" style={styles.hint}>{t(error)}</p>
        <Button variant="outline" aria-label={t('retry')} onClick={retry}>{t('retry')}</Button>
      </div> : <>
        {!ready && <p style={styles.hint} role="status">{t('computer.opening')}</p>}
        {url && <iframe ref={frame} title={peer.name} src={url} referrerPolicy="no-referrer" hidden={!ready}
          allow="clipboard-write"
          sandbox="allow-forms allow-scripts allow-same-origin allow-downloads allow-popups allow-popups-to-escape-sandbox" />}
      </>}
    </div>
  </Modal>
}

export function ComputerControl({ t, wide }: Locale & { wide: boolean }): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const [peer, setPeer] = useState<Computer>()
  const select = (next?: Computer): void => { setOpen(false); setPeer(next) }
  return <>
    <style>{STYLE}</style>
    <button className="rc-pair-entry" data-computers data-wide={wide} type="button" aria-label={t('computer.title')}
      title={t('computer.title')} aria-haspopup="dialog" aria-expanded={open || !!peer} onClick={() => { setOpen(true) }}>
      <ComputerIcon />
    </button>
    {peer && <RemoteComputer key={peer.origin} peer={peer} t={t} close={() => { select() }} switcher={() => { setOpen(true) }} />}
    {open && <ComputerDialog t={t} current={peer} close={() => { setOpen(false) }} select={select} />}
  </>
}
