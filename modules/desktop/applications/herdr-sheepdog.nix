# Sheepdog's herdr-app mods (switcher, tab bar, status bar, Space panel, ...),
# copied from github.com/AlessioRocco/sheepdog into dotfiles/herdr-app/mods,
# which herdr.nix links like the other mods. This does what sheepdog's
# `just sync` and `just assets` did, on every switch:
#
# - herdr-app refuses an import whose real path leaves the mod's folder, so the
#   switcher's modules and files-panel's toggle are copied into the mods that
#   import them, and tab-bar gets the shipped sheet-tabs mod as tabs-base.js
#   (with the sidebar.js it imports), which it extends (herdr-app writes the
#   shipped mods on start, so a Herdr upgrade reaches tab-bar on the next
#   switch after the app has run). The copies are git-ignored; edit the
#   originals.
# - herdr-app draws no SVG whose real path leaves its home, so the mods' SVGs
#   are copied, not linked, to ~/.config/herdr-app/sheepdog-assets/<mod>/.
{
  den.aspects.desktop.coding.homeManager = {
    config,
    lib,
    ...
  }: let
    mods = "${config.repoPath}/dotfiles/herdr-app/mods";
    herdr = "${config.xdg.configHome}/herdr-app";
  in {
    home.activation.herdrSheepdog = lib.hm.dag.entryAfter ["linkGeneration"] ''
      mods=${lib.escapeShellArg mods}
      herdr=${lib.escapeShellArg herdr}

      if [ -d "$mods/switcher" ]; then
        for mod in status-bar space-panel tab-bar; do
          run rm -rf "$mods/$mod/switcher"
          run mkdir -p "$mods/$mod/switcher"
          for f in "$mods"/switcher/*.js; do
            [ "$(basename "$f")" = main.js ] || run cp "$f" "$mods/$mod/switcher/"
          done
        done
        for mod in changes-panel tab-bar; do
          run cp "$mods/files-panel/panel-toggle.js" "$mods/$mod/"
        done

        if [ -e "$herdr/mods/sheet-tabs/main.js" ]; then
          run cp "$herdr/mods/sheet-tabs/main.js" "$mods/tab-bar/tabs-base.js"
          run cp "$herdr/mods/sheet-tabs/sidebar.js" "$mods/tab-bar/sidebar.js"
        else
          warnEcho "$herdr/mods/sheet-tabs/main.js not found: start herdr-app once, then switch again so tab-bar can extend it"
        fi

        run rm -rf "$herdr/sheepdog-assets"
        for svg in "$mods"/*/*.svg; do
          mod=$(basename "$(dirname "$svg")")
          [ -e "$mods/$mod/mod.json" ] || continue
          run mkdir -p "$herdr/sheepdog-assets/$mod"
          run cp "$svg" "$herdr/sheepdog-assets/$mod/"
        done
      fi
    '';
  };
}
