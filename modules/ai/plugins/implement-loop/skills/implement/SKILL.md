---
name: implement
description: "Implement a piece of work based on a spec or set of tickets, then review and fix it in two rounds, or three if asked or if the change is large."
disable-model-invocation: true
---

Before changing anything, note the current commit (`git rev-parse HEAD`). This is the review base.

Implement the work described by the user in the spec or tickets.

If the user passes a ticket reference, fetch it from the issue tracker and state its title before starting. If the reference is ambiguous, ask.

Call the Skill tool with "tdd" where possible, at pre-agreed seams.

Run typechecking regularly, single test files regularly, and the full test suite once at the end.

Commit your work to the current branch.

Once everything is committed and nothing is still running in the background, call the `mcp__implement-loop__phase_done` tool with round 0, then end your turn. There are two review rounds by default. If the user asked for a number, from one to three, pass it as `rounds`. Otherwise run `git diff --shortstat <review base> HEAD`, and if it shows more than 2,000 insertions, pass `rounds` 3 and tell the user why. Don't review the work yourself: the implement-loop plugin compacts the conversation and sends you a message for each review round. If you need an answer from the user, ask and end your turn without calling the tool.
