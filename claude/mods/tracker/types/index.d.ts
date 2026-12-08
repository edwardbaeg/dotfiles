export type Status = 'todo' | 'in_progress' | 'pass' | 'fail' | 'blocked' | 'skipped'

export type Item = {
  id: number
  title: string
  status: Status
  note?: string
  link?: string
}

export type Section = { name: string; items: Item[] }

export type Board = {
  slug: string
  title: string
  repo?: string
  worktree?: string
  branch?: string
  createdAt: number
  updatedAt: number
  nextId: number
  sections: Section[]
}

declare module 'claude-code' {
  interface PluginState {
    tracker: {
      boards: Shaped<Board[]>
      current: string | null
      cursor: number
    }
  }
}
