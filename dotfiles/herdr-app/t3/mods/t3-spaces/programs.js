// Programs: what runs in front of a space's terminals (not a shell or an
// agent), e.g. a `docker compose up` left running, by kind, ported from the
// my-spaces sidebar. Keep KINDS in step with my-spaces/main.js and the
// switcher's programs.js.
//
//   runningBySpace(spaces, panes) -> { [spaceId]: [{ icon, color, titles }] }
//                                    one entry per kind, in the order first seen
//   runningIcons(t, id, running)  -> one icon per kind, its terminals' titles on hover

import { h_flex } from "gpui-base";
import { div, svg } from "gpui-kit";

// Which icon a running program gets: by what herdr-app says runs, or by the
// terminal's title (the command line the shell shows), so `bundle exec rails s`
// and the `dvu` alias are caught too. Anything else gets the plug.
const KINDS = [
  { icon: "icons/docker.svg", color: "ansi4", keys: ["docker", "podman"], title: /^\s*(docker|podman)(-compose)?\b/ },
  { icon: "mods/t3-spaces/icons/rails.svg", color: "ansi1", keys: ["rails"], title: /^\s*(bundle exec )?(bin\/)?rails\b/ },
  { icon: "icons/nix.svg", color: "ansi6", keys: ["devenv", "nix"], title: /^\s*(devenv|dvu|nix)\b/ },
  { icon: "icons/nvim.svg", color: "ansi2", keys: ["nvim", "vim", "vi", "v"], title: /^\s*(nvim|vim|vi|v)\b/ },
  { icon: "icons/kubectl.svg", color: "ansi4", keys: ["kubectl", "k", "k9s"], title: /^\s*(kubectl|k|k9s)\b/ },
];
const PLUG = { icon: "mods/t3-spaces/icons/plug.svg", color: "ansi2" };

function kind(p) {
  const key = (p.program?.key ?? "").toLowerCase(), name = (p.program?.name ?? "").toLowerCase();
  return KINDS.find((k) => k.keys.includes(key) || k.keys.includes(name) || k.title.test(p.title ?? "")) ?? PLUG;
}

export function runningBySpace(sp, ps) {
  const spaceOf = {};
  for (const s of sp) for (const tab of s.tabs ?? []) spaceOf[tab.id] = s.id;
  const out = {};
  for (const p of ps) {
    const s = spaceOf[p.tab];
    if (!s || !p.terminal || p.program?.shell || p.program?.agent) continue;
    const { icon, color } = kind(p);
    const kinds = (out[s] ??= []);
    let seen = kinds.find((k) => k.icon === icon);
    if (!seen) kinds.push((seen = { icon, color, titles: [] }));
    seen.titles.push(p.title || p.program?.name || "a program");
  }
  return out;
}

export function runningIcons(t, id, running) {
  return h_flex().flex_none().gap(4).items_center().children(running.map((r) =>
    div().id(`space-running-${id}-${r.icon}`).flex_none()
      .text_color(t[r.color] ?? t.ansi2)
      .tooltip(r.titles.join("\n"))
      .child(svg(r.icon).size(12))));
}
