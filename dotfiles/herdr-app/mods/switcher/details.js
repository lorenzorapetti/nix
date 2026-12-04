// What the details panel words and counts, from a row alone. Pure: the
// drawing is details-panel.js's.
//
//   whereLines(row, home) -> Line[]   where the row's checkout is
//   subtitle(row)         -> the line under the head's name, or null
//   sameName(a, b)        -> whether two names read the same: `jane/x`, `jane-x`
//   shortPath(path, home) -> the path with the home folder as `~`
//   breakable(text)       -> the text, free to wrap after each `/` and `-`
//   duration(ms)          -> how long a tab has been working: `<1m`, `42m`, `1h 5m`
//   waitsOn(pr)           -> Verdict | null   what the pull request waits on
//   checkCounts(checks, ci) -> Meter | null
//   threadCounts(threads) -> Meter | null
//   approvalCounts(pr)    -> Meter | null
//   ago(ms)               -> how long ago, from a span: `just now`, `5m ago`, `3d ago`
//   byline(pr, now)       -> who opened the pull request or issue and when, or null
//   reviewers(pr)         -> Reviewer[]   each reviewer once, with where they stand
//   labelInk(color)       -> the text colour that reads on a label's colour
//   issueFacts(issue)     -> Fact[]   what the issue card lists under its title
//
// Line     { icon: "folder" | "branch", text, struck }   struck: a stale
//          space's branch, which is gone
// Verdict  { label, color, why }   color: a theme color name
// Reviewer { who, state, glyph, color, words }   state: changes_requested,
//          pending, approved, commented or dismissed; color: a theme color name
// Fact     { label, text, glyph, color }   glyph: a mark before the text, or
//          null; color: the mark's theme colour name, or null for dim
// Meter    { parts: [[n, color]], total, text, color }   the bar's coloured
//          parts in order, out of `total`; text: the count beside it; color:
//          the count's, null for dim
//
// A fact that's missing gives nothing: no line, no verdict, no meter.

/** How long a tab has been working, in hours and minutes: `<1m`, `42m`,
 *  `1h 5m`. An agent's status time is agent-rows.js statusAge's. */
export function duration(ms) {
  const m = Math.floor(ms / 60_000);
  if (m < 1) return "<1m";
  return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${m % 60}m`;
}

const basename = (path) => path?.split("/").filter(Boolean).pop() ?? null;

export const sameName = (a, b) =>
  Boolean(a && b) && a.replaceAll("/", "-") === b.replaceAll("/", "-");

export function shortPath(path, home) {
  if (!path || !home) return path ?? null;
  const root = home.replace(/\/+$/, "");
  if (path === root) return "~";
  return path.startsWith(`${root}/`) ? `~${path.slice(root.length)}` : path;
}

const ZERO_WIDTH_SPACE = "​";
export const breakable = (text) => text.replace(/([/-])/g, `$1${ZERO_WIDTH_SPACE}`);

/** Where the row's checkout is: a worktree shows its folder's name, and its
 *  branch too when it reads differently or is stale (struck through, so the
 *  head always shows it gone); a root space and a project its branch; a
 *  space with no git facts its folder as `~/…`, with Herdr's branch when it
 *  has one; an agent its space's branch, else its folder. */
export function whereLines(row, home) {
  const w = row.panel?.where;
  if (!w) return [];
  const struck = Boolean(w.stale);
  const branch = w.branch && { icon: "branch", text: w.branch, struck };
  const worktree = row.kind === "worktree" || row.role === "worktree" || row.role === "orphan";
  if (worktree) {
    const name = basename(w.folder);
    const folder = name && { icon: "folder", text: name, struck: false };
    const sameAsFolder = sameName(name, w.branch) && !struck;
    return [folder, !sameAsFolder && branch].filter(Boolean);
  }
  const folder = w.folder && { icon: "folder", text: shortPath(w.folder, home), struck: false };
  if (row.role === "standalone") return [folder, branch].filter(Boolean);
  return [branch || folder].filter(Boolean);
}

const CHECK_OK = new Set(["passing", "skipped"]);

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** The line under the head's name. A row that isn't a space says its
 *  project, and a worktree with no
 *  space adds "no space" and its last commit. A space has none: where it is
 *  says enough, and `owner/name` isn't in its head. Never "standalone
 *  space". */
export function subtitle(row) {
  if (row.kind === "space") return null;
  return row.panel?.project || null;
}

/** What the pull request waits on, the first that applies: Merged, Closed,
 *  Draft, Merge conflicts, Checks failing, Changes requested, Review requested, Checks
 *  running, else Ready to merge. Null when its state is unknown. */
export function waitsOn(pr) {
  if (!pr?.state) return null;
  const checks = checkTally(pr.checks ?? []);
  const reviews = reviewTally(pr);
  if (pr.state === "merged")
    return verdict("Merged", "ansi5", pr.base ? `Merged into ${pr.base}.` : "Merged.");
  if (pr.state === "closed") return verdict("Closed", "ansi1", "Closed without merging.");
  if (pr.state === "draft") return verdict("Draft", "dim", "Not ready for review yet.");
  // A conflict stops the merge whatever CI and review say, and fixing it
  // runs CI again.
  if (pr.mergeable === "conflicting")
    return verdict(
      "Merge conflicts",
      "ansi1",
      pr.base ? `It conflicts with ${pr.base}.` : "It conflicts with its base.",
    );
  // GitHub's rolled-up CI wins over the listed checks, which stop at the
  // query's first few: the failing or running one may be past them.
  if (checks.failing > 0 || pr.ci === "failing")
    return verdict(
      "Checks failing",
      "ansi1",
      checks.failing ? `${plural(checks.failing, "check")} failing.` : "CI is failing.",
    );
  if (reviews.changes > 0 || pr.review === "changes_requested")
    return verdict("Changes requested", "ansi1", "A reviewer asked for changes.");
  if (pr.review === "requested")
    return verdict("Review requested", "ansi3", "You're asked to review it.");
  if (reviews.pending > 0)
    return verdict("Review requested", "ansi3", `Waiting on ${plural(reviews.pending, "review")}.`);
  if (pr.decision === "review_required")
    return verdict("Review requested", "ansi3", "It needs an approving review.");
  if (checks.pending > 0 || pr.ci === "pending")
    return verdict(
      "Checks running",
      "ansi3",
      checks.pending ? `${plural(checks.pending, "check")} running.` : "CI is running.",
    );
  return verdict(
    "Ready to merge",
    "ansi2",
    reviews.approved ? "Approved, and the checks pass." : "Nothing it waits on.",
  );
}

const verdict = (label, color, why) => ({ label, color, why });

function checkTally(checks) {
  const count = (state) => checks.filter((c) => c.state === state).length;
  const ok = checks.filter((c) => CHECK_OK.has(c.state)).length;
  const failing = count("failing");
  return { ok, failing, pending: checks.length - ok - failing, total: checks.length };
}

/** Checks: those passed or skipped out of all, then how many fail or run.
 *  When the rolled-up CI fails or runs but none listed does, the culprit is
 *  past the listed ones: the count says `CI failing` or `CI running`. */
export function checkCounts(checks, ci = null) {
  const c = checkTally(checks ?? []);
  if (!c.total) return null;
  const unlisted = !c.failing && !c.pending && (ci === "failing" || ci === "pending");
  const text = [
    `${c.ok}/${c.total}`,
    c.failing && `${c.failing} failing`,
    c.pending && `${c.pending} running`,
    unlisted && (ci === "failing" ? "CI failing" : "CI running"),
  ]
    .filter(Boolean)
    .join(" · ");
  return {
    parts: [
      [c.ok, "ansi2"],
      [c.failing, "ansi1"],
      [c.pending, "ansi3"],
    ],
    total: c.total,
    text,
    color: c.failing || (unlisted && ci === "failing") ? "ansi1" : null,
  };
}

/** Comments: the review threads resolved out of all, and how many aren't. */
export function threadCounts(threads) {
  if (!threads?.total) return null;
  const resolved = threads.total - threads.unresolved;
  return {
    parts: [[resolved, "dim"]],
    total: threads.total,
    text: threads.unresolved ? `${threads.unresolved} unresolved` : "all resolved",
    color: null,
  };
}

// Each reviewer once: one asked to review, again or for the first time,
// is pending; else their latest review counts, an approval or changes
// requested. A comment alone doesn't.
function reviewTally(pr) {
  const requested = new Set(pr.requested ?? []);
  const latest = (pr.reviews ?? []).filter((r) => !requested.has(r.author));
  const approved = latest.filter((r) => r.state === "approved").length;
  const changes = latest.filter((r) => r.state === "changes_requested").length;
  const pending = requested.size;
  return { approved, changes, pending, total: approved + changes + pending };
}

/** Approvals: the reviewers who approved out of all, then how many are
 *  pending and how many asked for changes. */
export function approvalCounts(pr) {
  const r = reviewTally(pr ?? {});
  if (!r.total) return null;
  const text = [
    `${r.approved}/${r.total}`,
    r.pending && `${r.pending} pending`,
    r.changes && `${r.changes} changes requested`,
  ]
    .filter(Boolean)
    .join(" · ");
  return {
    parts: [
      [r.approved, "ansi2"],
      [r.changes, "ansi1"],
    ],
    total: r.total,
    text,
    color: r.changes ? "ansi1" : null,
  };
}

/** How long ago, from a span in ms: `just now`, `5m ago`, `3h ago`,
 *  `2d ago`, `3w ago`, `4mo ago`, `2y ago`. */
export function ago(ms) {
  const m = Math.floor(Math.max(0, ms) / 60_000);
  if (m < 1) return "just now";
  const h = Math.floor(m / 60);
  const d = Math.floor(h / 24);
  const unit =
    m < 60
      ? `${m}m`
      : h < 24
        ? `${h}h`
        : d < 14
          ? `${d}d`
          : d < 60
            ? `${Math.floor(d / 7)}w`
            : d < 365
              ? `${Math.floor(d / 30)}mo`
              : `${Math.floor(d / 365)}y`;
  return `${unit} ago`;
}

/** Who opened the pull request and when, and when it last changed:
 *  `by ana · opened 3d ago · updated 2h ago`. The update is left out when
 *  it reads the same as the opening; null with none of the three. */
export function byline(pr, now) {
  const opened = pr?.created ? ago(now - pr.created) : null;
  const updated = pr?.updated ? ago(now - pr.updated) : null;
  const parts = [
    pr?.author && `by ${pr.author}`,
    opened && `opened ${opened}`,
    updated && updated !== opened && `updated ${updated}`,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}

const REVIEWER = {
  changes_requested: ["±", "ansi1", "changes requested"],
  pending: ["●", "ansi3", "pending"],
  approved: ["✓", "ansi2", "approved"],
  commented: ["○", "dim", "commented"],
  dismissed: ["–", "dim", "dismissed"],
};
const REVIEWER_ORDER = Object.keys(REVIEWER);

/** Each reviewer once, a person or a team: one asked to review, again or
 *  for the first time, is pending; else their latest review says where they
 *  stand. Changes requested first, then pending, approved, commented and
 *  dismissed, each by name. The author's own replies aren't a review. */
export function reviewers(pr) {
  const requested = [...new Set(pr?.requested ?? [])];
  const asked = new Set(requested);
  const reviewed = (pr?.reviews ?? []).filter(
    (r) => !asked.has(r.author) && r.author !== pr.author && REVIEWER[r.state],
  );
  return [
    ...requested.map((who) => ({ who, state: "pending" })),
    ...reviewed.map((r) => ({ who: r.author, state: r.state })),
  ]
    .map(({ who, state }) => {
      const [glyph, color, words] = REVIEWER[state];
      return { who, state, glyph, color, words };
    })
    .sort(
      (a, b) =>
        REVIEWER_ORDER.indexOf(a.state) - REVIEWER_ORDER.indexOf(b.state) ||
        a.who.localeCompare(b.who),
    );
}

/** The text colour that reads on a label's colour, `#rrggbb`: black on a
 *  light one, white on a dark one, by its relative luminance. */
export function labelInk(color) {
  const hex = /^#?([0-9a-f]{6})$/i.exec(color ?? "")?.[1];
  if (!hex) return "#ffffff";
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4 ? "#000000" : "#ffffff";
}

// Every tracker's priority on one scale (jira.js, linear.js): a mark and a
// colour, the same whichever tracker gave it.
const PRIORITY = {
  urgent: ["Urgent", "‼", "ansi1"],
  high: ["High", "▲", "ansi3"],
  medium: ["Medium", "■", "ansi4"],
  low: ["Low", "▼", "dim"],
};

// What each tracker calls the thing an issue sits under: a Linear project,
// a GitHub milestone, a Jira epic.
const PARENT = { Linear: "Project", GitHub: "Milestone", Jira: "Epic" };

/** What the issue card lists under its title, in this order: its priority,
 *  who it's assigned to, then what it sits under, each only when the
 *  tracker gave it. Every
 *  tracker fills the same Issue, so the card has no tracker of its own. */
export function issueFacts(issue) {
  if (!issue) return [];
  const p = PRIORITY[issue.priority];
  return [
    p && { label: "Priority", text: p[0], glyph: p[1], color: p[2] },
    issue.assignee && { label: "Assignee", text: issue.assignee, glyph: null, color: null },
    issue.epic && {
      label: PARENT[issue.tracker] ?? "Parent",
      text: issue.epic,
      glyph: null,
      color: null,
    },
  ].filter(Boolean);
}
