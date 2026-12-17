# Storytold's "craft" apps (clean-room office and creative apps built in
# Rust), packaged from their GitHub release AppImages through
# modules/_lib/appimage.nix.
#
# To bump an app, change its `version` and both `hashes`:
#   nix store prefetch-file --hash-type sha256 \
#     https://github.com/storytold/<app>/releases/download/v<version>/<app>-<version>-linux-<x86_64|aarch64>.AppImage
#
# `mimes` are the types each app becomes the default for; they are a
# deliberate subset of what upstream's .desktop entry claims.
{lib, ...}: let
  apps = {
    gridcraft = {
      version = "0.20.0";
      hashes = {
        x86_64-linux = "sha256-Hbv48Rp6Ovbf8rfQlBB6JuL/KlAU1fualVNwfA8dIjU=";
        aarch64-linux = "sha256-KERPsPCrO8blEav1PhXTj0QsU/H3fHQOotfAEt7sNK8=";
      };
      description = "Open-source, clean-room spreadsheet (Microsoft Excel-style) built in Rust";
      mimes = [
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        "application/vnd.ms-excel.sheet.macroEnabled.12"
        "text/csv"
        "text/tab-separated-values"
      ];
    };

    pdfcraft = {
      version = "0.23.2";
      hashes = {
        x86_64-linux = "sha256-jZL9p9L20MYct1PwJUVBl6X0ttD+kPps6If9Kgp6VFk=";
        aarch64-linux = "sha256-Zc0wug5jXL7/s6IS4gEqpT521qNbxxu93X38E0pF0eY=";
      };
      description = "Open-source, clean-room reimplementation of Adobe Acrobat built in Rust";
      mimes = [
        "application/pdf"
        "application/x-pdf"
        "application/vnd.pdf"
        "application/x-bzpdf"
      ];
    };

    photocraft = {
      version = "0.24.6";
      hashes = {
        x86_64-linux = "sha256-mXFV5sDu7IS5ABH10uQJQU1zC55i3BeyA/+xjty4mfo=";
        aarch64-linux = "sha256-igYDPQrzs0FVZbBbT6pTGzhjAdw0VOubaOc4Jfkh+EA=";
      };
      description = "Open-source, clean-room reimplementation of Adobe Photoshop built in Rust";
      # Upstream's .desktop also claims common image formats (png, jpeg,
      # webp, ...); leave those to imv and only take the editor formats.
      mimes = [
        "application/x-photocraft"
        "image/x-paintnet"
        "image/vnd.adobe.photoshop"
        "image/x-psd"
        "image/x-psb"
      ];
    };

    vectorcraft = {
      version = "0.26.0";
      hashes = {
        x86_64-linux = "sha256-kar6p41Xpb9p0kmYHmuyqzwOR5b+J4lFaUqyzfZJxVg=";
        aarch64-linux = "sha256-mCk1Lx3sYX2Z4XnFW7IdZX97DOvq0sX4xarrDUwOcR4=";
      };
      description = "Open-source, clean-room reimplementation of Adobe Illustrator built in Rust";
      # Upstream's .desktop also claims application/pdf; PdfCraft keeps that.
      mimes = [
        "image/svg+xml"
        "image/svg+xml-compressed"
        "application/illustrator" # PDF-compatible .ai
        "image/x-eps"
      ];
    };

    wordcraft = {
      version = "0.21.0";
      hashes = {
        x86_64-linux = "sha256-yu6rLrOOsom1VmcMVl95K62Y/+WH26BF96fCgeEH+GM=";
        aarch64-linux = "sha256-2N8JA6KKcayCYPcSkImY5W+kvQSHn9tuCrCeY+bd6oA=";
      };
      description = "Open-source, clean-room reimplementation of Microsoft Word built in Rust";
      # Upstream's .desktop also claims text/plain, text/html and
      # text/markdown; leave those to the editor/browser.
      mimes = [
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        "application/msword" # Word 97-2003 .doc (import only)
        "application/vnd.oasis.opendocument.text"
        "application/rtf"
      ];
    };
  };

  appId = name: "ai.storyteller.${name}";

  # Nix system -> architecture in the release asset name.
  arches = {
    x86_64-linux = "x86_64";
    aarch64-linux = "aarch64";
  };

  releases = name: "https://github.com/storytold/${name}/releases";
in {
  perSystem = {
    pkgs,
    system,
    ...
  }: {
    packages =
      lib.concatMapAttrs (
        pname: app:
          import ../../_lib/appimage.nix {inherit pkgs lib system;} {
            inherit pname;
            inherit (app) version;
            appId = appId pname;

            sources =
              lib.mapAttrs (sys: hash: {
                url = "${releases pname}/download/v${app.version}/${pname}-${app.version}-linux-${arches.${sys}}.AppImage";
                inherit hash;
              })
              app.hashes;

            meta = {
              inherit (app) description;
              homepage = "https://github.com/storytold/${pname}";
              downloadPage = releases pname;
              changelog = "${releases pname}/tag/v${app.version}";
              license = lib.licenses.asl20;
            };
          }
      )
      apps;
  };

  den.aspects.desktop.base-applications = {
    homeManager = {self', ...}: {
      home.packages = map (name: self'.packages.${name}) (builtins.attrNames apps);
    };

    mimeApps =
      lib.mapAttrsToList (name: app: {
        inherit (app) mimes;
        app = "${appId name}.desktop";
      })
      apps;
  };
}
