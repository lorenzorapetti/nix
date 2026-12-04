// Opens a URL in the browser, for the actions list and the Issues tab. Untested
// glue.
//
//   openUrl(url) -> Promise<string | null>: null once it opened, else why not
//                   ("xdg-open: …"), for the popup's footer

import { exec, window as herdrWindow } from "herdr";

// Runs the opener and waits up to 2 s: an opener that exits by then says
// whether it worked; one still running has started a browser in the
// foreground (xdg-open with no browser open), which counts as opened.
const OPENER = [
  'err=$(mktemp); "$0" "$1" >/dev/null 2>"$err" & pid=$!',
  "i=0; while kill -0 $pid 2>/dev/null; do",
  '  i=$((i + 1)); [ $i -ge 20 ] && { rm -f "$err"; exit 0; }; sleep 0.1',
  "done",
  'wait $pid; code=$?; cat "$err" >&2; rm -f "$err"; exit $code',
].join("\n");

export async function openUrl(url) {
  const opener = herdrWindow().platform === "macos" ? "open" : "xdg-open";
  try {
    const r = await exec("sh", ["-c", OPENER, opener, url]);
    if (r.code === 0) return null;
    const why = (r.stderr || r.stdout).trim().split("\n")[0];
    return `${opener}: ${why || `exited ${r.code}`}`;
  } catch (e) {
    return `${opener}: ${e?.message ?? e}`;
  }
}
