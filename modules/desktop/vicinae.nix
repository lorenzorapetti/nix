{inputs, ...}: {
  den.aspects.desktop.vicinae = {
    nixos = {
      imports = [inputs.vicinae.nixosModules.default];

      programs.vicinae.input-server.enable = true;
    };

    homeManager = {
      inputs',
      pkgs,
      config,
      ...
    }: {
      imports = [inputs.vicinae.homeManagerModules.default];

      # Gives each app Vicinae launches its own systemd unit instead of running
      # it inside vicinae.service. Used through Vicinae's launchPrefix setting.
      home.packages = [pkgs.runapp];

      programs.vicinae = {
        package = pkgs.vicinae;
        enable = true;
        enableFirefoxIntegration = true;

        systemd = {
          enable = true;
          autoStart = true;
          environment = {
            USE_LAYER_SHELL = 1;
          };
        };

        extensions = with inputs'.vicinae-extensions.packages; [
          nix
          nerdfont-search
        ];
      };

      home.file.".vicinae/settings.json".source =
        config.lib.file.mkOutOfStoreSymlink "${config.repoPath}/dotfiles/vicinae/settings.json";
    };
  };
}
