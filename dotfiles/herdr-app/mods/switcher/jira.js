// Jira through acli: the calls a refresh makes for one credential set, and
// their answers as issues and prefixes. Pure: the I/O module runs acli with
// these arguments and the project environment (project-env.js underEnv).
//
//   searchArgs(keys)                 one search for every key
//   PROJECT_LIST                     every project's key, for issue prefixes
//   AUTH_STATUS                      asked after a failed project list, and
//                                    before a search, for the site
//   parseSite(result)                -> "https://<site>" | null
//   parseIssues(result, keys, site)  -> { issues: { [key]: Issue | null }, failure }
//   ASSIGNED                         the Issues tab's search: my open issues
//   parseAssigned(result, site)      -> { enabled, issues: Assigned[] | null, failure }
//   parseLookup(result, key, site)   -> { issue: Assigned | null, failure }, the
//                                    popup's key lookup, searched with searchArgs
//   parsePrefixes(result)            -> { prefixes: string[] | null, failure }
//   afterAuthStatus(failure, result) -> failure
//   acliFailed(result)               -> failure
//
// result   exec's { code, stdout, stderr }
// Issue    { title, status, statusType, statusPosition, category, url,
//          priority, epic }
//          statusType: "started" | "todo", null when done; statusPosition:
//          always null; category: "todo" | "in_progress" | "done" | null;
//          priority: "urgent" | "high" | "medium" | "low" | null; epic:
//          always null (acli refuses `parent`); type, assignee, author (the
//          reporter) and labels as linear.js has them, labels uncoloured
// failure  { kind, message }, kind: not_configured, not_logged_in, network,
//          rate_limited or unexpected; null on success

import { MAX_ASSIGNED } from "./project-env.js";

/** Keys are only letters, digits and a dash, so they go in the JQL unquoted.
 *  The limit is always passed: acli's default page stops at 30. acli refuses
 *  `parent` in --fields, so an issue's epic (or parent) is null; it refuses
 *  `updated` and `created` too. */
export const searchArgs = (keys) => [
  "jira",
  "workitem",
  "search",
  "--jql",
  `key in (${keys.join(", ")})`,
  "--fields",
  "key,summary,status,priority,issuetype,assignee,reporter,labels",
  "--limit",
  String(keys.length),
  "--json",
];

/** Never `--recent`, which stops at the 20 projects viewed last. */
export const PROJECT_LIST = ["jira", "project", "list", "--paginate", "--json"];

export const AUTH_STATUS = ["jira", "auth", "status"];

/** How long an acli call may take. acli seems to retry a request that hangs
 *  after 30 s, herdr-app's default `exec` timeout, so this leaves room for
 *  two retries (#199). */
export const TIMEOUT = 90_000;

const CATEGORY = { new: "todo", indeterminate: "in_progress", done: "done" };

// Jira's default priority names on the Issues tab's scale; any other name
// has none.
const PRIORITY = {
  Highest: "urgent",
  High: "high",
  Medium: "medium",
  Low: "low",
  Lowest: "low",
};

// Jira's status categories have no triage or backlog, and no workflow order.
const STATUS_TYPE = { new: "todo", indeterminate: "started" };

/** The site `auth status` names, where people open issues. acli doesn't go
 *  to the network for it. */
export function parseSite(result) {
  if (result.code !== 0) return null;
  const host = result.stdout.match(/^\s*Site:\s*(\S+)\s*$/m)?.[1];
  if (!host) return null;
  return /^\w+:\/\//.test(host) ? host.replace(/\/+$/, "") : `https://${host}`;
}

/** Jira leaves out the keys it doesn't have or the user can't see: those
 *  are not found. An answer that doesn't parse is a failure, never "not found".
 *  Issue URLs go on `site` (parseSite); without it, on the host of the API
 *  link, which on Jira Cloud is an internal one people can't open. */
export function parseIssues(result, keys, site = null) {
  if (result.code !== 0) return { issues: {}, failure: acliFailed(result) };
  const items = parseList(result.stdout);
  if (!items) return { issues: {}, failure: unparsable(result.stdout) };
  const found = new Map();
  for (const item of items) {
    const issue = issueOf(item, site);
    if (issue) found.set(issue.key, issue.fields);
  }
  return { issues: Object.fromEntries(keys.map((k) => [k, found.get(k) ?? null])), failure: null };
}

/** One work item as { key, fields: Issue }, or null when it isn't one. */
function issueOf(item, site) {
  if (typeof item?.key !== "string" || !item.fields) return null;
  const key = item.key.toUpperCase();
  const status = item.fields.status ?? {};
  const base =
    site ?? (typeof item.self === "string" ? item.self.match(/^(\w+:\/\/[^/]+)\//)?.[1] : null);
  return {
    key,
    fields: {
      title: item.fields.summary ?? "",
      status: status.name ?? null,
      statusType: STATUS_TYPE[status.statusCategory?.key] ?? null,
      statusPosition: null,
      category: CATEGORY[status.statusCategory?.key] ?? null,
      url: base ? `${base}/browse/${key}` : null,
      priority: PRIORITY[item.fields.priority?.name] ?? null,
      epic: null,
      type: item.fields.issuetype?.name ?? null,
      assignee: item.fields.assignee?.displayName ?? null,
      author: item.fields.reporter?.displayName ?? null,
      labels: (item.fields.labels ?? [])
        .filter((l) => typeof l === "string")
        .map((name) => ({ name, color: null })),
    },
  };
}

/** The Issues tab's Jira call: my open issues, most recently updated
 *  first, one page of acli's search. acli refuses `updated` in --fields, so
 *  the order is the only trace of it. The limit is always passed: acli's
 *  default page stops at 30. */
export const ASSIGNED = [
  "jira",
  "workitem",
  "search",
  "--jql",
  "assignee = currentUser() AND statusCategory != Done ORDER BY updated DESC",
  "--fields",
  "key,summary,status,priority,issuetype,assignee,reporter,labels",
  "--limit",
  String(MAX_ASSIGNED),
  "--json",
];

/** acli's answer to the assigned search, as { enabled, issues: Assigned[],
 *  failure }. Assigned: Issue with its `key` and `updated` (ms), here 0: the
 *  issues keep the search's order, most recently updated first. A project
 *  only calls Jira when acli is in its environment, so Jira is always
 *  enabled. A failure, or an answer that doesn't parse, has enabled and
 *  issues null, never "no issues". Links go on `site` as in parseIssues. */
export function parseAssigned(result, site = null) {
  const failure = (f) => ({ enabled: null, issues: null, failure: f });
  if (result.code !== 0) return failure(acliFailed(result));
  const items = parseList(result.stdout);
  if (!items) return failure(unparsable(result.stdout));
  const issues = [];
  for (const item of items) {
    const issue = issueOf(item, site);
    if (issue) issues.push({ key: issue.key, ...issue.fields, updated: 0 });
  }
  return { enabled: true, issues, failure: null };
}

// Jira refuses JQL naming a key it doesn't have, rather than finding nothing:
// "An issue with key ... does not exist", "The issue key ... is invalid".
const NO_KEY = /does not exist|issue key .* is invalid/i;

/** acli's answer to searchArgs([key]), the Issues tab's key lookup, as
 *  { issue: Assigned | null, failure }: null when Jira has no such issue, or
 *  the user can't see it. `updated` is 0: the search doesn't ask for it. */
export function parseLookup(result, key, site = null) {
  if (result.code !== 0 && NO_KEY.test(result.stderr ?? "")) return { issue: null, failure: null };
  const out = parseIssues(result, [key], site);
  if (out.failure) return { issue: null, failure: out.failure };
  const fields = out.issues[key];
  return { issue: fields ? { key, ...fields, updated: 0 } : null, failure: null };
}

/** The top-level `key` of every project acli lists, uppercased. */
export function parsePrefixes(result) {
  if (result.code !== 0) return { prefixes: null, failure: acliFailed(result) };
  const items = parseList(result.stdout);
  if (!items?.every((p) => typeof p?.key === "string"))
    return { prefixes: null, failure: unparsable(result.stdout) };
  return { prefixes: [...new Set(items.map((p) => p.key.toUpperCase()))].sort(), failure: null };
}

/** `project list` only says "failed to list projects" when it fails, so acli
 *  is asked whether the login is what's missing. */
export function afterAuthStatus(listing, result) {
  if (listing.kind !== "unexpected" || result.code === 0) return listing;
  for (const text of [result.stderr, result.stdout]) {
    const f = acliFailed({ code: result.code, stdout: "", stderr: text });
    if (f.kind === "not_logged_in" || f.kind === "network") return f;
    // All acli says with no network: it checks the login with Atlassian.
    if (f.message === "acli: failed to retrieve authenticated status")
      return { kind: "network", message: f.message };
  }
  return listing;
}

/** Why a call that exited non-zero failed, from acli's first stderr line.
 *  The shell acli runs under exits 127 when acli isn't on the project
 *  environment's PATH. */
export function acliFailed({ code, stderr = "" }) {
  const first = stderr.trim().split("\n")[0] ?? "";
  const message = `acli: ${first.replace(/^✗ Error: /, "") || `exited ${code}`}`;
  if (code === 127) return { kind: "not_configured", message };
  if (/unauthorized|auth login/i.test(stderr)) return { kind: "not_logged_in", message };
  if (/\b429\b|too many requests|rate limit/i.test(stderr))
    return { kind: "rate_limited", message };
  // With no network acli fails to parse the JQL, since it checks it with Jira.
  if (/failed to parse JQL|dial tcp|no such host|connection|timeout/i.test(stderr))
    return { kind: "network", message };
  return { kind: "unexpected", message };
}

function parseList(text) {
  try {
    const data = JSON.parse(text);
    return Array.isArray(data) ? data : null;
  } catch {
    return null;
  }
}

// Includes an answer cut at exec's 8 MiB, which exits 0.
const unparsable = (text) => ({
  kind: "unexpected",
  message: `acli: answer didn't parse (${text.length} bytes)`,
});
