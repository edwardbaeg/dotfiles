import { atom, read, update } from 'claude-code'
import type { Color, EngineInterface, Register } from 'claude-code'

import type { Agent, AgentStatus, Snapshot } from '../types'

const PANE = 'herdr-agents'
const TITLE = 'Herdr agents'
const POLL_MS = 5_000

const snapshot = atom({ plugin: 'herdr-agents', key: 'snapshot' } as const, null, {
  shape: 'snapshot-1',
})

const ORDER: AgentStatus[] = ['blocked', 'working', 'done', 'idle', 'unknown']

const GLYPH: Record<AgentStatus, string> = {
  blocked: '▲',
  working: '●',
  done: '✓',
  idle: '○',
  unknown: '?',
}

const COLOR: Partial<Record<AgentStatus, Color>> = {
  blocked: 'warning',
  working: 'success',
  done: 'suggestion',
}

type RawAgent = {
  name?: string
  pane_id: string
  agent_status?: string
  workspace_id: string
  tab_id: string
  cwd?: string
  focused?: boolean
}
type RawWorkspace = { workspace_id: string; label?: string }
type RawTab = { tab_id: string; label?: string }

const ticketOf = (name: string) => name.match(/\b([a-z]+-\d+)\b/i)?.[1]?.toUpperCase()

const lastFolder = (path = '') => path.split('/').filter(Boolean).pop() ?? ''

const statusOf = (raw?: string): AgentStatus =>
  ORDER.includes(raw as AgentStatus) ? (raw as AgentStatus) : 'unknown'

async function herdr($: EngineInterface, args: string[]) {
  const { exitCode, stdout, stderr } = await $.process.run(['herdr', ...args], { timeoutMs: 5_000 })
  if (exitCode !== 0) throw new Error(stderr.trim() || `herdr ${args.join(' ')} exited ${exitCode}`)
  return JSON.parse(stdout).result
}

let isRefreshing = false

async function refresh($: EngineInterface) {
  if (isRefreshing) return
  isRefreshing = true
  try {
    const [agentList, workspaceList, tabList] = await Promise.all([
      herdr($, ['agent', 'list']),
      herdr($, ['workspace', 'list']),
      herdr($, ['tab', 'list']),
    ])
    const workspaces = (workspaceList.workspaces ?? []) as RawWorkspace[]
    const workspaceLabel = new Map(workspaces.map(w => [w.workspace_id, w.label ?? w.workspace_id]))
    const workspaceRank = new Map(workspaces.map((w, i) => [w.workspace_id, i]))
    const tabLabel = new Map(((tabList.tabs ?? []) as RawTab[]).map(t => [t.tab_id, t.label ?? t.tab_id]))

    const agents: Agent[] = ((agentList.agents ?? []) as RawAgent[])
      .map(raw => {
        const name = raw.name ?? raw.pane_id
        return {
          name,
          paneId: raw.pane_id,
          status: statusOf(raw.agent_status),
          workspace: workspaceLabel.get(raw.workspace_id) ?? raw.workspace_id,
          workspaceRank: workspaceRank.get(raw.workspace_id) ?? Infinity,
          tab: tabLabel.get(raw.tab_id) ?? raw.tab_id,
          context: ticketOf(name) ?? lastFolder(raw.cwd),
          isFocused: raw.focused === true,
        }
      })
      // Array sort is stable, so agents keep Herdr's order within a workspace.
      .sort(
        (a, b) =>
          ORDER.indexOf(a.status) - ORDER.indexOf(b.status) || a.workspaceRank - b.workspaceRank,
      )
      .map(({ workspaceRank: _, ...agent }) => agent)

    await update($, snapshot, () => ({ agents }))
  } catch (error) {
    // Keep the last list on screen; the pane shows the error under it.
    await update($, snapshot, prev => ({ agents: prev?.agents ?? [], error: String(error) }))
  } finally {
    isRefreshing = false
  }
}

async function focusAgent($: EngineInterface, paneId: string) {
  await $.process.run(['herdr', 'agent', 'focus', paneId], { timeoutMs: 5_000 })
  void refresh($)
}

const openPane = ($: EngineInterface) => $.ui.open({ id: PANE, title: TITLE })

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    await $.command.register({ name: 'herdr', description: 'Show Herdr agents in a pane' })
    void refresh($)
    $.clock.every(POLL_MS, () => void refresh($))
    return started
  })

  on('command.run', { command: 'herdr' }, async $ => {
    await openPane($)
    void refresh($)
    return { text: 'Herdr agents pane opened.' }
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const data = await read($, snapshot)
    const blocked = data?.agents.filter(a => a.status === 'blocked') ?? []
    if (e.props.hasSurvey || blocked.length === 0) return next(e)

    const { Box, Button, Text } = $.ui.resolve(e)
    const noun = blocked.length === 1 ? 'agent' : 'agents'
    return (
      <Box flexDirection="row">
        <Button key="herdr-blocked" plain onPress={() => void openPane($)}>
          <Text color="warning" bold>
            ▲ {blocked.length} {noun} blocked
          </Text>
        </Button>
        <Box flexShrink={1}>
          <Text dimColor wrap="truncate-end">
            {' '}
            {blocked.map(a => a.name).join(', ')}
          </Text>
        </Box>
      </Box>
    )
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Button, Text } = $.ui.resolve(e)
    const data = await read($, snapshot)
    const agents = data?.agents ?? []

    const counts = ORDER.map(status => [status, agents.filter(a => a.status === status).length] as const)
      .filter(([, n]) => n > 0)
      .map(([status, n]) => `${n} ${status}`)
      .join(' · ')

    return (
      <Box flexDirection="column">
        <Box flexDirection="row" justifyContent="space-between">
          <Text dimColor wrap="truncate-end">
            {counts || (data ? 'No agents' : 'Loading…')}
          </Text>
          <Button key="refresh" plain hotkey="r" label="Refresh" onPress={() => void refresh($)} />
        </Box>
        {data?.error && (
          <Text color="error" wrap="truncate-end">
            {data.error}
          </Text>
        )}
        {agents.map(agent => {
          const isBlocked = agent.status === 'blocked'
          const isQuiet = agent.status === 'idle' || agent.status === 'unknown'
          return (
            <Button key={agent.paneId} plain label={agent.name} onPress={() => void focusAgent($, agent.paneId)}>
              <Box flexDirection="column">
                <Box flexDirection="row">
                  <Box flexShrink={1}>
                    <Text
                      color={COLOR[agent.status]}
                      bold={isBlocked}
                      dimColor={isQuiet}
                      wrap="truncate-end"
                    >
                      {GLYPH[agent.status]} {agent.name}
                      {agent.isFocused ? ' (focused)' : ''}
                    </Text>
                  </Box>
                  <Text color={COLOR[agent.status]} bold={isBlocked} dimColor={isQuiet}>
                    {' '}
                    {isBlocked ? 'BLOCKED' : agent.status}
                  </Text>
                </Box>
                <Text dimColor wrap="truncate-end">
                  {'  '}
                  {agent.workspace} › {agent.tab} · {agent.context}
                </Text>
              </Box>
            </Button>
          )
        })}
      </Box>
    )
  })
}
