// Issue keys: which issue a space is for, from its PR title, branch and
// name. Pure.
//
//   resolveKey(clues, known) -> { key, sets } | null
//   hasCandidate(clues)      -> boolean
//   githubKey(clues)         -> "#<number>" | null   a GitHub issue's key
//   keyWords(text)           -> string[]   every key-shaped word, uppercased
//
// clues  { prTitle?, branch?, name?, stale? }   stale: a stale worktree
//        space, whose name is the last place to look
// known  [{ set, prefixes: string[] }]   the cached prefixes of the project's
//        credential sets
// sets   the credential sets whose prefixes have the key's, in `known` order
//
// A key is `<prefix>-<number>`: a word of letters and digits starting with a
// letter, a dash, then digits ending the word. Keys match whatever their case.

/** The texts to read, in order. */
const texts = ({ prTitle, branch, name, stale }) =>
  [prTitle, branch, stale ? name : null].filter(Boolean);

/** Every key-shaped word in `text`, in order, uppercased. */
function candidates(text) {
  const found = [];
  for (const m of text.matchAll(/(?<![A-Za-z0-9])([A-Za-z][A-Za-z0-9]*)-(\d+)(?![A-Za-z0-9])/g))
    found.push({ prefix: m[1].toUpperCase(), number: m[2] });
  return found;
}

/** The first key whose prefix a credential set knows. A key-shaped word with
 *  an unknown prefix is skipped, never taken as a fallback. */
export function resolveKey(clues, known) {
  for (const text of texts(clues)) {
    for (const { prefix, number } of candidates(text)) {
      const sets = known
        .filter((k) => k.prefixes.some((p) => p.toUpperCase() === prefix))
        .map((k) => k.set);
      if (sets.length) return { key: `${prefix}-${number}`, sets };
    }
  }
  return null;
}

// `#41` in a PR title; in a branch or name, a number starting it or one of
// its `/` parts, alone or after `issue-`, `issues-` or `gh-`, and ending the
// part or followed by `-`, `_` or `.`: `41-login`, `me/41`, `issue-41`. A
// number in a Jira-shaped word (`abc-41`) or in a word (`v2`) isn't one.
const GITHUB_IN_TITLE = /(?<![A-Za-z0-9&])#(\d+)(?![A-Za-z0-9])/;
const GITHUB_IN_BRANCH = /(?:^|\/)(?:(?:issues?|gh)[-_])?(\d+)(?=$|[-_./])/i;

/** The GitHub issue key, `#<number>`, the clues name first, or null. */
export function githubKey({ prTitle, branch, name, stale }) {
  const inTitle = prTitle ? GITHUB_IN_TITLE.exec(prTitle) : null;
  if (inTitle) return `#${inTitle[1]}`;
  for (const text of [branch, stale ? name : null]) {
    const found = text ? GITHUB_IN_BRANCH.exec(text) : null;
    if (found) return `#${found[1]}`;
  }
  return null;
}

/** Every key-shaped word in `text`, uppercased, as `ABC-12`, in order. */
export const keyWords = (text) => candidates(text).map((c) => `${c.prefix}-${c.number}`);

/** Whether any clue has a key-shaped word, whatever its prefix: the projects
 *  worth capturing an environment for. */
export const hasCandidate = (clues) => texts(clues).some((t) => candidates(t).length > 0);
