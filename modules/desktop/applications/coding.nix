_: {
  den.aspects.desktop.coding = {
    # `host` and `user` are unused but tell den to apply this in host+user
    # context only.
    # deadnix: skip
    host,
    # deadnix: skip
    user,
    ...
  }: {
    homeManager = {
      self',
      pkgs,
      ...
    }: {
      home.packages = [
        # API client. nixpkgs' cargo hook makes the -sys crates link system libraries,
        # which nixpkgs' yaak doesn't provide yet.
        (pkgs.yaak.overrideAttrs (old: {
          buildInputs =
            old.buildInputs
            ++ (with pkgs; [
              libgit2
              sqlite
              aws-lc
              libssh2
              zlib
              zstd
              dbus
            ]);
        }))
        self'.packages.dbdelve
      ];

      programs.zed-editor = {
        enable = true;
      };
    };
  };
}
