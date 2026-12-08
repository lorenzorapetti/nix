{
  den,
  inputs,
  ...
}: {
  # Umbriel, Noctalia's wlroots compositor, available as a session next to
  # Hyprland. The flake's modules replace the nixpkgs one and default the
  # package to the flake build (cached on noctalia.cachix.org).
  den.aspects.desktop.umbriel = {
    includes = [den.aspects.desktop.vicinae];

    nixos = {
      imports = [inputs.umbriel.nixosModules.default];
      programs.umbriel.enable = true;
    };

    homeManager = {
      lib,
      config,
      osConfig,
      ...
    }: {
      imports = [inputs.umbriel.homeModules.default];
      programs.umbriel = {
        enable = true;

        # Writes ~/.config/umbriel/config.toml, which replaces the packaged
        # default config entirely: only what's listed here is bound.
        settings.keybinds =
          {
            # Same keys as Hyprland
            "Mod+Return" = {
              action = "spawn ${lib.getExe osConfig.defaultTerminal.package}";
              repeat = false;
            };
            "Mod+Space" = {
              action = "spawn ${lib.getExe config.programs.vicinae.package} toggle";
              repeat = false;
            };
            "Mod+Q" = {
              action = "window-close";
              repeat = false;
            };
            "Mod+Escape" = {
              action = "spawn noctalia msg session lock";
              repeat = false;
            };
            "Mod+Shift+Escape" = {
              action = "spawn noctalia msg panel-toggle session";
              repeat = false;
            };

            "Mod+H" = "window-focus-left";
            "Mod+J" = "window-focus-down";
            "Mod+K" = "window-focus-up";
            "Mod+L" = "window-focus-right";
            "Mod+Left" = "window-focus-left";
            "Mod+Down" = "window-focus-down";
            "Mod+Up" = "window-focus-up";
            "Mod+Right" = "window-focus-right";
          }
          # Mod+1..9 switch to the nth workspace of the focused monitor
          // lib.listToAttrs (map (n: {
            name = "Mod+${toString n}";
            value = "workspace-switch --index ${toString n}";
          }) (lib.range 1 9));
      };
    };
  };
}
