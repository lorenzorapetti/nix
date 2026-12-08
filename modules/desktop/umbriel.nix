{inputs, ...}: {
  # Umbriel, Noctalia's wlroots compositor, available as a session next to
  # Hyprland. The flake's modules replace the nixpkgs one and default the
  # package to the flake build (cached on noctalia.cachix.org).
  den.aspects.desktop.umbriel = {
    nixos = {
      imports = [inputs.umbriel.nixosModules.default];
      programs.umbriel.enable = true;
    };

    homeManager = {
      imports = [inputs.umbriel.homeModules.default];
      programs.umbriel.enable = true;
    };
  };
}
