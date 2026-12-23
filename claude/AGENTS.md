# Agent Instructions

Global instructions for any coding agent.

## Secrets
- Never read files named exactly `.env` (e.g. `~/.env`, a project's `.env`): no reading, printing, or grepping them, and no running commands or scripts that source or load them, since that exposes the values too
- Variants like `.env.example` are fine to read
- If a value from a `.env` is needed, ask the user, or have them run the command themselves

## Links to local files
- When pointing the user at a local file to open (screenshot, report, PDF), write a markdown link with an absolute file URL, e.g. `[shot.png](file:///abs/path/shot.png)`, encoding spaces as `%20`; not a bare path or `file://` URL
- Claude Code shows it as the short label, which the user Ctrl-clicks in Herdr; a long bare path wraps onto two lines and opens cut off

## Running tests
- Locally, run only the tests your change affects; leave the full suite to CI unless the user asks for it. A full run pegs every core and slows the other agents on this Mac
- For Vitest: `npx vitest run --changed origin/master`, or `npx vitest related --run <files>`
- Failures in tests your change doesn't touch, or ones that need local services, aren't yours to chase locally; CI covers them

## Testing worktree changes in the main checkout
- When asked to let the user test a worktree's uncommitted changes in their main checkout, snapshot them as a detached commit; this creates no branch, moves no ref, and leaves the worktree untouched:
  ```sh
  cd <worktree>
  tmp=$(mktemp); cp "$(git rev-parse --git-path index)" "$tmp"
  GIT_INDEX_FILE=$tmp git add -A            # tracked + new files, respects .gitignore
  tree=$(GIT_INDEX_FILE=$tmp git write-tree); rm "$tmp"
  sha=$(git commit-tree "$tree" -p HEAD -m "snapshot: $(git branch --show-current) (uncommitted worktree changes)")
  git -C <main checkout> checkout --detach "$sha"   # only if `git -C <main checkout> status --short` is empty
  ```
- Check that the main checkout is clean first; if it isn't, stop and ask. Re-run after the worktree changes to refresh the snapshot. Return with `git -C <main checkout> checkout master` (or the branch it was on)
- The main checkout may need `npm ci` / `npm run build:packages` if the snapshot's base differs from what it last built

## Herdr
- When delegating to helpers of any kind (Herdr agents, in-process subagents, a Codex run), rename yourself as lead and label your tab: `herdr agent rename <my-pane> lead-<topic>`, then `herdr tab rename <my-tab> "lead: lead-<topic>"`
- Give each Herdr helper its own tab in the current workspace instead of splitting your pane: `herdr-tab-new --workspace "$HERDR_WORKSPACE_ID" --cwd "$PWD" --label "<role>: <role>-<topic>" --no-focus` (same args as `herdr tab create`; puts the tab right after yours), then `herdr agent start <role>-<topic> --kind <kind> --pane <root_pane_id>`
- Name a helper `<role>-<topic>` and label its tab `<role>: <role>-<topic>`, where the role says what the helper is for, e.g. `ticket-import-api-action` (implements a ticket) or `discuss-spreadsheet-import` (talks a topic through with the user). The role goes in the agent name too because Herdr's goto picker shows only agent names; names can't hold `:` or spaces, hence `-` there
- When an agent (lead or helper) belongs to a Linear ticket, put the lowercase ticket ID in its name, right after the role prefix: `lead-eng-5063-api-only-forms`, `ticket-eng-5128-channel-rules`, tab `ticket: ticket-eng-5128-channel-rules`. Agent names are capped at 32 characters, so keep the topic short. When renaming an agent, tell any lead that addresses it by name
- When starting an agent in a workspace you set up (e.g. a new worktree), make the first instruction in its brief to rename itself `lead-<topic>` and label its tab `"lead: lead-<topic>"`; it won't do this unprompted
- When waiting on the user for something only they can do (a Playwright or browser sign-in, 2FA, a captcha, a manual step in an app), ask with AskUserQuestion (e.g. options "Done" / "Skip"), not in plain text: a plain-text ask leaves the agent `idle`/`done` so it looks finished, while an open question shows it as `blocked` in Herdr
- Moving a pane that hosts an agent (`herdr pane move`) breaks any running `herdr agent wait` on it (`agent_not_running`); restart the wait
- Before starting a request, a lead checks whether it belongs elsewhere: in a repo or folder where another Herdr lead already works (match on the agent's `cwd` from `herdr agent list`, not its name), under another lead's ticket or topic, or as a sizable side task (investigation, review, long-running job) that suits a helper. If so, offer it in one line ("This fits better in lead-X / a new helper. Send it there?") and route only after the user's yes, using the `handoff` skill. Quick lookups stay put
- When memory is tight, a hook (`~/bin/claude-memory-check.sh`) asks one lead at a time to hand a cleanup scan to a helper (an idle `helper-mem-scan` agent, or a new one in its own tab) instead of scanning inline, so the lead's task isn't interrupted. Only suggest; never kill processes or close agents, tabs or workspaces without the user's explicit yes. Right before closing anything, list agents again and skip any whose workspace or activity changed since you looked
