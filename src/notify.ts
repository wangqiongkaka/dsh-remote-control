/**
 * Phone notifications through Bark (https://github.com/Finb/Bark) for top-level Sessions that wait
 * for the user (approval, plan review, question) or stop running. Tapping one opens the Session in
 * the iOS app through its `dshremote://session/<id>?origin=<computer>` link.
 */

import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'

/** Bark device and server; the key comes from the Bark app. */
export interface BarkConfig {
  key: string
  server: string
}

/** Why the user hears about a Session. */
export type NoticeKind = 'approval' | 'plan-review' | 'question' | 'done' | 'error'

export interface Notice {
  sessionId: string
  kind: NoticeKind
  /** Session title. */
  title: string
  /** Last segment of the Session directory; empty without one. */
  workspace: string
  /** Tool name for approvals, failure message for errors. */
  detail?: string
}

const HEADLINE: Record<NoticeKind, string> = {
  approval: '待确认 · 等待审批',
  'plan-review': '待确认 · 计划待审',
  question: '待确认 · 等待回答',
  done: '已完成',
  error: '出错停止',
}

/**
 * The Bark `/push` body for one notice. `publicUrl` names the computer it came from, so the iOS app
 * can switch to that computer before opening the Session.
 */
export function barkPayload(key: string, notice: Notice, publicUrl?: string): Record<string, string> {
  const origin = publicUrl !== undefined && URL.canParse(publicUrl) ? new URL(publicUrl).origin : undefined
  const body = [notice.workspace, notice.detail?.slice(0, 200)].filter(Boolean).join(' · ')
  return {
    device_key: key,
    title: HEADLINE[notice.kind],
    subtitle: notice.title,
    body: body === '' ? notice.title : body,
    group: 'DeepSeek',
    // Waiting Sessions may break through Focus; a finished one does not need to.
    level: notice.kind === 'done' || notice.kind === 'error' ? 'active' : 'timeSensitive',
    url: 'dshremote://session/' + encodeURIComponent(notice.sessionId)
      + (origin === undefined ? '' : '?origin=' + encodeURIComponent(origin)),
  }
}

/** Send one notice; a failed push only costs that notification. */
export async function pushBark(bark: BarkConfig, notice: Notice, publicUrl?: string): Promise<void> {
  try {
    const response = await fetch(bark.server.replace(/\/+$/u, '') + '/push', {
      method: 'POST',
      headers: { 'content-type': 'application/json; charset=utf-8' },
      body: JSON.stringify(barkPayload(bark.key, notice, publicUrl)),
      signal: AbortSignal.timeout(10_000),
    })
    if (!response.ok) throw new Error('HTTP ' + String(response.status) + ' ' + await response.text())
  } catch (error) {
    console.warn('[dsh-remote-control] Bark push failed:', error instanceof Error ? error.message : error)
  }
}

/** The Session facts read here (a structural subset of the host's Session). */
interface SessionFacts {
  id: string
  header: { cwd?: string; parentSession?: string; origin?: string }
}

interface AgentFacts {
  id?: string
  status?: string
  session?: SessionFacts
}

interface SubagentRunFacts {
  runId?: string
  parentSessionId?: string
  id?: string
  local?: boolean
}

type Listen = (name: string, listener: (...args: any[]) => unknown, options?: { prepend: boolean }) => () => void

/** Observe the host's Session events and report each notice. */
export function watchSessions(ctx: Context, notify: (notice: Notice) => void): void {
  const on = ctx.on.bind(ctx) as unknown as Listen
  // Subagent and delegated children report through their parent.
  const top = (session: SessionFacts | undefined): session is SessionFacts =>
    session !== undefined && session.header.origin !== 'subagent' && session.header.parentSession === undefined
  const report = (session: SessionFacts, kind: NoticeKind, detail?: string): void => {
    let title: string | null | undefined
    try {
      const projections = ctx.get('sessionProjections') as
        { snapshot: (session: SessionFacts, keys: ['title']) => { values: { title?: string | null } } } | undefined
      title = projections?.snapshot(session, ['title']).values.title
    } catch { /* projection not ready */ }
    notify({
      sessionId: session.id, kind, title: title || '未命名会话',
      workspace: session.header.cwd?.split(/[\\/]/u).filter(Boolean).pop() ?? '',
      ...(detail === undefined ? {} : { detail }),
    })
  }
  const ends = new Map<string, { kind: string; error?: { message?: string } }>()
  // External subagent runs are not in ctx.agents; track live runs back to their top-level Session.
  const externalRuns = new Map<string, string>()
  const parentByChild = new Map<string, string>()
  const rootSessionOf = (sessionId: string): string => {
    const agents = ctx.get('agents') as { get?: (id: string) => AgentFacts | undefined } | undefined
    let current = sessionId
    const visited = new Set<string>([current])
    while (true) {
      const header = agents?.get?.(current)?.session?.header
      const next = header?.origin === 'subagent' && typeof header.parentSession === 'string'
        ? header.parentSession
        : parentByChild.get(current)
      if (next === undefined || visited.has(next)) return current
      visited.add(next)
      current = next
    }
  }
  const hasActiveWork = (sessionId: string): boolean => {
    try {
      const jobs = ctx.get('jobs') as { list?: (caller?: string) => ReadonlyArray<{ owner?: string; status?: string }> } | undefined
      if (jobs?.list?.(sessionId).some(job => job.owner === sessionId && (job.status === 'running' || job.status === 'stopping'))) {
        return true
      }
    } catch { /* jobs service unavailable */ }
    try {
      const agents = ctx.get('agents') as { list?: () => ReadonlyArray<AgentFacts>; get?: (id: string) => AgentFacts | undefined } | undefined
      const subagents = ctx.get('subagents') as { rootOf?: (agent: AgentFacts) => AgentFacts } | undefined
      for (const other of agents?.list?.() ?? []) {
        const otherId = other.id ?? other.session?.id
        if (other.status !== 'running' || otherId === undefined || otherId === sessionId) continue
        try { if (subagents?.rootOf?.(other)?.id === sessionId) return true } catch { /* unmanaged agent */ }
        let header = other.session?.header
        const visited = new Set<string>([otherId])
        while (header?.origin === 'subagent' && typeof header.parentSession === 'string' && !visited.has(header.parentSession)) {
          if (header.parentSession === sessionId) return true
          visited.add(header.parentSession)
          header = agents?.get?.(header.parentSession)?.session?.header
        }
      }
    } catch { /* agent registry unavailable */ }
    for (const rootId of externalRuns.values()) if (rootId === sessionId) return true
    try {
      const harness = ctx.get('harness') as { hasActiveWork?: (sessionId: string) => boolean } | undefined
      if (harness?.hasActiveWork?.(sessionId)) return true
    } catch { /* harness service unavailable */ }
    return false
  }
  on('subagent/start', (info: SubagentRunFacts) => {
    if (!info?.id || !info.parentSessionId) return
    parentByChild.set(info.id, info.parentSessionId)
    if (info.local === false && info.runId) externalRuns.set(info.runId, rootSessionOf(info.parentSessionId))
  })
  on('subagent/end', (info: SubagentRunFacts) => {
    if (info?.runId) externalRuns.delete(info.runId)
    if (info?.id) parentByChild.delete(info.id)
  })
  on('agent/disposed', ({ agent }: { agent?: AgentFacts }) => {
    const id = agent?.id ?? agent?.session?.id
    if (id !== undefined) ends.delete(id)
  })
  on('session/event', (session: SessionFacts, event: { type: string; data?: any }) => {
    if (!top(session)) return
    if (event.type === 'approval/asked') report(session, 'approval', event.data?.toolName)
    if (event.type === 'turn/end') ends.set(session.id, event.data.reason)
  })
  // Codex and Claude Code approvals arrive as questions too (harness-provider asks through userQuestions).
  // Answerers claim the request without calling next(), so watch ahead of them.
  on('user-questions/request', (request: {
    agent?: { session?: SessionFacts }
    questions: { id: string; question?: string; intent?: { kind?: string } }[]
  }, next: () => Promise<unknown>) => {
    const session = request.agent?.session
    if (top(session)) {
      if (request.questions.some(question => question.intent?.kind === 'plan-review')) report(session, 'plan-review')
      else if (request.questions.length === 1 && request.questions[0]!.id === 'approval') {
        report(session, 'approval', request.questions[0]!.question)
      } else report(session, 'question', request.questions[0]?.question)
    }
    return next()
  }, { prepend: true })
  on('agent/status', ({ agent, status }: { agent: AgentFacts; status: string }) => {
    const session = agent.session
    if (status !== 'idle' || !top(session)) return
    const end = ends.get(session.id)
    ends.delete(session.id)
    // Cancelled by the user, or closed after a crash or fork: nothing finished to report.
    if (end === undefined || end.kind === 'aborted' || end.kind === 'interrupted' || end.kind === 'forked') return
    if (end.kind === 'error') report(session, 'error', end.error?.message)
    else if (!hasActiveWork(session.id)) report(session, 'done')
  })
}

/** Host-local preferences shared by desktop and paired phones. */
export function notificationSettings(file: string) {
  const read = (): Set<string> => {
    let value: unknown
    try { value = JSON.parse(readFileSync(file, 'utf8')) } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return new Set()
      throw error
    }
    if (!Array.isArray(value) || !value.every(id => typeof id === 'string')) throw new Error('Invalid notification settings')
    return new Set(value)
  }
  return {
    allows(sessionId: string, kind: NoticeKind): boolean {
      if (kind !== 'done' && kind !== 'error') return true
      try { return !read().has(sessionId) } catch (error) {
        console.warn('[dsh-remote-control] Cannot read notification settings:', error)
        return false
      }
    },
    async fetch(request: Request): Promise<Response> {
      const sessionId = new URL(request.url).searchParams.get('sessionId')
      if (!sessionId || sessionId.length > 512) return new Response('Invalid sessionId', { status: 400 })
      if (request.method !== 'GET' && request.method !== 'POST') return new Response('Method not allowed', { status: 405 })
      let muted: boolean | undefined
      if (request.method === 'POST') {
        let body: unknown
        try { body = await request.json() } catch { return new Response('Invalid JSON', { status: 400 }) }
        if (typeof body !== 'object' || body === null || !('muted' in body) || typeof body.muted !== 'boolean') {
          return new Response('Invalid muted value', { status: 400 })
        }
        muted = body.muted
      }
      try {
        const ids = read()
        if (muted !== undefined) {
          if (muted) ids.add(sessionId)
          else ids.delete(sessionId)
          mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
          const temporary = file + '.tmp'
          try {
            writeFileSync(temporary, JSON.stringify([...ids]), { mode: 0o600 })
            renameSync(temporary, file)
          } finally { rmSync(temporary, { force: true }) }
        }
        return Response.json({ muted: ids.has(sessionId) }, { headers: { 'cache-control': 'no-store' } })
      } catch (error) {
        console.warn('[dsh-remote-control] Cannot save/read notification settings:', error)
        return new Response('无法读取或保存通知设置', { status: 500 })
      }
    },
  }
}
