{
  # omp (oh-my-pi) next to Claude Code. The personal account runs as omp's
  # named profile `personal`, which keeps its own login, sessions, plugins and
  # settings apart from the default profile. It gets the same CLAUDE.md (as
  # AGENTS.md), skills and MCP servers as claude-personal.
  den.aspects.ai.homeManager = {
    inputs',
    config,
    pkgs,
    lib,
    ...
  }: let
    # Python for omp's python eval kernel (stdlib only). Suffixed, so a
    # project's .venv/devenv python still takes precedence.
    omp = pkgs.symlinkJoin {
      inherit (inputs'.llm-agents.packages.omp) pname version;
      paths = [inputs'.llm-agents.packages.omp];
      nativeBuildInputs = [pkgs.makeWrapper];
      postBuild = ''
        wrapProgram $out/bin/omp --suffix PATH : ${lib.makeBinPath [pkgs.python3]}
      '';
    };
    personalDir = "${config.home.homeDirectory}/.omp/profiles/personal/agent";
  in {
    # mcp.json stays read-only: OAuth tokens (orbit) are kept in omp's auth
    # storage, not in the file.
    home.file =
      {
        "${personalDir}/mcp.json".source = pkgs.writeText "omp-personal-mcp.json" (builtins.toJSON {
          mcpServers = config.ai.personalMcpServers;
        });
      }
      // lib.mapAttrs' (name: source: {
        name = "${personalDir}/skills/${name}";
        value = {inherit source;};
      })
      config.programs.claude-code.skills;

    # omp rewrites config.yml on /model, /settings etc. Saves keep the symlink
    # and write to its target, so it links straight to a hand-edited file in
    # dotfiles/, like Claude Code's settings.json. AGENTS.md is Claude Code's
    # CLAUDE.md, linked from dotfiles/ the same way.
    home.activation.ompSettings = lib.hm.dag.entryAfter ["linkGeneration"] ''
      run mkdir -p ${personalDir}
      run ln -sfn ${config.repoPath}/dotfiles/omp/config-personal.yml ${personalDir}/config.yml
      run ln -sfn ${config.repoPath}/dotfiles/claude-code/CLAUDE.md ${personalDir}/AGENTS.md
    '';

    home.packages = [
      omp
      # OMP_PROFILE rather than --profile, so omp processes started from
      # inside the session inherit the profile.
      (pkgs.writeShellScriptBin "omp-personal" ''
        OMP_PROFILE=personal exec ${omp}/bin/omp "$@"
      '')
    ];
    home.shellAliases.ompp = "omp-personal";
  };
}
