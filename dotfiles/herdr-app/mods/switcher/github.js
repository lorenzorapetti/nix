// GitHub: the one GraphQL query a refresh sends through gh, and its answer
// as PRs. Pure: the I/O module runs `gh api graphql -f query=<text>`.
//
//   prQuery(lookups)              -> query text
//   lookups                       [{ repo: { owner, name }, branches: string[] }]
//   prChunks(lookups)             -> lookups[], one per query that fits in one argument
//   mergePrs(outs)                -> their parsePrs answers as one outcome
//   detailsQuery(detailLookups)   -> query text, the second call: check links and
//                                    deployments of the PRs that need them
//   detailLookups                 [{ key: detailKey, id: PR node id }]
//   linkedQuery(linkedLookups)    -> query text: the PRs carrying each issue key
//   linkedLookups                 [{ key, repos: [{ owner, name }] }]
//   parseLinked(r, linkedLookups) -> { linked: { [key]: heads }, rateLimit, failure }

import { keyWords as keyWordsOf } from "./issue-keys.js";
import { MAX_ASSIGNED } from "./project-env.js";

const MAX_CHECKS = 30;
// Review threads read for the unresolved count: past this many, the count
// covers the first ones only. Reviewers read for their latest review.
const MAX_THREADS = 100;
const MAX_REVIEWS = 20;

// Assignees and labels read: past this many, the card shows the first ones.
const MAX_ASSIGNEES = 10;
const MAX_LABELS = 10;

// A PR's CI, review, people and labels, what the details panel's "waits on"
// line, meters and people read (reviewFacts): the branch lookup's PRs and
// the PR searches' first MAX_PULLS both ask for them.
const REVIEW_FIELDS = `reviewDecision mergeable
  assignees(first: ${MAX_ASSIGNEES}) { nodes { login } }
  labels(first: ${MAX_LABELS}) { nodes { name color } }
  reviewRequests(first: 20) { nodes { requestedReviewer {
    ... on User { login } ... on Team { combinedSlug } } } }
  viewerLatestReviewRequest { id }
  reviewThreads(first: ${MAX_THREADS}) { totalCount nodes { isResolved } }
  latestReviews(first: ${MAX_REVIEWS}) { nodes { author { login } state } }
  commits(last: 1) { nodes { commit { statusCheckRollup { state
    contexts(first: ${MAX_CHECKS}) { nodes {
      __typename
      ... on CheckRun { name status conclusion }
      ... on StatusContext { context state }
    } } } } } }`.replace(/\s+/g, " ");

const PR_FIELDS = `id number title url state isDraft createdAt updatedAt
  author { login } headRefName headRefOid headRepositoryOwner { login } baseRefName
  timelineItems(itemTypes: [DEPLOYED_EVENT]) { totalCount }
  additions deletions ${REVIEW_FIELDS}`.replace(/\s+/g, " ");

// Every branch's PRs ask for the same fields: one fragment, written once at
// the query's end, keeps a branch's part short enough for 150 in a query.
const PR_FRAGMENT = `fragment PrFields on PullRequest { ${PR_FIELDS} }`;

const branchPart = (branch, b) =>
  `b${b}: pullRequests(headRefName: ${str(branch)}, states: [OPEN, CLOSED, MERGED], first: 5, orderBy: { field: CREATED_AT, direction: DESC }) { nodes { ...PrFields } }`;
const repoPart = (repo, r, prs) =>
  `r${r}: repository(owner: ${str(repo.owner)}, name: ${str(repo.name)}) { ${prs.join(" ")} }`;
const queryOf = (repos) =>
  `query { viewer { login } rateLimit { remaining resetAt } ${repos.join(" ")} } ${PR_FRAGMENT}`;

/** One aliased repository per project, one pullRequests per branch. */
export function prQuery(lookups) {
  return queryOf(
    lookups.map(({ repo, branches }, r) => repoPart(repo, r, branches.map(branchPart))),
  );
}

// The query is one argument of gh, and Linux caps an argument at 128 KiB,
// 131,072 bytes with `query=` and the closing NUL: a chunk stops 1 KB short
// of it, and at 150 branches whatever their names.
export const MAX_QUERY_BYTES = 130_000;
const MAX_BRANCHES = 150;

/** How many bytes `text` takes as UTF-8, as the kernel counts an argument. */
export function utf8Bytes(text) {
  let n = 0;
  for (const ch of text) {
    const c = ch.codePointAt(0);
    n += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
  }
  return n;
}

/** The lookups as the PR queries to send, in order, each of at most
 *  `maxBranches` branches and `maxBytes` bytes of query (prQuery), never
 *  empty; a repo's branches go across two when they don't fit. */
export function prChunks(lookups, { maxBranches = MAX_BRANCHES, maxBytes = MAX_QUERY_BYTES } = {}) {
  const chunks = [];
  let chunk = null;
  let count = 0;
  let size = 0;
  const open = () => {
    chunk = [];
    chunks.push(chunk);
    count = 0;
    size = utf8Bytes(queryOf([]));
  };
  for (const { repo, branches } of lookups) {
    let part = null;
    // What a branch adds to the query: its pullRequests, and its repository
    // when it starts one, each with the space that joins it to the last.
    const cost = (branch) => {
      const b = part ? part.branches.length : 0;
      const own = utf8Bytes(branchPart(branch, b)) + (b ? 1 : 0);
      if (part) return own;
      return own + utf8Bytes(repoPart(repo, chunk.length, [])) + (chunk.length ? 1 : 0);
    };
    for (const branch of branches) {
      if (!chunk) open();
      let add = cost(branch);
      if (count && (count >= maxBranches || size + add > maxBytes)) {
        open();
        part = null;
        add = cost(branch);
      }
      if (!part) {
        part = { repo, branches: [] };
        chunk.push(part);
      }
      part.branches.push(branch);
      count += 1;
      size += add;
    }
  }
  return chunks;
}

/** The answers to a refresh's PR queries (parsePrs) as one: every PR that
 *  came back, the rate limit after the last answer, the first failure. */
export function mergePrs(outs) {
  return {
    prs: Object.assign({}, ...outs.map((o) => o.prs)),
    viewer: outs.find((o) => o.viewer)?.viewer ?? null,
    rateLimit: outs.findLast((o) => o.rateLimit)?.rateLimit ?? null,
    failure: outs.find((o) => o.failure)?.failure ?? null,
  };
}

// A JSON string is a valid GraphQL string literal.
const str = (s) => JSON.stringify(s);

/** Where a branch's PR is cached: `owner/name#branch`. */
export const prKey = (repo, branch) => `${repo.owner}/${repo.name}#${branch}`;

/** gh's answer to prQuery(lookups), as
 *  { prs: { [prKey]: PR | null }, viewer, rateLimit: { remaining, resetAt } | null, failure }.
 *  A branch with no PR maps to null ("no PR" is cached like a PR); a repository
 *  that didn't come back (a partial error) leaves its branches out, so the
 *  cache keeps what it had. An answer without data is a failure, never "no PRs". */
export function parsePrs({ code, stdout, stderr }, lookups) {
  let data = null;
  try {
    data = JSON.parse(stdout)?.data ?? null;
  } catch {}
  if (!data) return { prs: {}, viewer: null, rateLimit: null, failure: ghFailure(code, stderr) };
  const prs = {};
  lookups.forEach(({ repo, branches }, r) => {
    const found = data[`r${r}`];
    if (!found) return;
    branches.forEach((branch, b) => {
      prs[prKey(repo, branch)] = pick(found[`b${b}`]?.nodes ?? [], repo, branch);
    });
  });
  const limit = data.rateLimit;
  return {
    prs,
    viewer: data.viewer?.login ?? null,
    rateLimit: limit ? { remaining: limit.remaining, resetAt: Date.parse(limit.resetAt) } : null,
    failure: null,
  };
}

// The branch's PR the way gh picks it: pushed from the project's own owner,
// the newest open one, else the newest of any state.
function pick(nodes, repo, branch) {
  const mine = nodes
    .filter(
      (n) =>
        n.headRefName === branch &&
        n.headRepositoryOwner?.login?.toLowerCase() === repo.owner.toLowerCase(),
    )
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  const node = mine.find((n) => n.state === "OPEN") ?? mine[0];
  return node ? pr(node) : null;
}

function pr(n) {
  return {
    id: n.id ?? null,
    number: n.number,
    title: n.title,
    url: n.url,
    state: n.state === "OPEN" && n.isDraft ? "draft" : n.state.toLowerCase(),
    // With `ci`, what the details query is gated on: a PR's details change
    // only with its head commit, its CI or a new deployment.
    head: n.headRefOid ?? null,
    deployments: n.timelineItems?.totalCount ?? 0,
    author: n.author?.login ?? null,
    base: n.baseRefName ?? null,
    // The diff size, null when GitHub didn't say.
    additions: n.additions ?? null,
    deletions: n.deletions ?? null,
    // When it was opened and last updated, in ms; null when GitHub didn't say.
    created: Date.parse(n.createdAt) || null,
    updated: Date.parse(n.updatedAt) || null,
    ...reviewFacts(n),
  };
}

// A PR node's CI, review, people and labels (REVIEW_FIELDS).
function reviewFacts(n) {
  const rollup = n.commits?.nodes?.[0]?.commit?.statusCheckRollup ?? null;
  return {
    decision: n.reviewDecision?.toLowerCase() ?? null,
    // "conflicting" when it can't merge into its base, "mergeable" when it
    // can, null while GitHub is still working it out.
    mergeable: MERGEABLE[n.mergeable] ?? null,
    assignees: (n.assignees?.nodes ?? []).map((a) => a?.login).filter(Boolean),
    // Each label's name and colour, `#rrggbb`, null when it has none.
    labels: (n.labels?.nodes ?? [])
      .filter((l) => l?.name)
      .map((l) => ({ name: l.name, color: l.color ? `#${l.color}` : null })),
    requested: (n.reviewRequests?.nodes ?? [])
      .map((r) => r.requestedReviewer?.login ?? r.requestedReviewer?.combinedSlug)
      .filter(Boolean),
    // A pending request for the viewer, made of them or of a team they're
    // on: GitHub drops it once they review.
    requestedOfMe: Boolean(n.viewerLatestReviewRequest),
    // Review threads, null when GitHub didn't say.
    threads: n.reviewThreads
      ? {
          total: n.reviewThreads.totalCount ?? 0,
          unresolved: (n.reviewThreads.nodes ?? []).filter((t) => t && !t.isResolved).length,
        }
      : null,
    // Each reviewer's latest review: approved, changes_requested, commented
    // or dismissed.
    reviews: (n.latestReviews?.nodes ?? [])
      .filter((r) => r?.author?.login && r.state)
      .map((r) => ({ author: r.author.login, state: r.state.toLowerCase() })),
    ci: rollup ? (ROLLUP[rollup.state] ?? null) : null,
    checks: (rollup?.contexts?.nodes ?? []).map(check),
  };
}

const MERGEABLE = { MERGEABLE: "mergeable", CONFLICTING: "conflicting" };

const ROLLUP = {
  SUCCESS: "passing",
  FAILURE: "failing",
  ERROR: "failing",
  PENDING: "pending",
  EXPECTED: "pending",
};

const CONCLUSION = {
  SUCCESS: "passing",
  NEUTRAL: "passing",
  SKIPPED: "skipped",
  STALE: "skipped",
};

function check(c) {
  if (c.__typename === "StatusContext")
    return { name: c.context, state: ROLLUP[c.state] ?? "pending" };
  if (c.status !== "COMPLETED") return { name: c.name, state: "pending" };
  return { name: c.name, state: CONCLUSION[c.conclusion] ?? "failing" };
}

/** Where a PR's details are cached: `owner/name#number`. */
export const detailKey = (repo, number) => `${repo.owner}/${repo.name}#${number}`;

// Deployed events read back for the review app: the last one with a URL wins.
const MAX_DEPLOYMENTS = 10;
const MAX_DETAIL_CHECKS = 100;

const DETAIL_FIELDS = `commits(last: 1) { nodes { commit { statusCheckRollup {
    contexts(first: ${MAX_DETAIL_CHECKS}) { nodes {
      __typename
      ... on CheckRun { name status conclusion detailsUrl }
      ... on StatusContext { context state targetUrl }
    } } } } } }
  timelineItems(itemTypes: [DEPLOYED_EVENT], last: ${MAX_DEPLOYMENTS}) { nodes {
    ... on DeployedEvent { deployment { latestStatus { environmentUrl } } } } }`.replace(
  /\s+/g,
  " ",
);

/** One aliased PR node per lookup. */
export function detailsQuery(lookups) {
  const prs = lookups.map(
    ({ id }, i) => `p${i}: node(id: ${str(id)}) { ... on PullRequest { ${DETAIL_FIELDS} } }`,
  );
  return `query { rateLimit { remaining resetAt } ${prs.join(" ")} }`;
}

/** gh's answer to detailsQuery(lookups), as
 *  { details: { [detailKey]: { checks, reviewApp } }, rateLimit, failure }.
 *  checks: [{ name, state, url }], state one of failed, cancelled, pending,
 *  passed, skipped; url null when the check has no link. A PR node that
 *  didn't come back is left out, so the cache keeps what it had. */
export function parseDetails({ code, stdout, stderr }, lookups) {
  let data = null;
  try {
    data = JSON.parse(stdout)?.data ?? null;
  } catch {}
  if (!data) return { details: {}, rateLimit: null, failure: ghFailure(code, stderr) };
  const details = {};
  lookups.forEach(({ key }, i) => {
    const n = data[`p${i}`];
    if (!n) return;
    const contexts = n.commits?.nodes?.[0]?.commit?.statusCheckRollup?.contexts?.nodes ?? [];
    const urls = (n.timelineItems?.nodes ?? [])
      .map((e) => e?.deployment?.latestStatus?.environmentUrl)
      .filter(Boolean);
    details[key] = { checks: contexts.map(linkedCheck), reviewApp: urls.at(-1) ?? null };
  });
  const limit = data.rateLimit;
  return {
    details,
    rateLimit: limit ? { remaining: limit.remaining, resetAt: Date.parse(limit.resetAt) } : null,
    failure: null,
  };
}

const STATUS = { SUCCESS: "passed", FAILURE: "failed", ERROR: "failed" };
const RUN = { SUCCESS: "passed", NEUTRAL: "passed", SKIPPED: "skipped", STALE: "skipped" };

function linkedCheck(c) {
  if (c.__typename === "StatusContext")
    return { name: c.context, state: STATUS[c.state] ?? "pending", url: c.targetUrl || null };
  const state =
    c.status !== "COMPLETED"
      ? "pending"
      : c.conclusion === "CANCELLED"
        ? "cancelled"
        : (RUN[c.conclusion] ?? "failed");
  return { name: c.name, state, url: c.detailsUrl || null };
}

/** Why gh gave no data: rate limited, not logged in, offline, or unexpected. */
function ghFailure(code, stderr = "") {
  const text = stderr.trim() || `gh exited ${code} with no answer`;
  if (/rate limit/i.test(text)) return { kind: "rate_limited", message: text };
  if (/gh auth login|not logged in|authentication/i.test(text))
    return { kind: "not_logged_in", message: text };
  if (/dial tcp|could not resolve|connection|timeout|network|no such host/i.test(text))
    return { kind: "network", message: text };
  return { kind: "unexpected", message: text };
}

/** `gh api graphql -f query=<text>`'s arguments. */
const graphqlArgs = (query) => ["api", "graphql", "-f", `query=${query}`];

/** What gh, run with a project environment, answered: { data, failure },
 *  one of them null. The shell gh runs under exits 127 when gh isn't on the
 *  project environment's PATH. */
function projectAnswer({ code, stdout, stderr = "" }) {
  let data = null;
  try {
    data = JSON.parse(stdout)?.data ?? null;
  } catch {}
  if (data) return { data, failure: null };
  return { data, failure: code === 127 ? ghMissing(stderr.trim()) : ghFailure(code, stderr) };
}

// An issue node as an Assigned: open and to do, or closed and done.
const issueOf = (key, n, closed) => ({
  key,
  title: n.title ?? "",
  status: closed ? "Closed" : "Open",
  statusType: closed ? null : "todo",
  statusPosition: null,
  category: closed ? "done" : "todo",
  url: n.url ?? null,
  updated: Date.parse(n.updatedAt) || 0,
  priority: null,
  epic: n.milestone?.title ?? null,
  type: null,
  assignee:
    (n.assignees?.nodes ?? [])
      .map((a) => a?.login)
      .filter(Boolean)
      .join(", ") || null,
  author: n.author?.login ?? null,
  labels: (n.labels?.nodes ?? [])
    .filter((l) => typeof l?.name === "string")
    .map((l) => ({
      name: l.name,
      color: /^[0-9a-f]{6}$/i.test(l.color ?? "") ? `#${l.color}` : null,
    })),
});

/** The Issues tab's key lookup, as gh's arguments: the repo's issue
 *  `#<number>`, whoever it's assigned to, gh run like accountArgs. */
export const lookupArgs = (repo, key) =>
  graphqlArgs(
    `query { repository(owner: ${str(repo.owner)}, name: ${str(repo.name)}) { issue(number: ${Number(key.slice(1))}) { number title url updatedAt state milestone { title } ${ISSUE_PEOPLE} } } }`,
  );

// GitHub's answer for a number with no issue, or a pull request's.
const NO_ISSUE = /could not resolve to an issue/i;

/** gh's answer to the lookup, as { issue: Assigned | null, failure }: the
 *  issue as parseAssigned gives it, Closed when it is; null when the repo has
 *  no issue with that number. An answer without data is a failure, never
 *  "not found". */
export function parseLookup(result, key) {
  const { data, failure } = projectAnswer(result);
  if (!data?.repository) {
    if (NO_ISSUE.test(result.stderr ?? "")) return { issue: null, failure: null };
    return { issue: null, failure: failure ?? ghFailure(result.code, result.stderr) };
  }
  const n = data.repository.issue;
  if (!n) return { issue: null, failure: null };
  return { issue: issueOf(key, n, n.state === "CLOSED"), failure: null };
}

/** The Pull requests tab's PR searches, one per PR group, named as gh dash
 *  lists pull requests: { key, name, filter }, filter the search words gh dash
 *  uses. */
export const PR_TABS = [
  { key: "mine", name: "My Pull Requests", filter: "is:open author:@me" },
  { key: "review", name: "Needs My Review", filter: "is:open review-requested:@me" },
  { key: "involved", name: "Involved", filter: "is:open involves:@me -author:@me" },
];

/** How many PRs a PR group lists, as gh dash. */
export const MAX_PULLS = 20;

/** How many issues or PRs each of an account's searches reads, GitHub's most
 *  for one page: every repo's assigned issues and every PR search are cut from
 *  them, so an account with more open than this loses the oldest. */
export const MAX_SEARCH = 100;

// An issue's people and labels: the first few, as a PR's.
const ISSUE_PEOPLE = `author { login } assignees(first: ${MAX_ASSIGNEES}) { nodes { login } } labels(first: ${MAX_LABELS}) { nodes { name color } }`;

const ISSUE_FIELDS = `number title url updatedAt milestone { title } ${ISSUE_PEOPLE} repository { nameWithOwner }`;

const PULL_FIELDS = `number title url isDraft isCrossRepository headRefName additions
  deletions createdAt updatedAt author { login } repository { nameWithOwner }`.replace(/\s+/g, " ");

const searchPart = (alias, words, fields, first = MAX_SEARCH) =>
  `${alias}: search(query: ${str(`${words} sort:updated-desc`)}, type: ISSUE, first: ${first}) { nodes { ${fields} } }`;

// Where a PR search's CI and review come back: its search again, cut to the
// first MAX_PULLS. On all MAX_SEARCH PRs they'd cost 15 GitHub points a call
// instead of 1, on these 3 (#162).
const ciAlias = (tab) => `${tab}Ci`;

/** A GitHub account's lists call, as gh's arguments: whether each of `repos`
 *  has issues, the open issues assigned to the gh user in every repository,
 *  and each PR search in every repository, newest update first. Their CI and
 *  review come from ciArgs, one call per PR search beside this one: in one
 *  query the 7 searches took 9 to 11 s, past GitHub's 10 s, which answers
 *  HTTP 502 (#193). gh runs with a project environment (project-env.js
 *  underEnv), so a GH_TOKEN or GH_CONFIG_DIR it sets picks the account; the
 *  projects that share one share the calls. */
export const accountArgs = (repos) =>
  graphqlArgs(
    [
      "query { rateLimit { remaining resetAt }",
      ...repos.map(
        (repo, i) =>
          `r${i}: repository(owner: ${str(repo.owner)}, name: ${str(repo.name)}) { hasIssuesEnabled }`,
      ),
      searchPart("assigned", "is:issue is:open assignee:@me", `... on Issue { ${ISSUE_FIELDS} }`),
      ...PR_TABS.map((t) =>
        searchPart(t.key, `is:pr ${t.filter}`, `... on PullRequest { ${PULL_FIELDS} }`),
      ),
      "}",
    ].join(" "),
  );

/** A PR search's CI and review call, as gh's arguments: the search again, on
 *  its first MAX_PULLS (ciAlias), gh run like accountArgs. */
export const ciArgs = (tab) => {
  const t = PR_TABS.find((p) => p.key === tab);
  return graphqlArgs(
    `query { ${searchPart(
      ciAlias(t.key),
      `is:pr ${t.filter}`,
      `... on PullRequest { number repository { nameWithOwner } ${REVIEW_FIELDS} }`,
      MAX_PULLS,
    )} }`,
  );
};

const repoName = (repo) => `${repo.owner}/${repo.name}`.toLowerCase();

const pullRow = (n, facts) => ({
  number: n.number,
  title: n.title ?? "",
  url: n.url ?? null,
  author: n.author?.login ?? null,
  repo: n.repository?.nameWithOwner ?? null,
  branch: n.headRefName ?? null,
  fork: Boolean(n.isCrossRepository),
  draft: Boolean(n.isDraft),
  additions: n.additions ?? 0,
  deletions: n.deletions ?? 0,
  created: Date.parse(n.createdAt) || null,
  updated: Date.parse(n.updatedAt) || 0,
  facts: facts.get(pullId(n)) ?? null,
});

const pullId = (n) => `${n.repository?.nameWithOwner?.toLowerCase()}#${n.number}`;

// A PR search's CI and review, by pullId; none when GitHub left them out.
function factsOf(data, tab) {
  const nodes = data[ciAlias(tab)]?.nodes ?? [];
  return new Map(
    nodes.filter((n) => typeof n?.number === "number").map((n) => [pullId(n), reviewFacts(n)]),
  );
}

/** gh's answer to an account's call, as { enabled, issues, pulls, rateLimit,
 *  failure }, read by repo with assignedOf and pullsOf. enabled:
 *  { [owner/name, lowercase]: boolean }, whether each of `repos` has issues;
 *  a repo that didn't come back has none. issues: [{ repo, issue: Assigned }],
 *  most recently updated first, Assigned { key: "#<number>", title, status,
 *  statusType, statusPosition, category, url, updated, priority, epic },
 *  updated in ms: every issue listed is open, its status type "todo", its
 *  position null, epic the milestone's title, priority always null, since
 *  GitHub has none. pulls: { [PR search]: PullRow[] }, PullRow { number, title,
 *  url, author, repo: "owner/name", branch, fork, draft, additions,
 *  deletions, created, updated, facts }, created and updated in ms, created
 *  null when GitHub didn't say, author null for a deleted
 *  account, fork whether the head branch lives in another repository, facts
 *  its CI and review as a branch's PR has them ({ decision, mergeable,
 *  assignees, labels, requested, requestedOfMe, threads, reviews, ci,
 *  checks }), null past the search's
 *  first MAX_PULLS or when GitHub left them out: no failure. `ci` are gh's
 *  answers to the ciArgs calls; one that failed leaves its PRs without
 *  facts, no failure either. An answer without data, or with a search left
 *  out, is a failure, with the rest null, never "no issues" or "no PRs". */
export function parseAccount(result, repos, ci = []) {
  const none = { enabled: null, issues: null, pulls: null, rateLimit: null };
  const { data, failure } = projectAnswer(result);
  if (failure) return { ...none, failure };
  const searches = ["assigned", ...PR_TABS.map((t) => t.key)];
  const missing = searches.find((s) => !Array.isArray(data[s]?.nodes));
  if (missing)
    return { ...none, failure: ghFailure(result.code, result.stderr || `gh left ${missing} out`) };
  const listed = (search) => data[search].nodes.filter((n) => typeof n?.number === "number");
  const limit = data.rateLimit;
  const ciData = Object.assign({}, ...ci.map((r) => projectAnswer(r).data));
  return {
    enabled: Object.fromEntries(
      repos.map((repo, i) => [repoName(repo), Boolean(data[`r${i}`]?.hasIssuesEnabled)]),
    ),
    issues: listed("assigned").map((n) => ({
      repo: n.repository?.nameWithOwner ?? null,
      issue: issueOf(`#${n.number}`, n, false),
    })),
    pulls: Object.fromEntries(
      PR_TABS.map((t) => {
        const facts = factsOf(ciData, t.key);
        return [t.key, listed(t.key).map((n) => pullRow(n, facts))];
      }),
    ),
    rateLimit: limit ? { remaining: limit.remaining, resetAt: Date.parse(limit.resetAt) } : null,
    failure: null,
  };
}

// A repo, or a project's repos (its own and its nested ones'), as a list.
const listOf = (repos) => [repos].flat();
const inRepo = (name, repos) => listOf(repos).some((r) => name?.toLowerCase() === repoName(r));

/** The assigned issues of a repo, or of a project's repos, from its
 *  account's answer (parseAccount), as the cache keeps them:
 *  { enabled, issues: Assigned[] }, enabled when any of them has issues. */
export const assignedOf = (account, repos) => ({
  enabled: listOf(repos).some((r) => account.enabled[repoName(r)]),
  issues: account.issues
    .filter((i) => inRepo(i.repo, repos))
    .map((i) => i.issue)
    .slice(0, MAX_ASSIGNED),
});

/** A PR search's PRs from its account's answer, in a repo, in a project's
 *  repos (a list) or in every repository (null), as many as its PR group
 *  lists. */
export const pullsOf = (account, tab, repos) =>
  (repos ? account.pulls[tab].filter((p) => inRepo(p.repo, repos)) : account.pulls[tab]).slice(
    0,
    MAX_PULLS,
  );

/** gh couldn't start: not installed, so GitHub isn't configured. */
export const ghMissing = (message) => ({ kind: "not_configured", message });

// PRs read back per issue key: past this many, the newest ones.
const MAX_LINKED = 10;

/** One aliased search per issue key, in its repositories: open, merged and
 *  closed PRs mentioning the key, newest first. */
export function linkedQuery(lookups) {
  const parts = lookups.map(({ key, repos }, i) => {
    const q = [
      `"${key}"`,
      "is:pr",
      "sort:updated-desc",
      ...repos.map((r) => `repo:${r.owner}/${r.name}`),
    ];
    return `k${i}: search(query: ${str(q.join(" "))}, type: ISSUE, first: ${MAX_LINKED}) { nodes { ... on PullRequest { title headRefName headRepositoryOwner { login } repository { name owner { login } } } } }`;
  });
  return `query { rateLimit { remaining resetAt } ${parts.join(" ")} }`;
}

/** gh's answer to linkedQuery(lookups): each key's PRs as their head
 *  branches, { repo, branch }, only those whose title or branch carries the
 *  key (a search also matches a body that only mentions it, or a key that
 *  merely starts the same) and whose branch is in the repository itself (a
 *  fork's isn't looked up). A key whose search didn't come back is left out,
 *  so the cache keeps what it had. */
export function parseLinked({ code, stdout, stderr }, lookups) {
  let data = null;
  try {
    data = JSON.parse(stdout)?.data ?? null;
  } catch {}
  if (!data) return { linked: {}, rateLimit: null, failure: ghFailure(code, stderr) };
  const linked = {};
  lookups.forEach(({ key }, i) => {
    const found = data[`k${i}`];
    if (!found) return;
    const carries = (text) => keyWordsOf(text ?? "").includes(key);
    const heads = [];
    for (const n of found.nodes ?? []) {
      const owner = n?.repository?.owner?.login;
      if (!owner || !n.headRefName) continue;
      if (n.headRepositoryOwner?.login?.toLowerCase() !== owner.toLowerCase()) continue;
      if (!carries(n.title) && !carries(n.headRefName)) continue;
      const repo = { owner, name: n.repository.name };
      if (heads.some((h) => h.branch === n.headRefName && prKey(h.repo, "") === prKey(repo, "")))
        continue;
      heads.push({ repo, branch: n.headRefName });
    }
    linked[key] = heads;
  });
  const limit = data.rateLimit;
  return {
    linked,
    rateLimit: limit ? { remaining: limit.remaining, resetAt: Date.parse(limit.resetAt) } : null,
    failure: null,
  };
}
