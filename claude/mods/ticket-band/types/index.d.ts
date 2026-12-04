export type Checks = { passed: number; failed: number; pending: number }

export type Ticket = {
  id: string
  title?: string
  status?: string
  statusType?: string
  url?: string
}

export type Pr = {
  number: number
  url: string
  state: string
  isDraft: boolean
  checks: Checks
}

export type Band = { branch: string; ticket: Ticket | null; pr: Pr | null }

declare module 'claude-code' {
  interface PluginState {
    'ticket-band': { band: Band | null }
  }
}
