// The details panel: a row in full, drawn as cards from the row alone, the
// same in the switcher and in the Space panel. Untested drawing; what it
// words and counts is details.js's, the pages it opens actions.js's.
//
//   detailsPanel(t, row, open) -> the panel, scrolling, filling its box
//
// row    a switcher row (rows.js, agent-rows.js) with its `panel`
// open   called on a click with the target and the click's cx: { url, label }
//        for a page to open in the browser,
//        { tab, space, label } for a tab to go to; label: what the click does
//
// From the top: the head (badge and name, where it is, a stale space's
// reason), then the cards that apply (Agent, Issue, Worktrees, Pull request,
// Tabs, Root spaces; a Pull requests tab row's Worktrees after its Pull
// request), then the footer (the full folder and the machine). A
// fact that's missing is left out. Only the Issue and Pull request cards, the
// PR's meters and the Tabs lines take a click, and only when they have
// somewhere to go.

import { h_flex, v_flex } from "gpui-base";
import { div } from "gpui-kit";
import { home } from "herdr";
import { pageUrls } from "./actions.js";
import { statusAge } from "./agent-rows.js";
import {
  approvalCounts,
  breakable,
  byline,
  checkCounts,
  duration,
  issueFacts,
  labelInk,
  reviewers,
  shortPath,
  subtitle,
  threadCounts,
  waitsOn,
  whereLines,
} from "./details.js";
import {
  badge,
  glyph,
  icon,
  logo,
  logoBadge,
  mark,
  prIcons,
  programIcon,
  prPill,
  statusIcon,
  statusPill,
  tint,
  worktreeGlyph,
} from "./marks.js";

export function detailsPanel(t, row, open) {
  if (!row) return div();
  const urls = pageUrls({ pr: row.pr, issue: row.panel.issue });
  return v_flex()
    .id("details-panel")
    .size_full()
    .p(14)
    .gap(12)
    .overflow_y_scrollbar()
    .text_size(12)
    .text_color(t.foreground)
    .children(
      [
        head(t, row),
        agentCard(t, row.panel.agent),
        row.panel.issue && issueCard(t, row.panel.issue, urls.issue, open),
        row.kind === "issue" && worktreesCard(t, row.panel),
        ...prCards(t, row, open),
        row.kind === "pull" && worktreesCard(t, row.panel),
        tabsCard(t, row, open),
        footer(t, row.panel),
      ].filter(Boolean),
    );
}

// A part a click opens: a pointer and a tooltip, nothing else about its look
// changes. Its own click stops there, so a meter inside the PR card doesn't
// open the card's page too.
function clickable(el, id, target, open) {
  if (!target) return el;
  return el
    .id(id)
    .cursor_pointer()
    .tooltip(target.label)
    .on_click((_e, cx) => {
      cx.stop_propagation();
      open(target, cx);
    });
}

const card = (t, ...kids) =>
  v_flex()
    .p(10)
    .gap(8)
    .rounded(8)
    .bg(t.raised)
    .border_1()
    .border_color(t.border)
    .children(kids.filter(Boolean));

const line = (...kids) => h_flex().gap(8).items_center().children(kids.filter(Boolean));

// A card's first line when it has no logo of its own: an icon, its name,
// how many.
const cardTitle = (t, name, title, count) =>
  line(
    name && icon(t, name, t.foreground, 13),
    div().font_semibold().child(title),
    div().flex_1(),
    count != null && div().text_color(t.dim).child(String(count)),
  );

// Text that wraps after `/` and `-` instead of running out of its box.
const wrapping = (text) => div().flex_1().min_w(0).child(breakable(text));

// An icon beside text that may wrap, centred on the text's first line: a
// zero-width space beside the icon gives its box that line's height.
const iconLine = (t, name, text, el = wrapping(text)) =>
  h_flex()
    .gap(6)
    .items_start()
    .child(
      h_flex()
        .flex_none()
        .items_center()
        .child(icon(t, name, t.dim, 12))
        .child(div().w(0).child("\u{200b}")),
    )
    .child(el);

// The badge, or what stands for the row where it has none.
function headMark(t, r) {
  if (r.kind === "pull") return logoBadge(t, "GitHub", 30);
  if (r.kind === "issue") return div().w(30).flex_none().text_size(22).text_color(t.dim).child("◇");
  if (r.panel.agent) return programIcon(t, r.program, 26);
  if (r.kind === "worktree") return worktreeGlyph(t, 30);
  return badge(t, r.badge, 30);
}

// A space goes by its own name, not the row's title; any other row by the
// panel's title: the issue's, the branch, the project, the agent. The mark
// sits centred on the name and subtitle; the lines under them keep to the
// text's column.
function head(t, r) {
  const p = r.panel;
  const name = r.kind === "space" ? r.name : p.title;
  const stale = Boolean(p.where?.stale);
  const sub = subtitle(r);
  return v_flex()
    .gap(2)
    .child(
      h_flex()
        .gap(10)
        .items_center()
        .child(h_flex().w(30).flex_none().justify_center().child(headMark(t, r)))
        .child(
          v_flex()
            .flex_1()
            .min_w(0)
            .gap(2)
            .child(
              h_flex()
                .gap(6)
                .items_center()
                .child(
                  div()
                    .min_w(0)
                    .text_size(15)
                    .font_semibold()
                    .child(breakable(name ?? "")),
                )
                .when(stale, (el) =>
                  el.child(div().flex_none().text_color(t.muted).child("stale")),
                ),
            )
            .when(Boolean(sub), (el) => el.child(wrapping(sub).text_size(11.5).text_color(t.dim))),
        )
        .child(glyph(t, r.status, 14)),
    )
    .child(
      v_flex()
        .pl(40)
        .gap(2)
        .text_size(11.5)
        .children(
          whereLines(r, home()).map((l) =>
            iconLine(
              t,
              l.icon,
              l.text,
              wrapping(l.text)
                .text_color(t.dim)
                .when(l.struck, (d) => d.line_through()),
            ),
          ),
        )
        .when(stale, (el) =>
          el.child(
            div()
              .text_color(t.ansi1)
              .child("Stale: the branch or checkout is gone. Sheepdog leaves it alone."),
          ),
        ),
    );
}

// An agent row: what its row has no room for. No click.
function agentCard(t, a) {
  if (!a) return null;
  const kv = (k, val) =>
    val &&
    h_flex()
      .gap(8)
      .child(div().w(84).flex_none().text_color(t.dim).child(k))
      .child(div().flex_1().min_w(0).child(val));
  return card(
    t,
    cardTitle(t, null, "Agent"),
    kv("status", a.status),
    kv("program", a.program),
    kv("title", a.title),
    a.statusFor != null && kv("in status for", statusAge(a.statusFor)),
    kv("machine", a.machine),
    a.subagents.length > 0 && kv("sub-agents", a.subagents.join(", ")),
  );
}

// The same card for every tracker, in levels as the PR card: the logo, the
// key, its type and the status pill; the title; who opened it and when it
// last changed; its labels; what the issue is (details.js issueFacts), a
// dim name and its value; last, the status by its kind and the tracker it
// lives in. Each level only when the tracker gave it. A key with no fetched title shows bare,
// says it wasn't found, and takes no click.
function issueCard(t, issue, url, open) {
  const facts = issueFacts(issue);
  const by = byline(issue, Date.now());
  const labels = issue.labels ?? [];
  return clickable(
    card(
      t,
      line(
        logo(t, issue.tracker),
        div().font_semibold().child(issue.key),
        issue.type && div().text_color(t.dim).child(issue.type),
        div().flex_1(),
        issue.status && statusPill(t, issue),
      ),
      issue.title
        ? div().text_size(13).child(issue.title)
        : div().text_size(11.5).text_color(t.dim).child(`Not found in ${issue.tracker}`),
      by && wrapping(by).text_size(11.5).text_color(t.dim),
      labels.length > 0 && h_flex().flex_wrap().gap(4).children(labels.map(label)),
      facts.length > 0 &&
        v_flex()
          .gap(4)
          .children(
            facts.map((f) =>
              kv(
                t,
                f.label,
                line(
                  f.glyph &&
                    div()
                      .flex_none()
                      .text_size(10.5)
                      .text_color(f.color ? tint(t, f.color) : t.dim)
                      .child(f.glyph),
                  wrapping(f.text),
                ),
              ),
            ),
          ),
      issue.status &&
        h_flex()
          .gap(6)
          .items_center()
          .text_size(11.5)
          .text_color(t.dim)
          .child(statusIcon(t, issue.icon, issue.tone, 12))
          .child(div().flex_1().min_w(0).truncate().child(`${issue.status} in ${issue.tracker}`)),
    ),
    "details-issue",
    url && { url, label: `Open issue ${issue.key}` },
    open,
  );
}

// An issue row, or a Pull requests tab row: how many worktrees, open spaces and PRs it has, then its
// worktrees with their PRs, one with no space by the branch glyph. No click.
function worktreesCard(t, p) {
  return card(
    t,
    cardTitle(t, "branch", "Worktrees", p.worktrees.length),
    div().text_color(t.dim).child(p.summary),
    ...p.worktrees.map((s) =>
      line(
        glyph(t, s.status),
        s.badge ? badge(t, s.badge, 16) : worktreeGlyph(t, 16),
        div()
          .flex_1()
          .min_w(0)
          .truncate()
          .child(s.pr?.title ?? s.name),
        s.stack && div().text_color(t.dim).child(`${s.stack.index}/${s.stack.total}`),
        s.pr && prIcons(t, s.pr),
      ),
    ),
  );
}

// One bar of coloured parts out of a whole, the rest left empty.
function bar(t, parts, total) {
  const shown = parts.filter(([n]) => n > 0);
  const rest = total - shown.reduce((sum, [n]) => sum + n, 0);
  const part = (n, color) =>
    div()
      .h_full()
      .flex_basis(0)
      .flex_grow(n)
      .when(Boolean(color), (d) => d.bg(color));
  return h_flex()
    .h(4)
    .gap(1)
    .rounded(2)
    .overflow_hidden()
    .bg(t.border)
    .children(shown.map(([n, color]) => part(n, tint(t, color))))
    .when(rest > 0, (el) => el.child(part(rest, null)));
}

// A label, its count, and the bar under them.
const meter = (t, label, m) =>
  v_flex()
    .gap(4)
    .child(
      h_flex()
        .text_size(11.5)
        .child(div().font_semibold().child(label))
        .child(div().flex_1())
        .child(
          div()
            .text_color(m.color ? tint(t, m.color) : t.dim)
            .child(m.text),
        ),
    )
    .child(bar(t, m.parts, m.total));

// A label in its own colour, filled, as GitHub draws it.
const label = (l) =>
  div()
    .flex_none()
    .px(7)
    .rounded(9)
    .text_size(10.5)
    .bg(l.color ?? "#808080")
    .text_color(labelInk(l.color))
    .child(l.name);

// A dim name on the left, what it names beside it.
const kv = (t, k, el) =>
  h_flex()
    .gap(8)
    .items_start()
    .child(div().w(70).flex_none().text_size(11.5).text_color(t.dim).child(k))
    .child(el.flex_1().min_w(0));

// Assignees and reviewers, each part only when it has someone.
function people(t, pr) {
  const assignees = pr.assignees ?? [];
  const asked = reviewers(pr);
  if (!assignees.length && !asked.length) return null;
  return v_flex()
    .gap(6)
    .when(assignees.length > 0, (el) =>
      el.child(kv(t, "Assignees", wrapping(assignees.join(", ")))),
    )
    .when(asked.length > 0, (el) =>
      el.child(
        kv(
          t,
          "Reviewers",
          v_flex()
            .gap(4)
            .children(
              asked.map((a) =>
                line(
                  mark(t, [a.glyph, a.color]),
                  div().flex_1().min_w(0).truncate().child(a.who),
                  div().flex_none().text_size(11.5).text_color(tint(t, a.color)).child(a.words),
                ),
              ),
            ),
        ),
      ),
    );
}

// A card for each of the row's PRs, the one its row shows first: a space's
// every PR (rows.js prsOf), any other row's one.
function prCards(t, row, open) {
  const prs = row.panel.prs?.length ? row.panel.prs : row.pr ? [row.pr] : [];
  return prs.map((pr, i) =>
    prCard(t, { ...row, pr }, pageUrls({ pr, issue: row.panel.issue }), open, i),
  );
}

// In levels: number (after its repository's name when it isn't the row's
// own), stack place, diff size and state; the title; who
// opened it and when; its base; its labels; what it waits on; the Checks,
// Comments and Approvals meters; its assignees and reviewers. A PR whose
// state went blank shows its number, title and base only.
function prCard(t, r, urls, open, index = 0) {
  const pr = r.pr;
  const by = byline(pr, Date.now());
  const labels = pr.labels ?? [];
  const stack = index === 0 ? r.panel.stack : null;
  const id = (name) => (index ? `${name}-${index}` : name);
  // A Pull requests tab PR past its search's first 20 has no CI or review:
  // what it waits on would read "Ready to merge".
  const waits = r.kind === "pull" && !r.pull.facts ? null : waitsOn(pr);
  const page = (label) => urls.pr && { url: urls.pr, label };
  const checks = checkCounts(pr.checks, pr.ci);
  const threads = threadCounts(pr.threads);
  const approvals = approvalCounts(pr);
  return clickable(
    card(
      t,
      line(
        logo(t, "GitHub"),
        pr.repo && div().text_color(t.dim).child(pr.repo.name),
        div().font_semibold().child(`#${pr.number}`),
        stack &&
          h_flex()
            .gap(4)
            .items_center()
            .child(icon(t, "stack", t.dim, 12))
            .child(div().text_color(t.dim).child(`${stack.index}/${stack.total}`)),
        pr.additions != null && div().text_color(tint(t, "ansi2")).child(`+${pr.additions}`),
        pr.deletions != null && div().text_color(tint(t, "ansi1")).child(`−${pr.deletions}`),
        div().flex_1(),
        pr.state && prPill(t, pr),
      ),
      div().text_size(13).child(pr.title),
      by && wrapping(by).text_size(11.5).text_color(t.dim),
      pr.base &&
        iconLine(t, "branch", `into ${pr.base}`, wrapping(`into ${pr.base}`).text_color(t.dim)),
      labels.length > 0 && h_flex().flex_wrap().gap(4).children(labels.map(label)),
      waits &&
        h_flex()
          .gap(8)
          .items_center()
          .p(8)
          .rounded(6)
          .border_1()
          .border_color(t.border)
          .child(div().size(8).flex_none().rounded(4).bg(tint(t, waits.color)))
          .child(
            v_flex()
              .flex_1()
              .min_w(0)
              .child(div().text_size(12.5).font_semibold().child(waits.label))
              .child(div().text_size(11.5).text_color(t.dim).child(waits.why)),
          ),
      checks &&
        clickable(
          meter(t, "Checks", checks),
          id("details-checks"),
          urls.checks && { url: urls.checks, label: `Open the checks of #${pr.number}` },
          open,
        ),
      threads &&
        clickable(
          meter(t, "Comments", threads),
          id("details-comments"),
          page(`Open pull request #${pr.number}`),
          open,
        ),
      approvals &&
        clickable(
          meter(t, "Approvals", approvals),
          id("details-approvals"),
          page(`Open pull request #${pr.number}`),
          open,
        ),
      people(t, pr),
    ),
    id("details-pr"),
    page(`Open pull request #${pr.number}`),
    open,
  );
}

// One tab per line: a click goes there, in whichever space it is.
function tabsCard(t, r, open) {
  const tabs = r.panel.tabs ?? [];
  if (!tabs.length) return null;
  return card(
    t,
    cardTitle(t, "tabs", "Tabs", tabs.length),
    ...tabs.map((tab, i) =>
      clickable(
        line(
          programIcon(t, tab.program),
          div().flex_1().min_w(0).truncate().child(tab.name),
          tab.working != null && div().text_color(t.dim).child(duration(tab.working)),
          glyph(t, tab.status),
        ),
        `details-tab-${i}`,
        tab.id && r.space && { tab: tab.id, space: r.space, label: `Go to tab ${tab.name}` },
        open,
      ),
    ),
  );
}

// The full folder and the machine. An agent row's where leaves the machine
// out: its Agent card names it.
function footer(t, p) {
  const w = p.where;
  if (!w) return null;
  return v_flex()
    .gap(4)
    .text_size(11.5)
    .text_color(t.dim)
    .when(Boolean(w.folder), (el) => el.child(iconLine(t, "folder", shortPath(w.folder, home()))))
    .when("machine" in w, (el) => el.child(iconLine(t, "machine", w.machine ?? "This computer")));
}
