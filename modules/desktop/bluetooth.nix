{den, ...}: {
  den.aspects.desktop.bluetooth = {
    includes = with den.aspects; [
      hardware.bluetooth
    ];

    nixos = {inputs', ...}: {
      services.blueman.enable = true;

      # Galaxy Buds Auto-switch: tray app + budsctl.
      environment.systemPackages = [inputs'.buds-connect.packages.default];
    };
  };
}
