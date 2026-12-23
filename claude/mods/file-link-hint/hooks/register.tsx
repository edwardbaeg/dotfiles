import type { Register } from 'claude-code'

// Italic so the mark stands apart from the reply's text; markdown can't dim one character.
export const HINT = '*⌃*'

const FENCE = /^\s*(```|~~~)/
// Inline code spans are kept whole so a link inside backticks stays literal.
const SPAN_OR_LINK = /(`[^`\n]*`)|(\[[^\]\n]+\]\(file:\/\/[^)\s]+\))/g

export function addHints(text: string): string {
  let inFence = false
  return text
    .split('\n')
    .map(line => {
      if (FENCE.test(line)) {
        inFence = !inFence
        return line
      }
      if (inFence) return line
      return line.replace(SPAN_OR_LINK, (whole, code: string | undefined, link: string | undefined, offset: number, s: string) => {
        if (code || !link) return whole
        if (s.startsWith(` ${HINT}`, offset + whole.length)) return whole
        return `${link} ${HINT}`
      })
    })
    .join('\n')
}

export const register: Register = on => {
  on('ui.render', { component: 'AssistantMessage' }, async ($, e, next) => {
    if (e.props.isSummary) return next(e)
    const text = addHints(e.props.text)
    if (text === e.props.text) return next(e)
    return next({ ...e, props: { ...e.props, text } })
  })
}
