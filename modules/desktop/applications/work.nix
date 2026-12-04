{
  den.aspects.desktop.work = {
    nixos = {pkgs, ...}: {
      environment.systemPackages = with pkgs; [
        slack
        teams-for-linux
      ];
    };

    # Zoom runs as a Helium web app instead of the native client, as Omarchy
    # does it. zoommtg:// and zoomus:// links open the meeting in the web client.
    homeManager = {pkgs, ...}: let
      zoom-webapp = pkgs.writeShellApplication {
        name = "zoom-webapp";
        runtimeInputs = with pkgs; [gnused jq];
        # helium comes from PATH: it's installed (with its overlay) by the
        # base-applications aspect.
        text = ''
          url="''${1:-}"
          web_url="https://app.zoom.us/wc/home"

          if [[ $url != *[[:cntrl:]]* && ''${url,,} =~ ^zoom(mtg|us):// ]]; then
            url_no_fragment="''${url%%#*}"
            confno=$(printf '%s\n' "$url_no_fragment" | sed -n 's/.*[?&]confno=\([^&]*\).*/\1/p')

            if [[ $confno =~ ^[A-Za-z0-9_-]+$ ]]; then
              pwd=$(printf '%s\n' "$url_no_fragment" | sed -n 's/.*[?&]pwd=\([^&]*\).*/\1/p')

              if [[ -n $pwd ]]; then
                pwd=$(jq -rn --arg v "$pwd" '[$v | scan("%[0-9A-Fa-f]{2}|[^%]+|%") | if test("^%[0-9A-Fa-f]{2}$") then . else @uri end] | join("")')
                web_url="https://app.zoom.us/wc/join/$confno?pwd=$pwd"
              else
                web_url="https://app.zoom.us/wc/join/$confno"
              fi
            fi
          fi

          exec helium --app="$web_url"
        '';
      };
    in {
      xdg.desktopEntries.zoom = {
        name = "Zoom";
        exec = "${zoom-webapp}/bin/zoom-webapp %u";
        icon = ../../../dotfiles/icons/zoom.png;
        type = "Application";
        terminal = false;
        mimeType = ["x-scheme-handler/zoommtg" "x-scheme-handler/zoomus"];
        settings = {
          StartupWMClass = "chrome-app.zoom.us__wc_home-Default";
          StartupNotify = "true";
        };
      };

      # Google Meet runs as a Helium web app too, like the Meet PWA in
      # AlessioRocco/nix. helium comes from PATH, as for Zoom above.
      xdg.desktopEntries.google-meet = {
        name = "Google Meet";
        exec = "helium --app=https://meet.google.com/";
        icon = ../../../dotfiles/icons/google-meet.png;
        type = "Application";
        terminal = false;
        settings = {
          StartupWMClass = "chrome-meet.google.com__-Default";
          StartupNotify = "true";
        };
      };
    };

    mimeApps = [
      {
        mimes = ["x-scheme-handler/zoommtg" "x-scheme-handler/zoomus"];
        app = "zoom.desktop";
      }
    ];
  };
}
