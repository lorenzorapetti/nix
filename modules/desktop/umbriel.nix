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
      pkgs,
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

        # Mirrors wlr-which-key's Execute menu: TUIs in a floating quick terminal.
        execute =
          map (t: {
            inherit (t) key label;
            action = "spawn ${lib.getExe osConfig.defaultTerminal.quickTerminal} ${t.cmd}";
          }) [
            {
              key = "B";
              label = "Bluetooth";
              cmd = lib.getExe pkgs.bluetui;
            }
            {
              key = "V";
              label = "Volume";
              cmd = lib.getExe pkgs.wiremix;
            }
            {
              key = "E";
              label = "File Manager";
              cmd = lib.getExe pkgs.yazi;
            }
            {
              key = "P";
              label = "Task Manager";
              cmd = lib.getExe pkgs.btop;
            }
            {
              key = "S";
              label = "Systemd Services";
              cmd = "${lib.getExe pkgs.systemctl-tui} -s user";
            }
          ]
          ++ [
            {
              key = "W";
              label = "Emoji Search";
              action = "spawn vicinae vicinae://launch/core/search-emojis";
            }
          ];

        screenshot = [
          {
            key = "R";
            label = "Region";
            action = "spawn noctalia msg screenshot-region";
          }
          {
            key = "S";
            label = "Fullscreen with Edit";
            action = "spawn noctalia msg screenshot-fullscreen";
          }
        ];
      };

      # Umbriel repeats every bind while its key is held. Spawn binds default
      # to not repeating instead; a bind that should repeat sets repeat = true.
      noSpawnRepeat = lib.mapAttrs (_: bind: let
        b =
          if lib.isString bind
          then {action = bind;}
          else bind;
      in
        if lib.hasPrefix "spawn " (b.action or "")
        then {repeat = false;} // b
        else bind);

      submapKeybinds = name: entries:
        {
          "submap[${name}],Escape" = "submap reset";
          "submap[${name}],Caps_Lock" = "submap reset";
          # Stays in the Submap, so its Popup can be captured.
          "submap[${name}],Print" = "spawn noctalia msg screenshot-region";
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

      # A missing required include makes Umbriel fall back to its default
      # config, so fail the build instead.
      assertions = [
        {
          assertion = builtins.pathExists ../../dotfiles/umbriel/${osConfig.networking.hostName}/outputs.toml;
          message = "dotfiles/umbriel/${osConfig.networking.hostName}/outputs.toml is missing: Umbriel includes it.";
        }
      ];

      # Umbriel binds carry no description, so wm-which-key's Popup gets
      # its labels from Overrides.
      programs.wm-which-key.settings.submap = lib.mapAttrs (_: entries:
        lib.listToAttrs (map (e: {
            name = e.key;
            value.label = e.label;
          })
          entries))
      submaps;

      # Noctalia's built-in Umbriel template writes the current theme's colours
      # to noctalia.toml. Noctalia can't add the include itself because
      # config.toml is a read-only home-manager link, so it is declared below.
      programs.noctalia.settings.theme.templates.builtin_ids = ["umbriel"];

      # The umbriel-displays plugin, from the pinned noctalia-plugins input,
      # edits this host's outputs.toml in the repo (the file included below).
      # Declaring sources replaces Noctalia's built-in list, so official and
      # community are repeated.
      programs.noctalia.settings.plugins = {
        enabled = ["lorenzorapetti/umbriel-displays"];
        source = [
          {
            name = "official";
            kind = "git";
            location = "https://github.com/noctalia-dev/official-plugins";
          }
          {
            name = "community";
            kind = "git";
            location = "https://github.com/noctalia-dev/community-plugins";
          }
          {
            name = "lorenzo";
            kind = "path";
            location = "${inputs.noctalia-plugins}";
          }
        ];
      };
      # Display profiles sit next to it, one <name>.toml each; the plugin
      # creates the directory if missing.
      # Its bar button opens the displays panel, first on the default bar.
      programs.noctalia.settings.bar.default.start = lib.mkBefore ["displays"];
      programs.noctalia.settings.widget.displays.type = "lorenzorapetti/umbriel-displays:bar";

      programs.noctalia.settings.plugin_settings."lorenzorapetti/umbriel-displays" = {
        outputs_path = "${config.repoPath}/dotfiles/umbriel/${osConfig.networking.hostName}/outputs.toml";
        profiles_dir = "${config.repoPath}/dotfiles/umbriel/${osConfig.networking.hostName}/profiles";
      };

      programs.umbriel = {
        enable = true;

        settings.include.optional.files = ["${config.xdg.configHome}/umbriel/noctalia.toml"];

        # Each machine's monitors live in dotfiles/umbriel/<host>/outputs.toml,
        # read from the repo so edits apply without a switch.
        settings.include.files = ["${config.repoPath}/dotfiles/umbriel/${osConfig.networking.hostName}/outputs.toml"];

        settings.window_rule =
          [
            # Same as Hyprland's quick-terminal rule.
            {
              match.app_id = "^${lib.escapeRegex osConfig.defaultTerminal.quickTerminalAppId}$";
              default_floating = true;
              default_floating_size = {
                width = 0.9;
                height = 0.8;
              };
            }
          ]
          # A focused floating window's border turns blue, and a pinned one's
          # yellow: a pinned window also floats, so its rule comes last to win.
          # Unfocused, both look like any other window.
          ++ lib.optionals (config.catppuccin.enable or false) (let
            inherit (config.catppuccin) flavor sources;
            palette = (lib.importJSON "${sources.palette}/palette.json").${flavor}.colors;
          in [
            {
              match.is_floating = true;
              border_color_focused = palette.blue.hex;
            }
            {
              match.is_pinned = true;
              border_color_focused = palette.yellow.hex;
            }
          ]);

        # Writes ~/.config/umbriel/config.toml, which replaces the packaged
        # default config entirely: only what's listed here is bound.
        settings.keybinds = noSpawnRepeat (
          {
            # Same keys as Hyprland
            "Mod+Return" = "spawn ${lib.getExe osConfig.defaultTerminal.package}";
            "Mod+Space" = "spawn ${lib.getExe config.programs.vicinae.package} toggle";
            "Mod+Q" = {
              action = "window-close";
              repeat = false;
            };
            "Mod+Escape" = "spawn noctalia msg session lock";
            "Mod+Shift+Escape" = "spawn noctalia msg panel-toggle session";
            "Mod+F" = "spawn vicinae vicinae://launch/applications/dev.noctalia.luciole";
            "Mod+Shift+Space" = "spawn ${lib.getExe pkgs._1password-gui} --quick-access";
            "Mod+Y" = "spawn vicinae vicinae://launch/clipboard/history";
            "Mod+Slash" = {
              action = "cheatsheet-toggle";
              repeat = false;
            };
            "Mod+I" = "spawn voxtype record toggle";
            "Alt+Tab" = "spawn noctalia msg window-switcher";
            "Print" = "spawn noctalia msg screenshot-region";

            "Mod+H" = "window-focus-left";
            "Mod+J" = "window-focus-down";
            "Mod+K" = "window-focus-up";
            "Mod+L" = "window-focus-right";
            "Mod+Left" = "window-focus-left";
            "Mod+Down" = "window-focus-down";
            "Mod+Up" = "window-focus-up";
            "Mod+Right" = "window-focus-right";

            "Mod+Shift+H" = "window-move-left";
            "Mod+Shift+J" = "window-move-down";
            "Mod+Shift+K" = "window-move-up";
            "Mod+Shift+L" = "window-move-right";
            "Mod+Shift+Left" = "window-move-left";
            "Mod+Shift+Down" = "window-move-down";
            "Mod+Shift+Up" = "window-move-up";
            "Mod+Shift+Right" = "window-move-right";

            # Monitors
            "Mod+Period" = "output-focus-next";
            "Mod+Comma" = "output-focus-previous";
            "Mod+Shift+Period" = "window-move-to-output-next";
            "Mod+Shift+Comma" = "window-move-to-output-previous";
            "Mod+Ctrl+Period" = "workspace-move-to-output-next";
            "Mod+Ctrl+Comma" = "workspace-move-to-output-previous";

            "Mod+A" = {
              action = "submap apps";
              repeat = false;
            };
            "Mod+N" = {
              action = "submap notifications";
              repeat = false;
            };
            "Mod+E" = {
              action = "submap execute";
              repeat = false;
            };
            "Mod+Print" = {
              action = "submap screenshot";
              repeat = false;
            };

            # Laptop multimedia keys for volume and LCD brightness; held steps repeat
            "XF86AudioRaiseVolume" = {
              action = "spawn noctalia msg volume-up 5%";
              allow_when_locked = true;
              repeat = true;
            };
            "XF86AudioLowerVolume" = {
              action = "spawn noctalia msg volume-down 5%";
              allow_when_locked = true;
              repeat = true;
            };
            "XF86AudioMute" = {
              action = "spawn noctalia msg volume-mute";
              allow_when_locked = true;
            };
            "XF86AudioMicMute" = {
              action = "spawn noctalia msg mic-mute";
              allow_when_locked = true;
            };
            "XF86MonBrightnessUp" = {
              action = "spawn noctalia msg brightness-up";
              allow_when_locked = true;
              repeat = true;
            };
            "XF86MonBrightnessDown" = {
              action = "spawn noctalia msg brightness-down";
              allow_when_locked = true;
              repeat = true;
            };

            # Media controls
            "XF86AudioNext" = {
              action = "spawn noctalia msg media next";
              allow_when_locked = true;
            };
            "XF86AudioPause" = {
              action = "spawn noctalia msg media toggle";
              allow_when_locked = true;
            };
            "XF86AudioPlay" = {
              action = "spawn noctalia msg media toggle";
              allow_when_locked = true;
            };
            "XF86AudioPrev" = {
              action = "spawn noctalia msg media previous";
              allow_when_locked = true;
            };
          }
          // lib.concatMapAttrs submapKeybinds submaps
          # Mod+1..9 switch to the nth workspace of the focused monitor, and
          # Mod+Shift+1..9 move the focused window there
          // lib.mergeAttrsList (map (i: let
            n = toString i;
          in {
            "Mod+${n}" = "workspace-switch --index ${n}";
            "Mod+Shift+${n}" = "window-move-to-workspace --index ${n}";
          }) (lib.range 1 9))
        );
      };
    };
  };
}
