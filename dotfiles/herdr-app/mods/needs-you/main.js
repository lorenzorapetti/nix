// Shows the next agent that needs you: blocked ones (waiting for input) first,
// then done ones (finished while you weren't looking; they turn idle once
// seen). Within a group it starts after the agent you're on and wraps, so
// pressing again cycles through them. Bound to ctrl-b o in keys.json, which
// opens this mod as a throwaway overlay that acts once and closes.

import { View, div } from "gpui-kit";
import { agents, closeOverlay, notify, props, run } from "herdr";

const URGENCY = ["blocked", "done"];

export default class NeedsYou extends View {
  init() {
    const { overlay } = props() ?? {};
    // herdr-app check opens no overlay: don't move focus there.
    if (!overlay) return;
    closeOverlay(overlay);
    const next = pick(agents());
    if (next) run("agent.focus", { terminal: next.address });
    else notify({ title: "No agents need you", level: "info", timeout: 2000 });
  }

  render() {
    return div();
  }
}

function pick(list) {
  const here = list.findIndex((a) => a.focused);
  // The agents after the focused one, then the ones before it, then itself last.
  const order = here < 0 ? list : [...list.slice(here + 1), ...list.slice(0, here + 1)];
  for (const status of URGENCY) {
    const found = order.find((a) => a.status === status && !a.focused);
    if (found) return found;
  }
  return null;
}
