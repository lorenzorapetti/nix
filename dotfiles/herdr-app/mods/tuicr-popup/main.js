// Opens tuicr (review the working tree's diff like a pull request) in a
// centered dialog over the window, in the focused terminal's folder.
// Quitting tuicr closes the dialog. A copy of lazygit-popup with another program.
//
// keys.json opens this mod as a throwaway overlay: it starts tuicr with
// `hc run`, opens the dialog on that terminal and closes itself. `hc run`
// starts the program itself rather than typing it into a shell, where a shell
// hook (devenv) could swallow it; `--rm` drops the terminal once it exits.

import { div, View } from "gpui-kit";
import { closeOverlay, focused, hc, notify, openOverlay, props, terminals } from "herdr";

export default class TuicrPopup extends View {
  init(_props, cx) {
    const { overlay } = props() ?? {};
    // herdr-app check opens no overlay: don't start a real program there.
    if (!overlay) return;
    const cwd = focused()?.cwd;
    cx.spawn(async (cx) => {
      try {
        await openPopup(cx, cwd, overlay);
      } catch (error) {
        closeOverlay(overlay);
        notify({ title: "Couldn't open tuicr", body: String(error.message ?? error), level: "error" });
      }
    });
  }

  render() {
    return div();
  }
}

async function openPopup(cx, cwd, overlay) {
  const args = ["run", "--json", "--bg", "--no-parent", "--rm", ...(cwd ? ["--cwd", cwd] : []), "--", "tuicr"];
  const result = await hc(args);
  if (result.code !== 0) throw new Error(result.stderr.trim() || result.stdout.trim());
  const { address } = JSON.parse(result.stdout);
  // A terminal hc run just started takes a moment to reach the app.
  for (let waited = 0; waited < 5000; waited += 100) {
    if (terminals().some((t) => t.address === address)) {
      // Close this throwaway overlay before opening the dialog, not after:
      // closing a popup hands the keyboard back to what had it before, which
      // would take it from tuicr until it's clicked. Closing also cancels
      // this mod's pending work, so nothing may be awaited from here on.
      closeOverlay(overlay);
      // Modal: a stray click beside it would otherwise close the dialog and
      // leave tuicr running with nothing showing it. It closes when tuicr exits.
      openOverlay({
        kind: "dialog",
        modal: true,
        width: 0.9,
        height: 0.9,
        layout: { type: "block", content: { terminal: address } },
      });
      return;
    }
    await cx.sleep(100);
  }
  throw new Error(`tuicr started (${address}) but never reached the app`);
}
