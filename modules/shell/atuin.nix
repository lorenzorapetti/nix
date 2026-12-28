{
  den.aspects.shell = {
    # `host` and `user` are unused but tell den to apply this in host+user
    # context only.
    # deadnix: skip
    host,
    # deadnix: skip
    user,
    ...
  }: {
    # Reads `atuin-key`, which the host declares (den.aspects.lorenzo.host-config).
    homeManager = {osConfig, ...}: {
      programs = {
        atuin = {
          enable = true;
          enableFishIntegration = true;

          settings = {
            # Same key on every host. The login itself can't be declared: run
            # `atuin login` once per host.
            key_path = osConfig.sops.secrets.atuin-key.path;
            bind_up_arrow = false;
            update_check = false;
          };
        };

        # Leave ctrl-r to Atuin.
        fzf.historyWidget.command = "";

        # Television's fish integration also binds ctrl-r. These binds run after
        # both integrations, so Atuin wins whatever order they load in.
        fish.binds."ctrl-r".command = "_atuin_search";
      };
    };
  };
}
