export type AgentStatus = 'blocked' | 'working' | 'done' | 'idle' | 'unknown'

export type Agent = {
  name: string
  paneId: string
  status: AgentStatus
  workspace: string
  tab: string
  // Ticket id from the agent's name, else the cwd's last folder.
  context: string
  isFocused: boolean
}

export type Snapshot = { agents: Agent[]; error?: string }

declare module 'claude-code' {
  interface PluginState {
    'herdr-agents': { snapshot: Shaped<Snapshot | null>; expanded: Shaped<string[]>; collapsed: Shaped<Agent['status'][]>; notice: string | null }
  }
}
