// A folder's menu (right-click) and the dialog that edits one, as overlays of this mod. The menu
// looks like a space's: the colors first, then its items.

import { div } from "gpui-kit";
import { h_flex, v_flex, InputState, Input } from "gpui-base";
import { closeOverlay, pickFolder, home } from "herdr";
import { PALETTE, markFill } from "./spaces.js";
import { icon } from "./menus.js";
import { folderIcon, iconColor } from "./icons.js";
import { NEW_FOLDER, folders, saveFolders, newSpaceIn, openFolderEdit, paintFolder, deleteFolder, lastPart } from "./folders.js";

const COLORS = [[null, "Grey"], ...PALETTE];
// A color of its own, "#rrggbb" ("#rgb" grows to that), set in the edit dialog.
export const HEX = /^#[0-9a-f]{6}$/i;
const hex = (v) => {
  const s = v.trim().replace(/^#?/, "#").toLowerCase();
  return /^#[0-9a-f]{3}$/.test(s) ? "#" + [...s.slice(1)].map((c) => c + c).join("") : HEX.test(s) ? s : null;
};

export class FolderMenu {
  constructor(options, cx) {
    this.options = options;
    this.at = -1;
    this.colorAt = -1;
    this.focus = cx.focus_handle();
    this.focus.focus();
  }

  close() { closeOverlay(this.options.overlay); }

  items() {
    const { folderMenu: id, machine } = this.options;
    return [
      { label: "New space here", icon: "plus", action: () => newSpaceIn(machine, id) },
      { label: "Edit folder…", icon: "square-pen", action: () => openFolderEdit(id, machine) },
      { label: "Delete folder", icon: "x", action: () => deleteFolder(machine, id), separated: true },
    ];
  }

  paint(color) {
    const { folderMenu: id, machine } = this.options;
    paintFolder(machine, id, color);
    this.close();
  }

  render(t) {
    const { folderMenu: id, machine } = this.options;
    const items = this.items();
    const current = folders(machine).list.find((x) => x.id === id)?.color ?? null;
    const colors = this.colors = HEX.test(current ?? "") ? [...COLORS, [current, current]] : COLORS;
    const swatch = ([token, name], j) => h_flex().id(`folder-color-${token ?? "grey"}`).size(28).items_center().justify_center().rounded(5)
      .tooltip(name).cursor_pointer().hover((s) => s.bg(t.hover))
      .when(j === this.colorAt, (el) => el.bg(t.selected))
      .on_click(() => this.paint(token))
      .child(h_flex().size(16).items_center().justify_center().rounded(4).bg(token ? markFill(t, token) : t.dim)
        .when(token === current, (el) => el.child(icon("check", 11).text_color(t.chrome))));
    return v_flex().id("folder-menu").track_focus(this.focus).w_full().min_h(0).p(5).bg(t.popover).text_size(12.8)
      .on_key_down((e, cx) => {
        if (e.key === "escape") this.close();
        else if (e.key === "up" || e.key === "down") {
          this.colorAt = -1;
          this.at = (this.at + (e.key === "down" ? 1 : items.length - 1 + (this.at < 0 ? 1 : 0))) % items.length;
        } else if (e.key === "left" || e.key === "right") {
          this.at = -1;
          const count = this.colors.length;
          this.colorAt = this.colorAt < 0 ? (e.key === "right" ? 0 : count - 1) : (this.colorAt + (e.key === "right" ? 1 : count - 1)) % count;
        } else if (e.key === "enter") {
          if (this.colorAt >= 0) this.paint(this.colors[this.colorAt][0]);
          else if (this.at >= 0) { this.close(); items[this.at].action(); }
        } else return;
        cx.stop_propagation();
        cx.notify();
      })
      .child(h_flex().h(33).px(3).gap(3).items_center().flex_none().children(colors.map(swatch)))
      .children(items.map((item, i) => {
        const row = h_flex().id(`folder-menu-${i}`).h(31).px(8).gap(9).rounded(7).items_center().flex_none()
          .text_color(t.foreground).when(i === this.at, (el) => el.bg(t.selected)).hover((s) => s.bg(t.hover)).cursor_pointer()
          .on_click(() => { this.close(); item.action(); })
          .child(icon(item.icon, 14).text_color(t.muted))
          .child(div().flex_1().truncate().child(item.label));
        return item.separated ? v_flex().flex_none().child(div().mx(7).my(4).h(1).bg(t.border)).child(row) : row;
      }));
  }
}

export class FolderEdit {
  constructor(options, cx) {
    const { edit, machine = null, fresh = false, overlay } = options;
    const f = folders(machine).list.find((x) => x.id === edit) ?? { name: NEW_FOLDER };
    this.editing = { id: edit, machine, fresh, overlay };
    this.name = InputState.new({ value: f.name ?? "" });
    this.icon = InputState.new({ value: f.icon ?? "", placeholder: "e.g. wbso.ai, an image URL, ~/logo.png or 🚀" });
    this.color = InputState.new({ value: HEX.test(f.color ?? "") ? f.color : "", placeholder: "e.g. #fbb734" });
    this.color.on("change", (_e, cx) => cx.notify());
    this.path = InputState.new({ value: f.path ?? "", placeholder: "e.g. ~/Documents/github.com/owner/repo" });
    this.match = InputState.new({ value: f.match ?? "", placeholder: "e.g. wbso-ai, ~/code/client-*" });
    // The rules follow the start folder until they're given rules of their own.
    this.mirror = !f.match || f.match === f.path;
    this.path.on("change", (_e, cx) => { if (this.mirror) { this.match.set_value(this.path.value()); cx.notify(); } });
    this.match.on("change", () => { this.mirror = this.match.value() === this.path.value(); });
    // The name follows the start folder's last part while it's still the default (or already that
    // part); typing a name of its own stops that.
    const named = (n) => !n || n === NEW_FOLDER || n === lastPart(this.path.value());
    this.nameMirror = named(this.name.value());
    this.path.on("change", (_e, cx) => { this.follow(); cx.notify(); });
    this.name.on("change", () => { this.nameMirror = named(this.name.value()); });
    for (const input of [this.name, this.icon, this.color, this.path, this.match]) input.on("submit", () => this.save());
    this.name.set_selected_range({ start: 0, end: this.name.value().length });
    this.name.focus();
    cx.timer.after(300, () => this.name.focus());
  }

  close() { closeOverlay(this.editing.overlay); }

  save() {
    const { id, machine, fresh } = this.editing, f = folders(machine);
    const name = this.name.value().trim(), path = this.path.value().trim() || null, match = this.match.value().trim() || null;
    const icon = this.icon.value().trim() || null, typed = this.color.value().trim();
    // A color typed here; left empty, the one picked in the menu stays (one of its own goes).
    const color = (x) => typed ? hex(typed) ?? x.color : HEX.test(x.color ?? "") ? null : x.color ?? null;
    // A folder deleted while its dialog was open isn't made again; a new one is made now.
    const list = fresh && !f.list.some((x) => x.id === id) ? [...f.list, { id, name: NEW_FOLDER, folded: false }] : f.list;
    saveFolders(machine, { ...f, list: list.map((x) => x.id === id ? { ...x, name: name || x.name, icon, color: color(x), path, match } : x) });
    this.close();
  }

  // The name, while it follows the start folder, set to that folder's last part.
  follow() {
    const part = lastPart(this.path.value());
    if (this.nameMirror && part && part !== this.name.value()) this.name.set_value(part);
  }

  // The color most of the folder's saved icon is, into the color field.
  fromIcon(cx) {
    const icon = folders(this.editing.machine).list.find((x) => x.id === this.editing.id)?.icon;
    cx.spawn(async (cx) => {
      const found = await iconColor(icon).catch(() => null);
      if (found) { this.color.set_value(found); cx.notify(); }
    });
  }

  // The system's folder picker, for this computer: home written as "~".
  choose(cx) {
    cx.spawn(async (cx) => {
      const picked = await pickFolder({ prompt: "Start new spaces in" });
      if (!picked) return;
      this.path.set_value(picked.startsWith(home()) ? `~${picked.slice(home().length)}` : picked);
      if (this.mirror) this.match.set_value(this.path.value());
      this.follow();
      cx.notify();
    });
  }

  render(t) {
    const { machine } = this.editing;
    const button = (key, label, primary, action) => h_flex().id(key).h(32).px(14).flex_none().items_center().rounded(8).border_1()
      .border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised).text_color(primary ? t.solid_foreground : t.foreground)
      .text_size(12.5).font_medium().cursor_pointer().hover((s) => s.opacity(0.88)).on_click(action).child(label);
    const field = (label, input, hint, extra = null) => v_flex().gap(6)
      .child(div().text_size(12).font_medium().text_color(t.muted).child(label))
      .child(h_flex().gap(8)
        .child(div().flex_1().min_w(0).h(34).px(10).flex().items_center().rounded(8).border_1().border_color(t.input).bg(t.background)
          .child(Input.new(input).w_full().text_size(13).text_color(t.foreground)))
        .when(Boolean(extra), (el) => el.child(extra)))
      .when(Boolean(hint), (el) => el.child(div().text_size(11.5).text_color(t.dim).child(hint)));
    return v_flex().id("folder-edit").w_full().p(20).gap(16).bg(t.popover).text_color(t.foreground)
      .on_key_down((e, cx) => { if (e.key === "escape") { this.close(); cx.stop_propagation(); } })
      .child(div().text_size(15).font_semibold().child("Edit folder"))
      .child(field("Name", this.name, null))
      // The icon as saved: a new one shows once the dialog is saved.
      .child(field("Icon", this.icon, "A website (its favicon), an image URL or file, or an emoji. Empty: the folder glyph.",
        h_flex().size(34).flex_none().items_center().justify_center().rounded(8).border_1().border_color(t.input).bg(t.background)
          .child(folderIcon(folders(machine).list.find((x) => x.id === this.editing.id)?.icon, 18)
            ?? icon("folder", 16).text_color(t.dim))))
      .child(field("Color", this.color, "A color of its own, for the folder, its spaces and their agents. Empty: the one picked in its menu.",
        h_flex().gap(8).flex_none()
          .child(div().size(34).flex_none().rounded(8).border_1().border_color(t.input)
            .bg(hex(this.color.value()) ?? t.background))
          .when(Boolean(folders(machine).list.find((x) => x.id === this.editing.id)?.icon), (el) =>
            el.child(button("folder-color-from-icon", "From icon", false, (_e, cx) => this.fromIcon(cx))))))
      .child(field("Start new spaces in", this.path, "Its + and New space here open a space there.",
        machine ? null : button("folder-choose", "Choose…", false, (_e, cx) => this.choose(cx))))
      .child(field("Collect spaces from", this.match,
        "Spaces working in these folders join this one. Comma-separated: a folder name like wbso-ai, or a path like ~/code/client-*."))
      .child(h_flex().pt(4).gap(8).justify_end()
        .child(button("folder-cancel", "Cancel", false, () => this.close()))
        .child(button("folder-save", "Save", true, () => this.save())));
  }
}
