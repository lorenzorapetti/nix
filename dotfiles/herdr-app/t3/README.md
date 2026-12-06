# Herdr T3 mods

The `t3-*` mods from https://github.com/JinJieBeWater/herdr-t3 at
f23efd312e7a49d9a70a60e65e2f9d0e1c6b0ed2 (Apache-2.0, see LICENSE), without its checks. The personal
layout (`../layouts/personal.json`) is herdr-t3's layout with the sheepdog
status bar and Space panel; its keys are `layout:personal` in `../keys.json`.

modules/desktop/applications/herdr-t3.nix copies these into
~/.config/herdr-app/mods on every switch (their SVGs don't load through a
symlink), so edits here need `just switch`.

Local changes: t3-spaces shows an icon per kind of program running in a
space's terminals (programs.js, icons/rails.svg, icons/plug.svg).
