// Rows: everything the switcher lists, computed from plain data. Pure.
//
//   rows(inputs, view, query)    -> Row[]
//   spaceLinks(inputs, spaceId)  -> { facts, pr, prs, issue } | null
//   spaceRowOf(inputs, spaceId)  -> the space's own row | null
//   placeOf(inputs, spaceId)     -> { project, selected }   where the space's row sits
//   homeOf(inputs, spaceId)      -> { project, selected } | null   where the switcher opens
//   projectCheckout(inputs, key) -> { primary, machine } | null
//   spaceOnBranch(inputs, key, branch) -> the id of a space of it on that branch, or null
//   ageOf(ms)                    -> how long ago, as `5m`, `3h`, `2d`, `1mo`
//   spaceLine(row, home)         -> the line under a space row's name
//
// inputs.spaces  [{ id, name, machine, branch, folder, status, color, tabs }] in herdr-app's order
//                color: the sidebar's space color; tabs: [{ name, named, status,
//                working_since, program }]
// inputs.git     { [spaceId]: GitFacts | null }   null: no git facts. Their
//                `worktrees` give each project's worktrees with no space
//                (git-facts.js worktreesWithoutSpace): a row of kind "worktree"
//                for each, with its `folder`, `machine` and last-commit `age`
//                from inputs.now
// inputs.prs     { [prKey]: { pr: PR | null, at } }   cached PRs (github.js), null: no PR
// inputs.viewer  the gh user's login, for "review requested from me"
// inputs.outcomes { [service]: Outcome }   refresh-plan.js; a PR's state blanks
//                after an hour with gh's last fetch failed
// inputs.prefixes { [set]: { prefixes, at } }   cached issue prefixes per credential set
// inputs.issues  { [set]: { [key]: { issue: Issue | null, at } } }   cached issues
//                (jira.js), null: not found
// inputs.credentials { [projectKey]: CredentialSet[] }   a project's credential
//                sets (project-env.js), its Jira one when left out
// inputs.recent  spaceKey[] most recent first (recent-order.js read)
// inputs.now     ms since the epoch
// view          { level: "root" }                       the root list
//                { level: "worktrees", project: key }    one project's worktree list
//                { level: "expanded" }                   the root list, each project's worktrees under its first root space
// The root list has a row per root space, as the sidebar does, carrying
// `projectName` and `worktrees`. A project's worktrees belong to its first
// root space in herdr-app's order: `worktrees` counts them, with a space or
// without, on that row alone, they sit under it in the expanded view, and its
// worktree list starts with it, no other root space. A worktree space has no
// row of its own on the root list.
// A project's worktrees with no space come after its worktree spaces in the
// last two, most recently committed first. Worktrees sharing an issue, with a
// space or without, sit under one issue row: its `spaces` are the ids of
// those with a space, most recent first. An issue row carries
// `withoutSpace`: the `{ folder, machine }` of its worktrees with no space,
// as drawn under its row.
//
// The Agents tab's rows are agent-rows.js's, built from the same space facts
// (spaceRow, prOf, issueOf, where, badge) and search, exported for it.
//
// Each row carries a `panel`: what the details panel draws, so it needs nothing else,
// a `project`: the key of the project it belongs to, null for a standalone space,
// `defaultBase`: where a new worktree branches from, `origin/<default branch>`, or
// null when unknown, and `stackOn`: the branch a new worktree can stack on
// instead, a space's own unless it's the default branch or stale, else null.

import { sameName, shortPath } from "./details.js";
import { score } from "./fuzzy.js";
import { isDefaultBranch, projectKey, prSources, worktreesWithoutSpace } from "./git-facts.js";
import { prKey } from "./github.js";
import { resolveKey } from "./issue-keys.js";
import { iconOf, toneOf } from "./issue-look.js";
import { linkedSources } from "./linked-prs.js";
import { credentialSets, TRACKER_NAMES } from "./project-env.js";
import { spaceKey } from "./recent-order.js";

export function rows(inputs, view, query = "") {
  const spaces = byRecentOrder(inputs.spaces, inputs.recent ?? []);
  const projects = new Map();
  for (const sp of spaces) {
    const facts = inputs.git[sp.id];
    if (!facts) continue;
    const key = projectKey(sp, facts);
    if (!projects.has(key)) projects.set(key, { key, roots: [], worktrees: [], withoutSpace: [] });
    const p = projects.get(key);
    (facts.root ? p.roots : p.worktrees).push(sp);
  }
  // In herdr-app's order, as the refresh plan reads them, so both take the
  // same space's list.
  for (const [key, { from, worktrees }] of worktreesWithoutSpace(inputs.spaces, inputs.git)) {
    const p = projects.get(key);
    p.withoutSpace = worktrees.map((w) => worktreeRow(p, w, from, inputs));
  }

  if (view.level === "worktrees") {
    const p = projects.get(view.project);
    if (!p?.roots.length) return [];
    return search(
      [{ row: rootRow(firstRoot(p, inputs), p, inputs) }, ...worktreeEntries(p, inputs)],
      query,
    );
  }

  const entries = [];
  const shown = new Set();
  for (const sp of spaces) {
    const facts = inputs.git[sp.id];
    if (!facts) {
      entries.push({ row: spaceRow(sp, "standalone", null, inputs) });
      continue;
    }
    const p = projects.get(projectKey(sp, facts));
    if (!p.roots.length) entries.push({ row: spaceRow(sp, "orphan", facts, inputs) });
    else if (facts.root && sp !== firstRoot(p, inputs))
      entries.push({ row: rootRow(sp, p, inputs) });
    else if (!shown.has(p.key)) {
      // As the sidebar does, a project's worktrees go under its first root
      // space in herdr-app's order, whose row sits where the most recent of
      // them is and stays visible when one of them matches.
      shown.add(p.key);
      const worktrees = worktreeEntries(p, inputs);
      entries.push({
        row: rootRow(firstRoot(p, inputs), p, inputs),
        members: worktrees.flatMap(checkoutRowsOf),
        children: view.level === "expanded" ? worktrees : [],
      });
    }
  }
  return search(entries, query);
}

/** One space as its row sees it: its git facts, PR and issue, or null when
 *  the space isn't open. The actions list reads it, so both agree. */
export function spaceLinks(inputs, spaceId) {
  const sp = inputs.spaces.find((s) => s.id === spaceId);
  if (!sp) return null;
  const facts = inputs.git[sp.id] ?? null;
  const prs = prsOf(facts, inputs);
  const pr = prs[0] ?? null;
  return { facts, pr, prs, issue: issueOf(sp, facts, pr, inputs) };
}

/** One space's row as the switcher builds it, outside any list: the status
 *  bar's and the Space panel's. `standalone` with no git facts, `root` on a
 *  primary checkout, `worktree` otherwise: an orphan worktree space, whose
 *  project has no root space open, shows like any worktree space. Null when
 *  the space isn't open. */
export function spaceRowOf(inputs, spaceId) {
  const sp = inputs.spaces.find((s) => s.id === spaceId);
  if (!sp) return null;
  const facts = inputs.git[sp.id] ?? null;
  const role = !facts ? "standalone" : facts.root ? "root" : "worktree";
  return spaceRow(sp, role, facts, inputs);
}

/** Where a space's row sits in the Spaces tab, for the actions list ctrl-a o
 *  opens on the focused space: `project`, the worktree list it's in, null
 *  for the root list, and `selected`, its row's key there. A root space sits
 *  on its own row in the root list; a worktree space, on its own row in
 *  its project's worktree list; a standalone space and an orphan worktree
 *  space, on their own row in the root list. A space that isn't open has no
 *  row: `selected` is null. */
export function placeOf(inputs, spaceId) {
  const sp = inputs.spaces.find((s) => s.id === spaceId);
  if (!sp) return { project: null, selected: null };
  const own = `space:${sp.id}`;
  const facts = inputs.git[sp.id];
  if (!facts) return { project: null, selected: own };
  if (facts.root) return { project: null, selected: own };
  const key = projectKey(sp, facts);
  const rooted = inputs.spaces.some((other) => {
    const theirs = inputs.git[other.id];
    return theirs?.root && projectKey(other, theirs) === key;
  });
  return { project: rooted ? key : null, selected: own };
}

/** Where the Spaces tab opens for the space the switcher was opened from:
 *  `project`, its project's worktree list when the project has a root space
 *  open and worktrees to pick from, else null for the root list, and
 *  `selected`, the row to select there. A worktree space selects its own
 *  row; a root space, its project's first root space's, the one that
 *  carries the worktrees. A standalone space and an orphan worktree space
 *  open the root list on their own row. Null while the space's git facts
 *  aren't read yet, or when it isn't open. */
export function homeOf(inputs, spaceId) {
  const sp = inputs.spaces.find((s) => s.id === spaceId);
  if (!sp || inputs.git[sp.id] === undefined) return null;
  const own = `space:${sp.id}`;
  const facts = inputs.git[sp.id];
  const rooted = { project: null, selected: own };
  if (!facts) return rooted;
  const key = projectKey(sp, facts);
  const first = inputs.spaces.find((other) => {
    const theirs = inputs.git[other.id];
    return theirs?.root && projectKey(other, theirs) === key;
  });
  if (!first) return rooted;
  // The list starts with the first root space: alone, there is nothing to pick.
  if (rows(inputs, { level: "worktrees", project: key }).length < 2) return rooted;
  return { project: key, selected: facts.root ? `space:${first.id}` : own };
}

/** Where a project's worktrees are made from: its primary checkout, on its
 *  machine, as any open space of it knows; null when none is open. */
export function projectCheckout(inputs, key) {
  for (const sp of inputs.spaces) {
    const facts = inputs.git[sp.id];
    if (facts && projectKey(sp, facts) === key)
      return { primary: facts.primary, machine: sp.machine ?? null };
  }
  return null;
}

/** The most recent open space of the project `key` on a checkout of
 *  `branch`, or null: git won't make a second checkout of a branch. */
export function spaceOnBranch(inputs, key, branch) {
  const sp = byRecentOrder(inputs.spaces, inputs.recent ?? []).find((sp) => {
    const facts = inputs.git[sp.id];
    return facts?.branch === branch && projectKey(sp, facts) === key;
  });
  return sp?.id ?? null;
}

/** A worktree list's title: its project's `owner/name`, else the name of its
 *  most recent root space; null when no root space of it is open. */
export function projectTitle(inputs, key) {
  const root = byRecentOrder(inputs.spaces, inputs.recent ?? []).find((sp) => {
    const facts = inputs.git[sp.id];
    return facts?.root && projectKey(sp, facts) === key;
  });
  if (!root) return null;
  return repoLabel(inputs.git[root.id]) ?? root.name;
}

// Entries: a row, the space rows whose match keeps it (members), and the
// entries drawn under it (children). Each entry is kept when it or a member
// matches, with only its matching children, best match first; the sorts are
// stable, so equal scores keep the order. An empty query keeps everything, in
// order. `fields` gives what a row is matched against.
export function search(entries, query, fields = fieldsOf) {
  if (!query) return entries.flatMap((e) => [e.row, ...search(e.children ?? [], query, fields)]);
  return entries
    .map((e) => {
      const children = search(e.children ?? [], query, fields);
      const members = (e.members ?? []).map((r) => score(query, fields(r)));
      return { e, children, score: [score(query, fields(e.row)), ...members].reduce(best, null) };
    })
    .filter((m) => m.score !== null)
    .sort((a, b) => b.score - a.score)
    .flatMap((m) => [m.e.row, ...m.children]);
}

/** A worktree's row under an Issues or Pull requests tab row `parent`: the
 *  Spaces tab's row of a worktree space or of a worktree with no space,
 *  keyed under its parent's key, so a checkout under two rows keeps two
 *  keys, with `parent`, its parent's key, and `target`, what enter does
 *  on it, in the parent's tab's own words. */
export function checkoutChild(parent, row, target) {
  return { ...row, key: `${parent.key}>${row.key}`, parent: parent.key, target, group: null };
}

// The space and worktree rows an entry stands for: its own, or its issue
// row's spaces'.
const checkoutRowsOf = (e) => (e.row.kind === "issue" ? (e.members ?? []) : [e.row]);

const best = (a, b) => (a === null ? b : b === null ? a : Math.max(a, b));

// What a query is matched against.
function fieldsOf(row) {
  return [
    row.name,
    row.projectName,
    row.branch,
    row.issue?.key,
    row.issue?.title,
    row.pr && `#${row.pr.number}`,
    row.pr?.title,
  ];
}

// Most recently focused first; spaces never focused after them, in herdr-app's
// order. A project then sits where its most recent space is.
function byRecentOrder(spaces, recent) {
  const rank = new Map(recent.map((key, i) => [key, i]));
  const at = (sp) => rank.get(spaceKey(sp)) ?? Number.POSITIVE_INFINITY;
  return [...spaces].sort((a, b) => at(a) - at(b));
}

// A project's worktrees, grouped the same way in the worktree list and under
// its first root space in the expanded view: its worktree spaces, then its
// worktrees with no space. Those sharing an issue, with a space or without,
// become one issue row, where the first of them is, with them beneath: where
// the most recent of its spaces is, or among the worktrees with no space when
// it has none open.
function worktreeEntries(p, inputs) {
  const list = [
    ...p.worktrees.map((sp) => spaceRow(sp, "worktree", inputs.git[sp.id], inputs)),
    ...p.withoutSpace,
  ];
  const byIssue = Map.groupBy(
    list.filter((r) => r.issue),
    (r) => r.issue.key,
  );
  const entries = [];
  const shown = new Set();
  for (const r of list) {
    const sharing = r.issue && byIssue.get(r.issue.key);
    if (!sharing || sharing.length < 2) entries.push({ row: r });
    else if (!shown.has(r.issue.key)) {
      shown.add(r.issue.key);
      entries.push(issueEntry(p, sharing, inputs));
    }
  }
  return entries;
}

// An issue row over the worktrees `sharing` its issue, worktree spaces first,
// and those with no space titled by their PRs, since the issue row already
// carries the issue's title; a space keeps its name. `spaces` are the ones with a space open and
// `withoutSpace` the rest, as Enter's `open` takes them, in the order they
// are drawn beneath it.
function issueEntry(p, sharing, inputs) {
  const key = `issue:${p.key}:${sharing[0].issue.key}`;
  const members = stackOrder(sharing).map(({ row: r, stack }) => ({
    ...r,
    title: r.kind === "space" ? r.title : (r.pr?.title ?? r.branch ?? r.name),
    issueRow: key,
    stack,
    panel: { ...r.panel, stack: stack && { ...stack, base: r.pr.base } },
  }));
  const issue = sharing[0].issue;
  const prs = sharing.filter((r) => r.pr).length;
  const open = sharing.filter((r) => r.kind === "space");
  const root = p.roots[0];
  return {
    row: {
      kind: "issue",
      key,
      project: p.key,
      stackOn: null,
      defaultBase: sharing[0].defaultBase,
      title: issue.title ?? issue.key,
      issue,
      prs,
      // Most recent first: Enter goes to the first.
      spaces: open.map((r) => r.space),
      // As drawn beneath: with no space open, Enter opens one on the first.
      withoutSpace: members.filter((r) => r.kind === "worktree").map(checkoutOf),
      status: mostUrgent(open.map((r) => r.status)),
      badge: open[0]?.badge ?? null,
      panel: {
        title: issue.title ?? issue.key,
        project: projectLabel(root, inputs.git[root.id]),
        summary: [
          plural(sharing.length, "worktree"),
          `${open.length} open`,
          plural(prs, "PR"),
        ].join(", "),
        issue,
        // A worktree with no space has no `space` and no `badge`.
        worktrees: members.map((r) => ({
          space: r.space ?? null,
          name: r.name,
          status: r.status,
          badge: r.badge ?? null,
          pr: r.pr,
          stack: r.stack,
        })),
      },
    },
    members,
    children: members.map((row) => ({ row })),
  };
}

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

// A stack is a chain of PRs, each based on the branch of the one before. The
// spaces of an issue go stack by stack, bottom first, then the spaces whose PR
// stacks on nothing among them or that have no PR, all in recent order.
// `stack` is a space's place in a stack of two or more, else null.
function stackOrder(sharing) {
  const withPr = sharing.filter((r) => r.pr && r.branch);
  const branches = new Set(withPr.map((r) => r.branch));
  const placed = new Set();
  const stacks = [];
  for (const bottom of withPr.filter((r) => !branches.has(r.pr.base))) {
    const chain = [bottom];
    placed.add(bottom);
    for (;;) {
      const top = chain.at(-1);
      const next = withPr.find((r) => !placed.has(r) && r.pr.base === top.branch);
      if (!next) break;
      chain.push(next);
      placed.add(next);
    }
    if (chain.length > 1) stacks.push(chain);
    else placed.delete(bottom);
  }
  return [
    ...stacks.flatMap((chain) =>
      chain.map((row, i) => ({ row, stack: { index: i + 1, total: chain.length } })),
    ),
    ...sharing.filter((r) => !placed.has(r)).map((row) => ({ row, stack: null })),
  ];
}

// A root space's row: its own, as the sidebar shows it, with its project's
// name. `worktrees` counts the project's worktrees, with a space or without,
// on its first root space, which carries them; any other root space has none.
function rootRow(sp, p, inputs) {
  const facts = inputs.git[sp.id];
  const first = sp === firstRoot(p, inputs);
  return {
    ...spaceRow(sp, "root", facts, inputs),
    projectName: projectLabel(sp, facts),
    worktrees: first ? p.worktrees.length + p.withoutSpace.length : 0,
  };
}

// The project's first root space in herdr-app's order, the sidebar's.
const firstRoot = (p, inputs) => inputs.spaces.find((sp) => p.roots.includes(sp));

// The sidebar's order: blocked > done > working > idle.
export const URGENCY = ["blocked", "done", "working", "idle"];
export const mostUrgent = (statuses) => URGENCY.find((s) => statuses.includes(s)) ?? null;

// After an hour with gh's last fetch failed, a PR's state, CI and review go blank.
const BLANK_AFTER = 60 * 60_000;

// The cached PRs of the checkout's branch, of its work checkouts' branches
// (git-facts.js prSources) and of its issue's PRs' branches (linked-prs.js),
// each once by repository and number, a
// nested repository's with `repo`, the repository it's in. The first is the
// one a row shows (prOf): a work checkout's open one, else the checkout's
// own open one, else the most recently updated merged one, else a closed
// one. Then the other open ones, in that order, then the merged ones, most
// recently updated first; closed ones are left out. The default branch has
// none: it would match an unrelated PR from a fork's `main`.
export function prsOf(facts, inputs) {
  const sources = prSources(facts);
  const hasOwn = Boolean(facts?.repo && facts.branch && !isDefaultBranch(facts));
  // Its issue's PRs (linked-prs.js) after its work checkouts', before its own.
  const linked = linkedSources(facts, inputs.linked);
  const ordered = hasOwn ? [...sources.slice(1), ...linked, sources[0]] : [...sources, ...linked];
  const found = [];
  const seen = new Set();
  for (const s of ordered) {
    const entry = inputs.prs?.[prKey(s.repo, s.branch)];
    if (!entry?.pr) continue;
    const id = `${s.repo.owner}/${s.repo.name}#${entry.pr.number}`.toLowerCase();
    if (seen.has(id)) continue;
    seen.add(id);
    // A nested checkout's PR names its repository: its details are keyed by it.
    found.push(shapePr(entry, s.repo === facts.repo ? null : s.repo, inputs));
  }
  const rank = (pr) => (pr.state === "merged" ? 1 : pr.state === "closed" ? 2 : 0);
  const newest = (a, b) => (b.updated ?? 0) - (a.updated ?? 0);
  const open = found.filter((pr) => rank(pr) === 0);
  const merged = found.filter((pr) => rank(pr) === 1).sort(newest);
  const shown = open[0] ?? merged[0] ?? found[0];
  if (!shown) return [];
  return [shown, ...[...open, ...merged].filter((pr) => pr !== shown)];
}

/** The PR a row shows: the first of prsOf, or null. */
export const prOf = (facts, inputs) => prsOf(facts, inputs)[0] ?? null;

function shapePr(entry, repo, { viewer, outcomes, now }) {
  const pr = entry.pr;
  const where = repo ? { repo } : {};
  // State that may be wrong goes blank: what it is stays, where it stands doesn't.
  if (outcomes?.gh?.failure && now - entry.at > BLANK_AFTER)
    return {
      number: pr.number,
      title: pr.title,
      url: pr.url,
      state: null,
      ci: null,
      review: null,
      decision: null,
      base: pr.base,
      checks: [],
      ...where,
    };
  return {
    number: pr.number,
    title: pr.title,
    url: pr.url,
    state: pr.state,
    ci: pr.ci,
    review: review(pr, viewer),
    // GitHub's own: `review_required` holds the merge until someone approves.
    decision: pr.decision ?? null,
    base: pr.base,
    checks: pr.checks,
    // What the details panel's meters count; a PR cached before they were
    // fetched has none.
    additions: pr.additions ?? null,
    deletions: pr.deletions ?? null,
    threads: pr.threads ?? null,
    reviews: pr.reviews ?? [],
    requested: pr.requested ?? [],
    // Who and what the card shows above its meters.
    author: pr.author ?? null,
    created: pr.created ?? null,
    updated: pr.updated ?? null,
    mergeable: pr.mergeable ?? null,
    assignees: pr.assignees ?? [],
    labels: pr.labels ?? [],
    ...where,
  };
}

// A review asked of me, or of a team I'm on, on someone else's PR, else
// where the reviews stand. GitHub's own request for the viewer needs no
// login: nobody is asked to review their own PR. The Pull requests tab's
// card says it too (pull-rows.js).
export function review(pr, viewer) {
  if (pr.requestedOfMe && pr.author !== viewer) return "requested";
  if (viewer && pr.author !== viewer && pr.requested.includes(viewer)) return "requested";
  return pr.decision === "approved" || pr.decision === "changes_requested" ? pr.decision : null;
}

// The issue the space is for: the first key in its PR title, branch or (stale
// worktree space only) name whose prefix one of the project's credential sets
// has cached. A key looked up and not found, or not looked up yet, keeps only
// its key. After an hour with that set's last fetch failed, the status blanks.
export function issueOf(sp, facts, pr, inputs) {
  if (!facts) return null;
  const project = projectKey(sp, facts);
  const sets = inputs.credentials?.[project] ?? credentialSets(project);
  const known = sets
    .filter((s) => inputs.prefixes?.[s.key])
    .map((s) => ({ set: s.key, prefixes: inputs.prefixes[s.key].prefixes }));
  const found = resolveKey(
    { prTitle: pr?.title, branch: facts.branch, name: sp.name, stale: facts.stale && !facts.root },
    known,
  );
  if (!found) return null;
  // Linear wins when both trackers have the key.
  const order = sets
    .filter((s) => found.sets.includes(s.key))
    .sort((a, b) => (a.service === b.service ? 0 : a.service === "linear" ? -1 : 1));
  const hit = order.find((s) => inputs.issues?.[s.key]?.[found.key]?.issue);
  const set = hit ?? order[0];
  const entry = inputs.issues?.[set.key]?.[found.key];
  const issue = entry?.issue ?? null;
  const blank = inputs.outcomes?.[set.key]?.failure && inputs.now - entry?.at > BLANK_AFTER;
  return {
    key: found.key,
    title: issue?.title ?? null,
    status: blank ? null : (issue?.status ?? null),
    category: blank ? null : (issue?.category ?? null),
    url: issue?.url ?? null,
    tracker: TRACKER_NAMES[set.service] ?? set.service,
    icon: blank || !issue ? null : iconOf(issue),
    tone: blank || !issue ? null : toneOf(set.service, issue),
    priority: issue?.priority ?? null,
    epic: issue?.epic ?? null,
    type: issue?.type ?? null,
    assignee: issue?.assignee ?? null,
    author: issue?.author ?? null,
    labels: issue?.labels ?? [],
    updated: issue?.updated || null,
  };
}

export function spaceRow(sp, role, facts, inputs) {
  const now = inputs.now;
  const prs = prsOf(facts, inputs);
  const pr = prs[0] ?? null;
  const issue = issueOf(sp, facts, pr, inputs);
  return {
    kind: "space",
    key: `space:${sp.id}`,
    space: sp.id,
    role,
    project: facts ? projectKey(sp, facts) : null,
    stackOn: facts?.branch && !facts.stale && !isDefaultBranch(facts) ? facts.branch : null,
    defaultBase: defaultBase(facts),
    name: sp.name,
    // Herdr's name, as the sidebar and the Space panel show it.
    title: sp.name,
    issue,
    pr,
    // Every PR of the space, `pr` first (prsOf).
    prs,
    branch: facts?.branch ?? null,
    machine: sp.machine,
    // The checkout's top folder, what the removal field removes.
    folder: facts?.checkout ?? null,
    stale: Boolean(facts?.stale),
    status: sp.status ?? null,
    badge: badge(sp),
    // The programs in front of its terminals, by kind (programs.js).
    running: sp.running ?? [],
    // How many agent sessions run in it, sub-agents not counted.
    agents: sp.agents ?? 0,
    // With the badge, what tells two root spaces on one checkout apart.
    tabs: sp.tabs?.length ?? 0,
    panel: {
      title: sp.name,
      project: facts ? projectLabel(sp, facts) : null,
      issue,
      pr,
      prs,
      tabs: (sp.tabs ?? []).map((t) => tabLine(t, now)),
      where: where(sp, facts),
    },
  };
}

// The line under a space row's name. A worktree space tells its work apart:
// its issue's key and title, else its PR's number and title, else its folder
// and then its branch, the branch only when it reads differently. Under an
// issue row, which carries the issue, it starts from the PR. A root or
// standalone space: its issue's key, its branch and, for a root, its tabs.
// Then the machine, on either.
export function spaceLine(r, home = null) {
  const issue = !r.issueRow && r.issue;
  const machine = r.machine && `on ${r.machine}`;
  if (r.role === "worktree" || r.role === "orphan") {
    const folder = r.folder?.split("/").filter(Boolean).pop() ?? null;
    const work = issue
      ? [issue.key, issue.title ?? r.pr?.title]
      : r.pr
        ? [`#${r.pr.number}`, r.pr.title]
        : [folder, !sameName(folder, r.branch) && r.branch];
    return [...work, machine].filter(Boolean).join(" · ");
  }
  if (r.role === "root")
    return [
      r.projectName,
      issue?.key,
      r.branch,
      r.worktrees > 0 && plural(r.worktrees, "worktree"),
      machine,
      plural(r.tabs, "tab"),
    ]
      .filter(Boolean)
      .join(" · ");
  // With no git facts yet, or none to read, where it is.
  const folder = !r.project && shortPath(r.panel?.where?.folder, home);
  return [issue?.key, r.branch, folder, machine].filter(Boolean).join(" · ");
}

// A worktree with no space: a linked worktree `w` of the project no open
// space has as its checkout, as git listed it in the space `from`'s
// (git-facts.js worktreesWithoutSpace). Like a
// worktree space it goes by what its work is: the issue's title, else the
// PR's, else its branch, a detached one by its folder name. The details
// panel, whose Issue and Pull request sections say the rest, keeps the branch.
function worktreeRow(p, w, from, inputs) {
  const machine = from.sp.machine ?? null;
  // What git says of the project, with this checkout's own branch.
  const facts = { ...from.facts, checkout: w.path, branch: w.branch, root: false, stale: false };
  const name = w.path.split("/").pop();
  const pr = prOf(facts, inputs);
  const issue = issueOf({ machine, name }, facts, pr, inputs);
  const branch = w.branch ?? name;
  const title = issue?.title ?? pr?.title ?? branch;
  const age = w.committedAt == null ? null : ageOf(inputs.now - w.committedAt);
  return {
    kind: "worktree",
    key: `worktree:${machine ?? ""}:${w.path}`,
    project: p.key,
    stackOn: w.branch && !isDefaultBranch(facts) ? w.branch : null,
    defaultBase: defaultBase(facts),
    name,
    title,
    issue,
    pr,
    branch: w.branch,
    machine,
    folder: w.path,
    // The project's GitHub repo, for the space actions of its pull request.
    repo: facts.repo ?? null,
    committedAt: w.committedAt,
    age,
    status: null,
    panel: {
      title: branch,
      project: [projectLabel(from.sp, facts), "no space", age && `last commit ${age} ago`]
        .filter(Boolean)
        .join(" · "),
      issue,
      pr,
      tabs: [],
      where: where({ machine }, facts),
    },
  };
}

// Where Enter's `open` opens a space on a worktree with no space.
const checkoutOf = (r) => ({ folder: r.folder, machine: r.machine });

// How long ago, in its largest whole unit: `<1m`, `59m`, `3h`, `2d`, `2mo`, `2y`.
export function ageOf(ms) {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return "<1m";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d`;
  return days < 365 ? `${Math.floor(days / 30)}mo` : `${Math.floor(days / 365)}y`;
}

const defaultBase = (facts) => (facts?.defaultBranch ? `origin/${facts.defaultBranch}` : null);

const repoLabel = (facts) => (facts.repo ? `${facts.repo.owner}/${facts.repo.name}` : null);

// A project without a GitHub origin goes by its primary checkout's folder name.
const projectLabel = (sp, facts) => repoLabel(facts) ?? facts.primary.split("/").pop() ?? sp.name;

// A tab nobody named goes by what runs in it, not by its position.
const tabLine = (t, now) => ({
  id: t.id ?? null,
  name: t.named ? t.name : (t.program?.name ?? t.name),
  program: t.program ?? null,
  status: t.status ?? null,
  working: t.working_since == null ? null : now - t.working_since,
});

// Before its git facts are read, a space's branch is Herdr's own.
export const where = (sp, facts) => ({
  branch: facts ? (facts.branch ?? null) : (sp.branch ?? null),
  folder: facts?.checkout ?? sp.folder ?? null,
  repo: facts ? repoLabel(facts) : null,
  machine: sp.machine,
  stale: Boolean(facts?.stale),
});

// The sidebar's space color with the name's first letter on it.
export const badge = (sp) => ({
  letter: [...sp.name][0]?.toUpperCase() ?? "?",
  color: sp.color ?? null,
});
