import { expect, test } from 'claude-code/testing'

const TOOL = 'mcp__tracker__tracker'

const PANE = {
  plugin: 'tracker',
  component: 'Pane',
  requestId: 'tracker',
  surface: 'terminal',
  props: {
    title: 'Tracker',
    isFocused: false,
    bodyColumns: 40,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 30 },
    view: {},
  },
} as const

// Stands in for the engine's shared store: versioned, so the mod's compare-and-set is exercised.
function fakeStore(on: any) {
  const data = new Map<string, { value: unknown; version: number }>()
  let clock = 1
  on('store.keys', () => ({ value: [...data.keys()] }))
  on('store.get', (_: unknown, e: { key: string; isVersioned?: true }) => {
    const held = data.get(e.key)
    return { value: held?.value, version: held?.version ?? 0 }
  })
  on('store.set', (_: unknown, e: { key: string; value: unknown; ifVersion?: number }) => {
    const version = data.get(e.key)?.version ?? 0
    if (e.ifVersion !== undefined && e.ifVersion !== version) return { value: { isSet: false, version } }
    data.set(e.key, { value: JSON.parse(JSON.stringify(e.value)), version: ++clock })
    return { value: { isSet: true, version: clock } }
  })
  on('store.delete', (_: unknown, e: { key: string }) => {
    data.delete(e.key)
    return { value: { isDeleted: true, version: 0 } }
  })
  return data
}

const open = new Set<string>()
const focusAsked: boolean[] = []

function engine(on: any) {
  open.clear()
  focusAsked.length = 0
  on('tool.register', (_: unknown, e: { name: string }) => ({ value: { tool: `mcp__tracker__${e.name}` } }))
  on('command.register', (_: unknown, e: { name: string }) => ({ value: { command: e.name } }))
  on('ui.open', (_: unknown, e: { id: string; focus?: true }) => {
    open.add(e.id)
    focusAsked.push(e.focus === true)
    return { value: { isPlaced: true } }
  })
  on('ui.close', (_: unknown, e: { id: string }) => (open.delete(e.id), { value: undefined }))
  on('ui.panes', () => ({
    value: [...open].map(id => ({ id, title: 'Tracker', isShown: true, isFocused: false, isPlaced: true })),
  }))
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('session.cwd', () => ({ value: '/nowhere' }))
  on('process.run', () => ({ value: { exitCode: 1, stdout: '', stderr: '' } }))
  on('clock.every', () => ({ value: undefined }))
  on('clock.now', () => ({ value: 1000 }))
  return fakeStore(on)
}

test('agents fill a board and the pane shows it by section', async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/nowhere', surface: 'terminal', isInteractive: true })

  const created: any = await $.tool.call({
    tool: TOOL,
    action: 'create_board',
    title: 'Schwab QA',
    items: [
      { section: 'Individual', title: 'Open account' },
      { section: 'Individual', title: 'Beneficiaries' },
      { section: 'Joint', title: 'Open account' },
    ],
  })
  expect(created.deny).toBeUndefined()
  expect(String(created.result)).toContain('#2 [todo] Beneficiaries')

  const updated: any = await $.tool.call({
    tool: TOOL,
    action: 'update_items',
    board: 'Schwab QA',
    items: [
      { id: 1, status: 'pass' },
      { id: 2, status: 'fail', note: '400 on contingent %' },
    ],
  })
  expect(String(updated.result)).toContain('#2 [fail] Beneficiaries')

  const missing: any = await $.tool.call({
    tool: TOOL,
    action: 'update_items',
    board: 'schwab-qa',
    items: [{ id: 99, status: 'pass' }],
  })
  expect(missing.deny).toContain('#99')

  const ui = await $.ui.mount(PANE)
  expect(await ui.find({ type: 'Text', text: /Schwab QA/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /400 on contingent/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^Joint$/ })).toBeDefined()
  await ui.unmount()
})

test('/board toggles the pane; naming another board switches instead', async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/nowhere', surface: 'terminal', isInteractive: true })
  await $.tool.call({ tool: TOOL, action: 'create_board', title: 'Alpha', items: [{ title: 'a' }] })
  await $.tool.call({ tool: TOOL, action: 'create_board', title: 'Beta', items: [{ title: 'b' }] })
  expect(open.has('tracker')).toBe(true)
  expect(focusAsked.every(asked => !asked)).toBe(true)

  const board = async (args: string) => (await $.command.run({ command: 'board', args } as any)).text
  expect(await board('alpha')).toBe('Tracker: Alpha')
  expect(await board('alpha')).toBe('Tracker closed.')
  expect(open.has('tracker')).toBe(false)
  expect(await board('')).toContain('Tracker opened')
  expect(focusAsked.at(-1)).toBe(true)
  expect(await board('beta')).toBe('Tracker: Beta')
  expect(await board('')).toBe('Tracker closed.')
})

test('the board list at the bottom switches boards on click', async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/nowhere', surface: 'terminal', isInteractive: true })
  await $.tool.call({ tool: TOOL, action: 'create_board', title: 'Alpha', items: [{ title: 'only-in-alpha' }] })
  await $.tool.call({ tool: TOOL, action: 'create_board', title: 'Beta', items: [{ title: 'only-in-beta' }] })

  const ui = await $.ui.mount(PANE)
  expect(await ui.findAll({ type: 'Button' })).toHaveLength(2)
  expect(await ui.find({ type: 'Text', text: /only-in-beta/ })).toBeDefined()
  await ui.press({ key: 'board:alpha' })
  expect(await ui.find({ type: 'Text', text: /only-in-alpha/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /only-in-beta/ })).toBeUndefined()
  await ui.unmount()
})
