// Refresh: what the background refresh does, and what the switcher and the
// other mods read of it. One job runs it, the status bar's, every 30
// seconds for every project, one run at a time (refresh-job.js): git on
// every space, then gh for PRs past their TTL, then gh again for the details
// of open PRs that changed, then the project environments not captured yet.
// Then, side by side so a slow tracker doesn't hold GitHub back: one call
// per GitHub account for its projects' assigned issues and the Pull requests
// tab's PR searches; and acli for Jira issues and Linear's API for Linear
// ones, then their assigned issues. The cache is written and every mod
// redrawn (REFRESHED) three times a run at most, and only when something
// changed: once the PRs landed, once GitHub's account calls did, and once
// the trackers did.
//
// The switcher never fetches: it draws from the cache in memory, and ctrl-r
// asks the job for a forced run (ask), which goes on when the switcher
// closes.
// Untested glue: the rules live in refresh-plan.js and refresh-job.js, the
// machine in io.js.
//
// The pulls, status-bar, space-panel and tab-bar mods get a copy of
// this folder's modules (`just sync`): a mod can't import from another mod's
// folder.

import { panes, setShared, spaces } from "herdr";
import { isWhole } from "./cache.js";
import { uniqueRepos } from "./git-facts.js";
import { assignedOf, PR_TABS, pullsOf } from "./github.js";
import {
  captureEnv,
  fetchAccount,
  fetchDetails,
  fetchLinked,
  fetchPrs,
  fingerprint,
  gitFor,
  herdrEnv,
  loadCache,
  place,
  resolves,
  saveCache,
  TRACKERS,
} from "./io.js";
import { credentialSets, githubAccount, githubSet, linearKey, serviceOf } from "./project-env.js";
import { ask } from "./refresh-job.js";
import {
  lastForced,
  onlyCooling,
  plan,
  projects,
  pullsEntry,
  pullsOutcome,
  pullsSet,
  recordOutcome,
} from "./refresh-plan.js";

// What memory starts with. `cache`, `snapshot`: the cache and the file's
// text it was last read from or written as. `gotoFailure`: the switcher's
// last failed go-to. `job`, `lastRun`, `request`: the refresh job's
// (refresh-job.js). `failure`: the error the job's last run stopped on,
// { at, message }, for the footer, or null. `envs`: project environments by
// project key; `linearKeys`: Linear keys by credential set, from those
// environments, only ever sent in the Authorization header; `herdrEnv`:
// herdr-app's own; `captureFailures`: [{ key, project, message }];
// `accounts`: the fingerprint of what picks gh's account, by project key
// ("" for herdr-app's own). The
// environments are captured once per app run, and again on ctrl-r. They
// stay in memory: never on disk, in localStorage or in shared state.
const fresh = () => ({
  cache: null,
  snapshot: null,
  gotoFailure: null,
  job: null,
  lastRun: 0,
  request: null,
  failure: null,
  envs: new Map(),
  linearKeys: new Map(),
  herdrEnv: null,
  captureFailures: [],
  accounts: new Map(),
});

/** The cache in memory, shared by every copy of the switcher, the pull
 *  requests popup, the status bar and the Space panel (one JS realm for
 *  every mod), until the app restarts: an overlay copy dies on close. A
 *  copy from an older build may have left a memory missing a field. */
export function memory() {
  globalThis.__sheepdogSwitcher ??= {};
  const mem = globalThis.__sheepdogSwitcher;
  for (const [field, value] of Object.entries(fresh())) if (!(field in mem)) mem[field] = value;
  return mem;
}

/** Tells every mod the cache in memory changed: setting shared state redraws
 *  them all, so the status bar, an open popup and the Space panel show what
 *  a refresh brought. Every set redraws every mod. */
export const REFRESHED = "sheepdog.refreshed";

/** Tells every mod a popup asked for a forced run, the same way: the status
 *  bar's render then starts it. */
export const REQUESTED = "sheepdog.refresh-requested";

// How many assigned issues calls run at once: every project's are due
// together when the app starts.
const AT_ONCE = 4;

async function pooled(items, task) {
  const queue = [...items];
  const worker = async () => {
    while (queue.length) await task(queue.shift());
  };
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, queue.length) }, worker));
}

export class Refresher {
  /** What a popup shows, for its footer and its ctrl-r; the status bar's,
   *  which runs the refresh, gives none. `scope`: a function giving the
   *  space id whose project the footer speaks for and ctrl-r cools down
   *  for, or null for every project. `assigned`: a function giving null
   *  off the Issues tab, or { space }: the space whose project's assigned
   *  issues show, null for every project's. `pulls`: a function giving the
   *  PR searches the switcher's Pull requests tab shows, { project, repo }, the project key or null for herdr-app's
   *  own gh, the repo or null for every repository; null off the tab. Each
   *  is read on every call. */
  constructor({ scope = () => null, assigned = () => null, pulls = null } = {}) {
    this.scope = scope;
    this.assigned = assigned;
    this.pulls = pulls;
    this.mem = memory();
    this.envs = this.mem.envs;
    this.linearKeys = this.mem.linearKeys;
    // When ctrl-r was last pressed in this copy.
    this.forcedAt = null;
  }

  /** Reads the cache file, unless memory holds a whole one. A copy from an
   *  older build may have left a cache missing a section in memory. */
  async load(cx) {
    if (isWhole(this.mem.cache)) return;
    const { cache, text } = await loadCache();
    this.mem.cache = cache;
    this.mem.snapshot = text;
    cx.notify();
  }

  /** One run of the refresh job, for every project. `request`: the forced
   *  run a popup asked for (ask), or null for a tick's. A forced run
   *  captures the project environments again, and forces gh, the trackers
   *  and what the popup that asked shows; the rest runs as it is due. */
  async run(cx, request = null) {
    await this.load(cx);
    const run = { forcedAt: request?.forcedAt ?? null, request };
    if (run.forcedAt != null) this.forget();
    try {
      await this.git();
      await this.linkedPass(run);
      await this.ghPass(run);
      await this.detailsPass(run);
      await this.capturePass(run);
      await this.land();
      // GitHub doesn't wait for a slow tracker, nor a tracker for GitHub.
      await Promise.all([this.githubPass(run).then(() => this.land()), this.trackerPasses(run)]);
    } finally {
      await this.land();
    }
  }

  // The project environments go, for the run to capture them again.
  forget() {
    this.envs.clear();
    this.linearKeys.clear();
    this.mem.herdrEnv = null;
    this.mem.captureFailures = [];
    this.mem.accounts.clear();
  }

  /** Git on every open space. */
  async git() {
    const ps = panes();
    await Promise.all(
      spaces().map(async (sp) => {
        const facts = await gitFor(sp, place(sp, ps), this.mem.cache.git[sp.id]);
        if (facts !== undefined) this.mem.cache.git[sp.id] = facts;
      }),
    );
  }

  /** ctrl-r: records the press and says whether a refresh forced now has
   *  anything to do: not when every service it would call still cools down
   *  from the last one and nothing else is due. */
  force() {
    const forcedAt = Date.now();
    this.forcedAt = forcedAt;
    const cache = this.mem.cache;
    if (isWhole(cache)) {
      const p = this.plan(forcedAt, forcedAt);
      if (onlyCooling(p)) return null;
    }
    return forcedAt;
  }

  /** Asks the refresh job for a run forced at `forcedAt`, with what this
   *  popup shows. Nothing new while a run is in flight (refresh-job.js). */
  ask(forcedAt) {
    if (!isWhole(this.mem.cache)) return;
    const request = {
      forcedAt,
      assigned: this.assignedProjects(this.assigned()),
      pulls: this.pulls?.() ?? null,
    };
    if (ask(this.mem, request, Date.now())) setShared(REQUESTED, Date.now());
  }

  /** The space whose project the footer speaks for, or null for every
   *  project: the popup's scope, or the one whose assigned issues show. */
  shown() {
    return this.assigned()?.space ?? this.scope();
  }

  /** How the refresh stands, as the footer reads it (footer.js). */
  status(running) {
    const shown = this.shown();
    const own = shown && new Set(this.projects(shown).map((p) => p.key));
    const all = this.mem.captureFailures;
    const captureFailures = own ? all.filter((f) => own.has(f.key)) : all;
    const failure = this.mem.failure?.message ?? null;
    return { running, forcedAt: this.forcedAt, captureFailures, failure };
  }

  /** The outcomes the footer reads (footer.js). A scoped refresh keeps gh's
   *  and its project's credential sets', so another project's failure
   *  doesn't show, each with the forced call its cooldown counts from. So
   *  does one that shows a project's assigned issues, the switcher's on its
   *  Issues tab. A project's GitHub shows only where its assigned issues
   *  do, the only ones that call it. */
  outcomes() {
    const assigned = this.assigned();
    const kept = Object.entries(this.mem.cache?.outcomes ?? {}).filter(
      ([k]) => assigned || serviceOf(k) !== "github",
    );
    const all = Object.fromEntries(kept);
    const shown = this.shown();
    // The switcher's Pull requests tab speaks for every project, plus its
    // own searches.
    if (!shown || !this.mem.cache)
      return { ...all, ...Object.fromEntries(this.pullsOutcomes(all)) };
    const scope = this.scopeKey();
    const keys = new Set([
      "gh",
      ...this.projects(shown).flatMap((p) => [
        ...p.sets.map((s) => s.key),
        // A project's GitHub speaks only where its assigned issues show.
        ...(assigned && p.repo ? [githubSet(p.key)] : []),
      ]),
    ]);
    return Object.fromEntries(
      [...Object.entries(all).filter(([k]) => keys.has(k)), ...this.pullsOutcomes(all)].map(
        ([k, o]) => [k, { ...o, forced: lastForced(o, scope) }],
      ),
    );
  }

  /** The Pull requests tab's own: its PR searches' outcomes in the scope it
   *  shows, as GitHub's (`github:pulls:<tab>`), so the footer speaks of them
   *  as of GitHub, `gh auth login` and all. */
  pullsOutcomes(all) {
    const wanted = this.pulls?.();
    if (!wanted) return [];
    const set = pullsSet(wanted.project);
    return PR_TABS.map((t) => [
      `github:pulls:${t.key}`,
      all[pullsOutcome(set, t.key, wanted.repo)],
    ]).filter(([, o]) => o);
  }

  /** The project key of the popup's scope, or null for every project. */
  scopeKey(scope = this.scope()) {
    return scope ? (this.projects(scope)[0]?.key ?? null) : null;
  }

  /** What a refresh forced at `forcedAt` would call for what this popup
   *  shows: ctrl-r's, to tell a press that only meets cooldowns. */
  plan(now, forcedAt) {
    const cache = this.mem.cache;
    const scope = this.scope();
    return plan(cache, cache.outcomes, this.projects(scope), now, {
      forcedAt,
      scope: this.scopeKey(scope),
      assigned: this.assignedProjects(this.assigned()),
      pulls: this.pulls?.() ?? null,
    });
  }

  // What a run calls, for every project. Every pass plans with every
  // project's assigned issues and searches, so the capture pass captures
  // the environments they need; `assigned` and `pulls` narrow them to what
  // a forced run forces.
  planFor(forcedAt, { assigned = true, pulls = this.everyPulls() } = {}) {
    const cache = this.mem.cache;
    return plan(cache, cache.outcomes, this.projects(null), Date.now(), {
      forcedAt,
      assigned,
      pulls,
    });
  }

  // Every search the Pull requests tab can show: each project on GitHub
  // in its own repo and in every repository, and herdr-app's own gh in every
  // repository, a standalone space's.
  everyPulls() {
    const onGithub = this.projects(null).filter((p) => p.repo);
    return [
      ...onGithub.flatMap((p) => [
        { project: p.key, repo: p.repo },
        { project: p.key, repo: null },
      ]),
      { project: null, repo: null },
    ];
  }

  // Whose assigned issues a plan fetches, as it takes them: false for
  // none, true for every project it sees, else the key of the project the
  // space sits in, none for a standalone space.
  assignedProjects(assigned) {
    if (!assigned) return false;
    if (!assigned.space) return true;
    return this.projects(assigned.space).map((p) => p.key);
  }

  record(key, result, at, forced) {
    const cache = this.mem.cache;
    cache.outcomes = recordOutcome(cache.outcomes, key, result, at, forced);
  }

  // The PRs of the spaces' issues, by searching GitHub for their keys
  // (linked-prs.js), before the PR pass, so the branches it finds are looked
  // up in the same run. Shares gh's outcome; never counts as a forced call.
  async linkedPass({ forcedAt }) {
    const cache = this.mem.cache;
    const p = this.planFor(forcedAt);
    if (!p.linked.length) return;
    const out = await fetchLinked(p.linked);
    const at = Date.now();
    this.record("gh", out, at, false);
    for (const [key, heads] of Object.entries(out.linked)) cache.linked[key] = { heads, at };
  }

  // A failed call keeps the cached PRs; a partial answer stores what came back.
  async ghPass({ forcedAt }) {
    const cache = this.mem.cache;
    const p = this.planFor(forcedAt);
    if (!p.gh.length) return;
    const out = await fetchPrs(p.gh);
    const at = Date.now();
    this.record("gh", out, at, p.forced.includes("gh"));
    for (const [key, pr] of Object.entries(out.prs)) cache.prs[key] = { pr, at };
    if (out.viewer) cache.viewer = out.viewer;
  }

  // Planned again after the PR pass, with the PRs it brought. Shares gh's
  // outcome; never counts as a forced call.
  async detailsPass({ forcedAt }) {
    const cache = this.mem.cache;
    const p = this.planFor(forcedAt);
    if (!p.details.length) return;
    const out = await fetchDetails(p.details);
    const at = Date.now();
    this.record("gh", out, at, false);
    for (const l of p.details) {
      const d = out.details[l.key];
      if (d) cache.details[l.key] = { gate: l.gate, checks: d.checks, reviewApp: d.reviewApp, at };
    }
  }

  /** The projects as the plan sees them, with whether this copy holds their
   *  environment and the credential sets of their last capture. A scoped
   *  refresh sees only its space's project, and none for a standalone space. */
  projects(scope = this.scope()) {
    const cache = this.mem.cache;
    const all = spaces();
    let ps = projects(all, cache.git, cache.prs, cache.linked);
    if (scope) {
      const own = all.filter((sp) => sp.id === scope);
      const key = projects(own, cache.git, cache.prs, cache.linked)[0]?.key;
      ps = ps.filter((p) => p.key === key);
    }
    return ps.map((p) => ({
      ...p,
      captured: this.envs.has(p.key),
      sets: cache.credentials[p.key] ?? credentialSets(p.key),
    }));
  }

  // After gh: capture the environments a call may need.
  async capturePass({ forcedAt }) {
    const p = this.planFor(forcedAt);
    if (p.capture.length) await this.capture(p.capture);
  }

  // Jira and Linear: prefixes first, then, planned again with them, each
  // credential set's issues and assigned issues. Each set fails on its own.
  async trackerPasses(run) {
    const cache = this.mem.cache;
    const p = this.planFor(run.forcedAt);
    if (p.prefixes.length) {
      await Promise.all(
        p.prefixes.map(async (l) => {
          const { tracker, using } = this.call(l);
          const out = await tracker.prefixes(using);
          this.recordSet(l.set, out.failure, p.forced.includes(l.set));
          if (out.prefixes) cache.prefixes[l.set] = { prefixes: out.prefixes, at: Date.now() };
        }),
      );
    }
    await this.issuesPass(run);
  }

  // What a lookup's credential set calls with, and the tracker it calls.
  call(l) {
    return {
      tracker: TRACKERS[serviceOf(l.set)],
      using: { env: this.envs.get(l.project), apiKey: this.linearKeys.get(l.set) },
    };
  }

  // A tracker call's outcome, with the projects that use the credential
  // set, for the footer: a Linear one names every project that uses it.
  recordSet(set, failure, forced, fallback = []) {
    const labels = this.projects(null)
      .filter((x) => x.sets.some((s) => s.key === set))
      .map((x) => x.label);
    const projects = labels.length ? labels : fallback;
    this.record(set, { failure, projects }, Date.now(), forced);
  }

  // Each credential set's issues, the ones the issue keys name, and its
  // assigned issues: one call for both where the tracker answers both
  // (Linear), a call each where it doesn't (Jira). A failed call keeps what
  // the cache had.
  async issuesPass(run) {
    const p = this.planFor(run.forcedAt);
    const narrow = run.request?.assigned ? { assigned: run.request.assigned, pulls: null } : null;
    const trackers = (plan) => plan.assigned.filter((l) => serviceOf(l.set) !== "github");
    const assigned = this.lookups(run, narrow, trackers, (l) => l.set);
    const sets = new Map();
    for (const l of p.issues) sets.set(l.set, { ...l, forced: p.forced.includes(l.set) });
    for (const l of assigned.lookups) {
      const forced = Boolean(sets.get(l.set)?.forced) || assigned.forced.has(l.set);
      sets.set(l.set, { ...l, ...sets.get(l.set), assigned: true, forced });
    }
    if (!sets.size) return;
    const projects = this.projects(null);
    await pooled([...sets.values()], async (l) => {
      const { tracker, using } = this.call(l);
      const project = projects.find((other) => other.key === l.project);
      const record = (failure) => this.recordSet(l.set, failure, l.forced, [project?.label]);
      if (tracker.both && l.keys) {
        const out = await tracker.both(using, l.keys);
        record(out.failure);
        this.keepIssues(l.set, out.issues);
        if (!out.failure) this.keepAssigned(l.set, out.assigned);
        return;
      }
      if (l.keys) {
        const out = await tracker.issues(using, l.keys);
        record(out.failure);
        this.keepIssues(l.set, out.issues);
      }
      if (l.assigned) {
        const out = await tracker.assigned(using, project);
        record(out.failure);
        if (!out.failure) this.keepAssigned(l.set, out);
      }
    });
  }

  keepIssues(set, issues) {
    const cache = this.mem.cache;
    const at = Date.now();
    cache.issues[set] ??= {};
    for (const [key, issue] of Object.entries(issues)) cache.issues[set][key] = { issue, at };
  }

  keepAssigned(set, { enabled, issues }) {
    this.mem.cache.assigned[set] = { enabled, issues, at: Date.now() };
  }

  /** Captures the environments of the projects with these keys, and the
   *  credential sets they reveal. */
  async capture(keys) {
    const cache = this.mem.cache;
    this.mem.herdrEnv ??= await herdrEnv();
    const ps = this.projects(null);
    await Promise.all(
      keys.map(async (key) => {
        const project = ps.find((x) => x.key === key);
        if (!project) return;
        const { env, failure } = await captureEnv(project, this.mem.herdrEnv);
        this.envs.set(key, env);
        // A failed capture keeps the credential sets of the last good one.
        const apiKey = linearKey(env);
        const jira = await resolves(env, "acli");
        const sets = credentialSets(key, apiKey ? fingerprint(apiKey) : null, { jira });
        for (const s of sets) if (s.service === "linear") this.linearKeys.set(s.key, apiKey);
        if (!failure || !cache.credentials[key]) cache.credentials[key] = sets;
        const others = this.mem.captureFailures.filter((f) => f.key !== key);
        if (failure) others.push({ key, project: project.label, message: failure });
        this.mem.captureFailures = others;
      }),
    );
  }

  /** The Issues tab's key lookup: issue `key` on credential set `set` of
   *  the project, assigned or not, as { issue, failure }. Captures the
   *  project's environment first when no run has yet. Reads only: nothing
   *  is cached or recorded. */
  async lookup(project, set, key) {
    if (!this.envs.has(project.key)) await this.capture([project.key]);
    const tracker = TRACKERS[serviceOf(set)];
    const env = this.envs.get(project.key);
    return tracker.lookup({ env, apiKey: this.linearKeys.get(set) }, project, key);
  }

  // What a pass calls: what a forced run forces of what the popup that
  // asked shows (`narrow`, its plan's options, or null when it shows none),
  // then what is due for every project. `of`: the plan's lookups; `id`:
  // what names one.
  lookups({ forcedAt }, narrow, of, id) {
    const forced = forcedAt != null && narrow ? this.planFor(forcedAt, narrow) : null;
    const first = forced ? of(forced) : [];
    const taken = new Set(first.map(id));
    const rest = of(this.planFor(null)).filter((l) => !taken.has(id(l)));
    return { lookups: [...first, ...rest], forced: new Set(forced?.forced ?? []) };
  }

  // The fingerprint of what picks gh's account for a project, or for
  // herdr-app's own gh (null): the projects with the same one are called
  // together. Undefined for a project not captured yet.
  account(projectKey) {
    const id = projectKey ?? "";
    if (!this.mem.accounts.has(id)) {
      const env = projectKey ? this.envs.get(projectKey) : this.mem.herdrEnv;
      if (!env) return undefined;
      this.mem.accounts.set(id, fingerprint(githubAccount(env)));
    }
    return this.mem.accounts.get(id);
  }

  // GitHub, one call per account: the assigned issues of its projects and
  // the Pull requests tab's PR searches, in each project's repo and in every
  // repository, after the tracker passes captured the project environments
  // that pick the accounts; herdr-app's own gh serves a standalone space.
  // An account is called when any of its lookups is due or forced, and the
  // call fills every one of them. A failed call keeps what the cache had.
  async githubPass(run) {
    const { request } = run;
    const issues = this.lookups(
      run,
      request?.assigned ? { assigned: request.assigned, pulls: null } : null,
      (p) => p.assigned.filter((l) => serviceOf(l.set) === "github"),
      (l) => l.set,
    );
    const searches = this.lookups(
      run,
      request?.pulls ? { assigned: false, pulls: request.pulls } : null,
      (p) => p.pulls,
      (l) => l.key,
    );
    const due = [...issues.lookups, ...searches.lookups];
    if (!due.length) return;
    this.mem.herdrEnv ??= await herdrEnv();
    const forced = new Set([...issues.forced, ...searches.forced]);
    const wanted = new Set(due.map((l) => this.account(l.project)));
    const onGithub = this.projects(null).filter((p) => p.repo && this.envs.has(p.key));
    const accounts = new Map();
    for (const p of onGithub) {
      const id = this.account(p.key);
      if (!accounts.has(id)) accounts.set(id, []);
      accounts.get(id).push(p);
    }
    // herdr-app's own account may have no project of its own.
    const own = this.account(null);
    if (!accounts.has(own)) accounts.set(own, []);
    await Promise.all(
      [...accounts]
        .filter(([id]) => wanted.has(id))
        .map(([id, members]) => this.callAccount(members, id === own, forced)),
    );
  }

  // One account's call, with the environment of its first project, or
  // herdr-app's when it has none, and what it brought, written for every
  // project of the account. `own`: herdr-app's account, whose PR searches in
  // every repository a standalone space shows too.
  async callAccount(members, own, forced) {
    const cache = this.mem.cache;
    const env = members.length ? this.envs.get(members[0].key) : this.mem.herdrEnv;
    const out = await fetchAccount(env, uniqueRepos(members.flatMap((p) => p.repos)));
    const at = Date.now();
    const record = (key, label) => {
      const result = { failure: out.failure, rateLimit: out.rateLimit, projects: [label] };
      this.record(key, result, at, forced.has(key));
    };
    // A project's searches are named by its own repo and cut by all its
    // repos, its nested ones' too.
    const search = (set, project, repo, repos = repo) => {
      for (const { key: tab } of PR_TABS) {
        record(pullsOutcome(set, tab, repo), project?.label ?? "herdr-app");
        if (out.failure) continue;
        cache.pulls[set] ??= {};
        cache.pulls[set][pullsEntry(tab, repo)] = { prs: pullsOf(out, tab, repos), at };
      }
    };
    for (const p of members) {
      const set = githubSet(p.key);
      record(set, p.label);
      if (!out.failure) cache.assigned[set] = { ...assignedOf(out, p.repos), at };
      search(set, p, p.repo, p.repos);
      search(set, p, null);
    }
    if (own) search(pullsSet(null), null, null);
  }

  /** Writes the cache and redraws every mod: for a change outside a run. */
  async save() {
    await this.write();
    this.refreshed();
  }

  // What a run brought so far: written, and every mod redrawn, when it
  // differs from what the file holds.
  async land() {
    if (await this.write()) this.refreshed();
  }

  // Whether the cache changed. Memory holds the new facts whether the file
  // got them or not.
  async write() {
    const before = this.mem.snapshot;
    try {
      const ids = spaces().map((sp) => sp.id);
      this.mem.snapshot = await saveCache(this.mem.cache, before, ids);
    } catch (e) {
      console.log(`sheepdog: cache not written: ${e}`);
      return true;
    }
    return this.mem.snapshot !== before;
  }

  refreshed() {
    setShared(REFRESHED, Date.now());
  }
}
