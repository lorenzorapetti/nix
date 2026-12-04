// Footer: the messages above the key hints. Pure.
//
//   messages(outcomes, refresh, now) -> Message[]
//   counting(outcomes, refresh, now) -> boolean   a wait line shows
//   fieldFailure(state)              -> Message | null   the switcher's branch
//                                       or removal field's last failure
//   lookupMessages(lookup, results)  -> Message[]   the Issues tab's key lookup:
//                                       lookup, issue-rows.js lookupSets's;
//                                       results, by `<set> <key>`, each set's
//                                       { status: "pending" | "found" |
//                                       "missing" | "failed", failure }
//
// outcomes  the cache's outcomes (refresh-plan.js), with `goto`: the last
//           failed go-to { at, failure: { message } }
// refresh   { running, forcedAt, captureFailures?, failure? }
//           forcedAt: when ctrl-r was last pressed; captureFailures:
//           [{ project, message }], the projects falling back to herdr-app's
//           environment after a failure; failure: the error the refresh
//           job's last run stopped on, or null
// Message   { level: "error" | "warning" | "info", text }, errors first, then
//           warnings, then info
//
// Times are local, as the clock on the wall shows them.

import { serviceOf, TRACKER_NAMES } from "./project-env.js";
import { COOLDOWN, ghLimitedUntil } from "./refresh-plan.js";

const LEVELS = ["error", "warning", "info"];

export function messages(outcomes, refresh, now) {
  const out = [];
  const say = (level, text) => out.push({ level, text });
  const fail = outcomes.goto?.failure;
  if (fail) say("error", `go-to failed: ${fail.message}`);
  if (refresh.failure) say("error", `refresh stopped: ${refresh.failure.split("\n")[0]}`);
  gh(outcomes.gh, refresh, now, say);
  for (const [key, o] of Object.entries(outcomes)) {
    const service = serviceOf(key);
    if (service) tracker(service, o, refresh, now, say);
  }
  for (const f of refresh.captureFailures ?? [])
    say("warning", `${f.project}: project environment not captured (${f.message})`);
  if (refresh.running) say("info", "refreshing…");
  // The Pull requests tab's PR searches fail together: once is enough.
  const said = new Set();
  return LEVELS.flatMap((level) => out.filter((m) => m.level === level)).filter(
    (m) => !said.has(m.text) && said.add(m.text),
  );
}

/** The footer's line for the switcher state's `failure`, git's line, or
 *  null: a worktree with no space the removal field couldn't remove, else a
 *  worktree the branch field couldn't make. */
export function fieldFailure({ removal, failure }) {
  if (!failure) return null;
  return { level: "error", text: `worktree not ${removal ? "removed" : "made"}: ${failure}` };
}

export function lookupMessages(lookup, results) {
  if (!lookup) return [];
  if (lookup.why) return [{ level: "warning", text: lookup.why }];
  const { key, sets } = lookup;
  const of = (s) => results.get(`${s.set} ${key}`) ?? { status: "pending" };
  const out = sets
    .filter((s) => of(s).status === "failed")
    .map((s) => ({
      level: "error",
      text: `${key} not looked up on ${s.where}: ${of(s).failure?.message?.split("\n")[0] ?? "failed"}`,
    }));
  const waiting = sets.filter((s) => of(s).status === "pending");
  if (waiting.length) out.push({ level: "info", text: `Looking up ${key} on ${names(waiting)}…` });
  const missing = sets.filter((s) => of(s).status === "missing");
  if (!waiting.length && missing.length && !sets.some((s) => of(s).status === "found"))
    out.push({ level: "info", text: `No ${key} on ${names(missing)}.` });
  return out;
}

const names = (sets) => sets.map((s) => s.where).join(", ");

// What each tracker says when its credentials are refused. Every tracker
// speaks only for projects that use it: a Jira credential set exists only for
// projects with acli in their environment, a Linear one only for projects
// with a Linear key, and a project's GitHub is called only from the issues
// popup, on a GitHub repo. `missing`: what a tracker says when it isn't
// configured, where that's worth saying: a Linear credential set whose key
// this copy didn't capture.
const TRACKER = {
  jira: { refused: "not logged in, run acli jira auth login" },
  linear: {
    refused: "key refused, set LINEAR_API_KEY",
    missing: "key missing, set LINEAR_API_KEY",
  },
  github: { refused: "not logged in, run gh auth login" },
};

function tracker(service, o, refresh, now, say) {
  const name = TRACKER_NAMES[service];
  const who = (o?.projects ?? []).join(", ");
  const left = waitLeft(o, refresh, now);
  if (left) say("info", `${name}: wait ${left}s (${who})`);
  const f = o?.failure;
  if (f?.kind === "not_configured" && TRACKER[service].missing)
    say("error", `${name} ${TRACKER[service].missing}: ${who}`);
  if (!f || f.kind === "not_configured") return;
  if (f.kind === "not_logged_in") say("error", `${name} ${TRACKER[service].refused}: ${who}`);
  else if (f.kind === "network") say("warning", `${name} offline: ${who}`);
  else if (f.kind === "rate_limited") say("warning", `${name} rate limited: ${who}`);
  else {
    const first = f.message.split("\n")[0].replace(new RegExp(`^${name}: `), "");
    say("error", `${name} failed: ${who}: ${first}`);
  }
}

/** Whether a `wait Ns` line shows: the switcher redraws each second while it does. */
export const counting = (outcomes, refresh, now) =>
  Object.entries(outcomes).some(
    ([key, o]) => (key === "gh" || serviceOf(key)) && waitLeft(o, refresh, now) > 0,
  );

// Seconds left of a cooldown, for a ctrl-r pressed after the last forced
// call while it still cools down; else 0.
function waitLeft(o, refresh, now) {
  const left = o?.forced == null ? 0 : o.forced + COOLDOWN - now;
  return refresh.forcedAt > o?.forced && left > 0 ? Math.ceil(left / 1000) : 0;
}

function gh(o, refresh, now, say) {
  if (!o) return;
  const f = o.failure;
  // gh not installed (not_configured): GitHub isn't set up here, nothing to nag about.
  if (f?.kind === "network")
    say("warning", o.ok ? `gh offline, PRs from ${clock(o.ok)}` : "gh offline");
  else if (f?.kind === "not_logged_in") say("error", "gh not logged in");
  else if (f?.kind === "rate_limited") say("warning", "gh rate limited");
  else if (f && f.kind !== "not_configured") say("error", `gh failed: ${f.message.split("\n")[0]}`);
  const until = ghLimitedUntil(o, now);
  if (until) say("warning", `gh: rate limited until ${clock(until)}`);
  const left = waitLeft(o, refresh, now);
  if (left) say("info", `gh: wait ${left}s`);
}

const pad = (n) => String(n).padStart(2, "0");
const clock = (ms) => {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
