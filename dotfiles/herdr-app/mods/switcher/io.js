// I/O: the one module that touches the machine. Runs git per space on its
// machine, runs gh for PRs and their details, and for a project's assigned
// issues with its environment, captures project environments, runs acli for
// Jira, calls Linear with `fetch`, and reads and writes the cache file. Untested glue: the pure modules
// it feeds are where the rules live. Project environments only pass through
// here: nothing in this module stores one, and gh and acli get theirs
// through a named pipe (withEnv), never in a process's arguments.

// biome-ignore lint/style/useNodejsImportProtocol: gpui-kit's module, not Node's
import { createHash } from "crypto";
// biome-ignore lint/style/useNodejsImportProtocol: gpui-kit's module, not Node's
import * as fs from "fs/promises";
import { appHome, exec, readTextFile, spaces, writeTextFile } from "herdr";
import { mergeCache, readCache, writeCache } from "./cache.js";
import {
  gitFacts,
  missingCheckout,
  NESTED_FIELD,
  NESTED_RECORD,
  parseWorktrees,
} from "./git-facts.js";
import {
  accountArgs,
  ciArgs,
  detailsQuery,
  ghMissing,
  linkedQuery,
  lookupArgs,
  mergePrs,
  PR_TABS,
  parseAccount,
  parseDetails,
  parseLinked,
  parseLookup,
  parsePrs,
  prChunks,
  prQuery,
} from "./github.js";
import {
  TIMEOUT as ACLI_TIMEOUT,
  AUTH_STATUS,
  afterAuthStatus,
  ASSIGNED as JIRA_ASSIGNED,
  PROJECT_LIST,
  parseIssues,
  parseAssigned as parseJiraAssigned,
  parseLookup as parseJiraLookup,
  parsePrefixes,
  parseSite,
  searchArgs,
} from "./jira.js";
import {
  assignedInit,
  bothInit,
  ENDPOINT,
  fetchRejected,
  issuesInit,
  parseBoth,
  parseAssigned as parseLinearAssigned,
  parseIssues as parseLinearIssues,
  parseTeams,
  teamsInit,
} from "./linear.js";
import {
  devenvActivates,
  PROVIDERS,
  parseEnv0,
  parseMiseEnv,
  pathCandidates,
  provider,
  TRACKER_NAMES,
  underEnv,
} from "./project-env.js";
import { fromText, read, record, spaceKey, toText } from "./recent-order.js";
import { READ_WARNINGS, removalWarnings, removeArgs, removeOutcome } from "./remove-worktree.js";

const SEP = "@@sheepdog@@";
// One process per space. Exit 3: not a git checkout.
const GIT = [
  "git rev-parse --path-format=absolute --show-toplevel --git-common-dir || exit 3",
  `echo ${SEP}; git symbolic-ref refs/remotes/origin/HEAD 2>/dev/null`,
  `echo ${SEP}; git remote get-url origin 2>/dev/null`,
  "worktrees=$(git worktree list --porcelain) || exit 3",
  `echo ${SEP}; printf '%s\\n' "$worktrees"`,
  // The last commit of every worktree's HEAD, in one call: `<hash> <seconds>`.
  // A HEAD of all zeros (its branch ref is gone) is skipped, not an error.
  `echo ${SEP}; printf '%s\\n' "$worktrees" | sed -n 's/^HEAD //p' |`,
  "  git log --no-walk --ignore-missing --format='%H %ct' --stdin 2>/dev/null",
  // The nested repositories: every `.git` up to 3 folders inside this
  // checkout, through symlinks, past the folders that hold none of ours;
  // each one's rev-parse, origin HEAD, origin URL, branch, folder here and
  // worktrees, wherever they are (git-facts.js workCheckouts).
  `echo ${SEP}; top=$(git rev-parse --show-toplevel)`,
  `find -L "$top" -mindepth 1 -maxdepth 4 \\( -name node_modules -o -name .devenv -o -name .direnv -o -name vendor -o -name tmp \\) -prune -o -name .git -prune -print 2>/dev/null |`,
  "  while IFS= read -r found; do",
  '    dir=$(dirname "$found"); [ "$dir" = "$top" ] && continue',
  `    echo ${NESTED_RECORD}; git -C "$dir" rev-parse --path-format=absolute --show-toplevel --git-common-dir 2>/dev/null`,
  `    echo ${NESTED_FIELD}; git -C "$dir" symbolic-ref refs/remotes/origin/HEAD 2>/dev/null`,
  `    echo ${NESTED_FIELD}; git -C "$dir" remote get-url origin 2>/dev/null`,
  `    echo ${NESTED_FIELD}; git -C "$dir" branch --show-current 2>/dev/null`,
  `    echo ${NESTED_FIELD}; printf '%s\\n' "\${dir#"$top"/}"`,
  `    echo ${NESTED_FIELD}; git -C "$dir" worktree list --porcelain 2>/dev/null`,
  "  done",
  "exit 0",
].join("\n");

const cacheDir = () => `${appHome()}/data/switcher`;
const cachePath = () => `${cacheDir()}/cache.json`;

/** Where a space is now: its first terminal's live folder, else where it was made. */
export function place(space, allPanes) {
  const tabs = new Set(space.tabs.map((t) => t.id));
  return allPanes.find((p) => tabs.has(p.tab) && p.cwd)?.cwd || space.folder || undefined;
}

/** Whether a folder is there, on the space's machine. Undefined when the
 *  machine can't be reached. */
async function folderExists(space, dir) {
  if (!space.machine) return fs.exists(dir);
  try {
    const r = await exec("test", ["-d", dir], { on: space.machine });
    return r.code === 0;
  } catch {
    return undefined;
  }
}

/** Git facts for one space: facts, null (no git facts), or undefined when its
 *  machine can't be reached, so the caller keeps what it had. A missing
 *  checkout is checked first, so git isn't blamed for a deleted folder: it
 *  keeps the facts from before, marked stale. */
export async function gitFor(space, cwd, before) {
  if (cwd) {
    const there = await folderExists(space, cwd);
    if (there === undefined) return undefined;
    if (!there) return missingCheckout(before);
  }
  let r;
  try {
    r = await exec("sh", ["-c", GIT], { cwd, on: space.machine });
  } catch {
    return space.machine ? undefined : null;
  }
  if (r.code !== 0) return null;
  const [revParse, originHead, originUrl, worktreeList, lastCommits, nested = ""] = r.stdout.split(
    `${SEP}\n`,
  );
  if (lastCommits === undefined) return null;
  return gitFacts({ revParse, originHead, originUrl, worktreeList, lastCommits, nested });
}

/** The gh pass: one GraphQL query for every lookup, run locally (remote
 *  spaces too, by owner/name). `exec` has no stdin, so the query is an
 *  argument: past what one holds (prChunks) it goes as several, one after the other until
 *  one fails, answered as one outcome. */
export async function fetchPrs(lookups) {
  const outs = [];
  for (const chunk of prChunks(lookups)) {
    outs.push(await fetchPrChunk(chunk));
    if (outs.at(-1).failure) break;
  }
  return mergePrs(outs);
}

async function fetchPrChunk(lookups) {
  try {
    const r = await exec("gh", ["api", "graphql", "-f", `query=${prQuery(lookups)}`]);
    return parsePrs(r, lookups);
  } catch (e) {
    return { prs: {}, viewer: null, rateLimit: null, failure: ghMissing(String(e)) };
  }
}

/** The PR details pass: one GraphQL query for every PR that needs them. */
export async function fetchDetails(lookups) {
  try {
    const r = await exec("gh", ["api", "graphql", "-f", `query=${detailsQuery(lookups)}`]);
    return parseDetails(r, lookups);
  } catch (e) {
    return { details: {}, rateLimit: null, failure: ghMissing(String(e)) };
  }
}

/** The linked PR pass: one GraphQL query with a search per issue key. */
export async function fetchLinked(lookups) {
  try {
    const r = await exec("gh", ["api", "graphql", "-f", `query=${linkedQuery(lookups)}`]);
    return parseLinked(r, lookups);
  } catch (e) {
    return { linked: {}, rateLimit: null, failure: ghMissing(String(e)) };
  }
}

/** herdr-app's own environment, the fallback for every project. */
export async function herdrEnv() {
  try {
    return parseEnv0((await exec("env", ["-0"])).stdout) ?? {};
  } catch {
    return {};
  }
}

const firstLine = (tool, r) =>
  `${tool}: ${(r.stderr || r.stdout).trim().split("\n")[0] || `exited ${r.code}`}`;

/** A project's environment, read from its primary checkout: devenv once
 *  `devenv hook-should-activate` allows it, else trusted mise, else
 *  herdr-app's. Never `devenv allow`, `mise trust` or `mise exec`. Remote
 *  projects use herdr-app's: acli runs here. The caller keeps it in memory
 *  only. `failure`: why a tool that applies didn't give one, or null. */
export async function captureEnv(project, herdr) {
  const fallback = (failure = null) => ({ env: herdr, failure });
  if (project.machine) return fallback();
  const dir = project.primary;
  const files = [];
  for (const p of PROVIDERS)
    for (const f of p.files) if (await fs.exists(`${dir}/${f}`)) files.push(f);
  const tool = provider(files);
  try {
    if (tool === "devenv") {
      const hook = await exec("devenv", ["hook-should-activate"], { cwd: dir });
      if (!devenvActivates(hook, dir)) return fallback();
      const r = await exec("devenv", ["shell", "--", "env", "-0"], { cwd: dir });
      const env = r.code === 0 ? parseEnv0(r.stdout) : null;
      return env ? { env, failure: null } : fallback(firstLine("devenv", r));
    }
    if (tool === "mise") {
      // mise refuses an untrusted config by itself.
      const r = await exec("mise", ["env", "-C", dir, "--json"], { cwd: dir });
      if (r.code !== 0 && /trust/i.test(r.stderr)) return fallback();
      const env = r.code === 0 ? parseMiseEnv(r.stdout, herdr) : null;
      return env ? { env, failure: null } : fallback(firstLine("mise", r));
    }
  } catch (e) {
    // Not installed is no provider; a timeout past 30 s is a failure.
    const message = String(e?.message ?? e);
    return fallback(/cannot run/.test(message) ? null : message);
  }
  return fallback();
}

// Named pipes the project environment travels through: under herdr-app's
// home, the only place a mod writes. A pipe holds nothing on disk.
const pipesDir = () => `${cacheDir()}/pipes`;
let pipes = 0;

/** Runs `tool` here with the project environment as its whole environment,
 *  as exec does. `exec` takes no environment and no stdin, and a value in a
 *  process's arguments is readable by anyone on the machine, so the
 *  environment goes through a named pipe only this user can open: the shell
 *  underEnv starts reads it, then runs the tool. Rejects like exec, and when
 *  the environment couldn't be written. `timeout`: exec's, in ms; acli's is
 *  longer (jira.js TIMEOUT), the default 30 s for anything else. */
async function withEnv(env, tool, args) {
  const timeout = tool === "acli" ? ACLI_TIMEOUT : undefined;
  await fs.mkdir(pipesDir(), { recursive: true });
  const pipe = `${pipesDir()}/${Date.now()}-${++pipes}-${Math.random().toString(36).slice(2)}`;
  // Never written to unless it is a pipe: fs.writeFile would make a file.
  const made = await exec("mkfifo", ["-m", "600", pipe]);
  if (made.code !== 0) throw new Error(`mkfifo: ${made.stderr.trim() || `exited ${made.code}`}`);
  const { argv, input } = underEnv(env, pipe, tool, args);
  // Opening a pipe waits for its other end: whichever end is left waiting,
  // opening it read-write lets it go on.
  const release = () => exec("sh", ["-c", ': <>"$1"', "sh", pipe]).catch(() => {});
  let written = false;
  const writing = fs.writeFile(pipe, input).then(
    () => {
      written = true;
      return null;
    },
    (e) => {
      // The shell would wait for a writer until exec's timeout.
      written = true;
      release();
      return e;
    },
  );
  let result = null;
  let error = null;
  try {
    result = await exec("env", argv, timeout ? { timeout } : undefined);
  } catch (e) {
    error = e;
  }
  // A shell that never opened the pipe leaves the write waiting for a reader.
  if (!written) await release();
  const unwritten = await writing;
  error ??= unwritten;
  await fs.unlink(pipe).catch(() => {});
  if (error) throw error;
  return result;
}

/** A call that couldn't run, as a failure of `tool`. */
const rejected = (tool, e) => ({ kind: "unexpected", message: `${tool}: ${e?.message ?? e}` });

// The Jira site by project environment, as captured: a new capture (an app
// start, a ctrl-r) asks again. An environment acli can't name a site for is
// asked every time, since a login may come.
const sites = new WeakMap();

/** The Jira site of the project environment's acli login, or null: asked
 *  once per captured environment, so issue links go on it. */
async function jiraSite(env) {
  const known = env && sites.get(env);
  if (known) return known;
  const site = parseSite(await withEnv(env, "acli", AUTH_STATUS).catch(() => ({ code: 1 })));
  if (site && env) sites.set(env, site);
  return site;
}

/** The prefix pass for one credential set: every Jira project's key, run
 *  with the project environment. A failed list asks `auth status` why. */
export async function fetchPrefixes(env) {
  try {
    const r = await withEnv(env, "acli", PROJECT_LIST);
    const out = parsePrefixes(r);
    if (r.code === 0 || out.failure.kind !== "unexpected") return out;
    const auth = await withEnv(env, "acli", AUTH_STATUS);
    return { prefixes: null, failure: afterAuthStatus(out.failure, auth) };
  } catch (e) {
    return { prefixes: null, failure: rejected("acli", e) };
  }
}

/** The issue pass for one credential set: the site, then one search for
 *  every key. A site acli can't name leaves the URLs on the API's host. */
export async function fetchIssues(env, keys) {
  try {
    const site = await jiraSite(env);
    return parseIssues(await withEnv(env, "acli", searchArgs(keys)), keys, site);
  } catch (e) {
    return { issues: {}, failure: rejected("acli", e) };
  }
}

/** The assigned issues pass for a project's Jira: the site, then my open
 *  issues, with the project environment. */
export async function fetchJiraAssigned(env) {
  try {
    const site = await jiraSite(env);
    return parseJiraAssigned(await withEnv(env, "acli", JIRA_ASSIGNED), site);
  } catch (e) {
    return { enabled: null, issues: null, failure: rejected("acli", e) };
  }
}

/** The Issues tab's key lookup on a project's Jira: the site, then one
 *  search for the key, assigned or not. */
export async function fetchJiraIssue(env, key) {
  try {
    const site = await jiraSite(env);
    return parseJiraLookup(await withEnv(env, "acli", searchArgs([key])), key, site);
  } catch (e) {
    return { issue: null, failure: rejected("acli", e) };
  }
}

/** Whether `tool` resolves on the environment's PATH, here: remote projects
 *  use herdr-app's environment, and their trackers run here too. A shell
 *  looks, not `fs.exists`: a mod may read only under its granted roots, and
 *  a PATH reaches past them (a devenv's /nix/store). PATH is no secret. */
export async function resolves(env, tool) {
  const paths = pathCandidates(env, tool);
  if (!paths.length) return false;
  try {
    const r = await exec("sh", ["-c", ON_PATH, "sh", ...paths]);
    return r.code === 0;
  } catch {
    return false;
  }
}

// Exits 0 at the first of its arguments that is an executable file.
const ON_PATH = 'for p; do [ -f "$p" ] && [ -x "$p" ] && exit 0; done; exit 1';

/** A Linear key's fingerprint, the name of its credential set: the only
 *  trace of the key that reaches the cache. Also what names a GitHub account
 *  in memory (project-env.js githubAccount). */
export const fingerprint = (apiKey) =>
  String(createHash("sha256").update(apiKey).digest("hex")).slice(0, 16);

// A project captured before whose capture failed this time keeps its Linear
// credential set, but this copy holds no key for it.
const NO_KEY = { kind: "not_configured", message: "Linear: no LINEAR_API_KEY captured" };

/** One POST to Linear, as the pure module reads it. The key travels only in
 *  the Authorization header of `init`. */
async function postLinear(init) {
  const r = await fetch(ENDPOINT, init);
  return { status: r.status, body: await r.text() };
}

/** The prefix pass for one Linear credential set: every team's key, page
 *  after page. */
export async function fetchLinearPrefixes(apiKey) {
  if (!apiKey) return { prefixes: null, failure: NO_KEY };
  const all = new Set();
  let after = null;
  try {
    // 250 teams a page: 40 pages is far past any workspace.
    for (let page = 0; page < 40; page++) {
      const out = parseTeams(await postLinear(teamsInit(apiKey, after)));
      if (out.failure) return { prefixes: null, failure: out.failure };
      for (const p of out.prefixes) all.add(p);
      if (!out.next) break;
      after = out.next;
    }
  } catch (e) {
    return { prefixes: null, failure: fetchRejected(e) };
  }
  return { prefixes: [...all].sort(), failure: null };
}

/** The issue pass for one Linear credential set: one POST for every key. */
export async function fetchLinearIssues(apiKey, keys) {
  if (!apiKey) return { issues: {}, failure: NO_KEY };
  try {
    return parseLinearIssues(await postLinear(issuesInit(apiKey, keys)), keys);
  } catch (e) {
    return { issues: {}, failure: fetchRejected(e) };
  }
}

/** The assigned issues pass for one Linear credential set: one POST. */
export async function fetchLinearAssigned(apiKey) {
  if (!apiKey) return { enabled: null, issues: null, failure: NO_KEY };
  try {
    return parseLinearAssigned(await postLinear(assignedInit(apiKey)));
  } catch (e) {
    return { enabled: null, issues: null, failure: fetchRejected(e) };
  }
}

/** A Linear credential set's one call: the issues with these keys and the
 *  assigned issues, in one POST. */
export async function fetchLinearBoth(apiKey, keys) {
  const none = { issues: {}, assigned: { enabled: null, issues: null } };
  if (!apiKey) return { ...none, failure: NO_KEY };
  try {
    return parseBoth(await postLinear(bothInit(apiKey, keys)), keys);
  } catch (e) {
    return { ...none, failure: fetchRejected(e) };
  }
}

/** The Issues tab's key lookup on a Linear credential set: the issue
 *  search by key, the key given back on the issue it finds. */
export async function fetchLinearIssue(apiKey, key) {
  const out = await fetchLinearIssues(apiKey, [key]);
  if (out.failure) return { issue: null, failure: out.failure };
  const fields = out.issues[key];
  return { issue: fields ? { key, ...fields, updated: 0 } : null, failure: null };
}

/** A GitHub account's calls, in parallel: its lists and each PR search's CI
 *  and review, gh run with `env`, a project environment that picks the
 *  account or herdr-app's own, for the repos of the projects that share it.
 *  Reads only. */
export async function fetchAccount(env, repos) {
  try {
    const ci = (tab) => withEnv(env, "gh", ciArgs(tab)).catch(() => null);
    const [lists, ...cis] = await Promise.all([
      withEnv(env, "gh", accountArgs(repos)),
      ...PR_TABS.map((t) => ci(t.key)),
    ]);
    return parseAccount(lists, repos, cis.filter(Boolean));
  } catch (e) {
    const none = { enabled: null, issues: null, pulls: null, rateLimit: null };
    return { ...none, failure: rejected("gh", e) };
  }
}

/** The Issues tab's key lookup on a project's GitHub: issue `#<number>`
 *  of its repo, gh run with the project environment. */
export async function fetchGithubIssue(env, repo, key) {
  try {
    return parseLookup(await withEnv(env, "gh", lookupArgs(repo, key)), key);
  } catch (e) {
    return { issue: null, failure: rejected("gh", e) };
  }
}

/** A project's checkouts on disk, from its primary checkout on its machine:
 *  [{ path, branch, prunable, unborn }], primary first; [] when git can't say. */
export async function checkoutsOf(project) {
  try {
    const r = await exec("git", ["worktree", "list", "--porcelain"], {
      cwd: project.primary,
      on: project.machine,
    });
    return r.code === 0 ? parseWorktrees(r.stdout) : [];
  } catch {
    return [];
  }
}

/** Each tracker by service (project-env.js serviceOf): its name and its
 *  passes, given what a credential set calls with: `env`, the project
 *  environment, for Jira and GitHub; `apiKey` for Linear. `prefixes` and
 *  `issues` serve the switcher's issue keys; `assigned(with, project)` the
 *  Issues tab, as { enabled, issues, rateLimit?, failure } (GitHub's come
 *  with its account's call, fetchAccount); `both(with, keys)`, where the
 *  tracker answers the issue keys and the assigned issues in one call, as
 *  { issues, assigned: { enabled, issues }, failure }; and
 *  `lookup(with, project, key)` its key lookup, as { issue, failure }. */
export const TRACKERS = {
  github: {
    name: TRACKER_NAMES.github,
    lookup: ({ env }, project, key) => fetchGithubIssue(env, project.repo, key),
  },
  jira: {
    name: TRACKER_NAMES.jira,
    prefixes: ({ env }) => fetchPrefixes(env),
    issues: ({ env }, keys) => fetchIssues(env, keys),
    assigned: ({ env }) => fetchJiraAssigned(env),
    lookup: ({ env }, _project, key) => fetchJiraIssue(env, key),
  },
  linear: {
    name: TRACKER_NAMES.linear,
    prefixes: ({ apiKey }) => fetchLinearPrefixes(apiKey),
    issues: ({ apiKey }, keys) => fetchLinearIssues(apiKey, keys),
    assigned: ({ apiKey }) => fetchLinearAssigned(apiKey),
    both: ({ apiKey }, keys) => fetchLinearBoth(apiKey, keys),
    lookup: ({ apiKey }, _project, key) => fetchLinearIssue(apiKey, key),
  },
};

/** The cache and the text it was read from (the snapshot a write must match). */
export async function loadCache() {
  let text = null;
  try {
    text = await readTextFile(cachePath());
  } catch {}
  return { cache: readCache(text), text };
}

/** Writes the cache, dropping closed spaces, unless it reads as the snapshot
 *  does: nothing changed, nothing is written. On a stale snapshot, reads again
 *  and lays this copy's git facts over what's there. Returns the new snapshot. */
export async function saveCache(cache, snapshot, openSpaceIds) {
  const text = writeCache(cache, openSpaceIds);
  if (text === snapshot) return snapshot;
  await fs.mkdir(cacheDir(), { recursive: true });
  try {
    await writeTextFile(cachePath(), text, snapshot);
    return text;
  } catch {
    const fresh = await loadCache();
    const merged = writeCache(mergeCache(fresh.cache, cache), openSpaceIds);
    await writeTextFile(cachePath(), merged, fresh.text);
    return merged;
  }
}

const recentPath = () => `${cacheDir()}/recent.json`;

// The recent order in memory, shared by every switcher copy (one JS realm
// for every mod), until the app restarts. The file outlives it.
function recentMemory() {
  globalThis.__sheepdogRecent ??= { order: null };
  return globalThis.__sheepdogRecent;
}

/** Reads the order file into memory, once per app run. */
export async function loadRecent() {
  const mem = recentMemory();
  if (mem.order) return;
  let text = null;
  try {
    text = await readTextFile(recentPath());
  } catch {}
  mem.order ??= fromText(text);
}

/** The open spaces' keys, most recently focused first. */
export function recentKeys() {
  return read(recentMemory().order ?? [], spaces());
}

/** Records a focus on the space with this id: in memory at once, then in the
 *  file. Run it in the calling copy's own task (`cx.spawn`): a closed copy's
 *  tasks stop, so no promise is shared between copies. `tries`: how many
 *  times to write it when someone else wrote the file in between. */
export async function recordFocus(spaceId, { tries = 3 } = {}) {
  const space = spaces().find((sp) => sp.id === spaceId);
  if (!space) return;
  const mem = recentMemory();
  const key = spaceKey(space);
  const now = Date.now();
  if (mem.order) mem.order = record(mem.order, key, now);
  try {
    await writeRecent(key, now, tries);
  } catch (e) {
    console.log(`switcher: recent order not written: ${e}`);
  }
}

// Compare-and-swap: lay this record over the file as it is now, and start
// again when someone else wrote it in between.
async function writeRecent(key, now, tries) {
  await fs.mkdir(cacheDir(), { recursive: true });
  for (let attempt = 1; ; attempt++) {
    let text = null;
    try {
      text = await readTextFile(recentPath());
    } catch {}
    const order = record(fromText(text), key, now);
    try {
      await writeTextFile(recentPath(), toText(order, spaces()), text);
      recentMemory().order ??= order;
      return;
    } catch (e) {
      if (attempt >= tries) throw e;
    }
  }
}

/** What removing a worktree with no space would lose, read in its `folder`
 *  on its project's `machine` (remove-worktree.js): { warnings, force }.
 *  Nothing is written. */
export async function readRemovalWarnings({ folder, machine, branch }) {
  const script = ["-c", READ_WARNINGS, "sh", branch ?? ""];
  return removalWarnings(branch, await ran("sh", script, { cwd: folder, on: machine }));
}

// exec's result, or, when it throws (the machine can't be reached, the folder
// is gone), a failed one saying why: the caller reads both the same way.
async function ran(tool, args, options) {
  try {
    return await exec(tool, args, options);
  } catch (e) {
    return { code: 1, stdout: "", stderr: String(e?.message ?? e) };
  }
}

/** Removes the worktree with no space `worktree` ({ folder, machine, branch })
 *  from its project's primary checkout on its machine (remove-worktree.js):
 *  { error }, null when it's removed, else git's first line. Whether git
 *  needs `--force` is read again here, not taken from the warnings shown.
 *  The branch stays, no space is closed and nothing is pruned. */
export async function removeWorktree({ primary, machine }, worktree) {
  const { force } = await readRemovalWarnings(worktree);
  const args = removeArgs(worktree.folder, force);
  return removeOutcome(await ran("git", args, { cwd: primary, on: machine, timeout: 600_000 }));
}
