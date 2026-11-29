{
  inputs,
  lib,
  den,
  ...
}: {
  den.aspects.theming.catppuccin = {host, ...}: let
    isDesktop = host.hasAspect den.aspects.desktop;
    flavor = "mocha";
    accent = "lavender";
  in {
    includes = [
      den.aspects.theming.base
    ];

    nixos = {
      config,
      pkgs,
      ...
    }: {
      imports = [
        inputs.catppuccin.nixosModules.catppuccin
      ];

      catppuccin = {
        enable = true;
        autoEnable = false;
        inherit flavor accent;

        limine.enable = true;
        tty.enable = true;
        plymouth.enable = config.boot.plymouth.enable;
      };

      services.displayManager.noctalia-greeter = lib.mkIf config.services.displayManager.noctalia-greeter.enable {
        settings.cursor = {
          theme = "catppuccin-${flavor}-${accent}-cursors";
          size = 24;
          path = "${pkgs.catppuccin-cursors."${flavor}${lib.toSentenceCase accent}"}/share/icons";
        };
      };
    };

    homeManager = {
      config,
      pkgs,
      ...
    }: {
      imports = [
        inputs.catppuccin.homeModules.catppuccin
      ];

      home.pointerCursor.size = 24;

      catppuccin = {
        enable = true;
        autoEnable = false;
        inherit flavor accent;

        # lazygit >= 0.66 moved gui.authorColors under gui.theme, but the upstream theme
        # hasn't caught up; lazygit can't migrate it in place since it lives in the store.
        # Drop this once catppuccin/lazygit uses the new key.
        sources.lazygit = let
          upstream = (import inputs.catppuccin {inherit pkgs;}).packages.lazygit;
        in
          pkgs.runCommand "catppuccin-lazygit-migrated" {nativeBuildInputs = [pkgs.yq-go];} ''
            cp -r ${upstream} $out
            chmod -R u+w $out
            for f in $out/*/*.yml; do
              yq -i '.gui.theme.authorColors = .gui.authorColors | del(.gui.authorColors)' "$f"
            done
          '';

        alacritty.enable = isDesktop;
        bat.enable = true;
        btop.enable = true;
        cursors.enable = isDesktop;
        eza.enable = true;
        fcitx5.enable = isDesktop;
        fish.enable = true;
        fzf.enable = true;
        foot.enable = isDesktop && config.programs.foot.enable;
        gh-dash.enable = config.programs.gh-dash.enable;
        ghostty.enable = isDesktop && config.programs.ghostty.enable;
        imv.enable = isDesktop && config.programs.imv.enable;
        mpv.enable = isDesktop && config.programs.mpv.enable;
        hyprland.enable = isDesktop && config.wayland.windowManager.hyprland.enable;
        lazygit.enable = config.programs.lazygit.enable;
        opencode.enable = config.programs.opencode.enable;
        starship.enable = config.programs.starship.enable;
        television.enable = config.programs.television.enable;
        vesktop.enable = isDesktop && config.programs.vesktop.enable;
        zellij.enable = config.programs.zellij.enable;
      };

      programs.noctalia = lib.mkIf config.programs.noctalia.enable {
        settings = {
          theme = {
            source = "builtin";
            mode = "dark";
            builtin = "Catppuccin";

            templates = {
              # Only the listed built-in templates run; Luciole reads the
              # generated ~/.config/luciole/colors.toml.
              enable_builtin_templates = true;
              builtin_ids = ["luciole"];
              enable_community_templates = false;
            };
          };
        };
      };

      programs.vicinae = lib.mkIf config.programs.vicinae.enable {
        settings = {
          theme = {
            dark = {
              name = "catppuccin-mocha";
            };
          };
        };
      };

      xdg.configFile = lib.mkIf config.wayland.windowManager.hyprland.enable {
        "hypr/themes/theme.lua".text = ''
          local colors = require("themes.catppuccin")

          local function color(hex)
            if hex:sub(1, 1) == '#' or hex:sub(1, 3) == 'rgb' then
              return hex
            elseif #hex == 8 then
              return 'rgba(' .. hex .. ')'
            else
              return 'rgb(' .. hex .. ')'
            end
          end

          local inactiveAlpha = color(colors.overlay0Alpha .. 'aa')
          local baseAlpha = color(colors.baseAlpha .. 'ee')

          local function gradient(color_start, color_end, angle)
            return {
              colors = { color(color_start), color(color_end) },
              angle = angle or 0,
            }
          end

          local theme = {
            col_active_border = gradient(colors.lavender, colors.blue, 45),
            col_inactive_border = inactiveAlpha,
            shadow = baseAlpha,
            group_border_active = colors.lavender,
            group_border_inactive = inactiveAlpha,
            group_border_locked_active = colors.maroon,
            group_border_locked_inactive = inactiveAlpha,
            groupbar_text = colors.crust,
            groupbar_active = colors.lavender,
            groupbar_inactive = inactiveAlpha,
            groupbar_locked_active = colors.lavender,
            groupbar_locked_inactive = inactiveAlpha,
          }

          return theme
        '';

        "hypr/colors.lua".text = ''
          local theme = require("themes.theme")

          hl.config {
            general = {
              col = {
                active_border = theme.col_active_border,
                inactive_border = theme.col_inactive_border,
              },
            },

            decoration = {
              shadow = {
                color = theme.shadow,
              },
            },

            group = {
              col = {
                border_active = theme.group_border_active,
                border_inactive = theme.group_border_inactive,
                border_locked_active = theme.group_border_locked_active,
                border_locked_inactive = theme.group_border_locked_inactive,
              },

              groupbar = {
                text_color = theme.groupbar_text,
                col = {
                  active = theme.groupbar_active,
                  inactive = theme.groupbar_inactive,
                  locked_active = theme.groupbar_locked_active,
                  locked_inactive = theme.groupbar_locked_inactive,
                },
              },
            },
          }
        '';
      };
    };
  };
}
