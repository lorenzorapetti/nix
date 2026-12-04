// What the status bar says, from the focused space's row alone. Pure: the
// drawing is main.js's.
//
//   left(row, home)        -> Left | null   the focused space's work; null
//                             with no focused space
//   right(space, agents)   -> Right         the machine and the agent count
//
// row      the switcher's row of the space (rows.js spaceRowOf)
// Left     { badge, name, stale, where, issue, pr }
//          where: details.js whereLines, the same lines as the panels' head
//          issue: { key, tracker, status, category, open } | null
//          pr: { number, state, ci, review, open, checks, more } | null
//          more: how many other PRs the space has (rows.js prsOf)
//          open, checks: { url, label } for a click, or null for none
// Right    { machine, remote, agents, needs }   machine: `This computer` for
//          this one; agents: `3 agents`; needs: how many are blocked
//
// A fact that's missing is left out: no issue before its key is read, no PR
// before it's cached, no state, CI or review after an hour of gh failures.

import { pageUrls } from "./switcher/actions.js";
import { whereLines } from "./switcher/details.js";

export function left(row, home) {
  if (!row) return null;
  const urls = pageUrls({ pr: row.pr, issue: row.issue });
  const { issue, pr } = row;
  return {
    badge: row.badge,
    name: row.name,
    stale: row.stale,
    where: whereLines(row, home),
    issue: issue && {
      key: issue.key,
      tracker: issue.tracker,
      status: issue.status,
      category: issue.category,
      open: urls.issue && { url: urls.issue, label: `Open issue ${issue.key}` },
    },
    pr: pr && {
      number: pr.number,
      state: pr.state,
      ci: pr.ci,
      review: pr.review,
      open: urls.pr && { url: urls.pr, label: `Open pull request #${pr.number}` },
      checks: pr.ci &&
        urls.checks && { url: urls.checks, label: `Open the checks of #${pr.number}` },
      more: Math.max(0, (row.prs?.length ?? 0) - 1),
    },
  };
}

export function right(space, agents) {
  const plural = agents.length === 1 ? "agent" : "agents";
  return {
    machine: space?.machine ?? "This computer",
    remote: Boolean(space?.machine),
    agents: `${agents.length} ${plural}`,
    needs: agents.filter((a) => a.status === "blocked").length,
  };
}
