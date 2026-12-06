// The Agents tab's rows, computed from plain data. Pure.
//
//   agentRows(inputs, query) -> Row[]
//   headed(rows)             -> the list's entries, a heading before each group of rows
//   agentCount(inputs)       -> how many agents the tab lists: parents only
//   agentsBySpace(inputs)    -> { [spaceId]: how many of those are in it }
//   statusAge(ms)            -> a status time's label: <1m, 12m, 3h, 2d
//   parseStamps(text)        -> the sidebar's stamps from its storage file's text, or null
//
// A space's facts come from rows.js, with the same inputs and rules as the
// Spaces tab's rows, so both tabs agree on a space's badge, issue, branch and PR.

import { BY_SPACE } from "./agents-sort.js";
import {
  badge,
  issueOf,
  mostUrgent,
  prOf,
  rows,
  search,
  spaceRow,
  URGENCY,
  where,
} from "./rows.js";

// inputs.agents  AgentInfo[] from agents(), in herdr-app's order
// inputs.stamps  the sidebar's { [address]: { s, at } } stamps, or null
// inputs.sort    the sidebar's agents sort (agents-sort.js)
//
// An agent row: { kind: "agent", key: "agent:<address>", address, space,
// depth, pane, status, group, place, ... , panel }; `place` is its space's
// facts (space, tabName, spaceName, badge, issue, pr, branch, machine), also
// spread on the row. `group` is the heading it sits
// under, { key, label, status }, null while searching (by space, a space's
// heading: { key: "space:<id>", space, label, name, badge, issue, branch, pr },
// status null); headed() turns rows
// into the list's entries, headings and rows. Its `panel` adds an `agent`:
// { status, program, title, statusFor, machine, subagents: names } to the
// Spaces tab's issue and where of its space, where without the machine.

// The sidebar's groups, most urgent first.
const GROUPS = {
  blocked: { key: "blocked", label: "Needs you", status: "blocked" },
  done: { key: "done", label: "Done", status: "done" },
  working: { key: "working", label: "Working", status: "working" },
  idle: { key: "idle", label: "Idle", status: "idle" },
};

// herdr-app's word as the switcher shows it: error needs me like blocked.
const agentStatus = (status) => (status === "error" ? "blocked" : status);

// By priority: the groups, most urgent first, then most recently changed
// first; or by space. A query gives one list by match score, without headings,
// every row at depth 0: a sub-agent's parent may not match.
export function agentRows(inputs, query = "") {
  const tree = subagentTree(inputs);
  const list = parents(inputs, tree).map((a) =>
    withSubagents(agentRow(a, inputs), tree.get(a.address)),
  );
  const rank = (r) => URGENCY.indexOf(r.group?.status);
  // No status time sorts as the oldest, like the sidebar's missing stamp.
  const age = (r) => r.statusFor ?? Number.POSITIVE_INFINITY;
  list.sort((x, y) => rank(x) - rank(y) || age(x) - age(y) || y.seq - x.seq);
  // Sub-agents carry their parent's space: bySpace() keeps them beneath it.
  const shown = list.flatMap((r) => [
    r,
    ...tree.get(r.address).map((s, i, subs) => subagentRow(s, r, inputs, beneath(subs, i))),
  ]);
  if (!query) return inputs.sort === BY_SPACE ? bySpace(shown, inputs) : shown;
  return search(
    shown.map((r) => ({ row: { ...r, group: null, depth: 0 } })),
    query,
    agentFields,
  );
}

/** How many agents the Agents tab lists, as its headings count them: the
 *  parents, not their sub-agents. */
export const agentCount = (inputs) => parents(inputs, subagentTree(inputs)).length;

export function agentsBySpace(inputs) {
  const out = {};
  for (const a of parents(inputs, subagentTree(inputs))) out[a.space] = (out[a.space] ?? 0) + 1;
  return out;
}

// The agents that aren't another's sub-agent. A sub-agent with a pane is in
// agents() too: it shows beneath its parent only.
function parents(inputs, tree) {
  const nested = new Set([...tree.values()].flat().map((s) => s.terminal.address));
  return (inputs.agents ?? []).filter((a) => !nested.has(a.address));
}

// By space: a group per space, in the Spaces tab's expanded view order
// (projects by their most recent space, a project's root spaces, then its
// worktree spaces), each space's agents in priority order. A space the
// switcher doesn't list goes last.
function bySpace(list, inputs) {
  const heads = spaceHeads(inputs);
  const order = (r) => heads.get(r.space)?.index ?? heads.size;
  return list
    .map((r) => ({ ...r, group: spaceGroup(r, heads.get(r.space)) }))
    .sort((x, y) => order(x) - order(y) || (order(x) === heads.size ? cmp(x.space, y.space) : 0));
}

const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// Each listed space's own row and its place in the expanded view. An
// issue's spaces keep their own title.
function spaceHeads(inputs) {
  const heads = new Map();
  const add = (id, role) => {
    const sp = inputs.spaces.find((s) => s.id === id);
    if (sp && !heads.has(id))
      heads.set(id, { index: heads.size, row: spaceRow(sp, role, inputs.git[id] ?? null, inputs) });
  };
  for (const r of rows(inputs, { level: "expanded" })) if (r.kind === "space") add(r.space, r.role);
  return heads;
}

// A space's heading: its badge, name, issue, branch and PR, like its row on
// the Spaces tab.
function spaceGroup(r, head) {
  const sp = head?.row;
  return {
    key: `space:${r.space}`,
    space: r.space,
    label: sp?.title ?? r.spaceName,
    status: null,
    name: sp?.name ?? r.spaceName,
    badge: sp?.badge ?? r.badge,
    issue: sp?.issue ?? null,
    branch: sp?.branch ?? null,
    pr: sp?.pr ?? null,
  };
}

// ---- Sub-agents ----
//
// inputs.terminals  terminals(): every core terminal, with the `parent`
//                   that started it. A sub-agent without a pane is only here,
//                   not in agents().
//
// A sub-agent row goes right after its parent's, with its parent's group and
// space, `depth` 1 and up, and `pane` false when it has none (Enter peeks it).

// Each listed agent's live sub-agents, depth first: { terminal, depth, agent },
// `agent` its AgentInfo when it has a pane.
function subagentTree(inputs) {
  const terminals = inputs.terminals ?? [];
  const listed = new Map((inputs.agents ?? []).map((a) => [a.address, a]));
  const descendants = (address, depth) =>
    terminals
      .filter((terminal) => terminal.state === "live" && parentOf(terminal) === address)
      .flatMap((terminal) => [
        { terminal, depth, agent: listed.get(terminal.address) ?? null },
        ...descendants(terminal.address, depth + 1),
      ]);
  return new Map([...listed.keys()].map((address) => [address, descendants(address, 1)]));
}

// The address a terminal hangs off, qualified like its own: a remote
// terminal's bare `parent` is on its machine.
function parentOf(terminal) {
  const machine = agentMachine(terminal, null);
  const { parent } = terminal;
  if (!parent || !machine || parent.includes("/")) return parent ?? null;
  return `${machine}/${parent}`;
}

// The parent counts its sub-agents and sits in the most urgent group among
// its own status and theirs, like the sidebar.
function withSubagents(row, subs) {
  const statuses = [
    row.status,
    ...subs.map((s) => subagentStatus(s.agent?.status ?? s.terminal.status)),
  ];
  return {
    ...row,
    subagents: subs.length,
    group: GROUPS[mostUrgent(statuses)] ?? row.group,
    panel: { ...row.panel, agent: { ...row.panel.agent, subagents: subs.map(subagentName) } },
  };
}

// The sub-agents under the one at `i` of a depth-first list: the deeper ones right after it.
function beneath(subs, i) {
  const end = subs.findIndex((s, j) => j > i && s.depth <= subs[i].depth);
  return subs.slice(i + 1, end === -1 ? subs.length : end);
}

const subagentName = ({ terminal }) =>
  terminal.name || terminal.template || terminal.program?.name || terminal.address;

// The sidebar's rule: done and idle are one status for a status time, and a
// sub-agent reports to its parent, so its done is the parent's news.
const doneAsIdle = (status) => (status === "done" ? "idle" : status);

const subagentStatus = (status) => agentStatus(doneAsIdle(status));

// A sub-agent with a pane has its own status time; one without shows none,
// like the sidebar. `nested`: the sub-agents beneath it.
function subagentRow(sub, parent, inputs, nested) {
  const { terminal, depth, agent } = sub;
  const detail = subagentName(sub);
  const status = subagentStatus(agent?.status ?? terminal.status);
  const time = agent ? statusFor(agent, inputs) : null;
  return {
    kind: "agent",
    key: `agent:${terminal.address}`,
    address: terminal.address,
    ...parent.place,
    place: parent.place,
    depth,
    pane: Boolean(agent),
    status,
    seq: agent?.seq ?? 0,
    statusFor: time,
    group: parent.group,
    program: terminal.program ?? null,
    detail,
    title: agent?.title ?? "",
    subagents: 0,
    parent: parent.address,
    // Itself, in its parent's space.
    panel: {
      ...parent.panel,
      title: detail,
      agent: {
        status,
        program: terminal.program?.name ?? null,
        title: agent?.title ?? "",
        statusFor: time,
        machine: parent.panel.agent.machine,
        subagents: nested.map(subagentName),
      },
    },
  };
}

// Where an agent works, shared by its sub-agents' rows: its space's facts
// from the same inputs and rules as the Spaces tab's rows, so both tabs agree
// on a space's badge, issue, branch and PR, and the machine it runs on.
function placeOf(a, sp, inputs) {
  const facts = factsOf(sp, inputs);
  const pr = prOf(facts, inputs);
  const spaceName = sp?.name ?? a.space_name;
  return {
    space: a.space,
    tabName: a.tab_name,
    spaceName,
    badge: badge({ name: spaceName, color: sp?.color }),
    issue: sp ? issueOf(sp, facts, pr, inputs) : null,
    pr,
    branch: facts?.branch ?? sp?.branch ?? null,
    machine: agentMachine(a, sp),
  };
}

const spaceOf = (a, inputs) => inputs.spaces.find((s) => s.id === a.space) ?? null;
const factsOf = (sp, inputs) => (sp ? (inputs.git[sp.id] ?? null) : null);
// The space's where, without the machine the Agent section already names.
function whereButMachine(sp, facts) {
  const { machine: _, ...rest } = where(sp, facts);
  return rest;
}

const tabOf = (a, sp) => sp?.tabs?.find((t) => t.id === a.tab) ?? null;

// An agent's row: `place`, its space's facts, spread on the row too.
function agentRow(a, inputs) {
  const status = agentStatus(a.status);
  const sp = spaceOf(a, inputs);
  const place = placeOf(a, sp, inputs);
  const detail = agentDetail(a, tabOf(a, sp));
  const time = statusFor(a, inputs);
  return {
    kind: "agent",
    key: `agent:${a.address}`,
    address: a.address,
    ...place,
    place,
    depth: 0,
    pane: true,
    status,
    seq: a.seq ?? 0,
    statusFor: time,
    group: GROUPS[status] ?? null,
    program: a.program ?? null,
    detail,
    title: a.title ?? "",
    // The details panel: the agent, then its space like the Spaces tab's.
    panel: {
      title: detail,
      project: [place.spaceName, a.tab_name].filter(Boolean).join(" · "),
      agent: {
        status,
        program: a.program?.name ?? null,
        title: a.title ?? "",
        statusFor: time,
        machine: place.machine ?? "this computer",
        subagents: [],
      },
      issue: place.issue,
      pr: place.pr,
      where: sp ? whereButMachine(sp, factsOf(sp, inputs)) : null,
    },
  };
}

// How long the agent has been in its status (ms): the sidebar's stamp.
// Without one a working agent goes by its tab's working time, and any other
// has none.
function statusFor(a, inputs) {
  const stamp = inputs.stamps?.[a.address];
  const s = doneAsIdle(a.status);
  if (stamp?.s === s) return inputs.now - stamp.at;
  const tab = tabOf(a, spaceOf(a, inputs));
  if (s === "working" && tab?.working_since != null) return inputs.now - tab.working_since;
  return null;
}

// Whatever I may remember about an agent's work finds it.
function agentFields(row) {
  return [
    row.detail,
    row.title,
    row.tabName,
    row.spaceName,
    row.branch,
    row.issue?.key,
    row.issue?.title,
    row.pr && `#${row.pr.number}`,
    row.pr?.title,
    row.program?.name,
    row.machine,
  ];
}

// Where the agent runs: its space's machine, else its address's prefix
// ("vps/t7"). Local agents have none.
function agentMachine(a, sp) {
  if (sp?.machine) return sp.machine;
  const slash = a.address.lastIndexOf("/");
  return slash > 0 ? a.address.slice(0, slash) : null;
}

// The sidebar's rule: a named tab, else the agent's title when it says
// something (not a path, user@host or the program's name), else the program.
function agentDetail(a, tab) {
  const program = a.program?.name ?? null;
  // A leading spinner or mark ("✳ ") is the program's, not the title's.
  const title = (a.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, "").trim();
  if (tab?.named && tab.name !== program) return tab.name;
  const telling =
    title &&
    title !== program &&
    title.toLowerCase() !== a.program?.key &&
    !/^[~/]/.test(title) &&
    !title.includes("@");
  return telling ? title : (program ?? a.address);
}

/** The list's entries, in order: `{ heading: { ...group, count } }` before
 *  each run of rows sharing a group, `{ item: row }` for a row. Rows with no
 *  group get no heading. */
export function headed(list) {
  const entries = [];
  let heading = null;
  for (const row of list) {
    if (row.group && row.group.key !== heading?.key) {
      heading = { ...row.group, count: 0 };
      entries.push({ heading });
    } else if (!row.group) heading = null;
    // A sub-agent goes with its parent's count, a worktree under an issue
    // or a PR with its row's.
    if (heading && !row.depth && !row.parent) heading.count++;
    entries.push({ item: row });
  }
  return entries;
}

/** A status time the way the sidebar writes it: <1m, 12m, 3h, 2d. */
export function statusAge(ms) {
  const m = Math.floor(ms / 60_000);
  if (m < 1) return "<1m";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}

/** The sidebar's stamps by address, from its storage file's text: its
 *  `changed`, itself JSON. Missing, empty or unparsable: null. */
export function parseStamps(text) {
  try {
    const changed = text ? JSON.parse(text).changed : null;
    return typeof changed === "string" ? JSON.parse(changed) : null;
  } catch {
    return null;
  }
}
