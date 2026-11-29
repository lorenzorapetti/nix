{inputs, ...}: {
  den.aspects.desktop.noctalia-files = {
    # Luciole as the XDG file picker (FileChooser portal), with GTK as fallback.
    # Hyprland ships its own hyprland-portals.conf, which takes precedence over
    # the generic portals.conf from `config.common`, so the preference is set
    # on the hyprland entry (keeping its default backends).
    nixos = {
      inputs',
      pkgs,
      ...
    }: {
      xdg.portal = {
        enable = true;
        extraPortals = [
          inputs'.luciole.packages.default
          pkgs.xdg-desktop-portal-gtk
        ];
        config.hyprland = {
          default = ["hyprland" "gtk"];
          "org.freedesktop.impl.portal.FileChooser" = ["luciole" "gtk"];
        };
      };
    };

    homeManager = {
      imports = [
        inputs.luciole.homeModules.default
      ];

      programs.luciole = {
        enable = true;
        settings = {
          schema_version = 1;
          browser = {
            always_show_tab_bar = false;
            chooser_show_hidden = true;
            chooser_show_preview = true;
            preview_width = 407;
            show_permanent_deletion = true;
            show_sidebar = true;
            thumbnail_policy = "all";
          };
        };
      };
    };

    mimeApps = [
      {
        mimes = ["inode/directory"];
        app = "dev.noctalia.luciole.desktop";
      }
    ];
  };
}
