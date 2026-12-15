import type { Register } from 'claude-code'

// Amber, so a question reads differently from the blue of the user's own prompts.
const BACKGROUND = 'rgb(50, 44, 32)'

const FENCE = /^\s*(```|~~~)/
// Closing emphasis, code or quote marks can follow the question mark.
const TRAILING = /[\s*_`)\]"'”’]+$/

export function splitQuestion(text: string): { head: string; question: string } | undefined {
  const lines = text.trimEnd().split('\n')
  let inFence = false
  let lastBreak = -1
  for (const [i, line] of lines.entries()) {
    if (FENCE.test(line)) inFence = !inFence
    else if (!inFence && line.trim() === '') lastBreak = i
  }
  if (inFence) return undefined

  const paragraph = lines.slice(lastBreak + 1)
  const question = paragraph.join('\n').trim()
  if (!question || paragraph.some(line => FENCE.test(line))) return undefined
  // Headings, quotes and tables ending in "?" are content, not something asked of the user.
  if (/^(#|>|\|)/.test(question)) return undefined
  if (!/[?？]$/.test(question.replace(TRAILING, ''))) return undefined

  return { head: lines.slice(0, lastBreak + 1).join('\n').trimEnd(), question }
}

export const register: Register = on => {
  on('ui.render', { component: 'AssistantMessage' }, async ($, e, next) => {
    if (e.props.isSummary) return next(e)
    const split = splitQuestion(e.props.text)
    if (!split) return next(e)

    const { Box, Text, Markdown } = $.ui.resolve(e)
    const highlighted = (
      <Box key="question-highlight" flexDirection="row" flexGrow={1} flexShrink={1} backgroundColor={BACKGROUND}>
        <Box width={2} flexShrink={0}>
          <Text color="warning" bold>
            ?
          </Text>
        </Box>
        <Box flexDirection="column" flexGrow={1} flexShrink={1}>
          <Markdown text={split.question} />
        </Box>
      </Box>
    )

    if (!split.head) {
      return (
        <Box flexDirection="row">
          <Box width={2} flexShrink={0}>
            <Text>{e.props.isFirstOfReply ? '●' : ' '}</Text>
          </Box>
          {highlighted}
        </Box>
      )
    }

    // The engine still draws everything above the question, bullet included.
    return (
      <Box flexDirection="column">
        {await next({ ...e, props: { ...e.props, text: split.head } })}
        <Box flexDirection="row" marginTop={1} paddingLeft={2}>
          {highlighted}
        </Box>
      </Box>
    )
  })
}
