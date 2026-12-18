{inputs, ...}: {
  # Rex, the terminal multiplexer server, and Rex Rune, its native Linux client.
  #
  # The server is socket-activated instead of running from login: systemd
  # listens on the socket every rex client looks for, and starts rex.service
  # the first time something connects, such as opening Rex Rune. Once started
  # it keeps running (it holds the sessions) until logout or until stopped with
  # `systemctl --user stop rex.socket rex.service`.
  den.aspects.rex = {
    homeManager = {
      config,
      inputs',
      lib,
      osConfig,
      pkgs,
      ...
    }: {
      imports = [inputs.rex.homeModules.default];

      home.packages = [inputs'.rex-rune.packages.rex-rune];

      programs.rex = {
        enable = true;
        # The guard goes through programs.ssh, which home-manager doesn't
        # manage here, so the module would only print a warning.
        sshGuard = false;

        # ~/.config/rex/init.lua. The server holds the keymap and Rex Rune
        # follows it. `rex keymap` shows what's bound; after a switch run
        # `rex config reload` to apply it to a running server.
        config = ''
          -- ctrl+b is the prefix.
          rex.bind("ctrl+b>h", "pane.focus.left")
          rex.bind("ctrl+b>j", "pane.focus.down")
          rex.bind("ctrl+b>k", "pane.focus.up")
          rex.bind("ctrl+b>l", "pane.focus.right")
          rex.bind("ctrl+b>left", "pane.focus.left")
          rex.bind("ctrl+b>down", "pane.focus.down")
          rex.bind("ctrl+b>up", "pane.focus.up")
          rex.bind("ctrl+b>right", "pane.focus.right")

          -- Direct pane focus, as in Zellij and herdr.
          rex.bind("alt+h", "pane.focus.left")
          rex.bind("alt+j", "pane.focus.down")
          rex.bind("alt+k", "pane.focus.up")
          rex.bind("alt+l", "pane.focus.right")
          rex.bind("alt+left", "pane.focus.left")
          rex.bind("alt+down", "pane.focus.down")
          rex.bind("alt+up", "pane.focus.up")
          rex.bind("alt+right", "pane.focus.right")

          -- As in Vim: v puts the new pane beside, s below.
          rex.bind("ctrl+b>v", "pane.split.right")
          rex.bind("ctrl+b>s", "pane.split.down")
          rex.bind("ctrl+b>x", "pane.close_focused")

          rex.bind("ctrl+b>b", "client.sidebar.toggle")
          rex.bind("ctrl+b>t", "client.tab.new")
          rex.bind("ctrl+b>space", "session.switch")
          rex.bind("ctrl+b>n", "session.new")
          rex.bind("ctrl+b>p", "client.palette.toggle")
          -- Agent activity picker: working, needs you, error, done.
          rex.bind("ctrl+b>a", "client.activity")
          -- Back and forward through navigation history, across sessions and
          -- hosts, as with ctrl+o and ctrl+i in Vim.
          rex.bind("ctrl+b>o", "client.history.back")
          rex.bind("ctrl+b>i", "client.history.forward")
          rex.bind("ctrl+b>tab", "session.next")
          rex.bind("ctrl+b>shift+tab", "session.previous")

          rex.bind("ctrl+b>[", "client.tab.previous")
          rex.bind("ctrl+b>]", "client.tab.next")
          for i = 1, 9 do
            rex.bind("ctrl+b>" .. i, "client.tab.goto", { index = i })
            rex.bind("alt+" .. i, "client.tab.goto", { index = i })
          end
          rex.bind("alt+[", "client.tab.previous")
          rex.bind("alt+]", "client.tab.next")

          -- Pressing the prefix twice sends a literal ctrl+b to the program.
          rex.bind("ctrl+b>ctrl+b", "pane.send_key", { key = "ctrl+b" })
        '';
      };

      # The upstream module's rex.service, with its unit settings, but not
      # pulled in by default.target: rex.socket starts it on demand instead.
      # The stub `rex skill setup` would write by hand: it points the agent at
      # `rex __internal skill`, whose guide follows the installed CLI.
      programs.claude-code.skills.rex = pkgs.writeTextDir "SKILL.md" ''
        ---
        name: rex
        description: Use the rex CLI to manage Rex sessions, open tabs, arrange panes, run commands, inspect terminal output, and control connected Rex apps.
        metadata:
          rex-stub: "2"
        ---

        Run `rex __internal skill` and follow the guide it prints. The guide comes from
        the installed Rex CLI, so it describes the commands available in that version.

        If the command fails, the installed Rex version predates the guide. Start with
        `rex whoami --json`, then use `rex --help` and `rex COMMAND --help`.
      '';

      # Rex Rune's UI preferences, as set in its Settings. It keeps them in
      # ~/.config/rex-rune/workspace.json alongside state it rewrites itself
      # (sessions, hosts, window size), and saves by renaming a temp file over
      # it, which would replace a linked file. So each switch merges these keys
      # into the file instead, leaving the rest alone. Rex Rune only writes
      # back keys changed in its UI, so these stick until changed there; copy
      # such changes here or the next switch reverts them. A missing file is
      # left for Rex Rune to create on first launch (it needs a host entry);
      # the next switch then applies these.
      home.activation.rexRuneSettings = let
        settings = (pkgs.formats.json {}).generate "rex-rune-settings.json" {
          agent_session_naming = true;
          chrome_theme = "midnight";
          dark_chrome_theme = "catppuccin_mocha";
          font_fallbacks = [];
          font_family = "GeistMono Nerd Font Mono";
          font_size = 11.0;
          font_size_unit = "pt";
          generated_titles = true;
          interface = {
            fade_inactive_pane_headers = false;
            fade_pane_headers_in_inactive_window = false;
            tab_icon_color = "active_pane";
            tab_icon_count = 3;
            tab_icon_tiles = true;
            tab_numbers = true;
            tabs_fill_available_space = false;
            toolbar = "always";
          };
          match_system_appearance = true;
          notice_position = "top_right";
          notifications = {
            blocked = true;
            done = true;
            error = true;
            program_messages = true;
            show_in_tabs = true;
            system_notifications = true;
            working = false;
          };
          pane_density = "comfortable";
          pane_header = "hidden";
          pane_padding = 8.0;
          terminal = {
            copy_on_selection = true;
            cursor_force = false;
            cursor_style = "block";
            font = {
              bold_italic = "both";
              ligatures = true;
              line_height = 0;
              spacing = 0;
              spacing_unit = "px";
              style = "regular";
            };
            key_sequence_hints = true;
            primary_selection = true;
            selection_background = "theme";
            selection_foreground = "theme";
            selection_rounded = true;
          };
          terminal_theme = "follow_chrome";
          ui_scale = 1.0;
          updates = {
            check = false;
            install_automatically = false;
          };
          vertical_tabs = false;
        };
        file = "${config.xdg.configHome}/rex-rune/workspace.json";
        merge = pkgs.writeShellScript "rex-rune-merge-settings" ''
          set -euo pipefail
          ${lib.getExe pkgs.jq} --slurpfile nix ${settings} '. * $nix[0]' "$1" > "$1.nix.tmp"
          mv "$1.nix.tmp" "$1"
        '';
      in
        lib.hm.dag.entryAfter ["writeBoundary"] ''
          if [[ -f "${file}" ]]; then
            # Under the lock Rex Rune holds while it saves, so neither write is lost.
            run ${lib.getExe' pkgs.util-linux "flock"} "${file}.lock" ${merge} "${file}"
          fi
        '';

      services.rex = {
        enable = true;

        # Built-in Tailscale: the server joins the tailnet as its own device,
        # rex-<hostname>, tagged tag:rex so it gets its own ACLs apart from the
        # host, as on nyx (den.aspects.rex-server). A tagged node has no owner,
        # so the tailnet policy decides who gets in. The node is only on while
        # the server runs, which socket activation below starts on first use.
        # The host sets tailscale.authKeyFile to its one-time enrollment key.
        tailscale = {
          enable = true;
          hostname = "rex-${osConfig.networking.hostName}";
          advertiseTags = ["tag:rex"];
          allowTailnetMembers = true;
        };
      };
      systemd.user.services.rex.Install.WantedBy = lib.mkForce [];

      # Same unit `rex server install` writes (rex embeds it as units/rex.socket).
      systemd.user.sockets.rex = {
        Unit = {
          Description = "Rex Personal Server Socket";
          Documentation = ["https://superlogical.com"];
        };

        Socket = {
          # %t is $XDG_RUNTIME_DIR: the default socket every rex client looks
          # for, and the only one the server accepts from systemd.
          ListenStream = "%t/rex/server.sock";
          # The server refuses a socket other users could connect to.
          SocketMode = "0600";
          DirectoryMode = "0700";
          # The server never removes a socket systemd created; without this a
          # stale socket would be left behind once both units stop.
          RemoveOnStop = true;
        };

        Install.WantedBy = ["sockets.target"];
      };
    };
  };
}
