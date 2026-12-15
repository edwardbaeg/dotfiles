export type AgentStatus = 'blocked' | 'working' | 'done' | 'idle' | 'unknown'

// A foldable group: this workspace's agents, or one status among the rest.
export type Section = 'here' | AgentStatus

export type Agent = {
  name: string
  paneId: string
  status: AgentStatus
  workspace: string
  tab: string
  // Ticket id from the agent's name, else the cwd's last folder.
  context: string
  isFocused: boolean
  // In the Herdr workspace this Claude session runs in.
  isHere: boolean
}

export type Snapshot = { agents: Agent[]; here?: string; error?: string }

declare module 'claude-code' {
  interface PluginState {
    'herdr-agents': { snapshot: Shaped<Snapshot | null>; expanded: Shaped<string[]>; collapsed: Shaped<Section[]>; notice: string | null }
  }
}
