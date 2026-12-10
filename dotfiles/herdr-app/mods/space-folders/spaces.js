// Workspace spaces adapted from Herdr's shipped spaces mod. Worktrees sit under their checkout,
// grouped by machine when more than one is known. After a space's name, the repo
// its first terminal is in now, only where unusual: branch, ahead/behind. Agent state lives in the agents list, not here. Click to
// switch, right-click for its menu, drag to reorder.
//
// Folders (this is Herdr's sheet-side, cloned): spaces dropped on a folder go in it, dropped on a
// space they join its folder, dropped anywhere else in the list they leave. A folder folds;
// right-click colors, edits or deletes it. A folder can start its new spaces in a folder, and
// collect the spaces working in folders matching its rules. A folder on this computer takes in
// another machine too, with its header and spaces, when a rule matches the machine's name or the
// folder one of its spaces works in. See folders.js.

import { div, svg, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { spaces, machines, panes, agents, run, openOverlay, exec, hc, shared, setShared, watchFolder, window, checking, layoutOptions } from "herdr";
import { mark, programTab, CHANGED } from "./agents.js";
import { folderIcon } from "./icons.js";
import { ROW, MOD, URGENT, FILLS, FILTER, HOSTS, hostOf, machineShown, filterMachine, folders, folderOf, machineFolder, indent, localId, newSpaceIn, newFolder, refreshFolders, saveFolders, reorderFolders, toggleFolder, dropSpace } from "./folders.js";

// Where a space is now: its first terminal's live folder, else where it was made.
// `ps`: panes(), read once by the caller (each read copies every pane).
export function place(s, ps) {
  const tabs = new Set((s.tabs ?? []).map((c) => c.id));
  return ps.find((p) => tabs.has(p.tab) && p.cwd)?.cwd || s.folder;
}

function spaceLocations(sp, ps) {
  const spaceByTab = new Map();
  const cwdBySpace = new Map();
  for (const s of sp) for (const tab of s.tabs ?? []) spaceByTab.set(tab.id, s.id);
  // Pane order decides the first live folder, even for a space with multiple tabs.
  for (const pane of ps) {
    const id = spaceByTab.get(pane.tab);
    if (id && pane.cwd && !cwdBySpace.has(id)) cwdBySpace.set(id, pane.cwd);
  }
  const locations = sp.map(s => {
    const machine = s.machine ?? null;
    const cwd = cwdBySpace.get(s.id) ?? s.folder;
    return { machine, cwd, key: JSON.stringify([machine, cwd]) };
  });
  return { spaceByTab, locations };
}
const RAIL_CELL = 32;
// A tab's name as Herdr's tab bar gives it (sheet-tabs): a tab Herdr named (unnamed, or after its
// program) follows its agent's live title; a name the person gave stays.
const cleanTitle = (s) => (s ?? "").replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}]+/u, "").replace(/^\[ [!.] \] /, "").trim();
function tabLabel(tab, lead) {
  const prog = lead?.program?.name;
  const base = tab.named ? tab.name : prog ?? "Terminal";
  if (!lead?.program?.agent) return base;
  const live = cleanTitle(lead.title);
  const path = /^[~/]|^[A-Za-z]:\\/.test((lead.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
  const telling = live && live !== lead.terminal && live !== prog && !path && !live.includes("@") && live.toLowerCase() !== lead.program.key;
  return (programTab(tab, lead.program) || !tab.named) && telling ? live : base;
}
// A space with one agent shows that agent's name after its own, dim, as the agents list does;
// not when it says no more than the space's name, the program's or a tab number.
function soloName(w, tab, ps) {
  const lead = ps.find(p => p.tab === tab.id && p.program?.agent);
  if (!lead) return null;
  const label = tabLabel(tab, lead), same = (s) => (s ?? "").trim().toLowerCase() === label.trim().toLowerCase();
  if (!label || /^\d+$/.test(label) || [w.name, lead.program?.name, lead.program?.key].some(same)) return null;
  return label;
}
// A space's agents' tabs show under it when it has more than one; a tab with only terminals (a
// server, a shell) doesn't show. With one agent, the space says enough.
const TABS_FROM = 2;
// A space where nothing happened for this long goes grey.
const STALE = 24 * 60 * 60 * 1000;
const quietOn = () => layoutOptions().quiet_spaces !== false;
// The most agent marks a folded folder or space shows side by side; past that, "+N".
const MARKS = 8;
// The order those marks go in: needs you, done, working, idle, then frozen: idle in a space where
// nothing happened for a day, a snowflake.
const MARK_ORDER = [...URGENT, "idle", "frozen"];
const asShown = (status, stale) => stale && status === "idle" ? "frozen" : status;
const byMark = (a, b) => MARK_ORDER.indexOf(a) - MARK_ORDER.indexOf(b);

// A space's name and its git tail never shrink below this, so a short one ("api")
// stays readable instead of turning into an ellipsis next to a long branch.
const SIDE_MIN = 48;
// The most a space's name takes when its one agent's name follows it.
const SOLO_NAME = 200;
const railCell = (el) => h_flex().flex_none().justify_center().child(el);
const base = (path) => path.replace(/\/+$/, "").split("/").pop();
// A repo's name from its git folder: the folder holding .git, a bare repo's own
// name, or the folder holding a hidden bare repo (<project>/.bare).
const repoName = (common) => {
  if (common.endsWith("/.git")) return base(common.slice(0, -5));
  const own = base(common);
  return own === ".bare" ? base(common.slice(0, -own.length - 1)) : own.replace(/\.git$/, "");
};
// Changes made outside Herdr (an editor's save, a commit in another app): looked
// for this often, in repos the list shows, while the window is in front.
const FALLBACK = 60000;
// Places looked at together (two git runs each). All at once, a few hundred spaces
// run out of the app's open files (256 when started from the Dock on macOS) or
// past a machine core's 16 running execs, and those spaces wait for FALLBACK.
const AT_ONCE = 6;

// Both runs, finished: a place isn't done while one of its runs still holds a slot.
async function both(a, b) {
  const done = await Promise.allSettled([a, b]);
  const failed = done.find((d) => d.status === "rejected");
  if (failed) throw failed.reason;
  return done.map((d) => d.value);
}

export const PALETTE = [
  ["ansi6", "Cyan"], ["ansi3", "Yellow"], ["ansi4", "Blue"],
  ["ansi5", "Magenta"], ["ansi2", "Green"], ["ansi1", "Red"],
];
export const DEFAULT_COLOR = PALETTE[0][0];
// A colored square with the space's first letter, or its leading emoji. Theme colors can be
// too pale under a letter, so color names map to one strong color per hue, light and dark alike.
const STRONG = { ansi6: "#1b8a7e", ansi3: "#c8653a", ansi4: "#3f74d9", ansi5: "#7461e0", ansi2: "#2f8f55", ansi1: "#c24f84" };
const lettersOn = () => layoutOptions().space_marks === "letter";
// The color a space shows: the swatches in its menu use the same one.
export const markFill = (t, color) => lettersOn() && STRONG[color ?? DEFAULT_COLOR] || colorFill(t, color);
const luminance = hex => {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(c => c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const letterMark = (name, fill, size, text) => h_flex().size(size).flex_none().rounded(5).bg(fill)
  .items_center().justify_center().text_size(text).font_bold()
  // White on the strong colors; on a custom color, whichever of white or near-black reads better.
  .text_color(/^#[0-9a-f]{6}$/i.test(fill) && !Object.values(STRONG).includes(fill) && luminance(fill) > 0.18 ? "#1b1b1b" : "#ffffff")
  .child(EMOJI.exec(name)?.[0] ?? ([...name][0]?.toUpperCase() ?? "?"));

// A theme color at an opacity from 0 to 1: "#rrggbb" gets an alpha; anything else stays as it is.
const tint = (color, a) => /^#[0-9a-f]{6}$/i.test(color) ? color + Math.round(a * 255).toString(16).padStart(2, "0") : color;
// Part k of the way from one "#rrggbb" to another; anything else gives the first.
const between = (a, b, k) => [a, b].every(c => /^#[0-9a-f]{6}/i.test(c))
  ? "#" + [1, 3, 5].map(i => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - k) + parseInt(b.slice(i, i + 2), 16) * k).toString(16).padStart(2, "0")).join("")
  : a;
// A space quiet for a day falls away in the list: its name past dim, toward the sidebar itself, and
// its mark grey instead of its color, and faded.
const staleInk = t => between(t.dim, t.chrome, 0.3);
// The space in front stands out: its row a step lighter than the theme's selection. A selection
// that is a veil ("#rrggbbaa", Herdr's default) gets a thicker one; a solid one moves toward the text.
const ACTIVE_VEIL = 1.8;
const ACTIVE_LIFT = 0.08;
const activeFill = (t) => {
  const s = t.selected ?? "";
  if (/^#[0-9a-f]{8}$/i.test(s)) return s.slice(0, 7) + Math.min(255, Math.round(parseInt(s.slice(7), 16) * ACTIVE_VEIL)).toString(16).padStart(2, "0");
  return /^#[0-9a-f]{6}$/i.test(s) ? between(s, t.foreground, ACTIVE_LIFT) : s;
};
const STALE_MARK = 0.6;

const colorFill = (t, color) => typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color)
  ? color : t[color ?? DEFAULT_COLOR] ?? t[DEFAULT_COLOR];

// Keep the whole leading emoji in the avatar (same rule in spaces and picker).
// Newer pictographs such as 🖥 may be drawn as emoji without VS16. A trailing
// selector, modifier or joiner can signal that we matched only part of a glyph.
const EMOJI = /^(?:[#*0-9]\uFE0F?\u20E3|\p{Regional_Indicator}{2}|(?:\p{Emoji_Presentation}|(?=[\u{1F000}-\u{1FFFF}])\p{Extended_Pictographic}|\p{Extended_Pictographic}(?=\uFE0F)|\p{Emoji_Modifier_Base}(?=\p{Emoji_Modifier}))\uFE0F?[\p{Emoji_Modifier}\u{E0020}-\u{E007F}]*(?:\u200D\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?)*)(?![\p{Grapheme_Extend}\p{Emoji_Modifier}\u200D])/u;

// A space speaks up only when something in it needs you.
function glyph(status) {
  return status === "blocked" || status === "done" ? "●" : "·";
}

function tone(t, status) {
  return t[status] ?? t.unknown;
}

export async function coreMachines() {
  const result = await hc(["machine", "ls", "--json"]);
  return result.code === 0 ? (JSON.parse(result.stdout).machines ?? []).filter(m => !m.temporary) : null;
}

export class SpaceList {
  constructor(cx, persist) {
    this.persist = persist;
    this.git = {}; // location key -> { name, branch, ahead, behind, repo, linked }, null: not a repo
    this.checked = {}; // location key -> when it was last looked at
    this.unsure = new Set(); // locations git couldn't answer for (a machine away)
    this.pending = new Set(); // locations to look at next
    this.busy = {}; // pane -> an agent working or a program in front of its shell
    this.ready = {}; // machine -> its layout was readable at the last look
    this.at = {}; // space -> its location key at the last look
    this.watching = new Map(); // local repos' pending folder watches
    // Spaces made while this runs wait (at most a moment) for their git, so a
    // worktree appears under its repo instead of jumping there.
    this.shown = new Set(spaces().map((s) => s.id));
    this.born = {};
    this.pressed = null;
    this.over = null;
    this.overFolder = null; // the folder (or "out", the drop zone) a pressed space is over
    this.moving = null; // a folder being dragged: { machine, id, index }
    this.overMove = null;
    // The space in front at the last look and the folder it showed in, so a space made from there
    // (a key, the palette) can join it (see join).
    this.known = new Set(spaces().map((s) => s.id));
    this.front = null;
    this.coming = {}; // a new space -> { at, from: this.front then }
    // Every space in the order the list draws them, shown or folded away, for the keys that step
    // through the list (see step).
    this.seen = [];
    this.activeAt = -1; // the active space's place among the list's children (headers and rows), -1 when not drawn
    this.machines = [];
    this.machinesLoaded = false;
    try {
      this.reconnecting = JSON.parse(localStorage.getItem("machines.reconnecting") ?? "{}");
      if (!this.reconnecting || typeof this.reconnecting !== "object" || Array.isArray(this.reconnecting)) this.reconnecting = {};
      for (const state of Object.values(this.reconnecting)) state.busy = false;
    } catch { this.reconnecting = {}; }
    try { this.folded = new Set(JSON.parse(localStorage.getItem("machines.folded") ?? "[]")); } catch { this.folded = new Set(); }
    // Spaces whose agents' tabs are folded away, by id.
    try { this.tabsFolded = new Set(JSON.parse(localStorage.getItem("tabs.folded") ?? "[]")); } catch { this.tabsFolded = new Set(); }
    if (checking()) return;
    this.refreshMachines(cx);
    cx.timer.every(15000, cx => { if (window()?.visible) this.refreshMachines(cx); });
    // Refresh only when the refs could have changed (see `due`). New and closed spaces are
    // followed while the window is away too: a space made or closed then still lands right.
    cx.timer.every(250, cx => {
      this.track();
      if (window()?.visible) this.checkNew(cx);
    });
  }

  // ---- folders ----

  // A new space goes in its folder and under the space it was made from; when the space in front
  // closes, the one above it in the list comes in front.
  track() {
    const now = Date.now(), sp = spaces();
    this.closed(sp);
    this.join(sp, now, this.adopt(sp, now));
  }

  // One space down (1) or up (-1) from the one in front, past the spaces in folded folders and
  // machines, round from the end to the top.
  step(dir) {
    const seen = this.seen, len = seen.length;
    if (!len) return;
    const at = seen.findIndex((s) => s.id === spaces().find((w) => w.active)?.id);
    const from = at >= 0 ? at : dir > 0 ? -1 : len;
    for (let n = 1; n <= len; n++) {
      const s = seen[(((from + dir * n) % len) + len) % len];
      if (s.shown) { run("space.select", { id: s.id }); return; }
    }
  }

  drop(spaceId, folder) {
    dropSpace(spaceId, folder, panes());
  }

  // A space made from a folder (its + or its menu) goes in it: the first new space on that
  // machine, once Herdr has made it. Returns that space's id, also for one made in no folder (a
  // machine's +), so join leaves it alone.
  adopt(sp, now) {
    const want = shared("space-folders.new");
    if (!want) return null;
    // In no folder, Herdr picks the machine (the one in front): any will do.
    const on = (s) => !want.id || (s.machine ?? null) === (want.machine ?? null);
    const before = new Set(want.before), fresh = sp.find((s) => !before.has(s.id) && on(s));
    if (fresh || now > want.until) setShared("space-folders.new", null);
    if (!fresh) return null;
    const f = folders(want.machine);
    if (f.list.some((x) => x.id === want.id)) saveFolders(want.machine, { ...f, of: { ...f.of, [localId(fresh)]: want.id } });
    return fresh.id;
  }

  // A space made from the one in front (Herdr's new-space keys, the palette) goes right under it
  // (see settle): a new space that comes up in front within a few seconds, on the same machine,
  // the only one that appeared then. Not one a + made (`made`), nor the spaces of a machine coming in.
  join(sp, now, made) {
    const fresh = sp.filter((s) => !this.known.has(s.id));
    for (const s of fresh) {
      this.known.add(s.id);
      if (fresh.length === 1 && s.id !== made && this.front) this.coming[s.id] = { at: now, from: this.front };
    }
    for (const [id, c] of Object.entries(this.coming)) if (now - c.at > 3000) delete this.coming[id];
    const front = sp.find((s) => s.active), c = front && this.coming[front.id];
    if (c) {
      delete this.coming[front.id];
      if ((front.machine ?? null) === c.from.machine) this.settle(sp, front, c.from);
    }
    // A space just made isn't where the next one comes from until it shows.
    if (front && !fresh.some((s) => s.id === front.id)) {
      const machine = front.machine ?? null, shown = this.seen.find((e) => e.id === front.id);
      this.front = { id: front.id, machine, folder: shown ? shown.folder : folderOf(front, folders(machine), panes()), near: this.near(front.id) };
    }
  }

  // A new space `s` under the space it was made from: in that one's folder, and after it in
  // Herdr's order, which the list keeps inside a folder (a checkout's worktrees stay between
  // them). space.move's index is where it ends up, from 1.
  settle(sp, s, from) {
    const f = folders(from.machine);
    if (from.folder && f.of[localId(s)] === undefined && f.list.some((x) => x.id === from.folder)) {
      saveFolders(from.machine, { ...f, of: { ...f.of, [localId(s)]: from.folder } });
    }
    const i = sp.findIndex((w) => w.id === from.id), j = sp.findIndex((w) => w.id === s.id);
    if (i >= 0 && j >= 0 && j !== i + 1) run("space.move", { id: s.id, index: j > i ? i + 2 : i + 1 });
  }

  // Where to go when this space closes: the space shown above it in the list, else the one below.
  // Spaces in folded folders don't count.
  near(id) {
    const list = this.seen.filter((e) => e.shown || e.id === id), i = list.findIndex((e) => e.id === id);
    return i < 0 ? null : (list[i - 1] ?? list[i + 1])?.id ?? null;
  }

  // The space in front is gone (closed): show the one above it in the list, where Herdr picks by
  // its own order, which folders don't change.
  closed(sp) {
    const was = this.front;
    if (!was?.id || sp.some((s) => s.id === was.id)) return;
    this.front = null;
    if (was.near && sp.some((s) => s.id === was.near)) run("space.select", { id: was.near });
  }

  save(key, value) {
    if (this.persist) localStorage.setItem(key, JSON.stringify(value));
  }

  checkNew(cx) {
    const now = Date.now();
    const sp = spaces(), ms = machines();
    for (const s of sp) if (!this.shown.has(s.id)) this.born[s.id] ??= now;
    const due = this.due(now, sp, panes(), ms);
    if (due.size) this.refreshGit(due, cx);
    if (sp.some((s) => !this.shown.has(s.id)) || this.orderingDue(now, ms)) cx.notify();
  }

  // Places whose git could have changed: new ones (a new space, a cd), where a
  // command or an agent's turn just ended (a checkout, a commit, edits), those on
  // a machine that is back, and repos in view whose fallback is due.
  due(now, sp, ps, ms) {
    // Moved there: what it knew of that place may be old.
    const { spaceByTab, locations } = spaceLocations(sp, ps);
    const at = Object.fromEntries(sp.map((s, i) => [s.id, locations[i].key]));
    const placeByKey = new Map();
    for (const loc of locations) if (loc.cwd) placeByKey.set(loc.key, loc.machine);
    const keys = new Set(placeByKey.keys());
    for (const k of Object.keys(this.git)) if (!keys.has(k)) {
      delete this.git[k];
      delete this.checked[k];
      this.unsure.delete(k);
    }
    const repos = new Set(Object.values(this.git).filter(Boolean).map((g) => g.repo));
    for (const [repo, pending] of this.watching) if (!repos.has(JSON.stringify([null, repo]))) {
      this.watching.delete(repo);
      pending.cancel();
    }
    const due = new Set([...keys].filter((k) => !(k in this.git)));
    for (const [id, k] of Object.entries(at)) if (this.at[id] && this.at[id] !== k && keys.has(k)) due.add(k);
    this.at = at;
    const busy = {};
    for (const p of ps) {
      const space = spaceByTab.get(p.tab);
      if (!p.terminal || !space) continue;
      busy[p.pane] = p.status === "working" || !(p.program?.shell || p.program?.agent);
      if (this.busy[p.pane] && !busy[p.pane]) this.sameRepo(at[space], keys).forEach((k) => due.add(k));
    }
    this.busy = busy;
    const returned = new Set();
    for (const m of ms) {
      const ready = m.layout === "ready";
      if (ready && this.ready[m.name] === false) returned.add(m.name);
      this.ready[m.name] = ready;
    }
    const active = window()?.active;
    for (const [key, machine] of placeByKey) {
      if (returned.has(machine)) due.add(key);
      if (active && (this.git[key] || this.unsure.has(key)) && !this.folded.has(machine)
        && now - (this.checked[key] ?? 0) > FALLBACK) due.add(key);
    }
    return due;
  }

  // `key` and the other places in its repo (a commit there moves their ahead/behind).
  sameRepo(key, keys) {
    const repo = this.git[key]?.repo;
    return [key, ...(repo ? [...keys].filter((k) => this.git[k]?.repo === repo) : [])];
  }

  refreshMachines(cx) {
    cx.spawn(async cx => {
      try {
        const known = await coreMachines();
        if (known) {
          this.machines = known;
          this.machinesLoaded = true;
          // Which machine each one runs under, for the machine filter (and the agents list's).
          const hosts = Object.fromEntries(known.map(m => [m.name, hostOf(m)]).filter(([, h]) => h !== undefined));
          if (JSON.stringify(hosts) !== JSON.stringify(shared(HOSTS) ?? {})) setShared(HOSTS, hosts);
          // Another version may have re-paired the machine while this store was inactive.
          let repaired = false;
          for (const machine of known) {
            if (machine.state !== "connected" || !Object.hasOwn(this.reconnecting, machine.name)) continue;
            if (this.reconnecting[machine.name].busy) continue;
            delete this.reconnecting[machine.name];
            repaired = true;
          }
          if (repaired) this.save("machines.reconnecting", this.reconnecting);
        }
      } catch {}
      // Another screen may have changed a machine's folders.
      try { await refreshFolders([null, ...this.machines.filter((m) => m.state === "connected").map((m) => m.name)]); } catch {}
      cx.notify();
    });
  }

  rebuilt(machine) {
    return machine?.state === "unreachable" && /^a different core answers there \("[^"]+"\)$/.test(machine.why ?? "");
  }

  reconnect(machine, cx) {
    const name = machine.name;
    if (this.reconnecting[name]?.busy) return;
    const state = this.reconnecting[name] ??= { machine, removed: false };
    state.busy = true;
    state.error = null;
    this.save("machines.reconnecting", this.reconnecting);
    cx.notify();
    cx.spawn(async cx => {
      try {
        const ask = async args => {
          const r = await hc([...args, "--json"]);
          if (r.code !== 0) {
            let error;
            try { error = JSON.parse(r.stdout || r.stderr).error?.message; } catch {}
            throw new Error(error || r.stderr || r.stdout || "Couldn't connect.");
          }
        };
        if (!state.removed) {
          await ask(["machine", "rm", name]);
          state.removed = true;
          this.save("machines.reconnecting", this.reconnecting);
        }
        const args = ["machine", "add"];
        if (machine.via) args.push("--via", machine.target);
        else args.push(machine.target);
        args.push("--name", name);
        if (machine.session) args.push("--session", machine.session);
        if (machine.temporary) args.push("--temp");
        await ask(args);
        this.folded.delete(name);
        this.save("machines.folded", [...this.folded]);
        delete this.reconnecting[name];
      } catch (e) {
        state.error = String(e.message ?? e);
        state.busy = false;
      }
      this.save("machines.reconnecting", this.reconnecting);
      this.refreshMachines(cx);
      cx.notify();
    });
  }

  // One look at a time, each place once however often it was asked for meanwhile.
  refreshGit(keys, cx) {
    for (const k of keys) this.pending.add(k);
    if (this.refreshing) return;
    this.refreshing = true;
    cx.spawn(async (cx) => {
      while (this.pending.size) {
        const keys = [...this.pending];
        this.pending.clear();
        let next = 0;
        await Promise.all(Array.from({ length: Math.min(AT_ONCE, keys.length) }, async () => {
          while (next < keys.length) await this.check(keys[next++], cx);
        }));
      }
      this.refreshing = false;
      cx.notify();
    });
  }

  // One place's git: branch, ahead/behind, its repo.
  async check(key, cx) {
    const [on, cwd] = JSON.parse(key);
    this.checked[key] = Date.now();
    this.unsure.delete(key);
    try {
      // Ref-only reads avoid scanning the worktree or waking its index watch.
      // Two reads: a folder name may itself contain a newline.
      const [r, common] = await both(
        exec("git", ["rev-parse", "--path-format=absolute", "--show-toplevel"], { cwd, on }),
        exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd, on }),
      );
      if (r.code !== 0 || common.code !== 0) {
        // Only git's own "no" is remembered as no repo; anything else is asked again.
        if (!/not a git repository/i.test(r.code !== 0 ? r.stderr : common.stderr)) {
          this.unsure.add(key);
          this.git[key] ??= null;
        } else this.git[key] = null;
        return;
      }
      // The repo's own .git folder names it; a worktree's top differs from it.
      const top = r.stdout.replace(/\n$/, ""), repo = common.stdout.replace(/\n$/, "");
      const [branch, counts] = await both(
        exec("git", ["symbolic-ref", "-q", "HEAD"], { cwd, on }),
        exec("git", ["rev-list", "--left-right", "--count", "HEAD...@{upstream}"], { cwd, on }),
      );
      const name = repoName(repo);
      const [ahead, behind] = counts.code === 0 ? counts.stdout.trim().split(/\s+/).map(Number) : [0, 0];
      const info = { name, branch: branch.code === 0 ? branch.stdout.trim().replace(/^refs\/heads\//, "") : "(detached)", ahead, behind, repo: JSON.stringify([on, repo]), linked: repo !== `${top}/.git` };
      this.git[key] = info;
      if (!on) this.watch(repo, cx);
    } catch {
      // Couldn't ask (the machine is away): keep what it showed, look again later.
      this.git[key] ??= null;
      this.unsure.add(key);
    }
  }

  watch(repo, cx) {
    if (this.watching.has(repo)) return;
    const pending = watchFolder(repo);
    this.watching.set(repo, pending);
    cx.spawn(async (cx) => {
      let current = pending;
      try {
        for (;;) {
          await current;
          if (this.watching.get(repo) !== current) return;
          const mine = JSON.stringify([null, repo]);
          const keys = Object.keys(this.git).filter((k) => this.git[k]?.repo === mine);
          if (!keys.length) break;
          this.refreshGit(keys, cx);
          current = watchFolder(repo);
          this.watching.set(repo, current);
        }
      } catch {}
      if (this.watching.get(repo) === current) this.watching.delete(repo);
    });
  }

  menu(w) {
    openOverlay({ mod: "sheet-side", kind: "popup", width: 216, height: 260, props: { menu: "space", space: w.id } });
  }

  orderingDue(now, ms) {
    return this.ordering && now - this.ordering.at >= 1000
      && this.ordering.machines.every(name => ms.some(m => m.name === name && m.layout === "ready"));
  }

  // Spaces in order, each worktree space moved under its main checkout's.
  ordered(sp, ms) {
    const { locations } = spaceLocations(sp, panes());
    const now = Date.now();
    const list = sp.map((w, i) => {
      const key = locations[i].key;
      if (!this.shown.has(w.id) && (key in this.git || now - (this.born[w.id] ??= now) > 1500))
        this.shown.add(w.id);
      return { w, i, g: this.git[key] ?? null };
    });
    const mains = new Set(list.filter((r) => r.g && !r.g.linked).map((r) => r.g.repo));
    const nested = (r) => r.g?.linked && mains.has(r.g.repo);
    const worktrees = new Map();
    for (const r of list) {
      if (!nested(r)) continue;
      if (!worktrees.has(r.g.repo)) worktrees.set(r.g.repo, []);
      worktrees.get(r.g.repo).push({ ...r, tree: true });
    }
    const out = [];
    const placed = new Set(); // repos whose worktrees are listed (under the first of its spaces)
    for (const r of list) {
      if (nested(r)) continue;
      out.push({ ...r, tree: false });
      if (!r.g || r.g.linked || placed.has(r.g.repo)) continue;
      placed.add(r.g.repo);
      for (const k of worktrees.get(r.g.repo) ?? []) out.push(k);
    }
    // Simulate the batch so later indexes include earlier moves. An attempted
    // write can lose a sync conflict: allow the echo to settle before retrying.
    const order = sp.map(w => w.id);
    const target = out.map(r => r.w.id);
    const key = JSON.stringify([order, target, ms]);
    if (order.every((id, i) => id === target[i])) {
      this.ordering = null;
    } else if (this.ordering?.key !== key || this.orderingDue(now, ms)) {
      const moved = new Set();
      this.ordering = { key, at: Date.now(), machines: [] };
      for (let i = 0; i < out.length; i++) {
        const from = order.indexOf(out[i].w.id);
        if (from === i) continue;
        run("space.move", { id: out[i].w.id, index: i + 1 });
        moved.add(out[i].w.machine ?? null);
        order.splice(i, 0, order.splice(from, 1)[0]);
      }
      this.ordering.machines = [...moved];
    }
    return out.filter(r => this.shown.has(r.w.id));
  }

  // Whether a machine's spaces are still coming in.
  machineLoading(m, sp, ms) {
    const layout = ms.find(k => k.name === m)?.layout;
    return layout === "loading" || (!layout && this.machines.some(k => k.name === m && k.state === "connected"))
      || sp.some(s => (s.machine ?? null) === m && !this.shown.has(s.id));
  }

  loadingRow(m, t, collapsed) {
    return h_flex().id(`machine-loading-${m ?? "local"}`).h(ROW).flex_none().px(collapsed ? 0 : 8).items_center().when(collapsed, el => el.justify_center()).text_size(12).text_color(t.dim).child(collapsed ? "…" : "Loading…");
  }

  // The rows, under a header per machine once one isn't this computer: each machine's folders
  // with their spaces, then its spaces in no folder. A machine a folder on this computer takes in
  // shows in that folder instead of below.
  grouped(t, collapsed, sp, ms, colors) {
    // The machine filter (FILTER) leaves only the chosen machine and the machines under it.
    const rows = this.ordered(sp, ms).filter(r => machineShown(r.w.machine ?? null)), ps = panes();
    const fromIndex = this.pressed === null ? -1 : sp.findIndex(s => s.id === this.pressed);
    let active = null;
    const draw = r => {
      const fill = markFill(t, r.color || colors[r.w.id]);
      const el = collapsed ? this.compact(r, t, fill) : this.row(r, t, fill, fromIndex, sp);
      if (r.w.active) active = el;
      return el;
    };
    const last = this.lastActivity(), now = Date.now();
    const quiet = quietOn();
    const stale = w => quiet && !w.active && last.has(w.id) && now - last.get(w.id) > STALE;
    const ctx = { t, collapsed, sp, ms, ps, draw, stale, seen: [], fills: {} };
    const remote = [...new Set([...rows.map(r => r.w.machine).filter(Boolean), ...this.machines.map(m => m.name), ...Object.keys(this.reconnecting)])]
      .filter(m => machineShown(m)).sort();
    const guests = remote.map(m => {
      const mine = rows.filter(r => r.w.machine === m);
      return { m, rows: mine, folder: machineFolder(m, mine, ps) };
    });
    // With this computer filtered away, its folders go too: the machines they'd take in stand alone.
    const here = machineShown(null), chosen = filterMachine();
    const housed = here ? guests.filter(g => g.folder) : [], loose = here ? guests.filter(g => !g.folder) : guests;
    const local = here ? rows.filter(r => !r.w.machine) : [];
    const out = chosen ? this.chosenMachine(chosen, guests, ctx)
      // Filtered to this computer: no header for it, the Spaces heading names it.
      : chosen === null ? [...this.foldered(local, null, ctx, { guests: housed }), ...loose.flatMap(g => this.machineSection(g.m, g.rows, ctx))]
      : loose.length
      ? [...this.machineSection(null, local, ctx, { guests: housed }), ...loose.flatMap(g => this.machineSection(g.m, g.rows, ctx))]
      : this.machineLoading(null, sp, ms) && !local.length && !housed.length ? [this.loadingRow(null, t, collapsed)]
      : this.foldered(local, null, ctx, { guests: housed });
    if (!out.length) out.push(this.filterEmpty(t, collapsed));
    this.seen = ctx.seen;
    // The colors spaces take from their folders, for the agents list; written only when they change.
    if (JSON.stringify(ctx.fills) !== JSON.stringify(shared(FILLS) ?? {})) setShared(FILLS, ctx.fills);
    // Where the active space's row lands among the children this returns: the list scrolls by its
    // direct children, and folders, machine headers, login notes and loading rows count too.
    this.activeAt = active ? out.indexOf(active) : -1;
    return out;
  }

  // The list filtered to another machine: its folders and spaces without its header (the Spaces
  // heading names it), the machines under it in its folders whose rules take them, the rest after.
  // Not connected, it keeps its header, which says why and offers a login or a reconnect.
  chosenMachine(m, guests, ctx) {
    const own = guests.find(g => g.m === m), machine = this.machines.find(k => k.name === m);
    if (!own || machine?.state !== "connected" || this.reconnecting[m]) return guests.flatMap(g => this.machineSection(g.m, g.rows, ctx));
    if (!own.rows.length && this.machineLoading(m, ctx.sp, ctx.ms)) return [this.loadingRow(m, ctx.t, ctx.collapsed)];
    const under = guests.filter(g => g !== own).map(g => ({ ...g, folder: machineFolder(g.m, g.rows, ctx.ps, m) }));
    return [
      ...this.foldered(own.rows, m, ctx, { guests: under.filter(g => g.folder) }),
      ...under.filter(g => !g.folder).flatMap(g => this.machineSection(g.m, g.rows, ctx)),
    ];
  }

  // The list when the machine filter leaves nothing (a machine gone, or asleep without spaces): a
  // row that says so and shows every machine again.
  filterEmpty(t, collapsed) {
    const name = shared(FILTER) || "this computer";
    return h_flex().id("filter-empty").h(ROW).flex_none().px(collapsed ? 0 : 8).gap(7).items_center().rounded(7)
      .text_size(12).text_color(t.dim).cursor_pointer().hover(s => s.bg(t.hover).text_color(t.foreground))
      .when(collapsed, el => el.w(RAIL_CELL).justify_center().tooltip(`Nothing on ${name}. Click to show all machines.`))
      .on_click(() => setShared(FILTER, null))
      .child(collapsed ? "…" : `Nothing on ${name} · Show all`);
  }

  // A machine's folders, each with its spaces and the machines it takes in, then the spaces in
  // none. A worktree goes where its checkout's space goes. Every space goes in ctx.seen in this
  // order, folded away or not, for the keys that step through the list.
  foldered(rows, machine, ctx, { guests = [], nested = false, hidden = false, color = null } = {}) {
    const show = (r, away) => {
      ctx.seen.push({ id: r.w.id, shown: !away, folder: r.folder });
      if (r.color) ctx.fills[r.w.id] = markFill(ctx.t, r.color);
      if (away) return [];
      const tabs = ctx.collapsed ? [] : this.agentTabs(r.w, ctx.ps);
      const row = { ...r, tabs, stale: ctx.stale(r.w), solo: tabs.length === 1 ? soloName(r.w, tabs[0], ctx.ps) : null };
      return [ctx.draw(row), ...(this.tabsFolded.has(r.w.id) ? [] : this.tabRows(row, ctx))];
    };
    const f = folders(machine), ps = panes();
    // A space in a colored folder takes the folder's color; in a grey one or none, the color of the
    // folder its machine is in (color), if any, else its own.
    const colorOf = id => (id && f.list.find(x => x.id === id)?.color) || color;
    let parent = null;
    const placed = rows.map(r => {
      if (!r.tree) parent = folderOf(r.w, f, ps);
      return { ...r, folder: parent, nested, color: colorOf(parent) };
    });
    return [
      ...f.list.flatMap((x, n) => {
        const inside = placed.filter(r => r.folder === x.id);
        const visitors = guests.filter(g => g.folder === x.id);
        const away = hidden || x.folded;
        return [
          ...(hidden ? [] : [this.folderHead(x, n, machine, [...inside, ...visitors.flatMap(g => g.rows)], ctx, nested)]),
          ...inside.flatMap(r => show(r, away)),
          ...visitors.flatMap(g => this.machineSection(g.m, g.rows, ctx, { nested: true, hidden: away, color: x.color || color })),
        ];
      }),
      ...placed.filter(r => !r.folder).flatMap(r => show(r, hidden)),
    ];
  }

  // When something last happened in each space: the last time one of its agents changed state, as
  // the agents list keeps it (CHANGED). Herdr's own times (an agent's since, a tab's changed_at)
  // start again at every restart, so they'd make every space look busy. A space without agents
  // isn't in it: how old it is isn't known.
  lastActivity() {
    const last = new Map(), changed = shared(CHANGED) ?? {};
    for (const a of agents()) {
      const at = changed[a.address];
      if (at && at > (last.get(a.space) ?? 0)) last.set(a.space, at);
    }
    return last;
  }

  // The tabs of a space that hold an agent. From TABS_FROM on they show under it; fewer, the
  // space's row has the agent's status itself.
  agentTabs(w, ps) {
    return (w.tabs ?? []).filter(c => ps.some(p => p.tab === c.id && p.program?.agent));
  }

  foldTabs(id, cx) {
    this.tabsFolded.has(id) ? this.tabsFolded.delete(id) : this.tabsFolded.add(id);
    this.save("tabs.folded", [...this.tabsFolded]);
    cx.notify();
  }

  // The status of every agent in these spaces, in MARK_ORDER.
  agentStatuses(rows, ps, stale) {
    return rows.flatMap(r => this.agentTabs(r.w, ps).map(c => asShown(c.status, stale(r.w)))).filter(s => MARK_ORDER.includes(s)).sort(byMark);
  }

  // Those statuses side by side, as the agents list marks them, at most MARKS, then how many more.
  marks(statuses, t) {
    const shown = statuses.slice(0, MARKS), more = statuses.length - shown.length;
    return h_flex().flex_none().gap(1).items_center()
      .children(shown.map(s => mark(t, s, true)))
      .when(more > 0, el => el.child(div().pl(2).text_size(10.5).text_color(t.dim).child(`+${more}`)));
  }

  // On a space that shows its agents' tabs, a chevron that folds them, like a folder's. Folded, it
  // shows their marks side by side. The chevron keeps its
  // press to itself, so clicking it doesn't show the space or start a drag.
  tabToggle(w, tabs, t, stale) {
    const folded = this.tabsFolded.has(w.id);
    const statuses = folded ? tabs.map(c => asShown(c.status, stale)).filter(s => MARK_ORDER.includes(s)).sort(byMark) : [];
    return h_flex().id(`space-tabs-${w.id}`).flex_none().gap(5).items_center().px(3).h(18).rounded(4).text_size(11.5).text_color(t.dim)
      .cursor_pointer().hover(s => s.bg(t.hover).text_color(t.foreground))
      .tooltip(folded ? "Show its agents" : "Hide its agents")
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_mouse_up("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); this.foldTabs(w.id, cx); })
      .when(statuses.length > 0, el => el.child(this.marks(statuses, t)))
      .child(svg(`mods/workspace-chrome/chevron-${folded ? "right" : "down"}.svg`).size(11));
  }

  // A space's agents' tabs, under its name: the agent's icon, the tab's name and its status, as in
  // the agents list. Click shows the tab (and its space), right-click opens Herdr's menu for it.
  tabRows({ w, tree, folder, nested, tabs, stale, color }, { t, ps }) {
    if (tabs.length < TABS_FROM) return [];
    // Under the space's name: past its mark (15) and the gap after it (9); a worktree's further in.
    const left = indent(folder, nested) + 24 + (tree ? 22 : 0);
    return tabs.map((c) => {
      const lead = ps.find(p => p.tab === c.id && p.program?.agent) ?? ps.find(p => p.tab === c.id);
      const program = lead?.program, on = w.active && c.active;
      const ink = on ? t.foreground : stale ? staleInk(t) : t.muted;
      return h_flex().id(`space-tab-${c.id}`).h(ROW - 2).flex_none().pl(left).pr(8).gap(7).items_center().rounded(7)
        .text_size(12).text_color(ink).when(on, el => el.font_medium())
        .hover(s => s.bg(t.hover)).cursor_pointer()
        .on_click(() => {
          if (!w.active) run("space.select", { id: w.id });
          if (!c.active || !w.active) run("tab.select", { id: c.id });
        })
        .on_mouse_down("right", () => openOverlay({ mod: "menu", kind: "popup", width: 200, props: { tab: "tab", target: { id: c.id, space: w.id } } }))
        .when(Boolean(program?.icon), el => el.child(div().flex_none().opacity(on ? 1 : stale ? 0.3 : 0.6)
          // In a colored folder, a one-color icon in the folder's color (Claude's, in yellow).
          .child(color && program.icon.endsWith(".svg") ? svg(program.icon).size(13).text_color(markFill(t, color))
            : program.tint ? svg(program.icon).size(13).text_color(ink) : image(program.icon).size(13))))
        .child(div().flex_1().min_w(0).truncate().child(tabLabel(c, lead)))
        // The agents list's mark: a ring when idle, a spinner while working, a dot when done, ! when it needs you.
        .child(mark(t, asShown(c.status, stale), true));
    });
  }

  // A folder's row, as tall as a space's: its mark, name, its agents' marks when folded, a + and a
  // chevron. Click folds it, right-click opens its menu, press and release on another folder
  // puts it there, and a space released on it goes in it.
  folderHead(f, n, machine, inside, { t, collapsed, ps, stale }, nested) {
    // Folded, it shows each agent in it: needs you, done, working, then idle.
    const statuses = f.folded ? this.agentStatuses(inside, ps, stale) : [];
    const status = statuses.find(s => URGENT.includes(s)) ?? null;
    const fill = f.color ? markFill(t, f.color) : t.dim;
    const menu = () => openOverlay({ mod: MOD, kind: "popup", width: 216, height: 180, props: { folderMenu: f.id, machine } });
    const folder = (size, color) => svg("mods/workspace-chrome/folder.svg").size(size).flex_none().text_color(color);
    // Like a space's mark: with letters, a tile in the folder's color holding a white folder; with
    // color dots, the folder itself in its color.
    const letters = lettersOn();
    // Its own icon (icons.js), when it has one, takes the glyph's place, tile and all.
    const own = folderIcon(f.icon, letters ? 18 : 15);
    const tile = own ? h_flex().w(letters ? 18 : 15).flex_none().items_center().justify_center().child(own)
      : letters
      ? h_flex().size(18).flex_none().rounded(5).items_center().justify_center().bg(fill).child(folder(12, "#ffffff"))
      : h_flex().w(15).flex_none().items_center().justify_center().child(folder(14, fill));
    if (collapsed) return railCell(h_flex().id(`folder-${f.id}`).relative().w(RAIL_CELL).h(26).rounded(6).justify_center().items_center()
      .cursor_pointer().hover(s => s.bg(t.hover)).tooltip(f.name)
      .on_click(() => toggleFolder(machine, f.id))
      .on_mouse_down("right", menu)
      .child(folderIcon(f.icon, 18) ?? (letters ? tile : folder(15, fill)))
      .when(Boolean(status), el => el.child(div().absolute().right(2).text_size(10).text_color(tone(t, status)).child(glyph(status)))));
    const target = this.pressed !== null && this.overFolder === f.id;
    const moving = this.moving, aimed = moving && moving.id !== f.id && this.overMove === f.id;
    return h_flex().relative().id(`folder-${f.id}`).h(ROW).flex_none().pl(indent(null, nested)).pr(8).gap(9).items_center().rounded(7)
      .cursor_pointer()
      .when(target, el => el.bg(t.selected).border_1().border_color(t.accent))
      .when(!target, el => el.hover(s => s.bg(t.hover)))
      .when(Boolean(moving) && moving.id === f.id && this.overMove !== f.id, el => el.opacity(0.5))
      .when(Boolean(aimed), el => el.child(div().absolute().left(0).right(0).h(2).bg(t.accent)
        .when(moving.index < n, line => line.bottom(0)).when(moving.index > n, line => line.top(0))))
      .on_mouse_down("left", () => { this.moving = { machine, id: f.id, index: n }; this.overMove = f.id; })
      .on_mouse_move((_e, cx) => {
        if (this.pressed !== null && this.overFolder !== f.id) { this.overFolder = f.id; this.over = null; cx.notify(); }
        const over = this.moving && (this.moving.machine ?? null) === (machine ?? null) ? f.id : null;
        if (this.moving && this.overMove !== over) { this.overMove = over; cx.notify(); }
      })
      .on_mouse_up("left", (_e, cx) => {
        const from = this.moving;
        if (this.pressed !== null) this.drop(this.pressed, f.id);
        else if (from && from.id !== f.id && this.overMove === f.id) reorderFolders(machine, from.id, f.id);
        this.pressed = this.over = this.overFolder = this.moving = this.overMove = null;
        cx.notify();
      })
      .on_click(() => toggleFolder(machine, f.id))
      .on_mouse_down("right", menu)
      .child(tile)
      .child(div().flex_1().min_w(SIDE_MIN).truncate().font_medium().text_color(t.foreground).child(f.name))
      // Folded, it still says when something in it is running or needs you.
      .when(statuses.length > 0, el => el.child(this.marks(statuses, t)))
      .child(div().id(`folder-add-${f.id}`).flex_none().px(4).rounded(4).text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground))
        .tooltip("New space here").on_click((_e, cx) => { cx.stop_propagation(); newSpaceIn(machine, f.id); }).child("+"))
      .child(svg(`mods/workspace-chrome/chevron-${f.folded ? "right" : "down"}.svg`).size(11).flex_none().text_color(t.dim));
  }

  // A machine's header and, unless it's folded, its folders and spaces. In a folder on this
  // computer (`nested`) the header is indented like the folder's spaces, and the machine's folders
  // and spaces a step further (see indent).
  machineSection(m, mine, ctx, { nested = false, guests = [], hidden = false, color = null } = {}) {
    const { t, collapsed, sp, ms } = ctx;
    const repair = this.reconnecting[m];
    const machine = this.machines.find(k => k.name === m) ?? repair?.machine;
    const connected = !m || machine?.state === "connected";
    const rebuilt = this.rebuilt(machine) || !!repair;
    const login = machine?.state === "needs_login" ? `hc machine login ${m}` : null;
    const folded = this.folded.has(m);
    // A machine stands apart from folders and spaces: its header lies on a faint band of the
    // theme's accent, and its icon sits on a tile of it.
    const glyphIcon = svg(`mods/workspace-chrome/${m ? "server" : "monitor"}.svg`).flex_none().text_color(t.accent);
    const icon = collapsed ? glyphIcon.size(13)
      : h_flex().size(16).flex_none().rounded(4).items_center().justify_center().bg(tint(t.accent, 0.22)).child(glyphIcon.size(11));
    const badge = div().absolute().right(-3).bottom(-2).size(6).rounded(3).border_1().border_color(t.chrome).bg(connected ? t.ansi2 : t.dim);
    const head = h_flex().id(`machine-${m ?? "local"}`).h(collapsed ? 26 : ROW - 2).flex_none().px(collapsed ? 0 : 8).when(!collapsed && nested, el => el.pl(26)).gap(7).items_center().text_size(11).text_color(t.muted)
      .when(!collapsed, el => el.rounded(6).bg(tint(t.accent, 0.07)).font_medium())
      .when(collapsed, el => el.mt(4).w(RAIL_CELL).justify_center().rounded(6).tooltip(login ? `${m} needs a login: run ${login}. Click for Copy.` : m ? `${m} · ${connected ? "connected" : (machine?.state ?? "asleep").replace(/_/g, " ")}` : "This computer"))
      .cursor_pointer().hover(s => s.bg(t.hover))
      .on_click((_e, cx) => {
        if (collapsed && login) { run("app.settings", { section: "machines" }); return; }
        folded ? this.folded.delete(m) : this.folded.add(m);
        this.save("machines.folded", [...this.folded]);
        cx.notify();
      })
      .when(machine?.keeps_running_after_logout === false, el => el.child(div().id(`machine-logout-${m}`)
        .flex_none().text_color(t.blocked).tooltip("Agents stop when you disconnect. Click for the fix.")
        .on_click((_e, cx) => { cx.stop_propagation(); openOverlay({ mod: "machine-add", kind: "dialog", width: 560 }); }).child("⚠")))
      .when(!collapsed, el => el.child(icon))
      .when(collapsed, el => el.child(div().relative().flex_none().child(icon).when(Boolean(m), el => el.child(badge))))
      .when(!collapsed, el => el.child(div().flex_1().truncate().child(m ?? "This computer"))
        .when(!connected && !rebuilt && !login, el => el.child(div().flex_none().child((machine?.state ?? "asleep").replace(/_/g, " "))))
        .when(rebuilt, el => el.child(h_flex().flex_none().gap(3).items_center()
          .child(div().max_w(140).truncate().child(repair?.error || "rebuilt ·"))
          .child(div().id(`machine-connect-${m}`).text_color(repair?.error ? t.blocked : t.muted)
            .hover(s => s.text_color(t.foreground))
            .tooltip(repair?.error || "This machine was rebuilt or replaced. Click to connect to the new one.")
            .on_click((_e, cx) => { cx.stop_propagation(); this.reconnect(machine, cx); })
            .child(repair?.busy ? "Connecting…" : "Connect"))))
        // A machine in a folder (a throwaway VM) gets no folder-plus: folders in it are rarely worth it.
        .when(connected && !nested, el => el.child(div().id(`machine-folder-${m ?? "local"}`).flex_none().px(3).rounded(4).hover(s => s.bg(t.hover).text_color(t.foreground))
          .tooltip("New folder").on_click((_e, cx) => { cx.stop_propagation(); newFolder(m); }).child(svg("mods/workspace-chrome/folder-plus.svg").size(12))))
        .when(connected, el => el.child(div().id(`machine-add-${m ?? "local"}`).flex_none().px(4).rounded(4).hover(s => s.bg(t.hover).text_color(t.foreground))
          .on_click((_e, cx) => { cx.stop_propagation(); newSpaceIn(m, null); }).child("+")))
        .child(div().size(6).rounded(3).flex_none().bg(connected ? t.ansi2 : t.dim))
        .child(svg(`mods/workspace-chrome/chevron-${folded ? "right" : "down"}.svg`).size(11).flex_none()));
    if (rebuilt && !collapsed) return hidden ? [] : [head];
    const empty = h_flex().id(`machine-new-${m ?? "local"}`).h(ROW).flex_none().px(collapsed ? 0 : 8).when(!collapsed, el => el.pl(indent(null, nested))).gap(7).items_center().rounded(7)
      .text_size(12).text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground))
      .on_click(() => newSpaceIn(m, null))
      .when(collapsed, el => el.w(RAIL_CELL).rounded(6).justify_center().tooltip(`New space on ${m ?? "this computer"}`)
        .child(h_flex().size(18).rounded(5).border_1().border_color(t.dim).items_center().justify_center()
          .child(svg("mods/workspace-chrome/plus.svg").size(10))))
      .when(!collapsed, el => el.child(svg("mods/workspace-chrome/plus.svg").size(12)).child("New space there"));
    const cell = collapsed ? railCell : (el) => el;
    const guidance = !collapsed && login ? [v_flex().px(8).pb(6).gap(3).flex_none()
      .child(div().text_size(11).text_color(t.blocked).child("needs a login: run"))
      .child(h_flex().gap(5).items_center()
        .child(div().flex_1().min_w(0).truncate().tooltip(login).text_size(11).text_color(t.muted).child(login))
        .child(div().id(`machine-login-copy-${m}`).flex_none().px(5).py(2).rounded(4)
          .text_size(11).text_color(t.foreground).bg(t.raised).cursor_pointer().hover(s => s.bg(t.hover))
          .on_click((_e, cx) => { cx.stop_propagation(); cx.write_to_clipboard(login); this.copiedLogin = login; cx.notify(); })
          .child(this.copiedLogin === login ? "Copied" : "Copy")))] : [];
    // Built even when folded away, so its spaces are in ctx.seen.
    const body = mine.length || guests.length ? this.foldered(mine, m, ctx, { guests, nested, hidden: hidden || folded, color })
      : [this.machineLoading(m, sp, ms) ? this.loadingRow(m, t, collapsed) : cell(empty)];
    return hidden ? [] : [cell(head), ...guidance, ...(folded ? [] : body)];
  }

  // After the name, only whether the branch is ahead of or behind its upstream: "\u21912 \u21931". No
  // repo or branch: most spaces in a folder share a repo, and the name says what a space is for.
  gitTail(g, _tree, _name, t) {
    return h_flex()
      .flex_1()
      .gap(5)
      .justify_end()
      .items_center()
      .text_size(11.5)
      .text_color(t.dim)
      .when(g.ahead > 0, (el) => el.child(div().flex_none().child(`\u2191${g.ahead}`)))
      .when(g.behind > 0, (el) => el.child(div().flex_none().child(`\u2193${g.behind}`)));
  }

  row({ w, i, g, tree, folder, nested, tabs, stale, solo }, t, fill, fromIndex, sp) {
    if (stale) fill = t.dim;
    const on = w.active;
    const emoji = EMOJI.exec(w.name)?.[0];
    const letters = lettersOn();
    return v_flex()
      .relative()
      .id(`space-${w.id}`)
      .pl(indent(folder, nested))
      .pr(8)
      .h(tree ? ROW - 2 : ROW)
      .flex_none()
      .justify_center()
      .rounded(7)
      .when(on, (el) => el.bg(activeFill(t)))
      .when(!on, (el) => el.hover((s) => s.bg(t.hover)))
      .when(this.pressed === w.id && this.over !== w.id, (el) => el.opacity(0.5))
      .when(this.pressed !== null && this.over === w.id && this.pressed !== w.id, (el) => el.child(
        div().absolute().left(0).right(0).h(2).bg(t.accent)
          .when(fromIndex < i, line => line.bottom(0))
          .when(fromIndex > i, line => line.top(0)),
      ))
      .on_mouse_down("left", () => {
        this.pressed = w.id;
        this.over = w.id;
      })
      .on_mouse_move((_e, cx) => {
        if (this.pressed === null) return;
        const source = sp.find(s => s.id === this.pressed);
        const over = source && (source.machine ?? null) === (w.machine ?? null) ? w.id : null;
        if (this.over !== over || this.overFolder !== null) {
          this.over = over;
          this.overFolder = null;
          cx.notify();
        }
      })
      .on_mouse_up("left", (_e, cx) => {
        const from = this.pressed;
        const over = this.over;
        this.pressed = null;
        this.over = null;
        // Dropped on a space: it goes to that place, and into that space's folder.
        if (from !== null && over === w.id && from !== w.id) {
          this.drop(from, folder);
          const index = spaces().findIndex(s => s.id === w.id);
          if (index !== -1) run("space.move", { id: from, index: index + 1 });
        } else if (from === w.id) run("space.select", { id: w.id });
        cx.notify();
      })
      .on_mouse_down("right", () => this.menu(w))
      .child(
        h_flex()
          .gap(9)
          .items_center()
          .when(Boolean(tree), el => el.pl(22).child(svg("mods/workspace-chrome/branch.svg").size(13).flex_none().text_color(t.dim)))
          // A space where nothing happened for a day (STALE) goes grey: its mark and its name (see staleInk).
          .when(!tree && letters, el => el.child(letterMark(w.name, fill, 18, 10.5).when(Boolean(stale), m => m.opacity(STALE_MARK))))
          .when(!tree && !letters, el => el.child(h_flex().w(15).flex_none().items_center().justify_center().when(Boolean(stale), m => m.opacity(STALE_MARK))
            .child(emoji ? div().text_size(13).child(emoji) : div().size(9).rounded(3).bg(fill))))
          // Its one agent's name follows right after the space's own, which then keeps its own width
          // (up to SOLO_NAME) instead of SIDE_MIN, and takes the room left; the git tail keeps to its arrows.
          .child(div().when(!solo, n => n.flex_initial().min_w(SIDE_MIN)).when(Boolean(solo), n => n.flex_none().max_w(SOLO_NAME))
            .truncate().text_color(on ? t.foreground : stale ? staleInk(t) : t.muted).child(emoji && !tree ? w.name.slice(emoji.length).trimStart() : w.name))
          .when(Boolean(solo), el => el.child(div().flex_1().min_w(0).ml(-4).truncate().text_color(stale ? staleInk(t) : t.dim).child(`· ${solo}`)))
          .child(g ? this.gitTail(g, tree, w.name, t).when(Boolean(solo), tail => tail.flex_grow(0)) : div().when(!solo, s => s.flex_1()))
          // Its agents' tabs fold under a chevron; a single agent's status sits on the row, where a
          // tab's would be.
          .when((tabs?.length ?? 0) >= TABS_FROM, el => el.child(this.tabToggle(w, tabs, t, stale)))
          .when((tabs?.length ?? 0) > 0 && tabs.length < TABS_FROM, el => el.child(mark(t, asShown(tabs[0].status, stale), true))),
      );
  }

  compact({ w }, t, fill) {
    const emoji = EMOJI.exec(w.name)?.[0];
    return railCell(h_flex()
      .id(`space-${w.id}`)
      .relative()
      .w(RAIL_CELL)
      .h(26)
      .rounded(6)
      .justify_center()
      .items_center()
      .when(w.active, (el) => el.bg(activeFill(t)))
      .when(!w.active, (el) => el.hover((s) => s.bg(t.hover)))
      .on_click(() => run("space.select", { id: w.id }))
      .on_mouse_down("right", () => this.menu(w))
      .tooltip(w.name)
      // The same mark as the open list (the color dot a size up), so a folded space is still recognised.
      .child(lettersOn() ? letterMark(w.name, fill, 18, 10.5)
        : emoji ? div().text_size(14).child(emoji)
        : div().size(12).rounded(4).bg(fill).opacity(w.active ? 1 : 0.75))
      .child(div().absolute().right(2).text_size(10).text_color(tone(t, w.status)).child(glyph(w.status))));
  }

  rows(t, collapsed, sp) {
    const ms = machines();
    const colors = { ...(shared("space.colors") ?? {}) };
    let changed = false;
    // Absent spaces can be on a machine whose layout has not loaded yet.
    if (sp.length && this.machinesLoaded && ms.length && ms.every(m => m.layout === "ready")
      && this.machines.every(m => m.state === "connected" && ms.some(slot => slot.name === m.name))) {
      const ids = new Set(sp.map(p => p.id));
      for (const id of Object.keys(colors)) {
        if (ids.has(id)) continue;
        delete colors[id];
        changed = true;
      }
      const kept = [...this.tabsFolded].filter(id => ids.has(id));
      if (kept.length !== this.tabsFolded.size) { this.tabsFolded = new Set(kept); this.save("tabs.folded", kept); }
    }
    const counts = new Map(PALETTE.map(([token]) => [token, 0]));
    for (const color of Object.values(colors)) if (counts.has(color)) counts.set(color, counts.get(color) + 1);
    for (const p of sp) {
      if (colors[p.id] || p.name === "~") continue;
      let color = DEFAULT_COLOR;
      for (const [token, count] of counts) if (count < counts.get(color)) color = token;
      colors[p.id] = color;
      counts.set(color, counts.get(color) + 1);
      changed = true;
    }
    if (changed) setShared("space.colors", colors);
    return this.grouped(t, collapsed, sp, ms, colors);
  }
}
