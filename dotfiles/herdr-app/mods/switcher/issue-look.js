// How an issue's status looks, the same on the Issues tab and in the details
// panel: its icon and its tone. Pure.
//
//   iconOf(issue)           -> "started" | "todo" | "triage" | "backlog" | "done" | null
//   toneOf(service, issue)  -> a `#rrggbb` or a theme colour's name
//
// issue    a tracker's Issue (jira.js, linear.js, github.js)
// service  "jira" | "linear" | "github"

const TYPES = ["started", "todo", "triage", "backlog"];

// The status icon: its type's, done for a done issue, else none.
export const iconOf = (issue) =>
  TYPES.includes(issue.statusType) ? issue.statusType : issue.category === "done" ? "done" : null;

// A status the tracker gives no colour takes its type's theme colour; in
// progress is yellow.
const TYPE_TONES = { started: "ansi3", todo: "foreground", triage: "ansi1", backlog: "dim" };

// Jira's in-progress statuses share one category, so their name picks the
// colour: the first keyword the name has, at a word's start, wins.
const JIRA_KEYWORD_TONES = [
  [["review"], "ansi6"],
  [["qa", "test"], "ansi5"],
  [["ready for", "deploy", "release"], "ansi2"],
];
const nameTone = (status) =>
  JIRA_KEYWORD_TONES.find(([words]) =>
    words.some((w) => new RegExp(`\\b${w}`, "i").test(status ?? "")),
  )?.[1] ?? null;

// The colour the tracker gives the status, else on Jira its name's for one in
// progress, else its type's.
export const toneOf = (service, issue) =>
  issue.statusColor ??
  (service === "jira" && issue.statusType === "started" ? nameTone(issue.status) : null) ??
  TYPE_TONES[issue.statusType] ??
  "dim";
