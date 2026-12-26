{
  den.aspects.shell = {
    homeManager = {
      config,
      pkgs,
      ...
    }: {
      home = {
        sessionVariables = {
          EDITOR = "nvim";
          MANPAGER = "bat -plman";
          TODO_DIR = "${config.home.homeDirectory}/notes";
        };

        shellAliases = {
          ls = "eza";
          la = "ls -la";
          cat = "bat";
          lg = "lazygit";
          c = "cargo";
          du = "dust";
          dv = "devenv";
          dvu = "devenv up";
          j = "just";
          k = "kubectl";
          g = "git";
          gs = "git status";
          ga = "git add";
          gaa = "git add --all";
          gc = "git commit";
          gcm = "git commit -m";
          gca = "git commit --amend";
          gcl = "git clone";
          gsw = "git switch";
          gp = "git push";
          gpl = "git pull";
          gl = "git log --oneline --graph --decorate --all";
          gld = "git log --pretty=format:\"%C(yellow)%h%C(reset) - %an [%C(green)%ar%C(reset)] %s\"";
          v = "nvim";
          notes = "cd ~/notes && nvim";
          ns = "tv nix-search-tv";
        };
      };

      programs = {
        btop = {
          enable = true;
        };

        carapace = {
          enable = true;
          enableFishIntegration = true;
        };

        devenv = {
          enable = true;
          enableFishIntegration = false;
          settings = {
            shell = {
              prompt_prefix = false;
            };
            tui = {
              statusline = {
                enabled = false;
              };
            };
          };
        };

        direnv = {
          enable = true;
          nix-direnv.enable = true;
          enableBashIntegration = true;
          enableFishIntegration = true;

          config = {
            global = {
              load_dotenv = false;
              strict_env = true;
            };
            whitelist.prefix = [
              "/etc/nixos"
              "${config.home.homeDirectory}/code"
              "${config.repoPath}"
            ];
          };
        };

        eza = {
          enable = true;
          enableFishIntegration = true;
        };

        fzf = {
          enable = true;
          enableFishIntegration = true;
        };

        lazygit = {
          enable = true;
          enableFishIntegration = true;
        };

        starship = {
          enable = true;
          enableFishIntegration = true;

          settings = {
            add_newline = true;
            format = "$directory$git_branch$git_status$git_state$nix_shell$line_break$character";

            character = {
              error_symbol = "[](bold red)";
              success_symbol = "[](bold green)";
              vimcmd_replace_one_symbol = "[](bold purple)";
              vimcmd_replace_symbol = "[](bold purple)";
              vimcmd_symbol = "[](bold green)";
              vimcmd_visual_symbol = "[](bold yellow)";
            };

            git_branch = {
              format = "[$symbol$branch(:$remote_branch)]($style) ";
            };

            nix_shell = {
              format = "[$symbol]($style) ";
            };
          };
        };

        television = {
          enable = true;
          # Cargo now puts the generated man page under release/. Drop once
          # https://github.com/NixOS/nixpkgs/pull/607607 reaches nixos-unstable.
          package = pkgs.television.overrideAttrs (old: {
            postInstall =
              builtins.replaceStrings
              ["/assets/tv.1"]
              ["/release/assets/tv.1"]
              old.postInstall;
          });
          enableFishIntegration = true;

          channels = {
            zellij = {
              metadata = {
                name = "zellij";
                description = "List zellij sessions, layouts, and zoxide paths";
                requirements = ["zellij" "zoxide"];
              };
              source = {
                command = "zellij-sesh";
                no_sort = true;
              };
              preview = {
                command = "zellij-sesh preview '{}'";
              };
              keybindings = {
                enter = "actions:open";
              };
              actions.open = {
                description = "Open entry: switch if inside zellij, else attach/launch (session, layout, or zoxide path)";
                mode = "execute";
                command = "zellij-sesh open {}";
              };
            };
          };
        };

        nix-search-tv = {
          enable = true;
          enableTelevisionIntegration = true;
        };

        yazi = {
          enable = true;
          enableFishIntegration = true;
        };
      };
    };
  };
}
