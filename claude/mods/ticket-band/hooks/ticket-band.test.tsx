import { expect, mock, test } from 'claude-code/testing'

const SEC = 1_000
const MIN = 60 * SEC

const SETTLED = [{ status: 'COMPLETED', conclusion: 'SUCCESS' }]
const PENDING = [{ status: 'COMPLETED', conclusion: 'SUCCESS' }, { status: 'IN_PROGRESS' }]

type World = {
  branch: string
  isPushed: boolean
  pr: { number: number; url: string; state: string; isDraft: boolean; statusCheckRollup: unknown[] } | null
  ghError: string | null
}

const openPr = (rollup: unknown[] = SETTLED) => ({
  number: 7,
  url: 'https://github.com/o/r/pull/7',
  state: 'OPEN',
  isDraft: false,
  statusCheckRollup: rollup,
})

const TURN = { answer: '', durationMs: 0, isAborted: false, turnId: 't1', reason: 'answer' } as any

// The tool-call overloads are too deep for tsc to infer here.
const bash = ($: any, command: string) => $.tool.call({ tool: 'Bash', command })

// A branch with no ticket id, so Linear is never asked.
function engine(on: any, world: Partial<World> = {}) {
  const state: World = { branch: 'feature/polling', isPushed: true, pr: openPr(), ghError: null, ...world }
  const clock = mock.clock(on)
  let gh = 0
  const done = (exitCode: number, stdout = '', stderr = '') => ({ value: { exitCode, stdout, stderr } })

  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('session.cwd', () => ({ value: '/repo' }))
  on('command.register', (_: unknown, e: { name: string }) => ({ value: { command: e.name } }))
  on('tool.call', () => ({ result: {} }))
  on('turn.complete', () => ({ text: '' }))
  on('ui.log', () => ({ value: undefined }))
  on('process.run', (_: unknown, e: { argv: string[] }) => {
    const command = e.argv.join(' ')
    if (command === 'git rev-parse --abbrev-ref HEAD') return done(0, `${state.branch}\n`)
    if (command.endsWith('@{u}')) return state.isPushed ? done(0, 'origin/x\n') : done(128, '', 'no upstream')
    if (e.argv[0] === 'gh') {
      gh += 1
      if (state.ghError) return done(1, '', state.ghError)
      if (!state.pr) return done(1, '', `no pull requests found for branch "${state.branch}"`)
      return done(0, JSON.stringify(state.pr))
    }
    return done(0)
  })

  const start = async ($: any) => {
    await $.session.start({ cwd: '/repo', surface: 'terminal', isInteractive: true })
    await clock.settle()
  }

  // Polls exactly at `at` (ms since the clock's start), not a moment before.
  const expectPollAt = async (at: number) => {
    const before = gh
    await clock.set(at - 1)
    expect(gh).toBe(before)
    await clock.set(at)
    expect(gh).toBe(before + 1)
  }

  const expectNoPollUntil = async (at: number) => {
    const before = gh
    await clock.set(at)
    expect(gh).toBe(before)
  }

  // turn.complete starts its refresh unawaited, so settle before counting.
  const turn = async ($: any) => {
    await $.turn.complete(TURN)
    await clock.settle()
  }

  return { state, clock, start, turn, expectPollAt, expectNoPollUntil, ghCalls: () => gh }
}

test('pending checks poll every 30 s, then stretch after 10 minutes', async ($, on) => {
  const { start, expectPollAt, ghCalls } = engine(on, { pr: openPr(PENDING) })
  await start($)
  expect(ghCalls()).toBe(1)

  for (let at = 30 * SEC; at <= 10 * MIN; at += 30 * SEC) await expectPollAt(at)
  await expectPollAt(11 * MIN)
  await expectPollAt(13 * MIN)
  await expectPollAt(17 * MIN)
})

test('a settled PR polls at 3 minutes and doubles up to 30', async ($, on) => {
  const { start, expectPollAt } = engine(on)
  await start($)
  await expectPollAt(3 * MIN)
  await expectPollAt(9 * MIN)
  await expectPollAt(21 * MIN)
  await expectPollAt(45 * MIN)
  await expectPollAt(75 * MIN)
  await expectPollAt(105 * MIN)
})

test('a pushed branch with no PR polls like a settled PR', async ($, on) => {
  const { start, expectPollAt } = engine(on, { pr: null })
  await start($)
  await expectPollAt(3 * MIN)
  await expectPollAt(9 * MIN)
})

test('no poll without a PR or an upstream, after a merge, or on a detached HEAD', async ($, on) => {
  const { state, start, turn, expectNoPollUntil, ghCalls } = engine(on, { pr: null, isPushed: false })
  await start($)
  await expectNoPollUntil(2 * 60 * MIN)

  state.pr = { ...openPr(), state: 'MERGED' }
  state.isPushed = true
  await turn($)
  await expectNoPollUntil(4 * 60 * MIN)

  state.branch = 'HEAD'
  await turn($)
  const before = ghCalls()
  await expectNoPollUntil(6 * 60 * MIN)
  expect(ghCalls()).toBe(before)
})

test('a change in the band resets the interval', async ($, on) => {
  const { state, start, expectPollAt } = engine(on)
  await start($)
  await expectPollAt(3 * MIN)
  await expectPollAt(9 * MIN)

  state.pr = { ...openPr(), isDraft: true }
  await expectPollAt(21 * MIN)
  await expectPollAt(24 * MIN)

  state.pr = openPr(PENDING)
  await expectPollAt(30 * MIN)
  await expectPollAt(30 * MIN + 30 * SEC)
})

test('a turn resets the backoff', async ($, on) => {
  const { clock, start, turn, expectPollAt } = engine(on)
  await start($)
  await expectPollAt(3 * MIN)
  await expectPollAt(9 * MIN)

  await clock.set(10 * MIN)
  await turn($)
  await expectPollAt(13 * MIN)
})

test('gh failures double the interval and keep the last PR on the band', async ($, on) => {
  const { state, start, turn, expectPollAt } = engine(on)
  await start($)

  state.ghError = 'HTTP 403: API rate limit exceeded'
  await expectPollAt(3 * MIN)
  await expectPollAt(9 * MIN)
  await expectPollAt(21 * MIN)
  await expectPollAt(45 * MIN)
  await expectPollAt(75 * MIN)

  const band = await $.ui.mount({ plugin: 'ticket-band', component: 'AbovePrompt', surface: 'terminal', props: {} } as any)
  expect(await band.find({ type: 'Text', text: 'PR #7' })).toBeDefined()
  expect(await band.find({ type: 'Text', text: / ✓ checks passed/ })).toBeDefined()
  await band.unmount()

  state.ghError = null
  await turn($)
  await expectPollAt(78 * MIN)
})

test('a push or gh pr write refreshes now and again 10 s later', async ($, on) => {
  const { state, clock, start, expectNoPollUntil, ghCalls } = engine(on, { pr: null, isPushed: false })
  await start($)
  expect(ghCalls()).toBe(1)

  await bash($, 'git status && git log --oneline -3')
  await clock.settle()
  expect(ghCalls()).toBe(1)

  state.isPushed = true
  await bash($, 'git push -u origin HEAD')
  await clock.settle()
  expect(ghCalls()).toBe(2)
  await clock.advance(10 * SEC)
  expect(ghCalls()).toBe(3)

  state.pr = openPr(PENDING)
  await bash($, 'gh pr create --fill --draft')
  await clock.settle()
  expect(ghCalls()).toBe(4)
  // The 10 s recheck and the 30 s pending chain, nothing more.
  await clock.advance(10 * SEC)
  expect(ghCalls()).toBe(5)
  await clock.advance(30 * SEC)
  expect(ghCalls()).toBe(6)
  await expectNoPollUntil(clock.now() + 29 * SEC)
})

test('many triggers still leave one timer chain', async ($, on) => {
  const { clock, start, turn, expectPollAt, ghCalls } = engine(on)
  await start($)

  await clock.set(1 * MIN)
  for (let i = 0; i < 3; i += 1) {
    await turn($)
    await $.command.run({ command: 'pr-refresh', args: '' } as any)
  }
  await clock.settle()
  const after = ghCalls()
  await expectPollAt(4 * MIN)
  expect(ghCalls()).toBe(after + 1)
  await expectPollAt(10 * MIN)
})

test('/pr-refresh refreshes, resets the backoff and says what it found', async ($, on) => {
  const { state, clock, start, expectPollAt } = engine(on, { pr: openPr(PENDING) })
  await start($)

  const result = await $.command.run({ command: 'pr-refresh', args: '' } as any)
  expect(result.text).toBe('PR #7: checks running 1/2.')

  state.pr = openPr()
  await expectPollAt(30 * SEC)
  await expectPollAt(3 * MIN + 30 * SEC)
  await expectPollAt(9 * MIN + 30 * SEC)

  await clock.set(10 * MIN)
  expect((await $.command.run({ command: 'pr-refresh', args: '' } as any)).text).toBe('PR #7: checks passed.')
  await expectPollAt(13 * MIN)

  state.pr = null
  expect((await $.command.run({ command: 'pr-refresh', args: '' } as any)).text).toBe('No PR for feature/polling.')

  state.ghError = 'error connecting to api.github.com'
  expect((await $.command.run({ command: 'pr-refresh', args: '' } as any)).text).toBe(
    'No PR for feature/polling. (gh failed: error connecting to api.github.com)',
  )
})
