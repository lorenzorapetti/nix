// Project environment: the environment a project's devenv or mise defines on
// its primary checkout, on top of herdr-app's. Pure: the I/O module runs the
// tools and keeps what this module parses in memory only, never on disk, in
// localStorage or in shared state.
//
//   parseEnv0(stdout)             -> env | null    `env -0`
//   parseMiseEnv(stdout, herdr)   -> env | null    `mise env -C <dir> --json`
//   provider(files)               -> "devenv" | "mise" | null
//   devenvActivates(result, dir)  -> boolean       `devenv hook-should-activate`
//   credentialSets(projectKey, linearFingerprint, { jira }) -> CredentialSet[]
//   pathCandidates(env, tool)     -> paths   where PATH would find a tool
//   linearKey(env)                -> string | null   LINEAR_API_KEY
//   githubSet(projectKey)         -> setKey   the project's GitHub credential set
//   githubAccount(env)            -> text     what picks gh's account in an environment
//   serviceOf(setKey)             -> "jira" | "linear" | "github" | null
//   underEnv(env, pipe, tool, args) -> { argv, input }   a tool run with the
//                                    project environment, which travels
//                                    through a named pipe, never in argv
//
// env            { [name]: value }
// CredentialSet  { service, key }   what tracker calls are grouped, cached and
//                backed off by. Jira: the project. Linear: a fingerprint of
//                LINEAR_API_KEY, which the I/O module computes with
//                gpui-kit's crypto. Never a secret.

/** The config files that make each tool apply, in the order tried. */
export const PROVIDERS = [
  { name: "devenv", files: ["devenv.nix"] },
  { name: "mise", files: ["mise.toml", ".mise.toml", ".tool-versions", ".config/mise.toml"] },
];

/** `NAME=value` entries, each ended by a NUL; a value holds anything but a
 *  NUL. No entry, or one without `=`, is no environment. */
export function parseEnv0(stdout) {
  const env = {};
  for (const entry of stdout.split("\0")) {
    if (!entry) continue;
    const at = entry.indexOf("=");
    if (at <= 0) return null;
    env[entry.slice(0, at)] = entry.slice(at + 1);
  }
  return Object.keys(env).length ? env : null;
}

/** mise prints only what it adds, as a JSON object of strings. */
export function parseMiseEnv(stdout, herdr) {
  let vars;
  try {
    vars = JSON.parse(stdout);
  } catch {
    return null;
  }
  if (typeof vars !== "object" || vars === null || Array.isArray(vars)) return null;
  if (!Object.values(vars).every((v) => typeof v === "string")) return null;
  return { ...herdr, ...vars };
}

/** The tool whose config file the primary checkout has; devenv wins. */
export function provider(files) {
  const have = new Set(files);
  return PROVIDERS.find((p) => p.files.some((f) => have.has(f)))?.name ?? null;
}

/** `devenv shell` doesn't check `devenv allow` itself. hook-should-activate
 *  prints the project's folder when it's allowed, and exits 0 printing
 *  nothing outside a devenv project. */
export const devenvActivates = ({ code, stdout }, dir) =>
  code === 0 && stdout.trim().replace(/\/$/, "") === dir.replace(/\/$/, "");

/** The credential sets a project calls its trackers with: its Jira when acli
 *  resolves in its environment (`jira`; until it's captured, assumed), and
 *  its Linear when its environment has a key, named by the key's
 *  fingerprint. */
export const credentialSets = (projectKey, linearFingerprint = null, { jira = true } = {}) => [
  ...(jira ? [{ service: "jira", key: jiraSet(projectKey) }] : []),
  ...(linearFingerprint ? [{ service: "linear", key: `linear:${linearFingerprint}` }] : []),
];

/** Where `tool` would be found on the environment's PATH, in the order
 *  tried; relative and empty entries are skipped. The I/O module checks
 *  which exists. */
export const pathCandidates = (env, tool) =>
  (env?.PATH ?? "")
    .split(":")
    .filter((dir) => dir.startsWith("/"))
    .map((dir) => `${dir.replace(/\/+$/, "")}/${tool}`);

/** The project environment's Linear key, or null: none means no Linear. */
export const linearKey = (env) => env?.LINEAR_API_KEY?.trim() || null;

/** A project's Jira credential set: the project itself. */
export const jiraSet = (projectKey) => `jira:${projectKey}`;

/** A project's GitHub credential set: the project itself, since gh runs with
 *  its project environment (the Issues tab's assigned issues, the Pull
 *  requests tab's PR searches). Projects whose environments pick the same
 *  account (githubAccount) are called together, and each keeps its own set
 *  in the cache. The switcher's PR pass doesn't use it: it stays on `gh`,
 *  herdr-app's own gh. */
export const githubSet = (projectKey) => `github:${projectKey}`;

// What decides which account gh uses: a token, a host, or where its config
// (and so its login) lives.
const GH_VARS = [
  "GH_TOKEN",
  "GITHUB_TOKEN",
  "GH_ENTERPRISE_TOKEN",
  "GITHUB_ENTERPRISE_TOKEN",
  "GH_HOST",
  "GH_CONFIG_DIR",
  "XDG_CONFIG_HOME",
  "HOME",
];

/** What picks gh's account in an environment, as one text: two environments
 *  with the same one call GitHub as the same user, so their projects share
 *  one call. It may hold a token: the I/O module keeps only its fingerprint,
 *  in memory. */
export const githubAccount = (env) => JSON.stringify(GH_VARS.map((name) => env?.[name] ?? null));

/** The tracker a credential set calls, by its key: "jira", "linear",
 *  "github", or null for anything else (`gh`, `goto`). */
export const serviceOf = (set) => /^(jira|linear|github):/.exec(set)?.[1] ?? null;

// Read-only in bash, which may be sh: exporting one would stop the shell.
const READ_ONLY = new Set(["SHELLOPTS", "BASHOPTS", "PPID", "UID", "EUID", "BASH_VERSINFO"]);

// The shell `underEnv` starts with an empty environment: it exports what the
// pipe ($1) says, then becomes the tool, found on the project's PATH. A tool
// that isn't there exits 127, as under `env -i NAME=value ... tool`.
const LOAD = 'pipe=$1; shift; . "$pipe" || exit 126; unset pipe; exec "$@"';

/** How to run `tool` with the project environment as its whole environment
 *  without a value in any process's arguments: `argv` for `exec("env",
 *  ...)`, and `input`, `export` lines to write to the named pipe `pipe`,
 *  which the shell reads before it runs the tool. Names sh can't export
 *  are left out. */
export function underEnv(env, pipe, tool, args) {
  const input = Object.entries(env)
    .filter(([name]) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(name) && !READ_ONLY.has(name))
    .map(([name, value]) => `export ${name}=${quote(value)}\n`)
    .join("");
  return { argv: ["-i", "/bin/sh", "-c", LOAD, "sh", pipe, tool, ...args], input };
}

// Single quotes keep everything but a single quote, which is closed, escaped
// and opened again.
const quote = (value) => `'${value.replaceAll("'", "'\\''")}'`;

/** How many assigned issues a credential set lists: one page of each
 *  tracker's search. */
export const MAX_ASSIGNED = 50;

/** Each tracker's name as people read it. */
export const TRACKER_NAMES = { jira: "Jira", linear: "Linear", github: "GitHub" };
