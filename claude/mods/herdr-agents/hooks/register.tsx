import { atom, read, update } from 'claude-code'
import type { Color, EngineInterface, Register } from 'claude-code'

import type { Agent, AgentStatus, Section, Snapshot } from '../types'

const PANE = 'herdr-agents'
const TITLE = 'Herdr agents'
const POLL_MS = 5_000

const snapshot = atom({ plugin: 'herdr-agents', key: 'snapshot' } as const, null, {
  shape: 'snapshot-2',
})

// Pane ids of the rows the person has opened.
const expanded = atom({ plugin: 'herdr-agents', key: 'expanded' } as const, [], {
  shape: 'expanded-1',
})

// Status groups the person has folded; blocked starts open like the rest.
const collapsed = atom({ plugin: 'herdr-agents', key: 'collapsed' } as const, [], {
  shape: 'collapsed-1',
})

const notice = atom({ plugin: 'herdr-agents', key: 'notice' } as const, null)

// Same wording and order as the Tracker pane's hint.
const HINT_FOCUSED = 'j/k g/G move · ⏎ jump · space toggle · r refresh · q close'
const HINT_UNFOCUSED = 'click or ctrl+x tab for keys'
const FLASH_MS = 2_000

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

// Module mirrors of what the pane last drew, read by the key hook, which has
// 50 ms to answer and so can't wait on $.state.
let navKeys: string[] = []
let cursor: string | undefined
let inflight: Promise<void> | undefined
let flashToken = 0

const rowKey = (paneId: string) => `toggle-${paneId}`
const sectionKey = (section: Section) => `section-${section}`
const paneIdOf = (element?: string) => element?.match(/^(?:toggle|jump)-(.+)$/)?.[1]
const sectionOf = (element?: string) => element?.match(/^section-(.+)$/)?.[1] as Section | undefined

// Shares a poll already in flight, so a manual refresh waits for real data.
function refresh($: EngineInterface) {
  inflight ??= load($).finally(() => {
    inflight = undefined
  })
  return inflight
}

async function manualRefresh($: EngineInterface) {
  await refresh($)
  const token = ++flashToken
  await update($, notice, () => '✓ refreshed')
  $.clock.after(FLASH_MS, () => {
    if (token === flashToken) void update($, notice, () => null)
  })
}

async function load($: EngineInterface) {
  try {
    // Herdr sets this in every pane it manages, so it names the workspace this session runs in.
    const here = await $.env.get('HERDR_WORKSPACE_ID')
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
          isHere: raw.workspace_id === here,
        }
      })
      // Array sort is stable, so agents keep Herdr's order within a workspace.
      .sort(
        (a, b) =>
          ORDER.indexOf(a.status) - ORDER.indexOf(b.status) || a.workspaceRank - b.workspaceRank,
      )
      .map(({ workspaceRank: _, ...agent }) => agent)

    await update($, snapshot, () => ({ agents, here: here ? (workspaceLabel.get(here) ?? here) : undefined }))
    const live = new Set(agents.map(a => a.paneId))
    await update($, expanded, ids => (ids.every(id => live.has(id)) ? ids : ids.filter(id => live.has(id))))
  } catch (error) {
    // Keep the last list on screen; the pane shows the error under it.
    await update($, snapshot, prev => ({ agents: prev?.agents ?? [], here: prev?.here, error: String(error) }))
  }
}

async function focusAgent($: EngineInterface, paneId: string) {
  await $.process.run(['herdr', 'agent', 'focus', paneId], { timeoutMs: 5_000 })
  void refresh($)
}

async function toggleSection($: EngineInterface, status: Section) {
  await update($, collapsed, list =>
    list.includes(status) ? list.filter(s => s !== status) : [...list, status],
  )
}

async function toggle($: EngineInterface, paneId: string) {
  await update($, expanded, ids => (ids.includes(paneId) ? ids.filter(id => id !== paneId) : [...ids, paneId]))
}

// Only a person's own /pane-herdr takes the keyboard; the band row and
// anything else opening the pane leaves focus at the prompt.
const openPane = ($: EngineInterface, isFocused: boolean) =>
  $.ui.open(isFocused ? { id: PANE, title: TITLE, focus: true } : { id: PANE, title: TITLE })

function moveCursor($: EngineInterface, index: number) {
  const key = navKeys[Math.max(0, Math.min(navKeys.length - 1, index))]
  if (key) void $.ui.focus({ requestId: PANE, key })
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    // Opening a pane leaves the turn alone, so a hotkey needn't wait for it to end.
    await $.command.register({ name: 'pane-herdr', description: 'Show Herdr agents in a pane', immediate: true })
    void refresh($)
    $.clock.every(POLL_MS, () => void refresh($))
    return started
  })

  // Toggles like /board, so one hotkey both opens and closes it.
  on('command.run', { command: 'pane-herdr' }, async $ => {
    if ((await $.ui.panes()).some(pane => pane.id === PANE)) {
      await $.ui.close({ id: PANE })
      return { text: 'Herdr agents pane closed.' }
    }
    await openPane($, true)
    void refresh($)
    return { text: 'Herdr agents pane opened.' }
  })

  on('ui.focus', { requestId: PANE }, ($, e, next) => {
    cursor = e.element
    return next(e)
  })

  // Hotkeys can't do j/k (they need to know the row in focus), so every key
  // is handled here, while the pane holds the keyboard.
  on('ui.key', { component: 'Pane', requestId: PANE }, async ($, e, next) => {
    if (e.ctrl || e.meta) return next(e)
    const key = e.shift && e.key.length === 1 ? e.key.toUpperCase() : e.key
    const index = cursor ? navKeys.indexOf(paneIdOf(cursor) ? rowKey(paneIdOf(cursor)!) : cursor) : -1
    const paneId = paneIdOf(cursor)
    const section = sectionOf(cursor)

    switch (key) {
      case 'j':
        moveCursor($, index + 1)
        return {}
      case 'k':
        moveCursor($, index < 0 ? 0 : index - 1)
        return {}
      case 'g':
        moveCursor($, 0)
        return {}
      case 'G':
        moveCursor($, navKeys.length - 1)
        return {}
      case 'r':
        void manualRefresh($)
        return {}
      case 'q':
        void $.ui.close({ id: PANE })
        return {}
      case 'return':
        if (section) void toggleSection($, section)
        else if (paneId) void focusAgent($, paneId)
        else return next(e)
        return {}
      case 'space':
      case ' ':
        if (section) void toggleSection($, section)
        else if (paneId) void toggle($, paneId)
        else return next(e)
        return {}
      default:
        return next(e)
    }
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const data = await read($, snapshot)
    const blocked = data?.agents.filter(a => a.status === 'blocked') ?? []
    if (e.props.hasSurvey || blocked.length === 0) return next(e)

    const { Box, Button, Text } = $.ui.resolve(e)
    const noun = blocked.length === 1 ? 'agent' : 'agents'
    return (
      <Box flexDirection="row">
        <Button key="herdr-blocked" plain onPress={() => void openPane($, false)}>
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
    try {
      const data = await read($, snapshot)
      const agents = data?.agents ?? []
      const open = new Set(await read($, expanded))
      const folded = new Set(await read($, collapsed))
      const flash = await read($, notice)

      // This workspace's agents lead in a section of their own; the rest keep their status groups.
      const here = agents.filter(a => a.isHere)
      const groups = ORDER.map(status => ({
        status,
        agents: agents.filter(a => !a.isHere && a.status === status),
      })).filter(group => group.agents.length > 0)
      const sections: { section: Section; agents: Agent[] }[] = [
        ...(here.length > 0 ? [{ section: 'here' as const, agents: here }] : []),
        ...groups.map(g => ({ section: g.status, agents: g.agents })),
      ]
      navKeys = sections.flatMap(({ section, agents: list }) => [
        sectionKey(section),
        ...(folded.has(section) ? [] : list.map(a => rowKey(a.paneId))),
      ])

      const counts = ORDER.map(status => [status, agents.filter(a => a.status === status).length] as const)
        .filter(([, n]) => n > 0)
        .map(([status, n]) => `${n} ${status}`)
        .join(' · ')

      const header = (section: Section, list: Agent[]) => {
        const isFolded = folded.has(section)
        const name = section === 'here' ? `this workspace · ${data?.here ?? ''}` : section
        return (
          <Button key={sectionKey(section)} plain label={name} onPress={() => void toggleSection($, section)}>
            <Text color={section === 'here' ? 'claude' : COLOR[section]} bold>
              {isFolded ? `▸ ${name} (${list.length})` : `▾ ${name}`}
            </Text>
          </Button>
        )
      }

      const row = (agent: Agent) => {
        const isBlocked = agent.status === 'blocked'
        const isQuiet = agent.status === 'idle' || agent.status === 'unknown'
        const isOpen = open.has(agent.paneId)
        return (
          <Box key={agent.paneId} flexDirection="column">
            {/* The Button holds Text alone: older Claude Code builds refuse a Box inside one. */}
            <Box flexDirection="row" justifyContent="space-between">
              <Box flexDirection="row" flexShrink={1}>
                <Box flexShrink={1}>
                  <Button key={rowKey(agent.paneId)} plain label={agent.name} onPress={() => void toggle($, agent.paneId)}>
                    <Text color={COLOR[agent.status]} bold={isBlocked} dimColor={isQuiet} wrap="truncate-end">
                      {isOpen ? '▾' : '▸'} {GLYPH[agent.status]} {agent.name}
                      {agent.isFocused ? ' (focused)' : ''}
                    </Text>
                  </Button>
                </Box>
                <Text color={COLOR[agent.status]} bold={isBlocked} dimColor={isQuiet}>
                  {' '}
                  {isBlocked ? 'BLOCKED' : agent.status}
                </Text>
              </Box>
              <Text> </Text>
              <Button key={`jump-${agent.paneId}`} plain label="Jump" onPress={() => void focusAgent($, agent.paneId)}>
                <Text dimColor>jump ↗</Text>
              </Button>
            </Box>
            {isOpen && (
              <Box flexDirection="column" paddingLeft={4}>
                <Text dimColor wrap="truncate-end">
                  {agent.workspace} › {agent.tab}
                </Text>
                <Text dimColor wrap="truncate-end">
                  {agent.context}
                </Text>
              </Box>
            )}
          </Box>
        )
      }

      return (
        <Box flexDirection="column">
          <Box flexDirection="row" justifyContent="space-between">
            <Text dimColor wrap="truncate-end">
              {counts || (data ? 'No agents' : 'Loading…')}
            </Text>
            <Box flexDirection="row">
              {flash && <Text color="success">{flash} </Text>}
              <Button key="refresh" plain label="Refresh" onPress={() => void manualRefresh($)} />
            </Box>
          </Box>
          {data?.error && (
            <Text color="error" wrap="truncate-end">
              {data.error}
            </Text>
          )}
          {sections.map(({ section, agents: list }) => (
            <Box
              key={section}
              flexDirection="column"
              marginBottom={section === 'here' && groups.length > 0 ? 1 : 0}
            >
              {header(section, list)}
              {!folded.has(section) && (
                <Box flexDirection="column" paddingLeft={1}>
                  {list.map(row)}
                </Box>
              )}
            </Box>
          ))}
          <Box marginTop={1}>
            <Text dimColor wrap="wrap">
              {e.props.isFocused ? HINT_FOCUSED : HINT_UNFOCUSED}
            </Text>
          </Box>
        </Box>
      )
    } catch (error) {
      // A blank pane hides what went wrong; show it instead.
      return (
        <Text color="error" wrap="wrap">
          herdr-agents: {error instanceof Error ? error.stack ?? error.message : String(error)}
        </Text>
      )
    }
  })
}
