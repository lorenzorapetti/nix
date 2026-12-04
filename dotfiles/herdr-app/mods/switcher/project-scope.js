// The project scope the Issues tab and the Pull requests tab share. Pure.
//
//   projectOf(inputs, sp)                 -> the project a space sits in,
//                                            { key, label, name, repo, repos }, or
//                                            null outside git or before its
//                                            git facts are read; repos: its
//                                            repo and its nested ones' on
//                                            GitHub (git-facts.js reposOf)
//   onGithub(project)                     -> whether the project is on
//                                            GitHub: the Pull requests tab's
//                                            check
//   scopable(inputs, space, narrows)      -> whether the space has a project
//                                            the tab can scope to: false for a
//                                            standalone space or none, or one
//                                            `narrows` refuses; true while its
//                                            git facts are still to come
//   scopeName(inputs, space)              -> the name the search box gives the
//                                            space's project scope, or null
//   resolveScope(inputs, space, wanted, narrows)
//                                         -> the scope the tab shows, from the
//                                            one asked for ("project" or
//                                            "all"): { space, all, name,
//                                            switchable }, every project's
//                                            with no project to scope to;
//                                            `name`, scopeName's; `switchable`,
//                                            whether ctrl-t switches it
//   spaceOfRow(inputs, row)               -> the space a Spaces or Agents tab
//                                            row scopes the Issues and Pull
//                                            requests tabs to: its own when
//                                            open and in git (read or not),
//                                            an issue's first such one, else
//                                            a space of its project, a root
//                                            space first; null for none
//   scopedSpace(inputs, scoped, fallback) -> `scoped` while it's open, else
//                                            `fallback` (the focused space)
//
// inputs   what the switcher's rows() builds from (rows.js)
// space    the id of the space the tabs scope to, the last one selected on
//          the Spaces or Agents tab, the focused one until then; null for
//          none
// narrows  the tab's check on the space's project, (project) => boolean: any
//          project for the Issues tab (the default), one on GitHub for the
//          Pull requests tab (onGithub)

import { projectKey, reposOf } from "./git-facts.js";

export function projectOf(inputs, sp) {
  const facts = sp ? inputs.git?.[sp.id] : null;
  if (!facts) return null;
  const repo = facts.repo ?? null;
  const name = repo?.name ?? facts.primary.split("/").pop();
  return {
    key: projectKey(sp, facts),
    label: repo ? `${repo.owner}/${repo.name}` : name,
    name,
    repo,
    repos: reposOf(facts),
  };
}

export const onGithub = (project) => Boolean(project?.repo);

const anyProject = () => true;

export function scopable(inputs, space, narrows = anyProject) {
  const sp = inputs.spaces.find((s) => s.id === space);
  if (!sp) return false;
  const facts = inputs.git?.[sp.id];
  if (facts === null) return false;
  // Git facts not read yet: the space opens on its own scope.
  return facts === undefined || narrows(projectOf(inputs, sp));
}

export function resolveScope(inputs, space, wanted, narrows = anyProject) {
  const switchable = scopable(inputs, space, narrows);
  return {
    space,
    all: wanted === "all" || !switchable,
    name: switchable ? scopeName(inputs, space) : null,
    switchable,
  };
}

export function scopeName(inputs, space) {
  const sp = inputs.spaces.find((s) => s.id === space);
  if (!sp || inputs.git?.[sp.id] === null) return null;
  return projectOf(inputs, sp)?.name ?? sp.name;
}

// Whether the space is open and in git: its git facts read, or still to come.
const inGit = (inputs, id) => inputs.spaces.some((sp) => sp.id === id) && inputs.git?.[id] !== null;

export function spaceOfRow(inputs, row) {
  if (!row) return null;
  if (row.space && inGit(inputs, row.space)) return row.space;
  const own = row.kind === "issue" ? row.spaces?.find((id) => inGit(inputs, id)) : null;
  if (own) return own;
  if (!row.project) return null;
  const members = inputs.spaces.filter((sp) => {
    const facts = inputs.git?.[sp.id];
    return facts && projectKey(sp, facts) === row.project;
  });
  return (members.find((sp) => inputs.git[sp.id].root) ?? members[0])?.id ?? null;
}

export function scopedSpace(inputs, scoped, fallback) {
  return scoped && inputs.spaces.some((sp) => sp.id === scoped) ? scoped : fallback;
}
