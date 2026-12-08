import type { EngineInterface, Register } from 'claude-code'

type Shortcut = { description: string; command: string }

const SHORTCUTS: Record<string, Shortcut> = {
  gop: {
    description: 'Open the branch PR in the browser, or the create-PR page',
    command: 'gh pr view --web || gh pr create --web',
  },
}

const run = async ($: EngineInterface, name: string, shortcut: Shortcut) => {
  let result
  try {
    result = await $.process.run(['sh', '-c', shortcut.command], { cwd: await $.session.cwd() })
  } catch (error) {
    return `${name} could not run: ${shortcut.command}\n${String(error)}`
  }
  const { exitCode, stdout, stderr } = result
  const output = (exitCode === 0 ? stdout : stderr || stdout).trim()
  const status = exitCode === 0 ? 'ran' : `failed (exit ${exitCode})`
  return `${name} ${status}: ${shortcut.command}${output ? `\n${output}` : ''}`
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    for (const [name, shortcut] of Object.entries(SHORTCUTS)) {
      await $.command.register({ name, description: shortcut.description, immediate: true })
    }
    return next(e)
  })

  on('command.run', async ($, e, next) => {
    const shortcut = SHORTCUTS[e.command]
    if (!shortcut) return next(e)
    return { text: await run($, e.command, shortcut), isTextDisplayOnly: true }
  })

  // Only the person's own prompt, typed as the bare word, is caught; a sentence
  // containing it still goes to the model.
  on('prompt.submit', async ($, e, next) => {
    const word = e.text.trim()
    const shortcut = SHORTCUTS[word]
    if (e.origin.kind !== 'composer' || e.command || !shortcut) return next(e)
    return { drop: await run($, word, shortcut) }
  })
}
