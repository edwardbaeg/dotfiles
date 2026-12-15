import { expect, test } from 'claude-code/testing'

import { splitQuestion } from './register'

const MESSAGE = { plugin: 'question-highlight', surface: 'terminal', component: 'AssistantMessage' } as const

test('splits off a closing question paragraph', () => {
  expect(splitQuestion('Done. The tab is stale.\n\nWant me to close it?')).toEqual({
    head: 'Done. The tab is stale.',
    question: 'Want me to close it?',
  })
  expect(splitQuestion('Build the **prototype**?')).toEqual({ head: '', question: 'Build the **prototype**?' })
  expect(splitQuestion('Ship it (`make stow`)?\n')).toEqual({ head: '', question: 'Ship it (`make stow`)?' })
})

test('leaves replies that do not end in a question', () => {
  expect(splitQuestion('Why? Because the hook failed.')).toBeUndefined()
  expect(splitQuestion('Here:\n\n```sh\nread -p "go?"\n```')).toBeUndefined()
  expect(splitQuestion('## Why does it fail?')).toBeUndefined()
  expect(splitQuestion('> Did it work?')).toBeUndefined()
  expect(splitQuestion('Streaming\n\n```ts\nconst ok = a ?')).toBeUndefined()
})

test('draws the question in its own highlighted row', async $ => {
  const ui = await $.ui.mount({
    ...MESSAGE,
    props: { text: 'Done.\n\nWant me to close it?', isFirstOfReply: true },
  })
  expect(await ui.find({ key: 'question-highlight' })).toBeDefined()
  await ui.unmount()
})

test('draws a plain reply unchanged', async $ => {
  const ui = await $.ui.mount({ ...MESSAGE, props: { text: 'All done.', isFirstOfReply: true } })
  expect(await ui.find({ key: 'question-highlight' })).toBeUndefined()
  await ui.unmount()
})
