import { atom, read, update } from 'claude-code'
import type { Color, EngineInterface, Register } from 'claude-code'

import type { Board, Item, Section, Status } from '../types'

const PANE = 'tracker'
const TOOL = 'mcp__tracker__tracker'
const PREFIX = 'board:'
const POLL_MS = 3000
const WRITE_RETRIES = 8

const STATUSES: Status[] = ['todo', 'in_progress', 'pass', 'fail', 'blocked', 'skipped']

const GLYPH: Record<Status, { mark: string; color?: Color; dim?: boolean }> = {
  todo: { mark: '○', dim: true },
  in_progress: { mark: '◐', color: 'suggestion' },
  pass: { mark: '✓', color: 'success' },
  fail: { mark: '✗', color: 'error' },
  blocked: { mark: '⊘', color: 'warning' },
  skipped: { mark: '–', dim: true },
}

// Change the shape tag when Board's fields change, so a stale cache is dropped.
const boards = atom({ plugin: 'tracker', key: 'boards' } as const, [], { shape: 'boards-1' })
const current = atom({ plugin: 'tracker', key: 'current' } as const, null)
const cursor = atom({ plugin: 'tracker', key: 'cursor' } as const, 0)

type Ctx = { repo?: string; worktree?: string; branch?: string }
type ItemInput = {
  id?: number
  section?: string
  title?: string
  status?: Status
  note?: string
  link?: string
}
type ToolInput = {
  action?: string
  board?: string
  title?: string
  items?: ItemInput[]
}

const ctxCache = new Map<string, Ctx>()

async function contextOf($: EngineInterface): Promise<Ctx> {
  const cwd = await $.session.cwd()
  const cached = ctxCache.get(cwd)
  if (cached) return cached
  let ctx: Ctx = {}
  try {
    const { exitCode, stdout } = await $.process.run(
      ['git', 'rev-parse', '--path-format=absolute', '--show-toplevel', '--git-common-dir', '--abbrev-ref', 'HEAD'],
      { cwd, timeoutMs: 5000 },
    )
    if (exitCode === 0) {
      const [worktree, commonDir = '', branch] = stdout.trim().split('\n')
      const repoRoot = commonDir.replace(/\/\.git\/?$/, '')
      ctx = { repo: repoRoot.split('/').pop(), worktree, branch }
    }
  } catch {
    // Not a git checkout: boards made here just carry no context.
  }
  ctxCache.set(cwd, ctx)
  return ctx
}

const slugify = (text: string) =>
  text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'board'

const allItems = (board: Board) => board.sections.flatMap(section => section.items)

function counts(items: Item[]) {
  const by = Object.fromEntries(STATUSES.map(s => [s, 0])) as Record<Status, number>
  for (const item of items) by[item.status] += 1
  return { ...by, total: items.length - by.skipped }
}

// Boards from this worktree first, then this repo, then the rest; newest first within each.
function rank(board: Board, ctx: Ctx) {
  if (ctx.worktree && board.worktree === ctx.worktree) return 0
  if (ctx.repo && board.repo === ctx.repo) return 1
  return 2
}

const ordered = (list: Board[], ctx: Ctx) =>
  [...list].sort((a, b) => rank(a, ctx) - rank(b, ctx) || b.updatedAt - a.updatedAt)

async function loadAll($: EngineInterface): Promise<Board[]> {
  const keys = (await $.store.keys()).filter(key => key.startsWith(PREFIX))
  const values = await Promise.all(keys.map(key => $.store.get(key)))
  return values.filter((value): value is Board => !!value && typeof value === 'object')
}

async function refresh($: EngineInterface) {
  const fresh = await loadAll($)
  const held = await read($, boards)
  if (JSON.stringify(fresh) !== JSON.stringify(held)) await update($, boards, () => fresh)
  return fresh
}

function resolve(list: Board[], ref: string | undefined): Board | undefined {
  if (!ref) return undefined
  const needle = ref.trim().toLowerCase()
  return (
    list.find(b => b.slug === needle) ??
    list.find(b => b.title.toLowerCase() === needle) ??
    list.find(b => b.slug === slugify(needle)) ??
    (() => {
      const hits = list.filter(b => b.slug.startsWith(slugify(needle)))
      return hits.length === 1 ? hits[0] : undefined
    })()
  )
}

class ToolError extends Error {}

// Compare-and-set loop so two sessions writing one board never lose each other's edits.
async function mutate(
  $: EngineInterface,
  slug: string,
  change: (board: Board | undefined) => Board,
): Promise<Board> {
  const key = PREFIX + slug
  for (let attempt = 0; attempt < WRITE_RETRIES; attempt++) {
    const held = await $.store.get(key, { isVersioned: true })
    const next = change(held.value as Board | undefined)
    const { isSet } = await $.store.set(key, next, { ifVersion: held.version })
    if (isSet) return next
  }
  throw new ToolError(`board "${slug}" kept changing under concurrent writes; try again`)
}

function sectionFor(board: Board, name: string | undefined): Section {
  const wanted = (name ?? '').trim()
  let section = board.sections.find(s => s.name.toLowerCase() === wanted.toLowerCase())
  if (!section) {
    section = { name: wanted, items: [] }
    board.sections.push(section)
  }
  return section
}

function findItem(board: Board, input: ItemInput): { section: Section; index: number } | undefined {
  for (const section of board.sections) {
    const index = section.items.findIndex(item =>
      input.id !== undefined
        ? item.id === input.id
        : !!input.title &&
          item.title.toLowerCase() === input.title.toLowerCase() &&
          (input.section === undefined || section.name.toLowerCase() === input.section.toLowerCase()),
    )
    if (index !== -1) return { section, index }
  }
  return undefined
}

const checkStatus = (status: unknown): Status | undefined => {
  if (status === undefined) return undefined
  if (!STATUSES.includes(status as Status)) {
    throw new ToolError(`unknown status "${String(status)}"; use one of ${STATUSES.join(', ')}`)
  }
  return status as Status
}

function addItems(board: Board, inputs: ItemInput[]) {
  for (const input of inputs) {
    if (!input.title) throw new ToolError('every added item needs a title')
    sectionFor(board, input.section).items.push({
      id: board.nextId++,
      title: input.title,
      status: checkStatus(input.status) ?? 'todo',
      ...(input.note ? { note: input.note } : {}),
      ...(input.link ? { link: input.link } : {}),
    })
  }
}

function updateItems(board: Board, inputs: ItemInput[]) {
  const missing: string[] = []
  for (const input of inputs) {
    const found = findItem(board, input)
    if (!found) {
      missing.push(input.id !== undefined ? `#${input.id}` : `"${input.title}"`)
      continue
    }
    const item = found.section.items[found.index]!
    const status = checkStatus(input.status)
    if (status) item.status = status
    // An id plus a title renames; a title alone is how the item was found.
    if (input.id !== undefined && input.title) item.title = input.title
    if (input.note !== undefined) input.note ? (item.note = input.note) : delete item.note
    if (input.link !== undefined) input.link ? (item.link = input.link) : delete item.link
    if (input.id !== undefined && input.section !== undefined && input.section !== found.section.name) {
      found.section.items.splice(found.index, 1)
      sectionFor(board, input.section).items.push(item)
    }
  }
  if (missing.length) throw new ToolError(`no item ${missing.join(', ')} on "${board.slug}"; nothing was changed`)
}

function removeItems(board: Board, inputs: ItemInput[]) {
  for (const input of inputs) {
    const found = findItem(board, input)
    if (found) found.section.items.splice(found.index, 1)
  }
  board.sections = board.sections.filter(section => section.items.length > 0)
}

const clone = (board: Board): Board => JSON.parse(JSON.stringify(board))

function toMarkdown(board: Board): string {
  const c = counts(allItems(board))
  const where = [board.repo, board.branch].filter(Boolean).join(' @ ')
  const lines = [`# ${board.title} (${board.slug}) — ${c.pass}/${c.total} pass${where ? ` — ${where}` : ''}`]
  for (const section of board.sections) {
    const s = counts(section.items)
    lines.push('', `## ${section.name || '(no section)'} — ${s.pass}/${s.total}`)
    for (const item of section.items) {
      lines.push(`- #${item.id} [${item.status}] ${item.title}${item.link ? ` <${item.link}>` : ''}`)
      if (item.note) lines.push(`  note: ${item.note}`)
    }
  }
  return lines.join('\n')
}

async function runTool($: EngineInterface, input: ToolInput): Promise<{ text: string; slug?: string }> {
  const list = await loadAll($)
  const items = Array.isArray(input.items) ? input.items : []

  switch (input.action) {
    case 'list_boards': {
      const ctx = await contextOf($)
      if (!list.length) return { text: 'No boards yet.' }
      const tag = ['this worktree', 'this repo', 'elsewhere']
      return {
        text: ordered(list, ctx)
          .map(b => {
            const c = counts(allItems(b))
            return `${b.slug} — "${b.title}" ${c.pass}/${c.total} pass, ${c.fail} fail, ${c.blocked} blocked (${tag[rank(b, ctx)]}${b.branch ? `, ${b.branch}` : ''})`
          })
          .join('\n'),
      }
    }

    case 'create_board': {
      if (!input.title) throw new ToolError('create_board needs a title')
      const slug = slugify(input.board ?? input.title)
      const ctx = await contextOf($)
      const now = await $.clock.now()
      const board = await mutate($, slug, existing => {
        if (existing) throw new ToolError(`board "${slug}" already exists; use add_items, or pick another board slug`)
        const fresh: Board = { slug, title: input.title!, ...ctx, createdAt: now, updatedAt: now, nextId: 1, sections: [] }
        addItems(fresh, items)
        return fresh
      })
      return { text: `Created.\n${toMarkdown(board)}`, slug }
    }

    case 'get_board':
    case 'add_items':
    case 'update_items':
    case 'remove_items':
    case 'delete_board': {
      const target = resolve(list, input.board)
      if (!target) {
        throw new ToolError(
          `no board "${input.board ?? ''}". Boards: ${list.map(b => b.slug).join(', ') || 'none'}`,
        )
      }
      if (input.action === 'get_board') return { text: toMarkdown(target), slug: target.slug }
      if (input.action === 'delete_board') {
        await $.store.delete(PREFIX + target.slug)
        return { text: `Deleted board "${target.slug}".` }
      }
      if (!items.length) throw new ToolError(`${input.action} needs items`)
      const now = await $.clock.now()
      const board = await mutate($, target.slug, existing => {
        if (!existing) throw new ToolError(`board "${target.slug}" was deleted`)
        const next = clone(existing)
        if (input.action === 'add_items') addItems(next, items)
        else if (input.action === 'update_items') updateItems(next, items)
        else removeItems(next, items)
        next.updatedAt = now
        return next
      })
      return { text: toMarkdown(board), slug: board.slug }
    }

    default:
      throw new ToolError(
        `unknown action "${String(input.action)}"; use list_boards, get_board, create_board, add_items, update_items, remove_items or delete_board`,
      )
  }
}

const DESCRIPTION = `Shared tracker boards, shown to the user in a side pane. Use this whenever the user asks you to track, check off, keep a list of, or run through things: a QA matrix (e.g. one item per form or account type, grouped by section), a ticket's to-do list, what's left before a PR, a multi-step plan. Prefer it over TodoWrite or an artifact for anything the user wants to watch or that should outlive this session. Boards are shared by every Claude session, so other agents may be updating the same board; always work from the ids in the latest result.

Each board has sections of items; each item has a title, a status (todo, in_progress, pass, fail, blocked, skipped), an optional note and link. Mark an item in_progress when you start on it and pass/fail/blocked/skipped as soon as you know, one update per result rather than batching at the end. Put the reason in note for fail, blocked and skipped.

Actions:
- list_boards: every board, this repo's first. Check it before creating, to reuse an existing board.
- create_board: title (and optional board slug), plus optional initial items.
- get_board: board; returns the board as markdown with item ids.
- add_items: board, items [{ section?, title, status?, note?, link? }].
- update_items: board, items [{ id, status?, note?, link?, title?, section? }]. Address by id (preferred) or by title (+ section). note "" clears it. Giving a section with an id moves the item.
- remove_items: board, items [{ id }] or [{ title, section? }].
- delete_board: board. Only when the user asks.
"board" accepts the slug or the title. Each write returns the whole board.`

const INPUT_SCHEMA = {
  type: 'object',
  properties: {
    action: {
      type: 'string',
      enum: ['list_boards', 'get_board', 'create_board', 'add_items', 'update_items', 'remove_items', 'delete_board'],
    },
    board: { type: 'string', description: 'Board slug or title (create_board: optional slug)' },
    title: { type: 'string', description: 'create_board: the board title' },
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'integer' },
          section: { type: 'string' },
          title: { type: 'string' },
          status: { type: 'string', enum: STATUSES },
          note: { type: 'string' },
          link: { type: 'string' },
        },
      },
    },
  },
  required: ['action'],
}

// The pane falls back to the top-ranked board until one is picked; `list` must already be ordered.
async function shownBoard($: EngineInterface, list: Board[]): Promise<Board | undefined> {
  const selected = await read($, current)
  return list.find(b => b.slug === selected) ?? list[0]
}

async function select($: EngineInterface, slug: string) {
  await update($, current, () => slug)
  await update($, cursor, () => 0)
}

// Only /board, typed by the person, opens with focus; an agent's write must not steal the prompt.
async function show($: EngineInterface, slug?: string, { focus = false } = {}) {
  if (slug) await select($, slug)
  return $.ui.open({ id: PANE, title: 'Tracker', ...(focus ? { focus: true as const } : {}) })
}

// What j/k walk: the shown board's items, then the board list when there's more than one board.
type Row = { key: string; item: Item } | { key: string; board: Board }

async function view($: EngineInterface) {
  const ctx = await contextOf($)
  const list = ordered(await read($, boards), ctx)
  const board = await shownBoard($, list)
  if (!board) return undefined
  const rows: Row[] = allItems(board).map(item => ({ key: `item:${item.id}`, item }))
  if (list.length > 1) rows.push(...list.map(other => ({ key: `board:${other.slug}`, board: other })))
  const at = Math.min(Math.max(0, await read($, cursor)), rows.length - 1)
  return { ctx, list, board, rows, at }
}

const KEYS = new Set(['j', 'k', 'g', 'G', 'h', 'l', 'return', 'q'])

async function onKey($: EngineInterface, key: string) {
  if (key === 'q') return $.ui.close({ id: PANE })
  const v = await view($)
  if (!v) return
  const { list, board, rows, at } = v
  const moveTo = async (index: number) => {
    const row = rows[Math.min(Math.max(0, index), rows.length - 1)]
    if (!row) return
    await update($, cursor, () => rows.indexOf(row))
    await $.ui.scroll({ in: PANE, to: { key: row.key } })
  }
  if (key === 'j') return moveTo(at + 1)
  if (key === 'k') return moveTo(at - 1)
  if (key === 'g') return moveTo(0)
  if (key === 'G') return moveTo(rows.length - 1)
  if (key === 'h' || key === 'l') {
    const next = list[(list.indexOf(board) + (key === 'l' ? 1 : -1) + list.length) % list.length]!
    await select($, next.slug)
    return $.ui.scroll({ in: PANE, to: 'start' })
  }
  const row = rows[at]
  if (!row) return
  if ('board' in row) return select($, row.board.slug)
  if (row.item.link) await $.process.run(['open', row.item.link], { timeoutMs: 5000 })
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.tool.register({
      name: 'tracker',
      title: 'Tracker',
      description: DESCRIPTION,
      inputSchema: INPUT_SCHEMA,
      isDeferred: false,
      searchHint: 'track checklist todo qa matrix board progress status',
    })
    await $.command.register({
      name: 'board',
      description: 'Open the tracker pane, optionally on a board',
      argumentHint: '[board]',
      // Opening a pane leaves the turn alone, so a hotkey needn't wait for it to end.
      immediate: true,
    })
    await refresh($)
    // No event tells this session about another session's writes, so poll the store.
    $.clock.every(POLL_MS, () => void refresh($))
    return next(e)
  })

  // Served at tool.call so writes to the mod's own store don't raise permission prompts.
  on('tool.call', { tool: TOOL }, async ($, e) => {
    try {
      const { text, slug } = await runTool($, e as unknown as ToolInput)
      await refresh($)
      if (slug) void show($, slug)
      return { result: text }
    } catch (error) {
      return { deny: error instanceof ToolError ? error.message : `tracker failed: ${String(error)}` }
    }
  })

  on('command.run', { command: 'board' }, async ($, e) => {
    const list = await refresh($)
    const name = e.args.trim()
    const isOpen = (await $.ui.panes()).some(pane => pane.id === PANE)
    const close = async () => {
      await $.ui.close({ id: PANE })
      return { text: 'Tracker closed.' }
    }
    if (name) {
      const target = resolve(list, name)
      if (!target) return { text: `No board "${name}". Boards: ${list.map(b => b.slug).join(', ') || 'none'}` }
      // Naming the board already on screen toggles like a bare /board; any other board switches.
      const onScreen = await shownBoard($, ordered(list, await contextOf($)))
      if (isOpen && onScreen?.slug === target.slug) return close()
      await show($, target.slug, { focus: true })
      return { text: `Tracker: ${target.title}` }
    }
    if (isOpen) return close()
    await show($, undefined, { focus: true })
    return { text: list.length ? 'Tracker opened.' : 'Tracker opened. No boards yet: ask Claude to track something.' }
  })

  // Keys reach this hook only while the pane holds the keyboard. Answer at once and act after,
  // since a key the hook leaves unanswered for 50 ms goes on to the engine.
  on('ui.key', { component: 'Pane', requestId: PANE }, async ($, e, next) => {
    if (e.ctrl || e.meta) return next(e)
    const key = e.shift && e.key === 'g' ? 'G' : e.key
    if (!KEYS.has(key)) return next(e)
    void onKey($, key).catch(error => $.ui.log(`tracker: key ${key} failed: ${String(error)}`, { to: 'debug' }))
    return {}
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button, Link } = $.ui.resolve(e)
    const width = e.props.bodyColumns
    const v = await view($)

    if (!v) {
      return (
        <Box flexDirection="column">
          <Text dimColor>No boards yet.</Text>
          <Text dimColor wrap="wrap">Ask Claude to track something, e.g. "track the QA matrix for this ticket".</Text>
        </Box>
      )
    }

    const { ctx, list, board, rows, at } = v
    const focused = e.props.isFocused
    const isCursor = (key: string) => focused && rows[at]?.key === key
    const c = counts(allItems(board))
    const where = [board.repo, board.branch].filter(Boolean).join(' · ')
    // Home is the board /board opens on by default, but only when it belongs to this repo.
    const home = rank(list[0]!, ctx) < 2 ? list[0] : undefined

    return (
      <Box flexDirection="column" width={width}>
        <Box flexDirection="row" justifyContent="space-between">
          <Text bold wrap="truncate-end">{board === home ? '⌂ ' : ''}{board.title}</Text>
          <Text color={c.fail ? 'error' : c.pass === c.total ? 'success' : undefined}>
            {' '}{c.pass}/{c.total}
          </Text>
        </Box>
        <Text dimColor wrap="truncate-end">{where || 'no repo'}</Text>
        {board.sections.map(section => {
          const s = counts(section.items)
          return (
            <Box flexDirection="column" marginTop={1}>
              {section.name && (
                <Box flexDirection="row" justifyContent="space-between">
                  <Text bold wrap="truncate-end">{section.name}</Text>
                  <Text>
                    {s.fail > 0 && <Text color="error">✗{s.fail} </Text>}
                    {s.blocked > 0 && <Text color="warning">⊘{s.blocked} </Text>}
                    <Text dimColor={s.pass < s.total} color={s.pass === s.total ? 'success' : undefined}>
                      {s.pass}/{s.total}
                    </Text>
                  </Text>
                </Box>
              )}
              {section.items.map(item => {
                const glyph = GLYPH[item.status]
                const rowKey = `item:${item.id}`
                return (
                  <Box key={rowKey} flexDirection="column">
                    <Box flexDirection="row">
                      <Text color={glyph.color} dimColor={glyph.dim}>{glyph.mark} </Text>
                      <Text wrap="truncate-end" inverse={isCursor(rowKey)} dimColor={item.status === 'skipped'}>
                        {item.title}
                      </Text>
                      {item.link && (
                        <Text>
                          {' '}
                          <Link href={item.link} label="↗" />
                        </Text>
                      )}
                    </Box>
                    {item.note && (
                      <Box paddingLeft={2}>
                        <Text dimColor wrap="wrap">{item.note}</Text>
                      </Box>
                    )}
                  </Box>
                )
              })}
            </Box>
          )
        })}
        {list.length > 1 && (
          <Box flexDirection="column" marginTop={1}>
            <Text dimColor>{'─'.repeat(Math.max(1, width))}</Text>
            {list.map(other => {
              const o = counts(allItems(other))
              const isShown = other === board
              return (
                <Button key={`board:${other.slug}`} onPress={() => void select($, other.slug)}>
                  <Text
                    bold={isShown}
                    inverse={isCursor(`board:${other.slug}`)}
                    dimColor={!isShown && rank(other, ctx) === 2}
                  >
                    {isShown ? '▸ ' : '  '}{other === home ? '⌂ ' : '  '}{other.title}
                  </Text>
                  <Text dimColor> {o.pass}/{o.total}</Text>
                </Button>
              )
            })}
          </Box>
        )}
        <Box marginTop={1}>
          <Text dimColor wrap="wrap">
            {focused
              ? `j/k g/G move · ⏎ open${list.length > 1 ? ' · h/l board' : ''} · q close`
              : 'click or ctrl+x tab for keys'}
          </Text>
        </Box>
      </Box>
    )
  })
}
