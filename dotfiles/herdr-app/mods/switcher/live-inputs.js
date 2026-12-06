// Live inputs: what the switcher's rows are built from (rows.js), read from
// herdr-app's live data and the cache in memory, so the switcher, the status
// bar and the Space panel build the same rows. Untested glue, like io.js.
//
//   liveInputs(cache, { stamps }) -> inputs   cache: the cache in memory, or
//                                   null before it's read; stamps: the
//                                   sidebar's status stamps, the switcher's own
//   spaceColors()                 -> { [spaceId]: color }

import { agents, panes, setShared, shared, spaces, terminals } from "herdr";
import { agentsBySpace } from "./agent-rows.js";
import { sortOf } from "./agents-sort.js";
import { emptyCache } from "./cache.js";
import { recentKeys } from "./io.js";
import { runningBySpace } from "./programs.js";

// Space colors as the sidebar keeps them, copied from the shipped picker's
// spaceColors(): shared "space.colors" by space id, a theme color name
// ("ansi6") or a picked #rrggbb. A space seen without one gets the theme
// color fewest spaces use, once; every mod does the same in the same order,
// so they agree.
const PROJECT_COLORS = ["ansi6", "ansi3", "ansi4", "ansi5", "ansi2", "ansi1"];
export function spaceColors() {
  const ids = new Set(spaces().map((p) => p.id));
  const kept = Object.fromEntries(
    Object.entries(shared("space.colors") ?? {}).filter(([id]) => ids.has(id)),
  );
  let changed = Object.keys(kept).length !== Object.keys(shared("space.colors") ?? {}).length;
  for (const p of spaces()) {
    if (kept[p.id] || p.name === "~") continue;
    const uses = (c) => Object.values(kept).filter((v) => v === c).length;
    kept[p.id] = PROJECT_COLORS.reduce((best, c) => (uses(c) < uses(best) ? c : best));
    changed = true;
  }
  if (changed) setShared("space.colors", kept);
  return kept;
}

// What a tab shows: its agent if it has one, else its first terminal.
function tabProgram(tab, allPanes) {
  const mine = allPanes.filter((p) => p.tab === tab.id && p.terminal);
  return (mine.find((p) => p.program?.agent) ?? mine[0])?.program ?? null;
}

export function liveInputs(cache, { stamps = null } = {}) {
  const colors = spaceColors();
  const ps = panes();
  const all = spaces();
  const running = runningBySpace(all, ps);
  const listed = agents();
  const live = terminals();
  // The Agents tab's agents in each space: parents only, as it counts them.
  const agentsIn = agentsBySpace({ agents: listed, terminals: live });
  return {
    spaces: all.map((sp) => ({
      ...sp,
      color: colors[sp.id] ?? null,
      running: running[sp.id] ?? [],
      agents: agentsIn[sp.id] ?? 0,
      tabs: sp.tabs.map((tab) => ({ ...tab, program: tabProgram(tab, ps) })),
    })),
    ...(cache ?? emptyCache()),
    recent: recentKeys(),
    now: Date.now(),
    agents: listed,
    terminals: live,
    // The sidebar's agents sort, the Agents tab's view. ctrl-e on the Agents
    // tab writes it, so both follow each other.
    sort: sortOf(shared("agents.sort")),
    stamps,
  };
}
