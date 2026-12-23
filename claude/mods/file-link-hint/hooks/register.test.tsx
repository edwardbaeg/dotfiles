import { expect, test } from 'claude-code/testing'

import { addHints } from './register'

test('marks file links', () => {
  expect(addHints('See [shot.png](file:///tmp/a/shot.png) now')).toBe('See [shot.png](file:///tmp/a/shot.png) *⌃* now')
  expect(addHints('- [a](file:///a) and [b](file:///b)')).toBe('- [a](file:///a) *⌃* and [b](file:///b) *⌃*')
})

test('leaves other links, code and marked links alone', () => {
  const same = [
    '[docs](https://example.com)',
    'Run `[x](file:///x)` literally',
    '```md\n[x](file:///x)\n```',
    '[x](file:///x) *⌃*',
    'bare file:///tmp/x.png',
  ]
  for (const text of same) expect(addHints(text)).toBe(text)
})
