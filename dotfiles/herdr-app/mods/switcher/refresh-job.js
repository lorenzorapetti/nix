// Refresh job: when the background refresh runs. One job, the status bar's,
// refreshes every project; the switcher and the other mods only
// read what it brings and ask it for a forced run (ctrl-r). Pure: the clock
// comes from the caller.
//
//   step(mem, now)           -> "run" | "skip"   what a tick or a render does
//   begin(mem, owner, now)   -> the request the run serves, or null
//   end(mem, owner, at)      -> whether the run begun at `at` was still the job
//   ask(mem, request, now)   -> whether the request was taken
//   running(mem, now)        -> a run is in flight
//   busy(mem, now)           -> a run is in flight, or a request waits for one
//
// mem      the cache in memory (refresh.js memory()), shared by every mod:
//          `job`, the run in flight, { at, owner }, or null; `lastRun`, when
//          the last run started; `request`, a forced run asked for and not
//          begun yet, { forcedAt, assigned, pulls, at }, or null
// owner    any value, the same for every run of one status bar copy
// request  { forcedAt, assigned, pulls }: when ctrl-r was pressed, and what
//          the popup that asked shows (refresh.js Refresher.ask)
//
// One run at a time, never queued: a tick during a run is dropped, and so
// is a ctrl-r. A run in flight for STALE_AFTER is taken as gone: a hot
// reload stops a run's task without a word, and its mark would otherwise
// stop every run after it. A tick under EVERY after the last run started is
// dropped too, so two status bar copies don't double the pace. A request
// runs at once, whatever the pace. One nobody begins within REQUEST_FOR is
// forgotten: a layout with no status bar has no job to serve it.

export const EVERY = 30_000;
// A run makes up to three acli calls one after the other, each up to 90 s
// (jira.js TIMEOUT): one still waiting on Jira isn't gone.
export const STALE_AFTER = 5 * 60_000;
export const REQUEST_FOR = 10_000;
// A timer fires a little early or late: a tick this close to EVERY runs.
const SLACK = 5_000;

export const running = (mem, now) => mem.job != null && now - mem.job.at < STALE_AFTER;

const pending = (mem, now) => mem.request != null && now - mem.request.at < REQUEST_FOR;

export const busy = (mem, now) => pending(mem, now) || running(mem, now);

export function step(mem, now) {
  if (running(mem, now)) return "skip";
  if (pending(mem, now)) return "run";
  return now - (mem.lastRun ?? 0) >= EVERY - SLACK ? "run" : "skip";
}

export function begin(mem, owner, now) {
  const request = pending(mem, now) ? mem.request : null;
  mem.request = null;
  mem.job = { at: now, owner };
  mem.lastRun = now;
  return request;
}

/** A run taken as gone and replaced leaves the newer one's mark. */
export function end(mem, owner, at) {
  const mine = mem.job?.owner === owner && mem.job.at === at;
  if (mine) mem.job = null;
  return mine;
}

export function ask(mem, request, now) {
  if (busy(mem, now)) return false;
  mem.request = { ...request, at: now };
  return true;
}
