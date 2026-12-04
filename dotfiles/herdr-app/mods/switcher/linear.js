// Linear through its GraphQL API: the requests a refresh makes for one
// credential set, and their answers as issues and prefixes. Pure: the I/O
// module runs `fetch(ENDPOINT, init)` and hands back `{ status, body }`.
//
//   issuesInit(apiKey, keys)     one POST for every key, grouped by team
//   bothInit(apiKey, keys)       one POST for every key and my assigned issues
//   parseBoth(answer, keys)      -> { issues, assigned: { enabled, issues }, failure }
//   teamsInit(apiKey, after)     one page of teams, after the cursor or first
//   parseIssues(answer, keys)    -> { issues: { [key]: Issue | null }, failure }
//   parseTeams(answer)           -> { prefixes: string[] | null, next, failure }
//   fetchRejected(error)         -> failure
//
// answer   { status, body }, body: the response's text
// next     the cursor of the next page of teams, null on the last one
// Issue    { title, status, statusType, statusPosition, statusColor,
//          category, url, priority, epic }
//          statusType: "started" | "todo" | "triage" | "backlog", null when
//          done; statusPosition: the state's place in its team's workflow,
//          or null; statusColor: the state's `#rrggbb`, or null;
//          category: "todo" | "in_progress" | "done" | null;
//          priority: "urgent" | "high" | "medium" | "low" | null; epic:
//          the issue's Linear project's name, or null; type: the issue's
//          kind (Jira's issue type), null on Linear, which has none;
//          assignee, author: display names, or null; labels: [{ name,
//          color }], color a `#rrggbb` or null; updated: ms, or null
// failure  { kind, message }, kind: not_logged_in, network, rate_limited or
//          unexpected; null on success
//
// The key goes only in the Authorization header, as it is (no `Bearer`):
// never in a process's arguments, never on disk.

import { MAX_ASSIGNED } from "./project-env.js";

export const ENDPOINT = "https://api.linear.app/graphql";

const init = (apiKey, payload) => ({
  method: "POST",
  headers: { "Content-Type": "application/json", Authorization: apiKey },
  body: JSON.stringify(payload),
});

// What both calls ask of an issue.
const ISSUE_FIELDS =
  "title url updatedAt state { name type position color } priority project { name } assignee { displayName } creator { displayName } labels(first: 10) { nodes { name color } }";

const ISSUES = `query Issues($filter: IssueFilter!, $first: Int!) { issues(filter: $filter, first: $first) { nodes { identifier ${ISSUE_FIELDS} } } }`;

/** One filter per team in a single `issues` connection. Each spells out its
 *  `and`: inside an `or`, Linear matches a bare `{ team, number }` on either
 *  field. `first` covers every key, since the default page stops at 50. */
export const issuesInit = (apiKey, keys) =>
  init(apiKey, { query: ISSUES, variables: { first: keys.length, filter: keysFilter(keys) } });

function keysFilter(keys) {
  const teams = new Map();
  for (const key of keys) {
    const m = key.match(/^(.+)-(\d+)$/);
    if (!m) continue;
    if (!teams.has(m[1])) teams.set(m[1], new Set());
    teams.get(m[1]).add(Number(m[2]));
  }
  const or = [...teams.keys()].sort().map((team) => ({
    and: [
      { team: { key: { eqIgnoreCase: team } } },
      { number: { in: [...teams.get(team)].sort((a, b) => a - b) } },
    ],
  }));
  return { or };
}

// `includeArchived` stays at its default, false; 250 is Linear's largest page.
const TEAMS =
  "query Teams($after: String) { teams(first: 250, after: $after) { nodes { key } pageInfo { hasNextPage endCursor } } }";

export const teamsInit = (apiKey, after) =>
  init(apiKey, { query: TEAMS, variables: { after: after ?? null } });

// Without `branchName`: the branch comes from the project's convention.
const ASSIGNED = `query Assigned($filter: IssueFilter!, $first: Int!) { viewer { assignedIssues(first: $first, orderBy: updatedAt, filter: $filter) { nodes { identifier ${ISSUE_FIELDS} } } } }`;

/** The Issues tab's Linear call: the open issues assigned to the key's
 *  user, most recently updated first. */
export const assignedInit = (apiKey) =>
  init(apiKey, { query: ASSIGNED, variables: { first: MAX_ASSIGNED, filter: OPEN } });

const OPEN = { state: { type: { nin: ["completed", "canceled"] } } };

const BOTH = `query Both($filter: IssueFilter!, $first: Int!, $mine: IssueFilter!, $most: Int!) { issues(filter: $filter, first: $first) { nodes { identifier ${ISSUE_FIELDS} } } viewer { assignedIssues(first: $most, orderBy: updatedAt, filter: $mine) { nodes { identifier ${ISSUE_FIELDS} } } } }`;

/** A credential set's one call: the issues with these keys (issuesInit) and
 *  the assigned issues (assignedInit), in one POST. With no key it is the
 *  assigned issues call. */
export const bothInit = (apiKey, keys) =>
  keys.length
    ? init(apiKey, {
        query: BOTH,
        variables: {
          first: keys.length,
          filter: keysFilter(keys),
          most: MAX_ASSIGNED,
          mine: OPEN,
        },
      })
    : assignedInit(apiKey);

const STATUS_TYPE = { started: "started", unstarted: "todo", triage: "triage", backlog: "backlog" };

/** What an issue carries of its state: its name, type, position and colour. */
const stateOf = (s) => ({
  status: s?.name ?? null,
  statusType: STATUS_TYPE[s?.type] ?? null,
  statusPosition: typeof s?.position === "number" ? s.position : null,
  statusColor: /^#[0-9a-f]{6}$/i.test(s?.color ?? "") ? s.color : null,
});

const CATEGORY = {
  triage: "todo",
  backlog: "todo",
  unstarted: "todo",
  started: "in_progress",
  completed: "done",
  canceled: "done",
  duplicate: "done",
};

// Linear's priority, 0 (none) to 4, on the Issues tab's scale.
const PRIORITY = { 1: "urgent", 2: "high", 3: "medium", 4: "low" };

// An issue node's ISSUE_FIELDS, as an Issue.
const issueOf = (node) => ({
  title: node.title ?? "",
  ...stateOf(node.state),
  category: CATEGORY[node.state?.type] ?? null,
  url: node.url ?? null,
  priority: PRIORITY[node.priority] ?? null,
  epic: node.project?.name ?? null,
  type: null,
  assignee: node.assignee?.displayName ?? null,
  author: node.creator?.displayName ?? null,
  labels: labelsOf(node.labels?.nodes),
  updated: Date.parse(node.updatedAt) || null,
});

// Labels as { name, color }, a colour only when it's `#rrggbb`.
const labelsOf = (nodes) =>
  (Array.isArray(nodes) ? nodes : [])
    .filter((l) => typeof l?.name === "string")
    .map((l) => ({ name: l.name, color: /^#[0-9a-f]{6}$/i.test(l.color ?? "") ? l.color : null }));

/** The keys asked for, each an issue or null (not found). An answer that
 *  doesn't parse is a failure, never "not found". */
export function parseIssues(answer, keys) {
  const { data, failure } = graphql(answer);
  if (failure) return { issues: {}, failure };
  const nodes = data?.issues?.nodes;
  if (!Array.isArray(nodes)) return { issues: {}, failure: unparsable(answer.body) };
  const found = new Map();
  for (const node of nodes) {
    if (typeof node?.identifier !== "string") continue;
    found.set(node.identifier.toUpperCase(), issueOf(node));
  }
  return { issues: Object.fromEntries(keys.map((k) => [k, found.get(k) ?? null])), failure: null };
}

/** The answer to the assigned issues call, as { enabled, issues, failure },
 *  the issues as github.js parseAssigned gives them, `updated` in ms.
 *  Linear has no switch for issues: a call that worked is always enabled.
 *  An answer that doesn't parse is a failure, with enabled and issues null,
 *  never "no issues". */
export function parseAssigned(answer) {
  const { data, failure } = graphql(answer);
  const nodes = data?.viewer?.assignedIssues?.nodes;
  if (failure || !Array.isArray(nodes))
    return { enabled: null, issues: null, failure: failure ?? unparsable(answer.body) };
  const issues = nodes
    .filter((n) => typeof n?.identifier === "string")
    .map((n) => ({
      key: n.identifier.toUpperCase(),
      ...issueOf(n),
      updated: Date.parse(n.updatedAt) || 0,
    }));
  return { enabled: true, issues, failure: null };
}

/** The answer to bothInit(apiKey, keys), as { issues, assigned: { enabled,
 *  issues }, failure }: what parseIssues and parseAssigned give, with one
 *  failure for both, since any GraphQL error fails the whole call. With no
 *  key, no issue was asked for. */
export function parseBoth(answer, keys) {
  const assigned = parseAssigned(answer);
  const found = keys.length ? parseIssues(answer, keys) : { issues: {}, failure: null };
  const failure = assigned.failure ?? found.failure;
  return {
    issues: failure ? {} : found.issues,
    assigned: failure
      ? { enabled: null, issues: null }
      : { enabled: assigned.enabled, issues: assigned.issues },
    failure,
  };
}

/** One page of team keys, uppercased, and the cursor of the next page. */
export function parseTeams(answer) {
  const { data, failure } = graphql(answer);
  if (failure) return { prefixes: null, next: null, failure };
  const teams = data?.teams;
  if (!Array.isArray(teams?.nodes) || !teams.nodes.every((t) => typeof t?.key === "string"))
    return { prefixes: null, next: null, failure: unparsable(answer.body) };
  const info = teams.pageInfo ?? {};
  return {
    prefixes: [...new Set(teams.nodes.map((t) => t.key.toUpperCase()))].sort(),
    next: info.hasNextPage && info.endCursor ? info.endCursor : null,
    failure: null,
  };
}

/** A fetch that rejects: no host, no network, or the 30 s cut-off. */
export const fetchRejected = (e) => ({
  kind: "network",
  message: `Linear: ${e?.message ?? e}`,
});

// The `data` of an answer, or why the call failed. Any GraphQL error fails
// the whole call: each request asks for one field, with nothing partial to
// keep. fetch shows no headers, so a 429 can't say when to come back.
function graphql({ status, body }) {
  let parsed = null;
  try {
    parsed = JSON.parse(body);
  } catch {}
  const err = Array.isArray(parsed?.errors) ? parsed.errors[0] : null;
  const code = err?.extensions?.code;
  const said = (fallback) => `Linear: ${err?.message ?? fallback}`;
  if (status === 429 || code === "RATELIMITED")
    return { data: null, failure: { kind: "rate_limited", message: said("HTTP 429") } };
  if (status === 401 || code === "AUTHENTICATION_ERROR")
    return { data: null, failure: { kind: "not_logged_in", message: said("HTTP 401") } };
  if (err) return { data: null, failure: { kind: "unexpected", message: said("") } };
  if (status < 200 || status >= 300)
    return { data: null, failure: { kind: "unexpected", message: `Linear: HTTP ${status}` } };
  if (!parsed) return { data: null, failure: unparsable(body) };
  return { data: parsed.data ?? null, failure: null };
}

// Includes an answer cut short.
const unparsable = (text) => ({
  kind: "unexpected",
  message: `Linear: answer didn't parse (${text.length} bytes)`,
});
