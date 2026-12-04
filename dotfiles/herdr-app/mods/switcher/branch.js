// Branch names for an issue's worktree. Pure.
//
//   branchPrompt({ branches, login, email, issue }) -> the model's prompt
//   readProposal(answer, { login, issue })   -> { branch, note }
//   fallbackProposal({ login, issue }, why)  -> { branch, note }
//   fallbackBranch({ login, key, title })    -> "<login>/<key lowercased>/<slug>"
//   refusal(name)                            -> why git refuses it, or null
//
// A proposal's note says why it is the fallback, and is null when it isn't.

import { githubKey, hasCandidate, resolveKey } from "./issue-keys.js";

/** The proposal when the project's convention can't be read. A GitHub key
 *  loses its `#`, so the switcher's issue keys read the branch back; a
 *  missing login or an empty slug leaves its part out. */
export function fallbackBranch({ login, key, title }) {
  return [login, bareKey(key).toLowerCase(), slug(title)].filter(Boolean).join("/");
}

// A GitHub key as a branch carries it: its number, with no `#`.
const bareKey = (key) => key.replace(/^#/, "");

// git check-ref-format --branch's rules, each with why: the field says it
// before git is asked, so a worktree never fails halfway on its name.
const RULES = [
  [(n) => n === "", "Type a branch name."],
  [(n) => n.startsWith("-"), "A branch name can't start with “-”."],
  // git takes “@” as a branch to check, and reads it as HEAD.
  [(n) => n === "HEAD" || n === "@", "A branch can't be named “HEAD” or “@”."],
  [(n) => / /.test(n), "A branch name can't have spaces."],
  // biome-ignore lint/suspicious/noControlCharactersInRegex: git refuses them
  [(n) => /[\u0000-\u001f\u007f]/.test(n), "A branch name can't have control characters."],
  [(n) => /[~^:?*[\\]/.test(n), "A branch name can't have ~ ^ : ? * [ or \\."],
  [(n) => n.includes(".."), "A branch name can't have “..”."],
  [(n) => n.includes("@{"), "A branch name can't have “@{”."],
  [(n) => n.startsWith("/") || n.endsWith("/"), "A branch name can't start or end with “/”."],
  [(n) => n.includes("//"), "A branch name can't have “//”."],
  [(n) => n.endsWith("."), "A branch name can't end with “.”."],
  [
    (n) => n.split("/").some((p) => p.startsWith(".")),
    "No part of a branch name can start with “.”.",
  ],
  [
    (n) => n.split("/").some((p) => p.endsWith(".lock")),
    "No part of a branch name can end with “.lock”.",
  ],
];

/** Why git would refuse `name` as a branch, or null when it takes it. */
export function refusal(name) {
  return RULES.find(([refuses]) => refuses(name))?.[1] ?? null;
}

const CONVENTION_MAX = 20;

/** The prompt asking a model for the issue's branch name in the project's
 *  convention. `branches` are the project's, local and on origin, by most
 *  recent commit: [{ name, email }], `email` the last commit's author. Only
 *  the ones with an issue key count, each once, mine (my git `email`) first. */
export function branchPrompt({ branches, login, email, issue }) {
  const shown = convention(branches, email);
  const list = (title, mine) => {
    const names = shown.filter((b) => b.mine === mine).map((b) => `- ${b.name}`);
    return names.length ? [title, ...names, ""] : [];
  };
  return [
    "Name a git branch for an issue, following this project's branch naming convention.",
    "",
    ...list("My recent branches with an issue in their name, most recent first:", true),
    ...list(
      "Other people's recent branches with an issue in their name, most recent first:",
      false,
    ),
    `My GitHub login: ${login ?? "unknown"}`,
    `My git email: ${email ?? "unknown"}`,
    `Issue key: ${bareKey(issue.key)}`,
    `Issue title: ${issue.title}`,
    "",
    "Follow the convention of the branches above, mine weighing more than the others:",
    "the same prefix or handle, separators, case and order of parts.",
    "Put the issue key in the name exactly as given above.",
    "End with a short slug of the title: lowercase words joined by dashes, three to five words.",
    "With no branches above, use <login>/<issue key>/<slug>.",
    "Answer with one line: the branch name only, with no quotes, no explanation.",
  ].join("\n");
}

// The branches worth showing the model: the ones naming an issue, `origin/`
// dropped so a branch pushed counts once, mine first, at most 20.
function convention(branches, email) {
  const me = normalEmail(email);
  const seen = new Set();
  const named = [];
  for (const { name, email } of branches) {
    const bare = name.replace(/^origin\//, "");
    if (bare === "origin" || bare === "HEAD" || seen.has(bare)) continue;
    if (!hasCandidate({ branch: bare }) && !githubKey({ branch: bare })) continue;
    seen.add(bare);
    named.push({ name: bare, mine: Boolean(me) && normalEmail(email) === me });
  }
  return [...named.filter((b) => b.mine), ...named.filter((b) => !b.mine)].slice(0, CONVENTION_MAX);
}

/** The model's answer as a proposal: its first line, without spaces or
 *  quotes around it. A name git refuses, or one that doesn't name the issue,
 *  gives the fallback instead, with a note saying why: { branch, note }. */
export function readProposal(answer, { login, issue }) {
  const line = answer
    .split("\n")
    .map((l) => l.trim())
    .find(Boolean);
  const branch = line?.replace(/^["'`]+|["'`]+$/g, "").trim();
  if (!branch) return fallbackProposal({ login, issue }, "the model gave no answer");
  const why = refusal(branch);
  if (why)
    return fallbackProposal(
      { login, issue },
      `the model's “${branch}” isn't a branch name (${why})`,
    );
  if (!names(branch, issue.key))
    return fallbackProposal({ login, issue }, `the model's “${branch}” doesn't name ${issue.key}`);
  return { branch, note: null };
}

/** The fallback as a proposal, the note saying why it was used. */
export function fallbackProposal({ login, issue }, why) {
  return { branch: fallbackBranch({ login, ...issue }), note: `Fallback name: ${why}` };
}

// Whether the switcher reads `key` back from `branch`, so the issue's spaces
// are found by it.
function names(branch, key) {
  if (key.startsWith("#")) return githubKey({ branch }) === key;
  const prefix = key.split("-")[0];
  return resolveKey({ branch }, [{ set: "", prefixes: [prefix] }])?.key === key.toUpperCase();
}

const normalEmail = (email) => email?.replace(/^<|>$/g, "").trim().toLowerCase() || null;

const SLUG_MAX = 40;

// The title lowercased, its accents dropped, anything but letters and digits
// as one dash; past 40 characters, cut at the last dash before, or at 40 when
// the first word is longer.
function slug(title) {
  const full = title
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (full.length <= SLUG_MAX) return full;
  const cut = full.slice(0, SLUG_MAX + 1).lastIndexOf("-");
  return cut > 0 ? full.slice(0, cut) : full.slice(0, SLUG_MAX);
}
