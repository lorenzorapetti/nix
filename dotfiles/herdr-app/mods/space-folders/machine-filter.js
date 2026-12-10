// The machine filter: a server button over the spaces list opens this popup, which shows every
// machine or just one, with the machines under it (its VMs, see hostOf). The spaces list and the
// agents list both follow it (machineShown, agentShown).

import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { closeOverlay, machines, openOverlay, props, setShared, shared } from "herdr";
import { icon } from "./menus.js";
import { coreMachines } from "./spaces.js";
import { MOD, FILTER, HOSTS } from "./folders.js";

const ITEM = 31;

// The machines a filter can choose: those that stand on their own, by name. Until hc answers, the
// ones Herdr has a layout for.
const own = (names) => [...new Set(names)].filter((n) => n && !Object.hasOwn(shared(HOSTS) ?? {}, n)).sort();

export function openMachineFilter() {
  const count = 2 + own(machines().map((m) => m.name)).length;
  openOverlay({ mod: MOD, kind: "popup", width: 240, height: Math.min(19 + count * ITEM, 340), props: { filterMenu: true } });
}

// What the filter shows, for the button's tooltip and the Spaces heading: null when it's off.
export function filterName() {
  const f = shared(FILTER);
  return f === null || f === undefined ? null : f || "This computer";
}

export class MachineFilter {
  constructor(_options, cx) {
    this.names = own(machines().map((m) => m.name));
    this.at = -1;
    this.focus = cx.focus_handle();
    this.focus.focus();
    cx.spawn(async (cx) => {
      try { const known = await coreMachines(); if (known) { this.names = own(known.map((m) => m.name)); cx.notify(); } } catch {}
    });
  }

  items() {
    const hosts = shared(HOSTS) ?? {}, f = shared(FILTER);
    const under = (n) => Object.values(hosts).filter((h) => h === n).length;
    const hint = (n) => { const k = under(n); return k ? `${k} VM${k === 1 ? "" : "s"}` : null; };
    return [
      { label: "All machines", icon: "layers", value: null, checked: f === null || f === undefined },
      { label: "This computer", icon: "monitor", value: "", checked: f === "", hint: hint("") },
      ...this.names.map((n) => ({ label: n, icon: "server", value: n, checked: f === n, hint: hint(n) })),
    ];
  }

  choose(item) {
    setShared(FILTER, item.value);
    closeOverlay(props().overlay);
  }

  render(t) {
    const items = this.items();
    return v_flex().id("machine-filter").track_focus(this.focus).w_full().min_h(0).p(5).bg(t.popover).text_size(12.8)
      .when(items.length > 10, (el) => el.h(340).overflow_y_scrollbar().mode("hover"))
      .on_key_down((e, cx) => {
        if (e.key === "escape") closeOverlay(props().overlay);
        else if (e.key === "up" || e.key === "down") {
          this.at = (this.at + (e.key === "down" ? 1 : items.length - 1 + (this.at < 0 ? 1 : 0))) % items.length;
        } else if (e.key === "enter" && this.at >= 0) this.choose(items[this.at]);
        else return;
        cx.stop_propagation();
        cx.notify();
      })
      .children(items.map((item, i) => {
        const row = h_flex().id(`machine-filter-${i}`).h(ITEM).px(8).gap(9).rounded(7).items_center().flex_none()
          .text_color(t.foreground).when(i === this.at, (el) => el.bg(t.selected)).hover((s) => s.bg(t.hover)).cursor_pointer()
          .on_click(() => this.choose(item))
          .child(icon(item.icon, 14).text_color(t.muted))
          .child(div().flex_1().min_w(0).truncate().child(item.label))
          .when(Boolean(item.hint), (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child(item.hint)))
          .when(item.checked, (el) => el.child(icon("check", 14)));
        // "All machines" stands apart from the machines under it.
        return i === 0 ? v_flex().flex_none().child(row).child(div().mx(7).my(4).h(1).bg(t.border)) : row;
      }));
  }
}

// The next filter in the popup's order (every machine, this computer, then each machine), for the
// `space-folders.machines` command: bind it to a key in keys.json, or run `herdr-app do space-folders.machines`.
export function cycleFilter(names) {
  const order = [null, "", ...own(names)], f = shared(FILTER) ?? null;
  setShared(FILTER, order[(order.indexOf(f) + 1) % order.length]);
}
