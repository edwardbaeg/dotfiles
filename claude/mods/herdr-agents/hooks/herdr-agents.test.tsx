import { expect, mock, test } from 'claude-code/testing'

const PANE = {
  plugin: 'herdr-agents',
  component: 'Pane',
  requestId: 'herdr-agents',
  surface: 'terminal',
  props: {
    title: 'Herdr agents',
    isFocused: true,
    bodyColumns: 60,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 30 },
    view: {},
  },
} as const

const LISTS: Record<string, unknown> = {
  'agent list': {
    agents: [
      { name: 'lead-idle', pane_id: 'w1:p1', agent_status: 'idle', workspace_id: 'w1', tab_id: 'w1:t1', cwd: '/x/repo' },
      { name: 'ticket-eng-1-fix', pane_id: 'w1:p2', agent_status: 'blocked', workspace_id: 'w1', tab_id: 'w1:t2' },
      { name: 'helper-work', pane_id: 'w1:p3', agent_status: 'working', workspace_id: 'w1', tab_id: 'w1:t3' },
    ],
  },
  'workspace list': { workspaces: [{ workspace_id: 'w1', label: 'repo' }] },
  'tab list': { tabs: [{ tab_id: 'w1:t2', label: 'ticket: eng-1' }] },
}

function engine(on: any, here?: string) {
  on('env.get', (_: unknown, e: { name: string }) => ({ value: e.name === 'HERDR_WORKSPACE_ID' ? here : undefined }))
  const clock = mock.clock(on)
  const ran: string[][] = []
  const opened: { id: string; focus?: true }[] = []
  on('command.register', (_: unknown, e: { name: string }) => ({ value: { command: e.name } }))
  const open = new Set<string>()
  on('ui.open', (_: unknown, e: { id: string; focus?: true }) => (opened.push(e), open.add(e.id), { value: { isPlaced: true } }))
  on('ui.close', (_: unknown, e: { id: string }) => (open.delete(e.id), { value: undefined }))
  on('ui.panes', () => ({
    value: [...open].map(id => ({ id, title: 'Herdr agents', isShown: true, isFocused: false, isPlaced: true })),
  }))
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('process.run', (_: unknown, e: { argv: string[] }) => {
    ran.push(e.argv)
    const list = LISTS[e.argv.slice(1, 3).join(' ')]
    return { value: { exitCode: 0, stdout: JSON.stringify({ result: list ?? {} }), stderr: '' } }
  })
  return { ran, clock, opened }
}

// The test engine can't raise ui.key, so the j/k/g/G/Enter/space/q hook is
// checked by hand; these drive the same toggles and jumps through presses.
test('rows sort blocked first', async ($, on) => {
  const { clock } = engine(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await clock.settle()

  const ui = await $.ui.mount(PANE)
  const buttons = await ui.findAll({ type: 'Button' })
  const rows = buttons.map((b: any) => b.key).filter((k: string) => k.startsWith('toggle-'))
  expect(rows).toEqual(['toggle-w1:p2', 'toggle-w1:p3', 'toggle-w1:p1'])
  await ui.unmount()
})

test('a row opens to its details', async ($, on) => {
  const { clock } = engine(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount(PANE)

  expect(await ui.find({ type: 'Text', text: /ticket: eng-1/ })).toBeUndefined()
  await ui.press({ key: 'toggle-w1:p2' })
  expect(await ui.find({ type: 'Text', text: /ticket: eng-1/ })).toBeDefined()

  await ui.unmount()
})

test('Jump focuses the agent without opening its row', async ($, on) => {
  const { ran, clock } = engine(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount(PANE)

  await ui.press({ key: 'jump-w1:p2' })
  expect(ran).toContainEqual(['herdr', 'agent', 'focus', 'w1:p2'])
  expect(await ui.find({ type: 'Text', text: /ticket: eng-1/ })).toBeUndefined()
  await clock.settle()
  await ui.unmount()
})

test('Refresh flashes for two seconds', async ($, on) => {
  const { clock } = engine(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const ui = await $.ui.mount(PANE)
  await ui.press({ key: 'refresh' })
  expect(await ui.find({ type: 'Text', text: /refreshed/ })).toBeDefined()
  await clock.advance(2_000)
  expect(await ui.find({ type: 'Text', text: /refreshed/ })).toBeUndefined()
  await ui.unmount()
})

test('the hint shows keys only while the pane has focus', async ($, on) => {
  const { clock } = engine(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await clock.settle()

  const focused = await $.ui.mount(PANE)
  expect(await focused.find({ type: 'Text', text: 'j/k g/G move · ⏎ jump · space toggle · r refresh · q close' })).toBeDefined()
  await focused.unmount()

  const unfocused = await $.ui.mount({ ...PANE, props: { ...PANE.props, isFocused: false } })
  expect(await unfocused.find({ type: 'Text', text: 'click or ctrl+x tab for keys' })).toBeDefined()
  await unfocused.unmount()
})

test('a section header folds its agents and shows the hidden count', async ($, on) => {
  const { clock } = engine(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await clock.settle()

  const ui = await $.ui.mount(PANE)
  expect(await ui.find({ type: 'Text', text: /▾ blocked/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /lead-idle/ })).toBeDefined()

  await ui.press({ key: 'section-idle' })
  expect(await ui.find({ type: 'Text', text: '▸ idle (1)' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /lead-idle/ })).toBeUndefined()
  await ui.unmount()

  // The fold is kept in $.state, so a fresh drawing still has it.
  const again = await $.ui.mount(PANE)
  expect(await again.find({ type: 'Text', text: '▸ idle (1)' })).toBeDefined()
  await again.press({ key: 'section-idle' })
  expect(await again.find({ type: 'Text', text: /lead-idle/ })).toBeDefined()
  await again.unmount()
})

test('/pane-herdr opens focused; the band row opens unfocused', async ($, on) => {
  const { clock, opened } = engine(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await clock.settle()

  await $.command.run({ command: 'pane-herdr', args: '' } as any)
  expect(opened.at(-1)?.focus).toBe(true)

  const band = await $.ui.mount({ plugin: 'herdr-agents', component: 'AbovePrompt', surface: 'terminal', props: {} } as any)
  await band.press({ key: 'herdr-blocked' })
  expect(opened.at(-1)?.focus).toBeUndefined()
  await band.unmount()
})

test("this workspace's agents lead in their own section", async ($, on) => {
  const { clock } = engine(on, 'w1')
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount(PANE)

  expect(await ui.find({ type: 'Text', text: '▾ this workspace · repo' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /▾ blocked/ })).toBeUndefined()
  await ui.press({ key: 'section-here' })
  expect(await ui.find({ type: 'Text', text: '▸ this workspace · repo (3)' })).toBeDefined()
  await ui.unmount()
})

test('/pane-herdr toggles the pane', async ($, on) => {
  const { clock, opened } = engine(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await clock.settle()

  expect((await $.command.run({ command: 'pane-herdr', args: '' } as any)).text).toBe('Herdr agents pane opened.')
  expect((await $.command.run({ command: 'pane-herdr', args: '' } as any)).text).toBe('Herdr agents pane closed.')
  expect((await $.command.run({ command: 'pane-herdr', args: '' } as any)).text).toBe('Herdr agents pane opened.')
  expect(opened.length).toBe(2)
  // Let the refresh each open starts finish before the test's engine goes away.
  await clock.settle()
})
