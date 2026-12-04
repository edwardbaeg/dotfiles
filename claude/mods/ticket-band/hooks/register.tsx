import { atom, read, update } from 'claude-code'
import type { Color, EngineInterface, Register } from 'claude-code'

import type { Band, Checks, Pr, Ticket } from '../types'

const band = atom({ plugin: 'ticket-band', key: 'band' } as const, null)

const LINEAR_SERVER = 'claude.ai Linear'
const LINEAR_TTL_MS = 5 * 60_000
const LINEAR_RETRY_MS = 20_000
const LINEAR_RETRY_MAX = 5
const POLL_MS = 60_000

const FAILED = new Set(['FAILURE', 'ERROR', 'TIMED_OUT', 'CANCELLED', 'ACTION_REQUIRED', 'STARTUP_FAILURE'])
const IGNORED = new Set(['SKIPPED', 'NEUTRAL', 'STALE'])

const STATUS_COLOR: Record<string, Color> = {
  started: 'warning',
  completed: 'success',
  canceled: 'inactive',
}

const ticketIdOf = (branch: string) =>
  branch.match(/(?:^|\/)([a-z]+-\d+)(?:-|$)/i)?.[1]?.toUpperCase()

const plainTitle = (title: string) => title.replace(/`/g, '')

type RollupEntry = { status?: string; conclusion?: string; state?: string }

// CheckRuns carry status + conclusion; legacy StatusContexts carry only state.
const checksOf = (rollup: readonly RollupEntry[]): Checks => {
  const checks = { passed: 0, failed: 0, pending: 0 }
  for (const entry of rollup) {
    const result = entry.conclusion || entry.state || ''
    if (entry.status && entry.status !== 'COMPLETED') checks.pending += 1
    else if (IGNORED.has(result)) continue
    else if (FAILED.has(result)) checks.failed += 1
    else if (result === 'PENDING' || result === 'EXPECTED') checks.pending += 1
    else checks.passed += 1
  }
  return checks
}

async function fetchPr($: EngineInterface, cwd: string, branch: string): Promise<Pr | null> {
  try {
    const { exitCode, stdout } = await $.process.run(
      ['gh', 'pr', 'view', branch, '--json', 'number,url,state,isDraft,statusCheckRollup'],
      { cwd, timeoutMs: 20_000 },
    )
    if (exitCode !== 0) return null
    const pr = JSON.parse(stdout)
    return {
      number: pr.number,
      url: pr.url,
      state: pr.state,
      isDraft: pr.isDraft,
      checks: checksOf(pr.statusCheckRollup ?? []),
    }
  } catch {
    return null
  }
}

// null when Linear says the issue doesn't exist (a branch like utf-8-fix);
// just the id when the connector can't be reached.
async function fetchTicket($: EngineInterface, id: string): Promise<Ticket | null> {
  try {
    const result = await $.mcp.call(LINEAR_SERVER, 'get_issue', {
      id,
      fields: ['title', 'status', 'statusType', 'url'],
    })
    const block = result.content[0]
    if (result.isError || block?.type !== 'text' || !block.text) return null
    const issue = JSON.parse(block.text)
    return { id, title: issue.title, status: issue.status, statusType: issue.statusType, url: issue.url }
  } catch (error) {
    $.ui.log(`ticket-band: Linear lookup for ${id} failed: ${String(error)}`, { to: 'debug' })
    return { id }
  }
}

// Herdr drops OSC 8 hyperlinks, so open URLs from a press instead of a Link.
async function openUrl($: EngineInterface, url: string) {
  await $.process.run(['open', url])
}

// Mirrors the band atom so timers can read it without a render; reset on reload,
// when session.start refreshes again anyway.
let current: Band | null = null
let linearAt = 0
let linearRetries = 0
let isRefreshing = false

async function refresh($: EngineInterface, { isForced = false } = {}) {
  if (isRefreshing) return
  isRefreshing = true
  try {
    const cwd = await $.session.cwd()
    const head = await $.process.run(['git', 'rev-parse', '--abbrev-ref', 'HEAD'], { cwd })
    const branch = head.exitCode === 0 ? head.stdout.trim() : ''
    if (!branch || branch === 'HEAD') {
      current = null
      await update($, band, () => null)
      return
    }

    const now = await $.clock.now()
    const id = ticketIdOf(branch)
    const isLinearStale = isForced || current?.branch !== branch || now - linearAt > LINEAR_TTL_MS
    const [ticket, pr] = await Promise.all([
      !id ? null : isLinearStale ? fetchTicket($, id) : (current?.ticket ?? null),
      fetchPr($, cwd, branch),
    ])
    // A found issue always has a status; without one the connector was
    // unreachable (often still connecting at session start), so try again soon.
    const isLinearMissing = ticket !== null && ticket.status === undefined
    if (id && isLinearStale && !isLinearMissing) {
      linearAt = now
      linearRetries = 0
    } else if (isLinearMissing && linearRetries < LINEAR_RETRY_MAX) {
      linearRetries += 1
      $.clock.after(LINEAR_RETRY_MS, () => void refresh($, { isForced: true }))
    }

    const next: Band | null = ticket || pr ? { branch, ticket, pr } : null
    current = next
    await update($, band, () => next)
  } catch {
    // Not a git repo, or git missing: leave the band as it was.
  } finally {
    isRefreshing = false
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    void refresh($, { isForced: true })
    $.clock.every(POLL_MS, () => {
      const pr = current?.pr
      if (pr?.state === 'OPEN' && pr.checks.pending > 0) void refresh($)
    })
    return started
  })

  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    if (e.agentId === undefined) void refresh($)
    return result
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const data = await read($, band)
    if (e.props.hasSurvey || !data) return next(e)

    const { Box, Button, Text } = $.ui.resolve(e)
    const { ticket, pr } = data
    const parts: JSX.Element[] = []
    const sep = () => <Text dimColor> · </Text>
    const link = (key: string, url: string | undefined, label: string, bold = false) =>
      url ? (
        <Button key={key} plain onPress={() => openUrl($, url)}>
          <Text bold={bold}>{label}</Text>
        </Button>
      ) : (
        <Text bold={bold}>{label}</Text>
      )

    if (ticket) {
      parts.push(link('ticket', ticket.url, ticket.id, true))
      if (ticket.status) {
        const color = ticket.statusType ? STATUS_COLOR[ticket.statusType] : undefined
        parts.push(sep(), color ? <Text color={color}>{ticket.status}</Text> : <Text dimColor>{ticket.status}</Text>)
      }
    }

    if (pr) {
      if (parts.length > 0) parts.push(sep())
      parts.push(link('pr', pr.url, `PR #${pr.number}`))

      const { passed, failed, pending } = pr.checks
      if (pr.state === 'MERGED') {
        parts.push(<Text color="merged"> merged</Text>)
      } else if (pr.state === 'CLOSED') {
        parts.push(<Text dimColor> closed</Text>)
      } else {
        if (pr.isDraft) parts.push(<Text dimColor> draft</Text>)
        if (failed > 0) {
          parts.push(<Text color="error"> ✗ {failed} failing</Text>)
          if (pending > 0) parts.push(<Text dimColor> · {pending} running</Text>)
        } else if (pending > 0) {
          parts.push(
            <Text color="warning">
              {' '}● checks running {passed}/{passed + pending}
            </Text>,
          )
        } else if (passed > 0) {
          parts.push(<Text color="success"> ✓ checks passed</Text>)
        }
      }
    }

    // Title last and alone in the shrinking cell, so a narrow terminal cuts
    // the title before the status or checks.
    if (ticket?.title) {
      parts.push(
        sep(),
        <Box flexShrink={1}>
          <Text dimColor wrap="truncate-end">{plainTitle(ticket.title)}</Text>
        </Box>,
      )
    }

    return <Box flexDirection="row">{...parts}</Box>
  })
}
