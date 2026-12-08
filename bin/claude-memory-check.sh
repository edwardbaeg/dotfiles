#!/usr/bin/env bash
# Claude Code UserPromptSubmit hook: when this Mac is short on memory, ask a Herdr
# lead to hand a cleanup scan to a helper agent, so the lead's own task isn't
# interrupted. Silent (exit 0, no output) otherwise.
#
# Triggers on macOS memory pressure (warn or critical), on low free memory, or on a
# large absolute amount of swap. Swap percentage is not used: macOS resizes the swap
# total and swapped pages stay put after a cleanup, so it reads high long after RAM
# has recovered.
#
# Overrides: CLAUDE_MEMCHECK_FREE_PCT (default 20), CLAUDE_MEMCHECK_SWAP_GB (default 10),
# CLAUDE_MEMCHECK_INTERVAL seconds (default 1800).

free_threshold=${CLAUDE_MEMCHECK_FREE_PCT:-20}
swap_gb_threshold=${CLAUDE_MEMCHECK_SWAP_GB:-10}
interval=${CLAUDE_MEMCHECK_INTERVAL:-1800}
stamp="$HOME/.cache/claude-memory-check/last-nudge"

input=$(cat)

# Cheapest checks first: this runs on every prompt in every session.
pressure=$(sysctl -n kern.memorystatus_vm_pressure_level 2>/dev/null || echo 1)
# Same value memory_pressure prints as "System-wide memory free percentage"
free_pct=$(sysctl -n kern.memorystatus_level 2>/dev/null || echo 100)
read -r swap_total swap_used < <(sysctl -n vm.swapusage 2>/dev/null |
  awk '{for (i = 1; i <= NF; i++) { if ($i == "total") t = $(i + 2); if ($i == "used") u = $(i + 2) } } END { gsub("M", "", t); gsub("M", "", u); print t + 0, u + 0 }')
swap_over=$(awk -v u="${swap_used:-0}" -v g="$swap_gb_threshold" 'BEGIN { print (u / 1024 >= g ? 1 : 0) }')
if [ "${pressure:-1}" -lt 2 ] && [ "${free_pct:-100}" -ge "$free_threshold" ] && [ "$swap_over" -eq 0 ]; then
  exit 0
fi

# One nudge per interval across all sessions, so only one lead raises it.
if [ -f "$stamp" ] && [ $(($(date +%s) - $(stat -f %m "$stamp"))) -lt "$interval" ]; then
  exit 0
fi

command -v herdr >/dev/null 2>&1 || exit 0
command -v jq >/dev/null 2>&1 || exit 0

# HERDR_PANE_ID can be missing from the env, and Herdr's recorded session ID can be
# stale after a resume, so accept either match.
session_id=$(jq -r '.session_id // empty' <<<"$input")
agent_name=$(herdr agent list 2>/dev/null | jq -r --arg pane "${HERDR_PANE_ID:-}" --arg sid "$session_id" '
  .result.agents[]? | select((.pane_id == $pane and $pane != "") or (.agent_session.value == $sid and $sid != "")) | .name // empty' | head -1)
case "$agent_name" in
  lead-*) ;;
  *) exit 0 ;;
esac

mkdir -p "$(dirname "$stamp")" && touch "$stamp"

case "$pressure" in
  4) pressure_label="critical" ;;
  2) pressure_label="warn" ;;
  *) pressure_label="normal" ;;
esac
swap_gb=$(awk -v u="$swap_used" -v t="$swap_total" 'BEGIN { printf "%.1f of %.0f GB", u / 1024, t / 1024 }')
summary="memory pressure ${pressure_label}, ${free_pct}% free, swap ${swap_gb} used"

herdr notification show "Memory is tight" --body "$summary. $agent_name will hand a cleanup scan to a helper." --sound none >/dev/null 2>&1

context="Memory is tight on this Mac: ${summary}. You are a Herdr lead (${agent_name}). Don't do the cleanup scan yourself or add it to your reply; hand it to a helper:
- If herdr agent list shows a helper-mem-scan agent that is idle or done, send it the scan below with herdr agent prompt <name> (no --wait).
- Otherwise start one in its own tab in your workspace: herdr tab create --workspace \"\$HERDR_WORKSPACE_ID\" --cwd \"\$PWD\" --label \"helper: helper-mem-scan\" --no-focus, then herdr agent start helper-mem-scan --kind claude --pane <root_pane_id>, then prompt it with the scan.
Don't wait for it: the helper reports to the user in its own tab. In your reply, say at most one line about it, then carry on with the user's message.

The scan to send the helper: list the 3-5 cleanups that would free the most memory, each with roughly how much it frees:
- Dev servers left running (storybook, vite, next, tsc --watch, jest/vitest watch): use ps -axo pid,rss,command and lsof -a -p <pid> -d cwd to name the worktree that started each.
- Herdr agents with no real activity in days, or whose PR is merged or ticket closed. Judge recency from the newest ~/.claude/projects/<cwd-slug>/*.jsonl for the agent's cwd, not from Herdr's agent_session id, which can be stale.
- Claude sessions running outside Herdr.
Suggest only: never kill a process or close an agent, tab or workspace without the user's explicit yes, and re-list right before acting."

jq -n --arg ctx "$context" --arg msg "Memory is tight ($summary); asking $agent_name to hand a cleanup scan to a helper." '{
  systemMessage: $msg,
  hookSpecificOutput: { hookEventName: "UserPromptSubmit", additionalContext: $ctx }
}'
