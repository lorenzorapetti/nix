// Requests to name a new worktree's space, handed from the switcher to the
// status bar through shared state. Pure.
//
//   NAMING_KEY                               the shared key: { [key]: Request }
//   namingRequest(folder, machine, links, at) -> [key, Request]
//   withRequest(requests, [key, request])    -> requests, that one added
//   withoutRequest(requests, key)            -> requests, that one gone
//   requestState(request, spaces, now)       -> "expired" | "named" | "waiting"
//                                               | { space }
//
// The switcher closes as the space opens, and herdr-app cancels a closed
// overlay's tasks, so the switcher can't wait for the model's proposal
// itself: it records a request, and the status bar, always mounted, asks
// for the name and renames the space. A Request is { folder, machine,
// links, at }: the worktree's folder, its machine (null: this computer),
// what the name is proposed from ({ issue, pr, branch }, name-proposal.js)
// and when it was made.

import { newSpaceAt } from "./space-name.js";

export const NAMING_KEY = "sheepdog.naming";

// A request no space has taken by then is dropped: the space never opened,
// or it closed before the name came.
export const NAMING_TTL = 5 * 60_000;

const bare = (folder) => (folder ?? "").replace(/\/+$/, "");

export function namingRequest(folder, machine, links, at) {
  const request = { folder, machine: machine || null, links, at };
  return [`${request.machine ?? ""}\n${bare(folder)}`, request];
}

export function withRequest(requests, [key, request]) {
  return { ...(requests ?? {}), [key]: request };
}

export function withoutRequest(requests, key) {
  const { [key]: _gone, ...rest } = requests ?? {};
  return rest;
}

/** Where a request stands: "expired" past NAMING_TTL; "named" when its
 *  space has a name already, given by hand since it opened; "waiting" for
 *  its space to open; else { space }, the unnamed space to rename. */
export function requestState(request, spaces, now) {
  if (!(now - request.at < NAMING_TTL)) return "expired";
  const space = newSpaceAt(spaces, request.folder, request.machine);
  if (space) return { space };
  const there = spaces.some(
    (sp) =>
      bare(sp.folder) === bare(request.folder) &&
      (sp.machine || null) === (request.machine || null),
  );
  return there ? "named" : "waiting";
}
