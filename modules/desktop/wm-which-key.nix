{inputs, ...}: {
  # The which-key Popup for compositor Submaps, run as a user service of the
  # graphical session. It finds the compositor itself, so the same service
  # serves Hyprland and Umbriel.
  den.aspects.desktop.wm-which-key = {
    homeManager = {
      imports = [inputs.wm-which-key.homeModules.default];
      programs.wm-which-key = {
        enable = true;
        # Show the Popup sooner than the 300 ms default.
        settings.general.delay_ms = 100;
        # Catppuccin Mocha lavender, the colour of Hyprland's active window border.
        settings.theme.border_color = "#b4befe";
      };
    };
  };
}
