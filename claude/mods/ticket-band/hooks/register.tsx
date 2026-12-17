import { atom, read, update } from 'claude-code'
import type { Color, EngineInterface, Register, Timer } from 'claude-code'

import type { Band, Checks, Pr, Ticket } from '../types'

const band = atom({ plugin: 'ticket-band', key: 'band' } as const, null)

const LINEAR_SERVER = 'claude.ai Linear'
const LINEAR_TTL_MS = 5 * 60_000
const LINEAR_RETRY_MS = 20_000
const LINEAR_RETRY_MAX = 5

const PENDING_MS = 30_000
const PENDING_GRACE_MS = 10 * 60_000
const SETTLED_MS = 3 * 60_000
const MAX_POLL_MS = 30 * 60_000
const PUSH_RECHECK_MS = 10_000

const GITHUB_WRITE = [
  /\bgit(?:\s+-[Cc]\s+\S+)*\s+push\b/,
  /\bgh\s+pr\s+(?:create|merge|ready|close|reopen|edit)\b/,
]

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

type PrLookup = { pr: Pr | null } | { error: string }

async function fetchPr($: EngineInterface, cwd: string, branch: string): Promise<PrLookup> {
  try {
    const { exitCode, stdout, stderr } = await $.process.run(
      ['gh', 'pr', 'view', branch, '--json', 'number,url,state,isDraft,statusCheckRollup'],
      { cwd, timeoutMs: 20_000 },
    )
    if (exitCode !== 0) {
      return /no pull requests found/i.test(stderr) ? { pr: null } : { error: stderr.trim() || `gh exited ${exitCode}` }
    }
    const pr = JSON.parse(stdout)
    return {
      pr: {
        number: pr.number,
        url: pr.url,
        state: pr.state,
        isDraft: pr.isDraft,
        checks: checksOf(pr.statusCheckRollup ?? []),
      },
    }
  } catch (error) {
    return { error: String(error) }
  }
}

async function hasUpstream($: EngineInterface, cwd: string) {
  const { exitCode } = await $.process.run(['git', 'rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}'], { cwd })
  return exitCode === 0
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

// reset: a turn, a GitHub tool call or the command; back to the base interval.
// poll: the timer chain; may stretch the interval.
// quiet: leaves a running chain alone unless the band changed.
type Reason = 'reset' | 'poll' | 'quiet'
type RefreshOptions = { isForced?: boolean; reason?: Reason }
type Outcome = { branch?: string; band: Band | null; error?: string }

const RANK: Record<Reason, number> = { quiet: 0, poll: 1, reset: 2 }

// One timer chain per loaded copy: every arm cancels the last.
let timer: Timer | null = null
let recheck: Timer | null = null
let idleMs = 0
let errorStreak = 0
let stableSince = 0
let lastKey = ''

function stopPolling() {
  timer?.cancel()
  timer = null
  idleMs = 0
  errorStreak = 0
  lastKey = ''
}

function baseInterval(data: Band | null, isPushed: boolean): number | null {
  const pr = data?.pr
  if (pr?.state === 'OPEN') return pr.checks.pending > 0 ? PENDING_MS : SETTLED_MS
  if (!pr && isPushed) return SETTLED_MS
  return null
}

function schedule($: EngineInterface, now: number, data: Band | null, isPushed: boolean, error: string | undefined, reason: Reason) {
  const base = baseInterval(data, isPushed)
  if (base === null) {
    stopPolling()
    return
  }

  const key = JSON.stringify([data, isPushed])
  const isChanged = key !== lastKey
  lastKey = key

  if (reason === 'quiet' && !isChanged && timer) return
  if (reason === 'reset' || isChanged || !idleMs) {
    idleMs = base
    stableSince = now
    if (reason === 'reset') errorStreak = 0
  } else if (reason === 'poll' && !error) {
    const isInGrace = base === PENDING_MS && now - stableSince < PENDING_GRACE_MS
    if (!isInGrace) idleMs = Math.min(idleMs * 2, MAX_POLL_MS)
  }
  errorStreak = error ? errorStreak + 1 : 0

  const delay = Math.min(idleMs * 2 ** errorStreak, MAX_POLL_MS)
  timer?.cancel()
  timer = $.clock.after(delay, () => {
    timer = null
    void refresh($, { reason: 'poll' })
  })
}

// Serialized: a refresh asked for while one runs folds into a single rerun,
// so a trigger landing mid-poll (a push, the command) is never dropped.
let running: Promise<Outcome> | null = null
let rerun: Promise<Outcome> | null = null
let rerunOptions: RefreshOptions = {}

function refresh($: EngineInterface, options: RefreshOptions = {}): Promise<Outcome> {
  if (!running) {
    running = runRefresh($, options).finally(() => {
      running = null
    })
    return running
  }
  const reason = options.reason ?? 'quiet'
  const queued = rerunOptions.reason ?? 'quiet'
  rerunOptions = {
    isForced: rerunOptions.isForced || options.isForced,
    reason: RANK[reason] > RANK[queued] ? reason : queued,
  }
  rerun ??= running.then(() => {
    const queuedOptions = rerunOptions
    rerunOptions = {}
    rerun = null
    return refresh($, queuedOptions)
  })
  return rerun
}

async function runRefresh($: EngineInterface, { isForced = false, reason = 'quiet' }: RefreshOptions): Promise<Outcome> {
  try {
    const cwd = await $.session.cwd()
    const head = await $.process.run(['git', 'rev-parse', '--abbrev-ref', 'HEAD'], { cwd })
    const branch = head.exitCode === 0 ? head.stdout.trim() : ''
    if (!branch || branch === 'HEAD') {
      current = null
      stopPolling()
      await update($, band, () => null)
      return { band: null }
    }

    const now = await $.clock.now()
    const id = ticketIdOf(branch)
    const isLinearStale = isForced || current?.branch !== branch || now - linearAt > LINEAR_TTL_MS
    const [ticket, lookup, isPushed] = await Promise.all([
      !id ? null : isLinearStale ? fetchTicket($, id) : (current?.ticket ?? null),
      fetchPr($, cwd, branch),
      hasUpstream($, cwd),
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

    // A failed lookup keeps the last PR rather than blanking it.
    const error = 'error' in lookup ? lookup.error : undefined
    if (error) $.ui.log(`ticket-band: gh pr view failed: ${error}`, { to: 'debug' })
    const pr = 'pr' in lookup ? lookup.pr : current?.branch === branch ? current.pr : null

    const next: Band | null = ticket || pr ? { branch, ticket, pr } : null
    current = next
    await update($, band, () => next)
    schedule($, now, next, isPushed, error, reason)
    return { branch, band: next, error }
  } catch (error) {
    // Not a git repo, or git missing: leave the band as it was.
    stopPolling()
    return { band: current, error: String(error) }
  }
}

function describe({ branch, band: data, error }: Outcome) {
  const pr = data?.pr
  const failed = error ? ` (gh failed: ${error.split('\n')[0]})` : ''
  if (!branch) return `No branch to show.${failed}`
  if (!pr) return `No PR for ${branch}.${failed}`
  const { passed, failed: failing, pending } = pr.checks
  const state =
    pr.state !== 'OPEN'
      ? pr.state.toLowerCase()
      : failing > 0
        ? `${failing} failing`
        : pending > 0
          ? `checks running ${passed}/${passed + pending}`
          : passed > 0
            ? 'checks passed'
            : 'open'
  return `PR #${pr.number}: ${pr.isDraft ? 'draft, ' : ''}${state}.${failed}`
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    void refresh($, { isForced: true, reason: 'reset' })
    await $.command.register({
      name: 'pr-refresh',
      description: "Refresh the ticket band's PR status now",
      immediate: true,
    })
    return started
  })

  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    if (e.agentId === undefined) void refresh($, { reason: 'reset' })
    return result
  })

  on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
    const result = await next(e)
    if (e.tool === 'Bash' && !result.deny && GITHUB_WRITE.some(pattern => pattern.test(e.command))) {
      void refresh($, { reason: 'reset' })
      // GitHub registers a push's checks a few seconds after the push lands.
      recheck?.cancel()
      recheck = $.clock.after(PUSH_RECHECK_MS, () => {
        recheck = null
        void refresh($, { reason: 'reset' })
      })
    }
    return result
  })

  on('command.run', { command: 'pr-refresh' }, async $ => ({
    text: describe(await refresh($, { reason: 'reset' })),
  }))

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
