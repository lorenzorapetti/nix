// A folder's own icon, in place of the folder glyph: an image from a website (its favicon), an
// image URL or an image file, or else text such as an emoji. An image is fetched once into
// Herdr's home by fetch-icon and drawn from there; shared state remembers where each source went,
// so every view (and the next start) draws it at once. Until it's there, or when it can't be had,
// the folder keeps its glyph.

import { div, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { exec, appHome, shared, setShared } from "herdr";
import { MOD } from "./folders.js";

const KEY = "space-folders.icons";
const DIR = "data/space-folders/icons";
// A source that couldn't be fetched is tried again after this long.
const RETRY = 60000;

// A URL, a website ("wbso.ai") or a file ("~/…", "/…") is an image; anything else is drawn as text.
export const isImage = (s) => /^(https?:\/\/|~|\/)/.test(s) || /^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(s);

// FNV-1a: a short, stable file name for a source.
function hash(s) {
  let h = 0x811c9dc5;
  for (const c of s) { h ^= c.codePointAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, "0");
}

// When each source was last asked for in this session: Infinity once it worked. A remembered
// file is still checked once a session, so a cleared cache fills again.
const tried = new Map();

function fetchIcon(source) {
  const at = tried.get(source);
  if (at !== undefined && (at === Infinity || Date.now() - at < RETRY)) return;
  tried.set(source, Date.now());
  const script = `${appHome()}/mods/${MOD}/fetch-icon`, file = `${appHome()}/${DIR}/${hash(source)}`;
  exec("sh", [script, source, file], { timeout: 30000 })
    .then((r) => {
      const name = r.code === 0 ? r.stdout.trim().split("/").pop() : "";
      const icons = { ...(shared(KEY) ?? {}) };
      if (name) { tried.set(source, Infinity); icons[source] = `${DIR}/${name}`; }
      else delete icons[source];
      if (icons[source] !== shared(KEY)?.[source]) setShared(KEY, icons);
    })
    .catch(() => null);
}

// The icon for a folder's source at this size, or null to keep the folder glyph.
export function folderIcon(source, size) {
  const s = source?.trim();
  if (!s) return null;
  if (!isImage(s)) return h_flex().size(size).flex_none().items_center().justify_center()
    .child(div().text_size(size * 0.8).child(s));
  fetchIcon(s);
  const path = shared(KEY)?.[s];
  return path ? image(path).size(size).flex_none().rounded(3) : null;
}

// The color most of a folder's image icon is (#rrggbb), once it's fetched; null otherwise.
export async function iconColor(source) {
  const path = source && shared(KEY)?.[source.trim()];
  if (!path) return null;
  const r = await exec("sh", [`${appHome()}/mods/${MOD}/fetch-icon`, "--color", `${appHome()}/${path}`], { timeout: 15000 });
  const hex = r.code === 0 ? r.stdout.trim() : "";
  return /^#[0-9a-f]{6}$/.test(hex) ? hex : null;
}
