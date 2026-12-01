{inputs, ...}: {
  den.aspects.desktop.coding = {
    # `host` is unused but tells den to apply this in host+user context only.
    # deadnix: skip
    host,
    user,
    ...
  }: {
    nixos = {config, ...}: {
      # Read by the herdr-app `linear` mod.
      sops.secrets.linear_api_key = {};
      sops.templates."herdr-linear.json" = {
        owner = user.name;
        mode = "0600";
        content = builtins.toJSON {apiKey = config.sops.placeholder.linear_api_key;};
      };
    };

    homeManager = {
      inputs',
      self',
      config,
      osConfig,
      lib,
      pkgs,
      ...
    }: {
      home.packages = with inputs'.llm-agents.packages; [
        # API client. nixpkgs' cargo hook makes the -sys crates link system libraries,
        # which nixpkgs' yaak doesn't provide yet.
        (pkgs.yaak.overrideAttrs (old: {
          buildInputs =
            old.buildInputs
            ++ (with pkgs; [
              libgit2
              sqlite
              aws-lc
              libssh2
              zlib
              zstd
              dbus
            ]);
        }))
        ccstatusline
        self'.packages.dbdelve
        herdr-app
        herdr-core
      ];

      xdg.configFile = let
        link = path: config.lib.file.mkOutOfStoreSymlink "${config.home.homeDirectory}/nix/dotfiles/${path}";

        # Sheepdog's mods with the copies its `just sync` makes: herdr-app refuses
        # an import from another mod's folder, even through a symlink, so the
        # switcher's modules and files-panel's toggle are copied in. tab-bar is
        # left out: it extends the shipped tabs/main.js, which only exists inside
        # the herdr-app binary, and the sheepdog layout and Space panel button
        # need it. Without that layout, status-bar and space-panel show nowhere.
        sheepdog = pkgs.runCommand "sheepdog-mods" {} ''
          cp -r ${inputs.sheepdog}/mods $out
          chmod -R u+w $out
          rm -r $out/tab-bar
          for mod in status-bar space-panel; do
            mkdir $out/$mod/switcher
            for f in $out/switcher/*.js; do
              [ "$(basename "$f")" = main.js ] || cp "$f" $out/$mod/switcher/
            done
          done
          cp $out/files-panel/panel-toggle.js $out/changes-panel/
        '';
        sheepdogMods = lib.filter (name: name != "tab-bar") (builtins.attrNames (builtins.readDir "${inputs.sheepdog}/mods"));
      in
        lib.genAttrs' sheepdogMods (name: lib.nameValuePair "herdr-app/mods/${name}" {source = "${sheepdog}/${name}";})
        // {
          "ccstatusline/settings.json".source = link "ccstatusline/settings.json";
          # Only the hand-edited files: the rest of ~/.config/herdr-app is app state.
          # herdr-app saves through symlinks, so in-app changes land in dotfiles.
          "herdr-app/settings.json".source = link "herdr-app/settings.json";
          "herdr-app/keys.json".source = link "herdr-app/keys.json";
          "herdr-app/programs.json".source = link "herdr-app/programs.json";
          # Per-mod links: mods/ also holds the mods Herdr ships and rewrites.
          "herdr-app/mods/linear".source = link "herdr-app/mods/linear";
          "herdr-app/mods/linear-agent".source = link "herdr-app/mods/linear-agent";
          "herdr-app/mods/github".source = link "herdr-app/mods/github";
          "herdr-app/mods/issue-agent".source = link "herdr-app/mods/issue-agent";
          "herdr-app/mods/servers".source = link "herdr-app/mods/servers";
          "herdr-app/mods/tab-names".source = link "herdr-app/mods/tab-names";
          # lazygit in a dialog, like herdr's prefix+g popup.
          "herdr-app/mods/lazygit-popup".source = link "herdr-app/mods/lazygit-popup";
          # The shipped tab bar plus a Servers side-panel button.
          "herdr-app/mods/tabs-personal".source = link "herdr-app/mods/tabs-personal";
          # The shipped spaces list plus folders (github.com/jankeesvw/herdr-space-folders).
          "herdr-app/mods/space-folders".source = link "herdr-app/mods/space-folders";
          # `main` plus a 0px block running tab-names, tabs-personal, space-folders and a servers
          # side panel (shipped layouts get restored on start).
          "herdr-app/layouts/personal.json".source = link "herdr-app/layouts/personal.json";
          "herdr-app/linear.json".source =
            config.lib.file.mkOutOfStoreSymlink osConfig.sops.templates."herdr-linear.json".path;
        };

      programs.zed-editor = {
        enable = true;
      };
    };
  };
}
