{
  # Services that are needed for window managers without a full desktop environment.
  den.aspects.desktop.wm = {
    nixos = {pkgs, ...}: {
      services.gnome.gnome-keyring.enable = true;

      # fprintAuth defaults to true for any PAM service using useDefaultRules
      # as soon as fprintd is enabled anywhere. It's placed before pam_unix in
      # the auth stack with control "sufficient", so a fingerprint check would
      # short-circuit login before the password ever reaches pam_gnome_keyring,
      # leaving the keyring locked after login.
      security.pam.services.login.fprintAuth = false;
      services.gvfs.enable = true;
      services.samba-wsdd.enable = true;
      services.udisks2 = {
        enable = true;
      };

      programs = {
        seahorse.enable = true;
        gpu-screen-recorder.enable = true;
      };

      environment.systemPackages = with pkgs; [
        grim
      ];
    };

    homeManager = {
      home.sessionVariables = {
        QT_WAYLAND_DISABLE_WINDOWDECORATION = "1";
        ELECTRON_OZONE_PLATFORM_HINT = "auto";

        # Toolkit backends per https://wiki.hypr.land/configuring/core/environment-variables/#gui-toolkits-backend
        GDK_BACKEND = "wayland,x11,*";
        QT_QPA_PLATFORM = "wayland;xcb";
        CLUTTER_BACKEND = "wayland";
        # SDL_VIDEODRIVER=wayland is intentionally unset: games bundling older
        # SDL2 versions break with it, and modern SDL picks Wayland on its own.
      };
    };
  };
}
