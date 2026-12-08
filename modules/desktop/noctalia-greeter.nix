{inputs, ...}: {
  den.aspects.desktop.noctalia-greeter = {
    nixos = {
      # The flake's module replaces the nixpkgs one and defaults the package
      # to the flake build (cached on noctalia.cachix.org).
      imports = [inputs.noctalia-greeter.nixosModules.default];

      services.displayManager.noctalia-greeter = {
        enable = true;
      };
    };
  };
}
