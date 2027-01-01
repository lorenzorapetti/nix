{
  inputs,
  lib,
  den,
  ...
}: {
  imports = [
    inputs.den.flakeModule
  ];

  # Special aspect that applies the configuration to all hosts, users and homes.
  den.default = {
    includes = [
      # Sets the system hostname as defined in `den.hosts.<name>.hostName`
      den.batteries.hostname

      # Provides inputs' (the flake’s inputs with system pre-selected) as a top-level module argument.
      den.batteries.inputs'

      # Provides self' (the flake’s self outputs with system pre-selected) as a top-level module argument.
      den.batteries.self'
    ];

    nixos = {
      system.stateVersion = "26.05";

      time.timeZone = "Europe/Rome";

      i18n.defaultLocale = "en_US.UTF-8";

      i18n.extraLocaleSettings = {
        LC_ADDRESS = "it_IT.UTF-8";
        LC_IDENTIFICATION = "it_IT.UTF-8";
        LC_MEASUREMENT = "it_IT.UTF-8";
        LC_MONETARY = "it_IT.UTF-8";
        LC_NAME = "it_IT.UTF-8";
        LC_NUMERIC = "it_IT.UTF-8";
        LC_PAPER = "it_IT.UTF-8";
        LC_TELEPHONE = "it_IT.UTF-8";
        LC_TIME = "it_IT.UTF-8";
      };

      nixpkgs.config.allowUnfree = true;

      home-manager = {
        useUserPackages = true;
        useGlobalPkgs = true;
        backupFileExtension = "backup";
        overwriteBackup = true;
      };

      hardware.enableRedistributableFirmware = true;

      nix = {
        settings = {
          nix-path = ["nixpkgs=${inputs.nixpkgs}"];
          use-xdg-base-directories = true;
          experimental-features = [
            "nix-command"
            "flakes"
          ];
          auto-optimise-store = true;

          trusted-users = ["root" "@wheel"];
          extra-substituters = [
            "https://vicinae.cachix.org"
            "https://cache.lantian.pub/lantian"
            "https://nix-community.cachix.org"
            "https://cache.home.lorenzolab.com/main?priority=10"
            "https://syzygy.cachix.org"
            "https://cache.numtide.com"
            "https://noctalia.cachix.org"
            "https://rex-rune.cachix.org"
            "https://voxtype.cachix.org"
          ];
          extra-trusted-public-keys = [
            "vicinae.cachix.org-1:1kDrfienkGHPYbkpNj1mWTr7Fm1+zcenzgTizIcI3oc="
            "lantian:WVGO7vsRMSEN+h7Lp7kv6SAmrkEXgUGbbXm7jMDjBuQ="
            "nix-community.cachix.org-1:mB9FSh9qf2dCimDSUo8Zy7bkq5CX+/rkCWyvRCYg3Fs="
            "main:DZUPR5GT1nirSvjEDm28gYrN4Z87FtZljlfokWQsgYo="
            "syzygy.cachix.org-1:Qeub+ffjjtefJPLKq81fQznQ6eTVzXQ0U/plMiEPp4Q="
            "niks3.numtide.com-1:DTx8wZduET09hRmMtKdQDxNNthLQETkc/yaX7M4qK0g="
            "noctalia.cachix.org-1:pCOR47nnMEo5thcxNDtzWpOxNFQsBRglJzxWPp3dkU4="
            "rex-rune.cachix.org-1:a4YAUumUdnqntmKL5x1x7tg5v6JQ7Th2S8oBIZlO71E="
            "voxtype.cachix.org-1:HCgWuyuRjPY4M1bb/gVJn2FLKDxmIfrE0/C4iNbXcMc="
          ];

          warn-dirty = false;
          tarball-ttl = 60 * 60 * 24;
          # From https://jackson.dev/post/nix-reasonable-defaults/
          connect-timeout = 5;
          log-lines = 50;
          min-free = 128000000;
          max-free = 1000000000;
          fallback = true;
        };
      };
    };

    homeManager.home.stateVersion = "26.05";
  };

  den.schema = {
    user.classes = lib.mkDefault ["homeManager" "user"];
  };

  # Adopt den 0.20's behaviour now instead of the transition defaults: a
  # user's own `nixos` content stays with the user (den#694), so hosts include
  # what they need from their users explicitly.
  den.migrations.user-host-content.acknowledged = true;
}
