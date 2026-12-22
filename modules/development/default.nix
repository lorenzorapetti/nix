{den, ...}: {
  den.aspects.development = {
    includes = [
      den.aspects.development.rust
    ];

    nixos = {pkgs, ...}: {
      programs.nix-ld.enable = true;

      environment.systemPackages = with pkgs; [
        gcc
        udev
        tea
        just
        worktrunk

        nodejs_26
        bun
      ];
    };

    homeManager = {
      programs = {
        gh.enable = true;
        gh-dash.enable = true;

        # ~/.config/worktrunk/config.toml only: wt itself comes from the
        # system packages above, and with no package here the module adds
        # no shell or Claude Code integration.
        worktrunk = {
          enable = true;
          package = null;
          settings = {
            # Every project's worktrees in one place, as Rex's
            # create_worktree action opens them.
            worktree-path = "~/.worktrees/{{ repo }}/{{ branch | sanitize }}";
            # Trust a new worktree's devenv before a shell opens in it.
            # Checks devenv.yaml because devenv.nix may only be imported
            # from elsewhere; devenv 2.4 refuses to allow those, which
            # mustn't fail the switch.
            pre-start.devenv = "if [ -f devenv.yaml ]; then devenv allow || true; fi";
          };
        };
      };
    };
  };
}
