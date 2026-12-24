import type { CSSProperties } from 'react'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import type { NS } from './locales.ts'

export async function command(action: string, args: Record<string, string | undefined> = {}): Promise<Record<string, unknown>> {
  const response = await fetch('/api/remote-control', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action, ...args }),
  })
  if (!response.ok) throw new Error(await response.text())
  const result: unknown = await response.json()
  if (typeof result !== 'object' || result === null || Array.isArray(result)) throw new Error('Invalid remote-control response')
  return result as Record<string, unknown>
}

const styles: Record<string, CSSProperties> = {
  reason: { margin: 0, fontSize: 14, lineHeight: '22px', overflowWrap: 'anywhere', color: 'var(--dsw-alias-label-primary)' },
  disclosure: { cursor: 'pointer', fontSize: 13, lineHeight: '24px', color: 'var(--dsw-alias-label-secondary)' },
  log: {
    margin: '8px 0 0', padding: 12, maxHeight: 'min(25vh, 180px)', overflow: 'auto', overscrollBehavior: 'contain',
    whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', userSelect: 'text', fontSize: 12, lineHeight: '18px',
    fontFamily: 'var(--ds-font-family-code)', borderRadius: 'var(--dsw-radius-sm)',
    background: 'var(--dsw-alias-bg-module-platform)', color: 'var(--dsw-alias-label-primary)',
  },
}

function errorSummary(message: string, t: PropsLocale<typeof NS>['t']): string {
  if (!message.trim()) return t('noErrorReason')
  const port = /remote port forwarding failed for listen port (\d+)/u.exec(message)?.[1]
  if (port) return t('forwardFailed', { port })
  if (message.startsWith('SSH tunnel did not become ready before the startup timeout')) return t('tunnelTimeout')
  const [reason] = message.split(' — ', 1)
  return reason && reason.length <= 120 && !/[\r\n]/u.test(reason) ? reason : t('startFailedHint')
}

export function PairingError({ message, t }: Pick<PropsLocale<typeof NS>, 't'> & { message: string }): React.JSX.Element {
  const summary = errorSummary(message, t)
  return <>
    <p role="alert" style={styles.reason}>{summary}</p>
    {message.trim() && summary !== message && <details>
      <summary style={styles.disclosure}>{t('errorDetails')}</summary>
      <pre style={styles.log} tabIndex={0} aria-label={t('errorDetails')}>{message}</pre>
    </details>}
  </>
}
