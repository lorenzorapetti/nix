{
  den,
  inputs,
  ...
}: {
  # Umbriel, Noctalia's wlroots compositor. The flake's modules replace the
  # nixpkgs one and default the package to the flake build (cached on
  # noctalia.cachix.org).
  den.aspects.desktop.umbriel = {
    includes = with den.aspects; [
      desktop
      desktop.wm
      desktop.base-applications
      desktop.wm-applications
      desktop.wm-which-key
      desktop.noctalia
    ];

    nixos = {
      imports = [inputs.umbriel.nixosModules.default];
      programs.umbriel.enable = true;

      # Keep the compositor's memory in RAM when something else fills it, so
      # the screen doesn't freeze while its pages are read back from swap. A
      # cgroup is only protected as far as its parents are, hence the same
      # value on every level from user.slice down.
      systemd = let
        MemoryLow = "1G";
      in {
        slices.user.sliceConfig = {inherit MemoryLow;};
        # Drop-in for every user-<uid>.slice.
        slices."user-" = {
          overrideStrategy = "asDropin";
          sliceConfig = {inherit MemoryLow;};
        };
        services."user@".serviceConfig = {inherit MemoryLow;};
        user.slices.session.sliceConfig = {inherit MemoryLow;};
        user.services.umbriel.serviceConfig = {inherit MemoryLow;};
      };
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
          label = "Default Browser - Ardia";
          app = "ardia";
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

      # Umbriel has no action for this, so it sets a runtime override, which
      # lasts until the compositor exits.
      toggleFocusFollowsMouse = pkgs.writeShellScript "umbriel-toggle-focus-follows-mouse" ''
        case "$(umbriel config get input.focus.follows_mouse)" in
          *off*) umbriel config set input.focus.follows_mouse '"sloppy"' ;;
          *) umbriel config set input.focus.follows_mouse '"off"' ;;
        esac
      '';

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

        windows = [
          {
            key = "F";
            label = "Toggle Floating";
            action = "window-toggle-floating";
          }
          {
            key = "D";
            label = "Toggle Show Desktop";
            action = "workspace-toggle-show-desktop";
          }
          {
            key = "X";
            label = "Minimize";
            action = "window-minimize";
          }
        ];

        # Mod+U: Umbriel's own settings. L swaps this Submap for the layout
        # one, so a single reset from there leaves both.
        umbriel = [
          {
            key = "L";
            label = "Layout";
            action = "submap reset";
            submap = "layout";
          }
          {
            key = "F";
            label = "Toggle Focus Follows Mouse";
            action = "spawn ${toggleFocusFollowsMouse}";
          }
        ];

        # Sets the active workspace's layout mode.
        layout =
          map (l: {
            inherit (l) key label;
            action = "workspace-set-layout ${l.mode}";
          }) [
            {
              key = "S";
              label = "Scrolling";
              mode = "scrolling";
            }
            {
              key = "D";
              label = "Dwindle";
              mode = "dwindle";
            }
            {
              key = "M";
              label = "Master";
              mode = "master";
            }
            {
              key = "F";
              label = "Stacking (Floating)";
              mode = "stacking";
            }
          ];

        # Mod+W: go to a named workspace.
        workspaces = [
          {
            key = "C";
            label = "Chat";
            action = "workspace-switch chat";
          }
          {
            key = "W";
            label = "Work Chat";
            action = "workspace-switch work-chat";
          }
          {
            key = "G";
            label = "Gaming";
            action = "workspace-switch gaming";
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

      # An entry's `submap` overrides where it goes next (default: leave).
      submapKeybinds = name: entries:
        {
          "submap[${name}],Escape" = "submap reset";
          "submap[${name}],Caps_Lock" = "submap reset";
        }
        // lib.optionalAttrs (name == "screenshot") {
          # Stays in the Submap, so its Popup can be captured.
          "submap[${name}],Print" = "spawn noctalia msg screenshot-region";
        }
        // lib.listToAttrs (map (e: {
            name = "submap[${name}],${e.key}";
            value = {
              inherit (e) action;
              submap = e.submap or "reset";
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
      programs.wm-which-key.settings.submap =
        lib.mapAttrs (_: entries:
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

        # No keybind cheatsheet at startup; Mod+/ still toggles it.
        settings.general.show_cheatsheet = false;

        # Ask applications to leave window decorations to Umbriel.
        settings.appearance.prefer_no_csd = true;

        # Each machine's monitors live in dotfiles/umbriel/<host>/outputs.toml,
        # read from the repo so edits apply without a switch.
        settings.include.files = ["${config.repoPath}/dotfiles/umbriel/${osConfig.networking.hostName}/outputs.toml"];

        # Hyprland's gaps (style.lua): 10 px at the screen edges and 2 × 6 px
        # between windows. Umbriel has one gap for both, so it takes the edge
        # value.
        settings.layout.gap = 10;

        # Umbriel's default springs, 30% stiffer (settle time goes with
        # 1/sqrt(stiffness), so about 12% faster). Damping stays critical.
        settings.animation = let
          spring = stiffness: "spring:1,${toString (stiffness * 13 / 10)}";
        in {
          windows_in.curve = spring 900;
          windows_out.curve = spring 1400;
          windows_move.curve = spring 800;
          windows_resize.curve = spring 900;
          windows_opacity.curve = spring 900;
          workspaces.curve = spring 800;
          overview = {
            curve = spring 800;
            workspace_curve = spring 1000;
          };
          scratchpad.curve = spring 800;
          border.curve = spring 900;
        };

        # Fractions the primary and secondary extent cycle actions step
        # through: Umbriel's defaults plus a full viewport.
        settings.layout.extent_presets = [0.333 0.5 0.667 1.0];

        # Pixels the strip pans per Mod+wheel step (default 60).
        settings.layout.scrolling.scroll_step = 150;

        # Same keyboard settings as Hyprland (input.lua): Compose on Right Alt
        # and fast key repeat.
        settings.input.keyboard = {
          layout = "us";
          options = "compose:ralt";
          repeat_delay = 250;
          repeat_rate = 70;
        };

        # Same touchpad scroll speed as Hyprland (input.lua).
        settings.input.touchpad.scroll_factor = {
          horizontal = 0.2;
          vertical = 0.2;
        };

        # Vesktop and Telegram open on chat, Slack and Teams on work-chat,
        # Steam games on gaming (see the window rules below). Each exists
        # only while something is on it. Numbered workspaces take their
        # number as `order`, so 100+ keeps these after them.
        settings.workspace = [
          # Mod+0: a stacking (floating) workspace after 1..9.
          {
            name = "10";
            persistent = false;
            order = 10;
            layout.mode = "stacking";
          }
          {
            name = "chat";
            persistent = false;
            order = 100;
          }
          {
            name = "work-chat";
            persistent = false;
            order = 101;
          }
          {
            name = "gaming";
            persistent = false;
            order = 102;
          }
        ];

        settings.window_rule =
          [
            # Same as Hyprland's chat-apps rule, for Vesktop and Telegram.
            {
              match.app_id = ["^vesktop$" "^org\\.telegram\\.desktop$"];
              default_workspace = "chat";
            }
            # Same as Hyprland's work-chat-apps rule, for Slack and Teams.
            {
              match.app_id = ["^slack$" "^teams-for-linux$"];
              default_workspace = "work-chat";
            }
            {
              match.app_id = "^steam_app_";
              default_workspace = "gaming";
            }
            # Browsers and Rex Rune open at full column width. First, so the
            # Meet popup's rule below can turn it off.
            {
              match.app_id = ["^helium$" "^ardia$" "^firefox$" "^zen-beta$" "^dev\\.shuv\\.rex-rune$"];
              default_maximize = true;
            }
            # Same as Hyprland's quick-terminal rule; Luciole, Noctalia's
            # settings, 1Password and Ardia's peek window float the same way.
            # Anchored so Luciole's file picker (dev.noctalia.luciole-chooser)
            # isn't matched.
            {
              match.app_id = [
                "^${lib.escapeRegex osConfig.defaultTerminal.quickTerminalAppId}$"
                "^dev\\.noctalia\\.luciole$"
                "^dev\\.noctalia\\.Noctalia$"
                "^com\\.onepassword\\.OnePassword$"
                "^ardia-little$"
              ];
              default_floating = true;
              default_floating_size = {
                width = 0.9;
                height = 0.8;
              };
            }
            # Same as Hyprland's screen-share-popup rule: the screen-share
            # picker floats in the centre.
            {
              match.app_id = "^dev\\.noctalia\\.UmbrielSharePicker$";
              default_floating = true;
              default_floating_size = {
                width = 0.4;
                height = 0.5;
              };
              default_position = {
                x = 0;
                y = 0;
                anchor = "center";
              };
            }
            # Same as Hyprland's picture-in-picture-meet rule: Google Meet's
            # call popup floats, pinned, in the bottom-right corner.
            {
              match.title = "^Meet - ";
              default_floating = true;
              default_maximize = false;
              default_pinned = true;
              default_floating_size = {
                width = 0.3;
                height = 0.4;
              };
              default_position = {
                x = 12;
                y = 12;
                anchor = "bottom_right";
              };
            }
            # Slack's call window floats at its own size. It is titled
            # "- <workspace> - Slack", or "Huddle…" as in Hyprland's huddle
            # rule; the main window's title starts with the open view.
            {
              match.app_id = "^slack$";
              match.title = ["^- .+ - Slack$" "^Huddle"];
              default_floating = true;
            }
            # The browsers' Picture-in-Picture popup floats, pinned, in the
            # bottom-right corner, like the Meet popup above. Firefox and Zen
            # title it "Picture-in-Picture", Helium and Ardia (Chromium)
            # "Picture in picture". Matched by title only: Chromium's popup
            # has no app_id.
            {
              match.title = "^Picture[- ]in[- ][Pp]icture$";
              default_floating = true;
              default_maximize = false;
              default_pinned = true;
              default_floating_size = {
                width = 0.3;
                height = 0.4;
              };
              default_position = {
                x = 12;
                y = 12;
                anchor = "bottom_right";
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
            "Mod+M" = {
              action = "window-toggle-maximize";
              repeat = false;
            };
            # Umbriel has no secondary-extent toggle: this sets it to full.
            "Mod+Shift+M" = {
              action = "window-set-secondary-extent 1.0";
              repeat = false;
            };
            "Mod+P" = {
              action = "window-toggle-pinned";
              repeat = false;
            };
            "Mod+Escape" = "spawn noctalia msg session lock";
            "Mod+Shift+Escape" = "spawn noctalia msg panel-toggle session";
            "Mod+F" = "spawn vicinae vicinae://launch/applications/dev.noctalia.luciole";
            "Mod+Y" = "spawn vicinae vicinae://launch/clipboard/history";
            "Mod+Slash" = {
              action = "cheatsheet-toggle";
              repeat = false;
            };
            "Mod+Shift+E" = {
              action = "overview-toggle spread";
              repeat = false;
            };

            # Scratchpad
            "Mod+S" = {
              action = "scratchpad-toggle";
              repeat = false;
            };
            "Mod+Shift+S" = {
              action = "window-move-to-scratchpad";
              repeat = false;
            };
            "Mod+Ctrl+S" = {
              action = "window-restore-from-scratchpad";
              repeat = false;
            };
            "Mod+Tab" = {
              action = "workspace-focus-last";
              repeat = false;
            };
            "Mod+Grave" = "scratchpad-window-show-next";
            "Mod+WheelUp" = "layout-scroll-left";
            "Mod+WheelDown" = "layout-scroll-right";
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
            # Umbriel's window-focus-last means "previously focused", so the
            # first/last window is the first/last column.
            "Mod+Home" = "column-focus-first";
            "Mod+End" = "column-focus-last";
            "Mod+Page_Up" = "workspace-previous";
            "Mod+Page_Down" = "workspace-next";
            "Mod+Shift+Page_Up" = "window-move-to-workspace-previous";
            "Mod+Shift+Page_Down" = "window-move-to-workspace-next";

            "Mod+Shift+H" = "window-move-left";
            "Mod+Shift+J" = "window-move-down";
            "Mod+Shift+K" = "window-move-up";
            "Mod+Shift+L" = "window-move-right";
            "Mod+Shift+Left" = "window-move-left";
            "Mod+Shift+Down" = "window-move-down";
            "Mod+Shift+Up" = "window-move-up";
            "Mod+Shift+Right" = "window-move-right";

            # Like Hyprland's Mod+R column resize
            "Mod+R" = {
              action = "window-cycle-primary-extent";
              repeat = false;
            };
            "Mod+Shift+R" = {
              action = "window-cycle-secondary-extent";
              repeat = false;
            };
            # The +/= key: Umbriel matches the unshifted key, so Plus is Equal
            "Mod+Equal" = "window-modify-primary-extent +0.02";
            "Mod+Minus" = "window-modify-primary-extent -0.02";
            "Mod+Shift+Equal" = "window-modify-secondary-extent +0.02";
            "Mod+Shift+Minus" = "window-modify-secondary-extent -0.02";

            # Monitors
            "Mod+Period" = "output-focus-right";
            "Mod+Comma" = "output-focus-left";
            "Mod+Shift+Period" = "window-move-to-output-right";
            "Mod+Shift+Comma" = "window-move-to-output-left";
            "Mod+Ctrl+Period" = "workspace-move-to-output-right";
            "Mod+Ctrl+Comma" = "workspace-move-to-output-left";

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
            "Mod+W" = {
              action = "submap workspaces";
              repeat = false;
            };
            "Mod+U" = {
              action = "submap umbriel";
              repeat = false;
            };
            "Mod+O" = {
              action = "submap windows";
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
            "Shift+XF86AudioRaiseVolume" = {
              action = "spawn noctalia msg volume-up 1%";
              allow_when_locked = true;
              repeat = true;
            };
            "Shift+XF86AudioLowerVolume" = {
              action = "spawn noctalia msg volume-down 1%";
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
          # Hyper (Mod+Shift+Ctrl+Alt, as Hyprland's bindh) launches an app
          // lib.mapAttrs' (key: app:
            lib.nameValuePair "Mod+Shift+Ctrl+Alt+${key}"
            "spawn vicinae vicinae://launch/applications/${app}") {
            W = "teams-for-linux";
            T = "org.telegram";
            B = "ardia";
            D = "vesktop";
            S = "slack";
            G = "com.mitchellh.ghostty";
          }
          # Mod+1..9 switch to workspace N, shared by all monitors and created
          # on first use, and Mod+Shift+1..9 move the focused window there.
          # Outputs use workspaces = "global" (in dotfiles/umbriel/<host>/
          # outputs.toml), so chat, work-chat and gaming never take a number
          // lib.mergeAttrsList (map (i: let
            n = toString i;
          in {
            "Mod+${n}" = "workspace-switch ${n} --create";
            "Mod+Shift+${n}" = "window-move-to-workspace ${n} --create";
          }) (lib.range 1 9))
          // {"Mod+0" = "workspace-switch 10 --create";}
        );
      };
    };
  };
}
