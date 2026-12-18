{den, ...}: {
  # What every desktop host shares: the full Hyprland desktop plus
  # development and work tools. Host files include this and keep only what
  # differs about their hardware.
  den.aspects.workstation = {
    includes = with den.aspects; [
      base
      boot.bootvine
      hardware.btrfs
      networking
      theming.catppuccin
      desktop
      desktop.bluetooth
      desktop.hyprland
      desktop.gaming
      desktop.messaging
      desktop.work
      rex
      desktop.bambu-studio
      desktop.kicad
      desktop.solidcraft
      desktop.coding
      development
      development.embedded
      podman
      security
    ];
  };
}
