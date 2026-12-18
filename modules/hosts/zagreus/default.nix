{den, ...}: {
  # Zagreus host with user Lorenzo.
  # It will automatically create a den.aspects.zagreus and den.aspects.lorenzo
  den.hosts.x86_64-linux.zagreus.users.lorenzo = {};

  den.aspects.zagreus = {
    includes = with den.aspects; [
      lorenzo.host-config
      workstation
      hardware.cpu-amd
      hardware.igpu-amd
      desktop.umbriel
    ];

    nixos = {
      hardware.facter.reportPath = ./facter.json;

      # Enrollment key for the Rex server's built-in Tailscale node (den.aspects.rex).
      sops.secrets.zagreus_rex_tailscale_key.owner = "lorenzo";

      boot.loader.limine.extraEntries = ''
        /CachyOS
            comment: Chainload CachyOS's own limine bootloader
            protocol: efi
            path: guid(a19d13ab-1f78-4bf8-8e0f-c5c9f33d8217):/EFI/limine/limine_x64.efi
      '';
    };

    homeManager = {
      config,
      osConfig,
      ...
    }: {
      xdg.configFile."hyprmoncfg/profiles".source =
        config.lib.file.mkOutOfStoreSymlink "${config.repoPath}/modules/hosts/zagreus/hyprmoncfg";

      services.rex.tailscale.authKeyFile = osConfig.sops.secrets.zagreus_rex_tailscale_key.path;
    };
  };
}
