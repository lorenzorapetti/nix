// Folders for the spaces list. A machine's folders live in a file in its home, so every screen
// showing its spaces shows the same folders: { list: [{ id, name, color, icon, path, match, folded }],
// of: { spaceId: folderId }, at }, with space ids as that machine knows them. While this runs,
// shared state holds them per machine ("" is this computer), so the sidebar, a folder's menu and
// its edit dialog see a change at once. A folder's color is its spaces' color too (see foldered in
// spaces.js); its icon (icons.js) takes the place of the folder glyph.

import { spaces, run, exec, shared, setShared, openOverlay } from "herdr";

export const MOD = "space-folders";
export const NEW_FOLDER = "New folder";
export const URGENT = ["blocked", "done", "working"];
// The color each space in a colored folder shows, by space id, as the spaces list draws it: the
// agents list tints those spaces' agents with it.
export const FILLS = "space-folders.fills";

// The machine filter: only one machine's spaces and agents, with the machines under it (its VMs).
// Shared FILTER is null (or absent) for every machine, "" for this computer, else a machine's
// name. Shared HOSTS, kept by the spaces list from `hc machine ls`, gives each machine that runs
// under another that one's name ("" for this computer).
export const FILTER = "space-folders.filter";
export const HOSTS = "space-folders.hosts";

// The machine another runs under: the one its hop or jump host goes through
// (`hc-mirror-machines hop framework …`, `ssh -J framework …`), or this computer ("") for a VM on
// its libvirt network (192.168.122.x); undefined for a machine that stands on its own.
export function hostOf(m) {
  const t = m.target ?? "";
  const via = / hop (\S+) /.exec(t) ?? /(?:\s-J\s*|ProxyJump=)(\S+)/.exec(t);
  if (via) return via[1].replace(/^.*@/, "").replace(/:\d+$/, "");
  return m.via && /@192\.168\.122\.\d+(\s|$)/.test(t) ? "" : undefined;
}

// The machine filtered to: undefined when the filter is off, null for this computer, else its name.
export function filterMachine() {
  const f = shared(FILTER);
  return f === null || f === undefined ? undefined : f || null;
}

// Whether a machine (null: this computer) shows under the filter: the one chosen, and those under it.
export function machineShown(name) {
  const f = shared(FILTER);
  if (f === null || f === undefined) return true;
  const n = name ?? "";
  return n === f || (shared(HOSTS) ?? {})[n] === f;
}

// An agent's machine is its address's prefix ("vm-x/t3"); a bare address is this computer's.
export const agentShown = (a) => machineShown(a.address.includes("/") ? a.address.split("/")[0] : null);
const FILE = "~/.config/herdr-space-folders.json";
const key = (machine) => machine ?? "";
const all = () => shared("space-folders") ?? {};
export const folders = (machine) => all()[key(machine)] ?? { list: [], of: {} };
export const localId = (s) => (s.machine ? s.id.slice(s.machine.length + 1) : s.id);

// A row's height in the open lists: a space, a folder or an agent; a worktree, a machine's header,
// a helper and an agents heading are 2 less. The spaces list and the agents list both use it.
export const ROW = 23;

// Left padding of a row: 8 at the top, a step of 18 under a folder; a machine in a folder has its
// header at 26 and what's under it a step further, at 44.
const STEP = 18;
export const indent = (folder, nested) => 8 + (nested ? 2 * STEP : 0) + (folder ? STEP : 0);

// Where a space is now: its first terminal's live folder, else where it was made.
const placeOf = (s, ps) => {
  const tabs = new Set((s.tabs ?? []).map((c) => c.id));
  return ps.find((p) => tabs.has(p.tab) && p.cwd)?.cwd || s.folder;
};

async function readFolders(machine) {
  const r = await exec("sh", ["-c", `cat ${FILE} 2>/dev/null`], { on: machine });
  try {
    const d = JSON.parse(r.stdout);
    return { list: d.list ?? [], of: d.of ?? {}, at: d.at ?? 0 };
  } catch { return null; }
}

// Each machine's file, read again; a newer copy here (a save on its way) wins.
export async function refreshFolders(names) {
  for (const m of names) {
    const read = await readFolders(m).catch(() => null), now = all()[key(m)];
    if (read && (!now || read.at > now.at)) setShared("space-folders", { ...all(), [key(m)]: read });
  }
}

export function saveFolders(machine, data) {
  const next = { list: data.list, of: data.of, at: Date.now() };
  setShared("space-folders", { ...all(), [key(machine)]: next });
  exec("sh", ["-c", `mkdir -p ~/.config && printf '%s\\n' "$1" > ${FILE}.tmp && mv ${FILE}.tmp ${FILE}`, "sh", JSON.stringify(next)], { on: machine })
    .catch(() => null);
}

// A machine's home, asked once, for a start folder written with "~".
const homes = {};
async function expand(machine, path) {
  if (!path?.startsWith("~")) return path;
  homes[key(machine)] ??= (await exec("sh", ["-c", 'printf %s "$HOME"'], { on: machine })).stdout.trim();
  return homes[key(machine)] + path.slice(1);
}

// A new space for a folder, in its start folder; with no folder (id null), one in none, whichever
// space is in front. Herdr names no id back, so the list gives the first space that appears (on
// that machine, for a folder) its place (see SpaceList.adopt). machine null is this computer and
// goes to Herdr as "": left out, a click's space.new lands on the machine in front. Only
// undefined (the Spaces heading's +) leaves the choice to Herdr.
export async function newSpaceIn(machine, id) {
  setShared("space-folders.new", { machine, id, before: spaces().map((s) => s.id), until: Date.now() + 60000 });
  const path = id && folders(machine).list.find((f) => f.id === id)?.path;
  const folder = path ? await expand(machine, path).catch(() => null) : null;
  run("space.new", { ...(machine === undefined ? {} : { machine: machine ?? "" }), ...(folder ? { folder } : {}) });
}

// A rule of "Collect spaces from" takes a folder and everything in it. "~" is any home, "*" any
// one folder name, and a rule starting with neither "/" nor "~" is a folder name at any depth.
export function rule(pattern) {
  const p = pattern.trim().replace(/\/+$/, "");
  if (!p) return null;
  const body = p.replace(/^~/, "\u0000").split("*").map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join("[^/]*")
    .replace("\u0000", "(?:/home/[^/]+|/Users/[^/]+|/root)");
  return new RegExp(`${/^[/~]/.test(p) ? "^" : "(?:^|/)"}${body}(?:/|$)`);
}

const collects = (f, path) => Boolean(path) && (f.match ?? "").split(",").some((p) => rule(p)?.test(path));

// How deep into the path a folder's rules reach: 0 when none match. A rule that takes
// ~/code/client wins over one that takes ~/code; a bare "*" reaches least but still counts.
const reach = (f, path) => !path ? 0 : Math.max(0, ...(f.match ?? "").split(",").map((p) => {
  const m = rule(p)?.exec(path);
  return m ? 1 + m.index + m[0].replace(/\/$/, "").length : 0;
}));

// The folder whose rules reach deepest; the first one on a tie.
function deepest(list, score) {
  let best = null, most = 0;
  for (const f of list) { const n = score(f); if (n > most) { best = f; most = n; } }
  return best?.id ?? null;
}

// Where a space goes: where it was dragged (or "" for out of every folder), else the folder whose
// rules reach deepest into the folder it works in.
export function folderOf(s, { list, of }, ps) {
  const id = of[localId(s)];
  if (id !== undefined) return list.some((f) => f.id === id) ? id : null;
  return deepest(list, (f) => reach(f, placeOf(s, ps)));
}

// The folder on this computer (or on host, the machine filtered to) that takes in another machine:
// the first whose rules match its name ("vm-*") or the folder one of its spaces works in. Not the
// deepest: a machine's name is no path.
export function machineFolder(m, rows, ps, host = null) {
  return folders(host).list.find((f) => collects(f, m) || rows.some((r) => collects(f, placeOf(r.w, ps))))?.id ?? null;
}

// A new folder is made only when its dialog is saved; cancelled, nothing's left.
export function newFolder(machine) {
  const id = `f${Date.now().toString(36)}`;
  openFolderEdit(id, machine, true);
}

export function openFolderEdit(id, machine, fresh = false) {
  openOverlay({ mod: MOD, kind: "dialog", width: 460, props: { edit: id, machine, fresh } });
}

export function reorderFolders(machine, from, to) {
  const f = folders(machine), list = [...f.list], i = list.findIndex((x) => x.id === from), j = list.findIndex((x) => x.id === to);
  if (i < 0 || j < 0) return;
  list.splice(j, 0, ...list.splice(i, 1));
  saveFolders(machine, { ...f, list });
}

// One of the spaces' colors, or null for grey.
export function paintFolder(machine, id, color) {
  const f = folders(machine);
  saveFolders(machine, { ...f, list: f.list.map((x) => x.id === id ? { ...x, color } : x) });
}

export function toggleFolder(machine, id) {
  const f = folders(machine);
  saveFolders(machine, { ...f, list: f.list.map((x) => x.id === id ? { ...x, folded: !x.folded } : x) });
}

export function deleteFolder(machine, id) {
  const f = folders(machine);
  saveFolders(machine, { list: f.list.filter((x) => x.id !== id), of: Object.fromEntries(Object.entries(f.of).filter(([, v]) => v !== id)) });
}

// A space dropped into a folder (or out of one, with null): only into one of its own machine's.
// Out of a folder its rules would put it in, it stays out ("").
export function dropSpace(spaceId, id, ps) {
  const s = spaces().find((x) => x.id === spaceId), machine = s?.machine ?? null, f = folders(machine);
  if (!s || (id && !f.list.some((x) => x.id === id))) return;
  const of = { ...f.of };
  if (id) of[localId(s)] = id;
  else if (folderOf(s, f, ps)) of[localId(s)] = "";
  else delete of[localId(s)];
  saveFolders(machine, { ...f, of });
}

// A path's last folder name: "~/Projects/herdr/" gives "herdr"; "~" or "/" give "".
export const lastPart = (p) => {
  const part = p.trim().replace(/[\\/]+$/, "").split(/[\\/]/).pop() ?? "";
  return part === "~" ? "" : part;
};
