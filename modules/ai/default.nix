{
  den.aspects.ai = {
    homeManager = {
      inputs',
      config,
      osConfig,
      pkgs,
      lib,
      ...
    }: let
      dotfiles = "${config.repoPath}/dotfiles/claude-code";

      # Every MCP server any claude uses; each account picks its own below.
      mcpServers = {
        linear = {
          type = "http";
          url = "https://mcp.linear.app/mcp";
        };

        orbit = {
          type = "http";
          url = "https://board.lorenzolab.com/mcp";
        };

        # Grafana's MCP server, run natively instead of through the grafana-mcp
        # plugin's `docker run` (the user isn't in the docker group). The token
        # is read from the sops secret at start, so it never lands in the store.
        grafana = {
          type = "stdio";
          command = "${pkgs.writeShellScript "grafana-mcp" ''
            GRAFANA_SERVICE_ACCOUNT_TOKEN="$(cat ${osConfig.sops.secrets.grafana_mcp_token.path})"
            export GRAFANA_SERVICE_ACCOUNT_TOKEN
            export GRAFANA_URL=https://grafana.lorenzolab.com
            # Only the tools for logs, dashboards and alerts (plus search and
            # datasource lookup, which those need) to keep the tool list small.
            exec ${lib.getExe pkgs.mcp-grafana} -t stdio \
              --enabled-tools search,datasource,loki,dashboard,alerting
          ''}";
        };
      };

      # The two Claude Code accounts. `main` is home-manager's
      # programs.claude-code; `personal` runs the same `claude` with its own
      # config dir through a `claude-personal` wrapper. Both get the same
      # CLAUDE.md and skills; MCP servers and settings.json are per account.
      #
      # settings.json stays a hand-edited file per account in dotfiles/, linked
      # in place: Claude Code rewrites it on /model, /effort, plugin changes
      # etc., so it can't be generated or merged from a shared base. CLAUDE.md
      # is one file in dotfiles/ shared by both, linked the same way so /memory
      # can edit it.
      accounts = {
        main = {
          configDir = "${config.xdg.configHome}/claude";
          settings = "settings.json";
          mcp = ["linear" "orbit"];
        };

        personal = {
          configDir = "${config.xdg.configHome}/claude-personal";
          settings = "settings-personal.json";
          mcp = ["grafana" "orbit"];
        };
      };

      inherit (accounts) personal;

      plugins = {
        # /implement-loop:implement, with two rounds (or three if asked or for
        # a large change) of compact and code review driven by the plugin's hooks
        # module.
        implement-loop = ./plugins/implement-loop;
      };

      serversFor = account: lib.getAttrs account.mcp mcpServers;

      personalMcpConfig = pkgs.writeText "claude-personal-mcp.json" (builtins.toJSON {
        mcpServers = serversFor personal;
      });
    in {
      # The personal account's MCP servers, for other agents (omp.nix).
      options.ai.personalMcpServers = lib.mkOption {
        type = lib.types.attrsOf lib.types.anything;
        readOnly = true;
        default = serversFor personal;
      };

      config = {
        programs.claude-code = {
          enable = true;
          # llm-agents tracks Claude Code releases faster than nixpkgs.
          package = inputs'.llm-agents.packages.claude-code;
          inherit (accounts.main) configDir;
          mcpServers = serversFor accounts.main;
          # Skills for both claudes: mirrored into the personal account below,
          # so other modules can add skill directories here too.
          skills = {
            nix-search = ./skills/nix-search;
            # Only points to `ardia guide`, which prints the skill built into the CLI.
            ardia = ./skills/ardia;
          };
        };

        # programs.claude-code only writes into its own configDir, so the
        # personal account gets the same skills linked here. Every skill must be
        # a directory, not inline SKILL.md text.
        home.file =
          lib.mapAttrs' (name: source: {
            name = "${personal.configDir}/skills/${name}";
            value = {inherit source;};
          })
          config.programs.claude-code.skills
          # Plugins for both claudes: Claude Code loads a plugin directory found
          # under skills/. Not through programs.claude-code.plugins, which
          # rebuilds the directory out of symlinks: Claude Code refuses a
          # manifest that resolves outside the plugin's own directory.
          // lib.listToAttrs (lib.concatMap (account:
            lib.mapAttrsToList (name: source: {
              name = "${account.configDir}/skills/${name}";
              value = {inherit source;};
            })
            plugins) (lib.attrValues accounts));

        # Claude Code writes settings atomically via a temp file next to the
        # symlink's first hop, so mkOutOfStoreSymlink (which hops through the
        # read-only store) breaks /effort, /model etc. Link straight to dotfiles.
        # CLAUDE.md is linked the same way, from one file for both accounts.
        home.activation.claudeSettings = lib.hm.dag.entryAfter ["linkGeneration"] (
          lib.concatMapStrings (account: ''
            run mkdir -p ${account.configDir}
            run ln -sfn ${dotfiles}/${account.settings} ${account.configDir}/settings.json
            run ln -sfn ${dotfiles}/CLAUDE.md ${account.configDir}/CLAUDE.md
          '') (lib.attrValues accounts)
        );

        # Both settings.json files run ccstatusline as their status line.
        xdg.configFile."ccstatusline/settings.json".source =
          config.lib.file.mkOutOfStoreSymlink "${config.repoPath}/dotfiles/ccstatusline/settings.json";

        home.packages = [
          inputs'.llm-agents.packages.ccstatusline
          # Token-saving proxy for Bash tool output; both claudes' settings.json
          # register its PreToolUse hook (`rtk hook claude`).
          inputs'.llm-agents.packages.rtk
          # Reviews an agent's diff like a pull request; Rex opens it with ctrl-b g r.
          pkgs.tuicr
          (pkgs.writeShellScriptBin "claude-personal" ''
            CLAUDE_CONFIG_DIR=${personal.configDir} exec claude --mcp-config ${personalMcpConfig} "$@"
          '')
        ];
        home.shellAliases.ccp = "claude-personal";
      };
    };
  };
}
