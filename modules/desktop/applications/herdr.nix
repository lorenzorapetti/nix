# Herdr desktop app (herdr-app) and its terminal core (herdr-core, `hc`),
# prebuilt by llm-agents. The herdr TUI lives in modules/shell/herdr.nix.
{
  den.aspects.desktop.coding.homeManager = {
    inputs',
    config,
    pkgs,
    lib,
    ...
  }: let
    inherit (inputs'.llm-agents.packages) herdr-app herdr-core;

    # The repo copy decides what gets linked; it only sees git-tracked files.
    dotfiles = ../../../dotfiles/herdr-app;
    link = path: config.lib.file.mkOutOfStoreSymlink "${config.home.homeDirectory}/nix/dotfiles/herdr-app/${path}";

    # Only the files that are the person's: the rest of ~/.config/herdr-app is
    # app state. herdr-app saves through symlinks (Settings writes
    # settings.json), so in-app changes land in dotfiles.
    files = lib.filter (path: builtins.pathExists (dotfiles + "/${path}")) [
      "settings.json"
      "keys.json"
      "programs.json"
      "AGENTS.local.md"
    ];

    # One link per entry, never the whole folder: these also hold the layouts,
    # mods and themes Herdr ships and rewrites on every start, and layouts/
    # keeps click state in layouts/.state/.
    entries = folder:
      lib.optionals (builtins.pathExists (dotfiles + "/${folder}")) (
        map (name: "${folder}/${name}")
        (lib.filter (name: !lib.hasPrefix "." name)
          (builtins.attrNames (builtins.readDir (dotfiles + "/${folder}"))))
      );
  in {
    home.packages = [
      herdr-app
      herdr-core
    ];

    xdg.configFile =
      lib.genAttrs' (files ++ lib.concatMap entries ["layouts" "mods" "themes"]) (
        path: lib.nameValuePair "herdr-app/${path}" {source = link path;}
      )
      # catppuccin-nix has no herdr-app port, so translate its Ghostty theme, and
      # take the accent from its palette. settings.json picks the theme by name.
      // lib.optionalAttrs (config.catppuccin.enable or false) (let
        inherit (config.catppuccin) flavor accent sources;
        name = "catppuccin-${flavor}";
        palette = (lib.importJSON "${sources.palette}/palette.json").${flavor}.colors;

        # `key = value` lines; `palette = N=#rrggbb` repeats once per ANSI color.
        lines = lib.splitString "\n" (builtins.readFile "${sources.ghostty}/${name}.conf");
        settings = lib.listToAttrs (lib.concatMap (line: let
          m = builtins.match "([a-z-]+) = (.*)" line;
        in
          lib.optional (m != null) (lib.nameValuePair (lib.elemAt m 0) (lib.elemAt m 1)))
        lines);
        ansi = lib.concatMap (line: let
          m = builtins.match "palette = ([0-9]+)=(#[0-9a-fA-F]{6})" line;
        in
          lib.optional (m != null) {
            index = lib.toInt (lib.elemAt m 0);
            hex = lib.elemAt m 1;
          })
        lines;
        hex = color:
          if lib.hasPrefix "#" color
          then color
          else "#${color}";
      in {
        "herdr-app/themes/${name}.json".text = builtins.toJSON {
          background = hex settings.background;
          foreground = hex settings.foreground;
          selection = hex settings.selection-background;
          cursor = hex settings.cursor-color;
          ansi = map (color: color.hex) (lib.sort (a: b: a.index < b.index) ansi);
          colors = {
            accent = palette.${accent}.hex;
            accent_foreground = palette.base.hex;
          };
        };
      });

    # The Agent Skill herdr-app ships (`herdr-app --skill`), with the frontmatter
    # Claude Code needs. Generated from the package so it follows updates.
    programs.claude-code.skills.herdr-app = pkgs.runCommand "herdr-app-skill" {} ''
      mkdir $out
      {
        cat <<'EOF'
      ---
      name: herdr-app
      description: Drive the person's Herdr desktop window with `herdr-app` (spaces, tabs, panes, layout, focus, mods). Use when asked to show, arrange or inspect what the Herdr window displays.
      ---

      EOF
        ${lib.getExe' herdr-app "herdr-app"} --skill
      } > $out/SKILL.md
    '';
  };

  # Herdr's phone app logs in over SSH with its own key (generated in the app,
  # which prints it for authorized_keys). Reached over the tailnet.
  den.aspects.desktop.coding.user.openssh.authorizedKeys.keys = [
    "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAILceg09TVNQjRmXJ1cw8OlmZTrEMZvPgKIGJ9e9I11Vc herdr-mobile"
  ];
}
