{
  den,
  inputs,
  ...
}: {
  # Umbriel, Noctalia's wlroots compositor, available as a session next to
  # Hyprland. The flake's modules replace the nixpkgs one and default the
  # package to the flake build (cached on noctalia.cachix.org).
  den.aspects.desktop.umbriel = {
    includes = with den.aspects; [
      desktop.vicinae
      desktop.wm-which-key
    ];

    nixos = {
      imports = [inputs.umbriel.nixosModules.default];
      programs.umbriel.enable = true;
    };

    homeManager = {
      lib,
      config,
      osConfig,
      ...
    }: let
      # The Mod+A Submap: each key launches an app through vicinae.
      apps = [
        {
          key = "B";
          label = "Default Browser - Helium";
          app = "helium";
        }
        {
          key = "F";
          label = "Firefox";
          app = "firefox";
        }
        {
          key = "T";
          label = "Telegram";
          app = "org.telegram";
        }
        {
          key = "D";
          label = "Discord";
          app = "vesktop";
        }
        {
          key = "S";
          label = "Slack";
          app = "slack";
        }
        {
          key = "Z";
          label = "Zoom";
          app = "zoom";
        }
        {
          key = "E";
          label = "Google Meet";
          app = "google-meet";
        }
        {
          key = "W";
          label = "Microsoft Teams";
          app = "teams-for-linux";
        }
        {
          key = "M";
          label = "Tidal";
          app = "com.lorenzorapetti.syzygy";
        }
      ];

      # Each Submap's keys act, then leave the Submap; Escape and Caps_Lock
      # leave it without acting.
      submaps = {
        apps =
          map (a: {
            inherit (a) key label;
            action = "spawn vicinae vicinae://launch/applications/${a.app}";
          })
          apps;

        notifications = [
          {
            key = "C";
            label = "Clear Active";
            action = "spawn noctalia msg notification-clear-active";
          }
          {
            key = "X";
            label = "Clear History";
            action = "spawn noctalia msg notification-clear-history";
          }
          {
            key = "H";
            label = "Show History";
            action = "spawn noctalia msg panel-open control-center notifications";
          }
          {
            key = "D";
            label = "Toggle Do Not Disturb";
            action = "spawn noctalia msg notification-dnd-toggle";
          }
        ];
      };

      submapKeybinds = name: entries:
        {
          "submap[${name}],Escape" = "submap reset";
          "submap[${name}],Caps_Lock" = "submap reset";
        }
        // lib.listToAttrs (map (e: {
            name = "submap[${name}],${e.key}";
            value = {
              inherit (e) action;
              submap = "reset";
            };
          })
          entries);
    in {
      imports = [inputs.umbriel.homeModules.default];

      # Umbriel binds carry no description, so wm-which-key's Popup gets
      # its labels from Overrides.
      programs.wm-which-key.settings.submap = lib.mapAttrs (_: entries:
        lib.listToAttrs (map (e: {
            name = e.key;
            value.label = e.label;
          })
          entries))
      submaps;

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

            "Mod+A" = {
              action = "submap apps";
              repeat = false;
            };
            "Mod+N" = {
              action = "submap notifications";
              repeat = false;
            };
          }
          // lib.concatMapAttrs submapKeybinds submaps
          # Mod+1..9 switch to the nth workspace of the focused monitor
          // lib.listToAttrs (map (n: {
            name = "Mod+${toString n}";
            value = "workspace-switch --index ${toString n}";
          }) (lib.range 1 9));
      };
    };
  };
}
