{
  perSystem = {
    pkgs,
    system,
    lib,
    ...
  }: {
    packages = import ../../../_lib/appimage.nix {inherit pkgs lib system;} rec {
      pname = "pdfcraft";
      version = "0.22.0";
      appId = "ai.storyteller.pdfcraft";

      sources = {
        x86_64-linux = {
          url = "https://github.com/storytold/pdfcraft/releases/download/v${version}/pdfcraft-${version}-linux-x86_64.AppImage";
          hash = "sha256-dx9hsHqvjMF+c8sfk/vohSbyewqoL/MtBxDiw3X0kkg=";
        };
        aarch64-linux = {
          url = "https://github.com/storytold/pdfcraft/releases/download/v${version}/pdfcraft-${version}-linux-aarch64.AppImage";
          hash = "sha256-ft4cKApbJ+muMlI/553krrfY9C8V+8i4VpcZ3b75+p0=";
        };
      };

      meta = {
        description = "Open-source, clean-room reimplementation of Adobe Acrobat built in Rust";
        homepage = "https://github.com/storytold/pdfcraft";
        downloadPage = "https://github.com/storytold/pdfcraft/releases";
        changelog = "https://github.com/storytold/pdfcraft/releases/tag/v${version}";
        license = lib.licenses.asl20;
      };
    };
  };

  den.aspects.desktop.base-applications = {
    homeManager = {self', ...}: {
      home.packages = [self'.packages.pdfcraft];
    };

    mimeApps = [
      {
        mimes = [
          "application/pdf"
          "application/x-pdf"
          "application/vnd.pdf"
          "application/x-bzpdf"
        ];
        app = "ai.storyteller.pdfcraft.desktop";
      }
    ];
  };
}
