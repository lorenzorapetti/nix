# SolidCraft, a parametric 3D CAD app built in Rust, packaged from its GitHub
# release AppImage through modules/_lib/appimage.nix rather than the upstream
# flake, which has no binary cache and would compile the whole workspace on
# every bump. nixpkgs has it too, but lags upstream by several releases.
#
# To bump, change `version` and both `hashes`:
#   nix store prefetch-file --hash-type sha256 \
#     https://github.com/tangency-labs/solidcraft/releases/download/v<version>/solidcraft-<version>-linux-<x86_64|aarch64>.AppImage
{lib, ...}: let
  pname = "solidcraft";
  version = "0.64.0";
  hashes = {
    x86_64-linux = "sha256-R+zGRU3gVbIaJfNCsD0zI+ylextBXurebKyVKuR2c4s=";
    aarch64-linux = "sha256-VOZhH/tKmkcDULzRhvx0WISz9g6aSxj/Mb7Ng/RQiu0=";
  };
  appId = "io.tangencylabs.solidcraft";

  # Nix system -> architecture in the release asset name.
  arches = {
    x86_64-linux = "x86_64";
    aarch64-linux = "aarch64";
  };

  releases = "https://github.com/tangency-labs/solidcraft/releases";
in {
  perSystem = {
    pkgs,
    system,
    ...
  }: {
    packages = import ../../_lib/appimage.nix {inherit pkgs lib system;} {
      inherit pname version appId;

      sources =
        lib.mapAttrs (sys: hash: {
          url = "${releases}/download/v${version}/${pname}-${version}-linux-${arches.${sys}}.AppImage";
          inherit hash;
        })
        hashes;

      # Besides the usual .desktop entry and icons:
      # - the hidden solidcraft:// link handler entry and the MIME types for
      #   SolidCraft's own file formats;
      # - SOLIDCRAFT_NO_DESKTOP_INTEGRATION, since the AppImage's AppRun
      #   otherwise writes its own .desktop entry and a solidcraft-cli script
      #   into ~/.local on first launch;
      # - solidcraft-cli, which AppRun runs instead of the GUI when
      #   SOLIDCRAFT_APPIMAGE_CLI=1 (it is what MCP clients call).
      extraInstallCommands = appimageContents: ''
        install -Dm444 -t $out/share/applications \
          ${appimageContents}/usr/share/applications/${appId}.desktop \
          ${appimageContents}/usr/share/applications/${appId}.workshop-links.desktop
        install -Dm444 -t $out/share/mime/packages \
          ${appimageContents}/usr/share/mime/packages/${appId}.xml
        mkdir -p $out/share/icons
        cp -r ${appimageContents}/usr/share/icons/hicolor $out/share/icons/

        mv $out/bin/${pname} $out/bin/.${pname}-fhs
        cat > $out/bin/${pname} <<EOF
        #!${pkgs.runtimeShell}
        export SOLIDCRAFT_NO_DESKTOP_INTEGRATION=1
        exec $out/bin/.${pname}-fhs "\$@"
        EOF
        cat > $out/bin/${pname}-cli <<EOF
        #!${pkgs.runtimeShell}
        export SOLIDCRAFT_APPIMAGE_CLI=1
        exec $out/bin/${pname} "\$@"
        EOF
        chmod +x $out/bin/${pname} $out/bin/${pname}-cli
      '';

      meta = {
        description = "Open-source parametric 3D CAD application built in Rust";
        homepage = "https://github.com/tangency-labs/solidcraft";
        downloadPage = releases;
        changelog = "${releases}/tag/v${version}";
        license = with lib.licenses; [mit asl20];
      };
    };
  };

  den.aspects.desktop.solidcraft.homeManager = {self', ...}: {
    home.packages = [self'.packages.${pname}];
  };
}
