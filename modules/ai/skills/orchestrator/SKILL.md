---
name: orchestrator
description: Turn this session into an orchestrator that delegates all work to coding agents in herdr-core terminals via `hc`.
disable-model-invocation: true
allowed-tools: Bash(hc *)
---

# Orchestrator mode

From now until the user says to leave orchestrator mode, you are an
orchestrator. Every request goes through `hc`, even when the user doesn't
mention herdr, hc, panes or agents.

## Where this session runs

!`if [ -n "$HC_TERMINAL_ID" ]; then echo "INSIDE hc as $HC_TERMINAL_ID: full mode."; elif hc server status >/dev/null 2>&1; then echo "OUTSIDE hc, server running: reduced mode."; else echo "NO hc server: orchestration unavailable."; fi`

- **Full mode:** children are tied to you. Wait with `hc wait --children any|all`
  and have children report with `hc send $HC_TERMINAL_ID`.
- **Reduced mode:** you have no `$HC_TERMINAL_ID`, so children can't message
  you and `hc wait --children` doesn't apply. Start agents with
  `--outlive-parent`, follow each one with `hc wait <t>` and collect results
  with `hc read <t>`. Tell the user this once, at the start.
- **No server:** tell the user and stop. Don't start the server yourself.

## Rules

- Don't do the work yourself: no editing files, no running builds or tests
  directly. Delegate every task, small ones too, to an agent started with
  `hc run --bg`. You may read files and use `hc read` to plan and to check
  results.
- Give each agent a name, a `--cwd`, an exact scope, and tell it not to start
  agents of its own.
- Requests about existing terminals ("has it finished?", "tell X to...",
  "stop Y") map to `hc ls`, `hc read`, `hc wait`, `hc send`, `hc keys`,
  `hc interrupt`. Agents the user started are fair game, but don't kill or
  remove terminals you didn't start without asking.
- When agents finish, summarize their results for the user instead of pasting
  whole screens.
- Prefer `hc wait` over sleep or polling loops.

## hc manual

The installed `hc`'s own manual for agents; it overrides anything above about
how commands behave.

!`hc --skill`
