{
  den.default.homeManager = {
    config,
    lib,
    ...
  }: {
    options.repoPath = lib.mkOption {
      type = lib.types.str;
      default = "${config.home.homeDirectory}/nix";
      defaultText = lib.literalExpression ''"${config.home.homeDirectory}/nix"'';
      description = ''
        Where this flake's git checkout lives. Out-of-store symlinks and
        activation scripts point here so edits to dotfiles take effect without
        a rebuild. `just build` can't check these paths, so keep them all
        relative to this option.
      '';
    };
  };
}
