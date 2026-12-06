// Marks: the badges, glyphs, pills and icons the switcher's rows, its details
// panel and the status bar share, so a space looks the same in each. Drawing
// only; what they say comes from the rows.
//
//   glyph(t, status, size?)        an agent status: a spinner while working
//   badge(t, badge, size)          a space's coloured letter
//   worktreeGlyph(t, size)         a worktree with no space, where a space has its badge
//   programIcon(t, program, size?) a program's icon from herdr-app's table
//   agentTally(t, count, size?)    a space's agent sessions: the agent icon and how many
//   runningIcons(t, id, running, size?) one icon per kind of program in front
//                                  of a space's terminals (programs.js), their
//                                  titles on hover, as the my-spaces sidebar
//   statusPill(t, issue, size?)    an issue's status, coloured by its category
//   prPill(t, pr, size?)           a pull request's state, as a pill
//   prIcons(t, pr, size?, more?)   a row's right end: PR number by state, CI,
//                                  review, then `+N` for its other PRs
//   mark(t, [glyph, color], size?) one of PR_STATE, CHECK or REVIEW's glyphs
//   stackChip(t, stack)            a stacked PR's place: `2/3`
//   icon(t, name, color?, size?)   an Octicon: folder, branch, machine, stack, tabs, issue
//   logo(t, tracker, size?)        where a thing lives: Linear, Jira or GitHub,
//                                  else the issue icon
//   logoBadge(t, tracker, size)    that logo where a space has its badge
//   toneColor(t, tone)             an issue status's tone as a colour
//   statusIcon(t, icon, tone, size) an issue status's kind, in its tone
//
// The SVGs are this folder's, drawn from the copy `just assets` makes: a
// copy of these modules in another mod draws them from there too.

import { h_flex } from "gpui-base";
import { div, image, svg } from "gpui-kit";

const ASSETS = "sheepdog-assets/switcher";

// The sidebar's space colors by theme color name, as the shipped picker
// draws them.
export const MARK = {
  ansi6: "#22a99a",
  ansi3: "#e3814f",
  ansi4: "#5b8def",
  ansi5: "#8b7cf6",
  ansi2: "#3fae6a",
  ansi1: "#d9649a",
};
const paint = (t, c) => (!c ? t.dim : c.startsWith("#") ? c : (MARK[c] ?? t[c] ?? t.dim));
export const tint = (t, c) => t[c] ?? MARK[c] ?? t.dim;

// PR state, CI and review: a glyph, a theme color, and words.
export const PR_STATE = {
  open: ["●", "ansi2", "Open"],
  draft: ["◌", "dim", "Draft"],
  merged: ["◆", "ansi5", "Merged"],
  closed: ["✕", "ansi1", "Closed"],
};
// Blanked: gh failed and the cached state is over an hour old.
export const UNKNOWN_STATE = ["○", "dim", "State unknown"];
export const CHECK = {
  passing: ["✓", "ansi2", "passing"],
  failing: ["✕", "ansi1", "failing"],
  pending: ["●", "ansi3", "pending"],
  skipped: ["–", "dim", "skipped"],
};
export const REVIEW = {
  requested: ["◉", "ansi3", "review requested from me"],
  approved: ["✓", "ansi2", "approved"],
  changes_requested: ["±", "ansi1", "changes requested"],
};
// Issue status category: the pill's colour. Blanked or unknown: dim.
const CATEGORY = { todo: "muted", in_progress: "ansi4", done: "ansi2" };

export function glyph(t, status, size = 12) {
  if (status === "working")
    return svg("mods/workspace-chrome/spinner.svg")
      .size(size)
      .flex_none()
      .text_color(t.working)
      .spin(900);
  return div()
    .w(size)
    .flex_none()
    .text_size(size)
    .text_color(t[status] ?? t.dim)
    .child({ blocked: "▲", done: "✓", idle: "○" }[status] ?? "");
}

export function badge(t, b, size) {
  return h_flex()
    .size(size)
    .flex_none()
    .rounded(Math.min(5, size / 4))
    .bg(paint(t, b.color))
    .items_center()
    .justify_center()
    .text_size(size * 0.58)
    .font_bold()
    .text_color("#ffffff")
    .child(b.letter);
}

export function worktreeGlyph(t, size) {
  return h_flex()
    .size(size)
    .flex_none()
    .rounded(5)
    .border_1()
    .border_color(t.border)
    .items_center()
    .justify_center()
    .child(
      svg("mods/workspace-chrome/git-branch.svg")
        .size(size * 0.6)
        .text_color(t.dim),
    );
}

export function programIcon(t, program, size = 14) {
  if (!program?.icon) return div().w(size).flex_none();
  return program.tint
    ? svg(program.icon).size(size).flex_none().text_color(t.muted)
    : image(program.icon).w(size).h(size).flex_none();
}

export function runningIcons(t, id, running, size = 12) {
  return h_flex()
    .flex_none()
    .gap(4)
    .items_center()
    .children(
      running.map((r) =>
        div()
          .id(`${id}-running-${r.icon}`)
          .flex_none()
          .text_color(t[r.color] ?? t.ansi2)
          .tooltip(r.titles.join("\n"))
          .child(svg(r.icon).size(size)),
      ),
    );
}

export function agentTally(t, count, size = 12) {
  return h_flex()
    .flex_none()
    .gap(3)
    .items_center()
    .text_size(12)
    .text_color(t.dim)
    .child(svg("icons/agent.svg").size(size))
    .child(String(count));
}

// An outlined pill in one colour.
const pill = (c, text, size) =>
  div()
    .flex_none()
    .px(7)
    .rounded(9)
    .border_1()
    .border_color(c)
    .text_size(size)
    .text_color(c)
    .child(text);

export const statusPill = (t, issue, size = 10.5) =>
  pill(tint(t, CATEGORY[issue.category] ?? "dim"), issue.status, size);

export function prPill(t, pr, size = 10.5) {
  const [, c, words] = PR_STATE[pr.state] ?? UNKNOWN_STATE;
  return pill(tint(t, c), words, size);
}

export const mark = (t, [g, c], size = 12) =>
  div().flex_none().text_size(size).text_color(tint(t, c)).child(g);

export function prIcons(t, pr, size = 12, more = 0) {
  const [g, c] = PR_STATE[pr.state] ?? UNKNOWN_STATE;
  return h_flex()
    .flex_none()
    .gap(6)
    .items_center()
    .child(div().text_size(size).text_color(tint(t, c)).child(`${g} #${pr.number}`))
    .when(Boolean(CHECK[pr.ci]), (el) => el.child(mark(t, CHECK[pr.ci], size)))
    .when(Boolean(REVIEW[pr.review]), (el) => el.child(mark(t, REVIEW[pr.review], size)))
    .when(more > 0, (el) => el.child(div().text_size(size).text_color(t.dim).child(`+${more}`)));
}

/** How many PRs a row has besides the one it shows. */
export const morePrs = (row) => Math.max(0, (row?.prs?.length ?? 0) - 1);

export const stackChip = (t, stack) =>
  div()
    .flex_none()
    .px(5)
    .rounded(4)
    .bg(t.raised)
    .text_size(10.5)
    .text_color(t.dim)
    .child(`${stack.index}/${stack.total}`);

const OCTICONS = {
  folder: "file-directory",
  branch: "git-branch",
  machine: "server",
  stack: "stack",
  tabs: "terminal",
  issue: "issue-opened",
};

export const icon = (t, name, color = t.dim, size = 14) =>
  svg(`${ASSETS}/octicon-${OCTICONS[name]}.svg`).size(size).flex_none().text_color(color);

// Each tracker's logo in its brand colour; GitHub's follows the text.
const LOGOS = {
  Linear: ["linear", "#5e6ad2"],
  Jira: ["jira", "#2684ff"],
  GitHub: ["github", null],
};

export function logo(t, tracker, size = 14) {
  const l = LOGOS[tracker];
  if (!l) return icon(t, "issue", t.dim, size);
  return svg(`${ASSETS}/logo-${l[0]}.svg`)
    .size(size)
    .flex_none()
    .text_color(l[1] ?? t.foreground);
}

/** The tracker's logo in a square the size of a space's badge, for a row
 *  that stands for an issue. */
export const logoBadge = (t, tracker, size) =>
  h_flex()
    .size(size)
    .flex_none()
    .rounded(5)
    .border_1()
    .border_color(t.border)
    .bg(t.background)
    .items_center()
    .justify_center()
    .child(logo(t, tracker, size * 0.62));

/** An issue status's tone (issue-rows.js) as a colour: the `#rrggbb` the
 *  tracker gives it, else the theme colour it names. */
export const toneColor = (t, tone) => (tone?.startsWith("#") ? tone : (t[tone] ?? t.dim));

/** A status's kind at a glance, in its tone: a half-filled circle in
 *  progress, an empty one to do, a diamond triage, a dashed one backlog, a
 *  ticked one done; an empty cell of the same size for none. */
export const statusIcon = (t, icon, tone, size) =>
  icon
    ? svg(`${ASSETS}/status-${icon}.svg`).flex_none().size(size).text_color(toneColor(t, tone))
    : div().flex_none().size(size);
