// Asking a cheap Claude model one question, locally. Untested glue, like
// io.js.
//
//   askModel(prompt) -> { answer } | { failure }   failure: why there is no
//                       answer, as a footer says it

import { exec, home } from "herdr";
import { firstLine } from "./worktree.js";

// The prompt as $1, no stdin: `claude -p` waits for one otherwise. No tools,
// no MCP servers, no session saved: one answer, nothing else.
const ASK =
  'exec claude -p --model haiku --tools "" --strict-mcp-config --no-session-persistence "$1" </dev/null';

export async function askModel(prompt) {
  try {
    const r = await exec("sh", ["-c", ASK, "sh", prompt], { cwd: home(), timeout: 60_000 });
    if (r.code === 127) return { failure: "claude isn't installed" };
    if (r.code !== 0)
      return { failure: `claude failed: ${firstLine(r.stderr) ?? `exit ${r.code}`}` };
    return { answer: r.stdout };
  } catch (e) {
    return { failure: `claude failed: ${String(e?.message ?? e)}` };
  }
}
