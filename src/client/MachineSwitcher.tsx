/** Phone-side switcher between the computers paired on one public host (see ../machines.ts). */

import { useEffect, useState, type CSSProperties } from 'react'
import { Button, Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import {
  cookieValue, machineOrigin, machinesCookie, MACHINES_COOKIE, parseMachines, publicPort, type Machine,
} from '../machines.ts'
import type { NS } from './locales.ts'

/** Script channels the iOS app installs (ios/DSHRemote/RemoteViewController.swift); absent in browsers. */
interface NativeBridge {
  machines?: { postMessage: (list: { origin: string; name: string }[]) => void }
  addMachine?: { postMessage: (body: null) => void }
}

function bridge(): NativeBridge | undefined {
  return (window as { webkit?: { messageHandlers?: NativeBridge } }).webkit?.messageHandlers
}

/** The listed computers, this one always included even before its first listing arrives. */
function readMachines(): Machine[] {
  const machines = parseMachines(cookieValue(document.cookie, MACHINES_COOKIE))
  const port = publicPort(new URL(location.href))
  return machines.some(([listed]) => listed === port) ? machines : [...machines, [port, location.host]]
}

/** Hand the list to the iOS app, which offers it where this page cannot load. */
function report(machines: Machine[]): void {
  const base = new URL(location.href)
  bridge()?.machines?.postMessage(machines.map(([port, name]) => ({ origin: machineOrigin(base, port), name })))
}

export const machineStyles: Record<string, CSSProperties> = {
  list: { display: 'flex', flexDirection: 'column', gap: 8, margin: 0, padding: 0, listStyle: 'none' },
  row: { display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 },
  pick: {
    flex: '1 1 auto', minWidth: 0, minHeight: 44, display: 'flex', flexDirection: 'column', alignItems: 'flex-start',
    justifyContent: 'center', gap: 2, padding: '8px 12px', textAlign: 'left',
    border: '0.5px solid var(--dsw-alias-border-l2)', borderRadius: 'var(--dsw-radius-md)',
    background: 'transparent', color: 'var(--dsw-alias-label-primary)', font: 'inherit', cursor: 'pointer',
  },
  name: { maxWidth: '100%', fontSize: 14, lineHeight: '22px', overflowWrap: 'anywhere' },
  address: { fontSize: 13, lineHeight: '20px', color: 'var(--dsw-alias-label-secondary)', overflowWrap: 'anywhere' },
  remove: { flex: 'none', width: 44, height: 44, padding: 0, color: 'var(--dsw-alias-label-secondary)' },
  hint: { margin: 0, fontSize: 13, lineHeight: '20px', color: 'var(--dsw-alias-label-secondary)' },
}

export function ComputerIcon(): React.JSX.Element {
  return <svg data-remote-control-machines width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
    <rect x="2.5" y="3.5" width="15" height="10" rx="1.5" stroke="currentColor" strokeWidth="1.5" />
    <path d="M7 16.5h6M10 13.5v3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
  </svg>
}

/** Footer entry plus dialog: open another computer, forget one, or learn how to add one. */
export function MachineSwitcher(props: Pick<PropsLocale<typeof NS>, 't'> & { wide: boolean }): React.JSX.Element {
  const { t } = props
  const [open, setOpen] = useState(false)
  const [machines, setMachines] = useState(readMachines)
  const [adding, setAdding] = useState(false)
  const base = new URL(location.href)
  const current = publicPort(base)

  useEffect(() => { report(machines) }, [machines])

  const remove = (port: number): void => {
    const rest = readMachines().filter(([listed]) => listed !== port)
    document.cookie = machinesCookie(rest)
    setMachines(rest)
  }

  return <>
    <button className="rc-pair-entry" data-machines data-wide={props.wide} type="button" aria-label={t('machines.title')}
      aria-haspopup="dialog" aria-expanded={open}
      onClick={() => { setMachines(readMachines()); setAdding(false); setOpen(true) }}>
      <ComputerIcon />
    </button>
    <Modal open={open} onClose={() => { setOpen(false) }} title={t('machines.title')} closeLabel={t('close')}
      description={t('machines.description')}
      footer={<Button variant="outline" onClick={() => {
        const native = bridge()?.addMachine
        if (native === undefined) { setAdding(true); return }
        setOpen(false)
        native.postMessage(null)
      }}>{t('machines.add')}</Button>}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <ul style={machineStyles.list}>
          {machines.map(([port, name]) => {
            const origin = machineOrigin(base, port)
            const here = port === current
            const label = <>
              <span style={machineStyles.name}>{name}{here ? ' · ' + t('machines.current') : ''}</span>
              <span style={machineStyles.address}>{new URL(origin).host}</span>
            </>
            return <li key={port} style={machineStyles.row}>
              {here
                ? <div style={{ ...machineStyles.pick, cursor: 'default' }} aria-current="true">{label}</div>
                : <a style={{ ...machineStyles.pick, textDecoration: 'none' }} href={origin + '/'}>{label}</a>}
              {!here && <Button variant="ghost" aria-label={t('machines.remove') + ' ' + name} title={t('machines.remove')}
                style={machineStyles.remove} onClick={() => { remove(port) }}>
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                </svg>
              </Button>}
            </li>
          })}
        </ul>
        {adding && <p role="status" style={machineStyles.hint}>{t('machines.addHint')}</p>}
      </div>
    </Modal>
  </>
}
