---
name: handoff
description: Hand a task from this conversation to another Herdr agent — an existing lead whose repo, ticket or topic it belongs to, or a new helper in its own tab — with a brief it can act on cold. Use after the user says yes to routing work elsewhere ("send it there", "hand this to lead-X", "give it to a helper"), or when asked to hand off, delegate or transfer a task. Requires HERDR_ENV=1.
---

## When to use

The user agreed to move a task out of this conversation, or asked for a handoff. Never route without that yes; quick lookups stay where they are.

## Steps

1. **Pick the target.** Run `herdr agent list` right before sending, not from memory. Match on `cwd` (the repo or worktree the task touches) and topic or ticket, not on the agent's name alone. Prefer an existing `lead-*` there; skip agents that are `blocked` or mid-turn on something else unless the user named them.
2. **No fitting lead?** Start a helper in its own tab, following the naming rules in `## Herdr` of AGENTS.md:
   ```bash
   herdr tab create --workspace "$HERDR_WORKSPACE_ID" --cwd <repo> --label "<role>: <role>-<topic>" --no-focus
   herdr agent start <role>-<topic> --kind claude --pane <root_pane_id>
   ```
   Use the target repo as `--cwd`, not this session's. If it will lead its own work, make the brief's first instruction to rename itself `lead-<topic>` and label its tab.
3. **Rename if needed.** If the target's name no longer fits what it will own, rename it (`herdr agent rename`, `herdr tab rename`) and say so at the top of the brief.
4. **Write the brief** for a reader with no context of this conversation:
   - **Who sent it** — your agent name and pane, and that the user asked for it.
   - **Goal** — what done looks like.
   - **Decided** — choices already made and approved; don't reopen them.
   - **Where** — repos, files, branches, tickets, links.
   - **Done so far** — including uncommitted changes the receiver now owns.
   - **Open** — what's left, and anything deferred that it should not build.
   - **Constraints** — e.g. don't commit, read the repo's AGENTS.md first, where to report back.
5. **Send:** `herdr agent prompt <target> "<brief>"`. If the target is `blocked`, inspect it and ask the user instead of sending.
6. **Let go.** Leave a one-line pointer here ("Handed to lead-X in <pane>: <task>.") and stop working on the task, so only one agent owns it.

## Don't

- Don't paste this conversation's transcript or tool output; summarize what the receiver needs.
- Don't send to an agent picked from an old listing; re-list first.
- Don't keep editing the same files after handing off.
