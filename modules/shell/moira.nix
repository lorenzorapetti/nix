{inputs, ...}: {
  # moira: from an Issue to its worktree, Rex tab, PR and cleanup. Part of the
  # rex aspect, because dotfiles/rex/init.lua loads its plugin on every host
  # that has Rex.
  den.aspects.rex = {
    nixos.sops.secrets = {
      linear_api_key.owner = "lorenzo";
      orbit_token.owner = "lorenzo";

      # Which repo belongs to which tracker account. Encrypted because this
      # repo is public. Edit it with `just projects`.
      moira-projects = {
        sopsFile = ../secrets/projects.toml;
        owner = "lorenzo";
        format = "binary";
        key = "";
      };
    };

    homeManager = {osConfig, ...}: let
      inherit (osConfig.sops) secrets;
    in {
      imports = [inputs.moira.homeModules.default];

      programs.moira = {
        enable = true;
        settings = {
          include = [secrets.moira-projects.path];

          dashboard = {
            current_cycle = true;
            view_order = ["work" "lab" "worktrees"];
          };

          tracker = {
            lab = {
              kind = "orbit";
              base_url = "https://board.lorenzolab.com";
              token_file = secrets.orbit_token.path;
            };
            work = {
              kind = "linear";
              token_file = secrets.linear_api_key.path;
              hidden_states = ["Icebox"];
              waiting_states = ["Ready for QA" "In Testing" "Ready for Production"];
            };
            # The token comes from `gh auth token`.
            github.kind = "github";
          };
        };
      };
    };
  };
}
