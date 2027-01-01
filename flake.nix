{
  outputs = inputs: inputs.flake-parts.lib.mkFlake {inherit inputs;} (inputs.import-tree ./modules);

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
    den.url = "github:denful/den";

    flake-parts = {
      inputs.nixpkgs-lib.follows = "nixpkgs-lib";
      url = "github:hercules-ci/flake-parts";
    };

    home-manager = {
      inputs.nixpkgs.follows = "nixpkgs";
      url = "github:nix-community/home-manager";
    };

    import-tree.url = "github:vic/import-tree";
    nixpkgs-lib.follows = "nixpkgs";

    nix-index-database = {
      url = "github:nix-community/nix-index-database";
      inputs.nixpkgs.follows = "nixpkgs";
    };

    nixos-hardware = {
      url = "github:NixOS/nixos-hardware";
      inputs.nixpkgs.follows = "nixpkgs";
    };

    disko = {
      url = "github:nix-community/disko";
      inputs.nixpkgs.follows = "nixpkgs";
    };

    nix-cachyos-kernel = {
      url = "github:xddxdd/nix-cachyos-kernel/release";
      # No `inputs.nixpkgs.follows` here on purpose: `overlays.pinned` resolves
      # through this flake's own nixpkgs, so overriding it turns every kernel
      # into a cache miss and a full local ThinLTO build.
    };

    sops-nix = {
      url = "github:Mic92/sops-nix";
      inputs.nixpkgs.follows = "nixpkgs";
    };

    catppuccin.url = "github:catppuccin/nix";

    # Noctalia projects track their `cachix` branch (latest commit already in
    # noctalia.cachix.org). No `inputs.nixpkgs.follows`: overriding nixpkgs
    # changes the derivation hashes and turns every build into a cache miss.
    noctalia.url = "github:noctalia-dev/noctalia/cachix";
    luciole.url = "github:noctalia-dev/luciole/cachix";
    umbriel.url = "github:noctalia-dev/umbriel/cachix";
    noctalia-greeter.url = "github:noctalia-dev/noctalia-greeter/cachix";

    # Lorenzo's Noctalia plugins (umbriel-displays). Plain plugin folders, no
    # flake: Noctalia reads it as a read-only `path` source, pinned here.
    noctalia-plugins = {
      url = "github:lorenzorapetti/noctalia-plugins";
      flake = false;
    };

    helium = {
      url = "github:schembriaiden/helium-browser-nix-flake";
      inputs.nixpkgs.follows = "nixpkgs";
    };

    nvim-nix = {
      url = "github:lorenzorapetti/nvim-nix";
      inputs.nixpkgs.follows = "nixpkgs";
    };

    rust-overlay = {
      url = "github:oxalica/rust-overlay";
      inputs.nixpkgs.follows = "nixpkgs";
    };

    wallpapers = {
      url = "github:lorenzorapetti/wallpapers";
      flake = false;
    };

    vicinae.url = "github:vicinaehq/vicinae";

    vicinae-extensions = {
      url = "github:vicinaehq/extensions";
      inputs.nixpkgs.follows = "nixpkgs";
    };

    nix-gaming-edge = {
      url = "github:powerofthe69/nix-gaming-edge";
      inputs.nixpkgs.follows = "nixpkgs";
    };

    zen-browser = {
      url = "github:0xc000022070/zen-browser-flake";
      inputs = {
        nixpkgs.follows = "nixpkgs";
        home-manager.follows = "home-manager";
      };
    };

    ardia = {
      url = "github:ardia-browser/ardia?dir=packaging/nix";
      inputs.nixpkgs.follows = "nixpkgs";
    };

    syzygy = {
      url = "github:lorenzorapetti/syzygy";
      inputs.nixpkgs.follows = "nixpkgs";
    };

    buds-connect = {
      url = "github:lorenzorapetti/buds-connect";
      inputs.nixpkgs.follows = "nixpkgs";
    };

    wm-which-key = {
      url = "github:lorenzorapetti/wm-which-key";
      inputs = {
        nixpkgs.follows = "nixpkgs";
        home-manager.follows = "home-manager";
      };
    };

    moira = {
      url = "github:lorenzorapetti/moira";
      inputs = {
        nixpkgs.follows = "nixpkgs";
        home-manager.follows = "home-manager";
      };
    };

    nix-flatpak.url = "github:gmodena/nix-flatpak/?ref=latest";

    llm-agents.url = "github:numtide/llm-agents.nix";

    # No `inputs.nixpkgs.follows`: builds come from voxtype.cachix.org, and
    # overriding nixpkgs would turn them into local Rust builds.
    voxtype.url = "github:peteonrails/voxtype";

    # Prebuilt Rex release binary, with its home-manager module.
    rex = {
      url = "https://pkgs.superlogical.com/rex/nix/stable.tar.gz";
      inputs.nixpkgs.follows = "nixpkgs";
    };

    # The 1.1 preview, for the desktops (den.aspects.rex); nyx stays on `rex`.
    rex-preview = {
      url = "https://pkgs.superlogical.com/rex/nix/preview.tar.gz";
      inputs.nixpkgs.follows = "nixpkgs";
    };

    # No `inputs.nixpkgs.follows`: builds come from rex-rune.cachix.org, and
    # overriding nixpkgs would turn them into local Zig builds.
    rex-rune.url = "github:shuv1337/rex-rune";
  };
}
