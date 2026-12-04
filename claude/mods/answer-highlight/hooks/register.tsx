import type { Register } from 'claude-code'

const answersOf = (output: unknown): [string, string][] => {
  const answers = (output as { answers?: unknown } | undefined)?.answers
  if (!answers || typeof answers !== 'object') return []
  return Object.entries(answers as Record<string, unknown>).map(([q, a]) => [
    q.replace(/[\r\n]+/g, ' '),
    String(a),
  ])
}

export const register: Register = on => {
  on('ui.render', { component: 'ToolResult' }, async ($, e, next) => {
    if (e.props.tool !== 'AskUserQuestion') return next(e)

    const { Box, Text } = $.ui.resolve(e)
    const answers = answersOf(e.props.output)

    // Follow-up and free-text responses have shapes we don't rebuild, so keep
    // the engine's own rows there and only add the background.
    if (answers.length === 0) {
      return (
        <Box width="100%" backgroundColor="userMessageBackground">
          {await next(e)}
        </Box>
      )
    }

    return (
      <Box flexDirection="column" width="100%" marginTop={1} backgroundColor="userMessageBackground">
        <Text color="text">● Answered Claude's questions:</Text>
        {answers.map(([question, answer]) => (
          <Box key={question} paddingLeft={2}>
            <Text color="text">
              ⎿ · {question} → {answer}
            </Text>
          </Box>
        ))}
      </Box>
    )
  })
}
