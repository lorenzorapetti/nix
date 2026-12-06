# The Herdr T3 mods (github.com/JinJieBeWater/herdr-t3), which the personal
# herdr-app layout is built on, copied from dotfiles/herdr-app/t3/mods into
# ~/.config/herdr-app/mods on every switch. Copied, not linked like the other
# mods (herdr.nix): their SVGs are named `mods/t3-*/icons/...`, and herdr-app
# draws no SVG whose real path leaves its home. So edits to them land on the
# next switch, not live.
{
  den.aspects.desktop.coding.homeManager = {
    config,
    lib,
    ...
  }: let
    mods = "${config.home.homeDirectory}/nix/dotfiles/herdr-app/t3/mods";
    herdr = "${config.xdg.configHome}/herdr-app";
  in {
    home.activation.herdrT3 = lib.hm.dag.entryAfter ["linkGeneration"] ''
      mods=${lib.escapeShellArg mods}
      herdr=${lib.escapeShellArg herdr}

      if [ -d "$mods" ]; then
        run mkdir -p "$herdr/mods"
        for mod in "$mods"/t3-*/; do
          name=$(basename "$mod")
          run rm -rf "$herdr/mods/$name"
          run cp -r "$mod" "$herdr/mods/$name"
          run chmod -R u+w "$herdr/mods/$name"
        done
      fi
    '';
  };
}
