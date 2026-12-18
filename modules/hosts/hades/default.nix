{
  den,
  inputs,
  ...
}: {
  den.hosts.x86_64-linux.hades.users.lorenzo = {};

  den.aspects.hades = {
    includes = with den.aspects; [
      lorenzo.host-config
      workstation
      desktop.umbriel
    ];

    nixos = {
      imports = [
        inputs.nixos-hardware.nixosModules.framework-intel-core-ultra-series3
      ];

      hardware = {
        facter.reportPath = ./facter.json;
        intelgpu.driver = "xe";
      };

      # Enrollment key for the Rex server's built-in Tailscale node (den.aspects.rex).
      sops.secrets.hades_rex_tailscale_key.owner = "lorenzo";

      # Laptop roams untrusted networks: keep SSH reachable only over the
      # tailnet (tailscale0 is a trusted interface in networking.tailscale).
      services.openssh.openFirewall = false;

      # No hibernation: the swapfile is sized as overflow only, too small to
      # hold a RAM image.
      systemd.sleep.settings.Sleep = {
        AllowHibernation = false;
        AllowHybridSleep = false;
        AllowSuspendThenHibernate = false;
      };

      services = {
        power-profiles-daemon.enable = true;
        upower.enable = true;
        fwupd.extraRemotes = ["lvfs-testing"];
        framework-control.enable = true;
      };
    };

    homeManager = {
      config,
      osConfig,
      ...
    }: {
      xdg.configFile."hyprmoncfg/profiles".source =
        config.lib.file.mkOutOfStoreSymlink "${config.repoPath}/modules/hosts/hades/hyprmoncfg";

      services.rex.tailscale.authKeyFile = osConfig.sops.secrets.hades_rex_tailscale_key.path;

      programs.umbriel.settings.input = {
        # As in Hyprland (input.lua): on the built-in keyboard only, Caps Lock
        # is Ctrl and Ctrl is Hyper.
        device = [
          {
            name = "AT Translated Set 2 keyboard";
            options = "compose:ralt,ctrl:hyper_capscontrol";
          }
        ];

        touchpad.disable_on_external_mouse = true;
      };
    };
  };
}
