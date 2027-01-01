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
      imports = [inputs.rex-preview.homeModules.default];

      home.packages = [
        inputs'.rex-rune.packages.rex-rune

        # rex-tab-name TITLE: name the tab holding $REX_BLOCK, unless the user
        # named it by hand. A tab nobody has named carries Rex Rune's "Shell"
        # or the server's "Window 89abcdef", and follows the focused pane's
        # title. Each name this script sets is recorded per window under
        # $XDG_STATE_HOME/rex-tab-name, so a tab still carrying the name it set
        # counts as Claude's and can be renamed again; any other label was
        # given by hand and is left alone. --check exits 0 only for a tab it
        # may rename.
        (pkgs.writeShellApplication {
          name = "rex-tab-name";
          runtimeInputs = [pkgs.jq];
          text = ''
            window=$(rex window inspect --json)
            label=$(jq -r '.label // ""' <<<"$window")
            id=$(jq -r '.window_id' <<<"$window")
            state="''${XDG_STATE_HOME:-$HOME/.local/state}/rex-tab-name"
            record="$state/$id"
            case "$label" in
              "" | Shell | "Window "[0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f]) by_hand=false ;;
              *)
                if [ -f "$record" ] && [ "$(cat "$record")" = "$label" ]; then
                  by_hand=false
                else
                  by_hand=true
                fi
                ;;
            esac
            if [ "$1" = --check ]; then
              [ "$by_hand" = false ]
              exit
            fi
            if [ "$by_hand" = true ]; then
              echo "This tab was named \"$label\" by hand, so it was left alone."
              exit 0
            fi
            rex window rename "$1"
            mkdir -p "$state"
            rex window inspect --json | jq -r '.label' >"$record"
          '';
        })

        # rex-session-name DESCRIPTION: name the session holding $REX_BLOCK
        # "<project> ‧ DESCRIPTION", unless the user named it by hand. The
        # project is the main repo's folder (so worktrees share it), or the
        # current folder outside git. Rex keeps no flag for a hand-given name,
        # so a session counts as unnamed when its label is the server's random
        # default (two of the words Rex 1.0.1 picks from, joined by a hyphen), the
        # bare project name (what open_project sets), or the name this script
        # last set, recorded per session under $XDG_STATE_HOME/rex-session-name.
        # A default built from a word missing here only reads as hand-named,
        # which leaves the session alone. --check exits 0 only for a session
        # it may rename.
        (pkgs.writeShellApplication {
          name = "rex-session-name";
          runtimeInputs = [pkgs.git pkgs.jq];
          text = ''
            if common=$(git rev-parse --path-format=absolute --git-common-dir 2>/dev/null); then
              case "$common" in
                */.git) project=$(basename "$(dirname "$common")") ;;
                *) project=$(basename "$(git rev-parse --show-toplevel 2>/dev/null || echo "$PWD")") ;;
              esac
            else
              project=$(basename "$PWD")
            fi
            session=$(rex session inspect --json)
            label=$(jq -r '.label // ""' <<<"$session")
            id=$(jq -r '.session_id' <<<"$session")
            state="''${XDG_STATE_HOME:-$HOME/.local/state}/rex-session-name"
            record="$state/$id"
            words="icy|shy|bay|arid|bold|calm|dawn|cove|dune|mesa|moor|pine|reef|isle|vale"
            words="$words|amber"
            words="$words|brave|crisp|dusty|eager|lunar|misty|quiet|solar|still|tidal|wispy"
            words="$words|atoll|basin|bluff|brook|cedar|cliff|creek|delta|ember|fjord|glade"
            words="$words|marsh|oasis|ridge|river|shoal|spire|cosmic|fading|floral|gentle"
            words="$words|hidden|lively|silent|sunlit|alcove|canyon|forest|grotto|hollow"
            words="$words|lagoon|meadow|quarry|sierra|steppe|strait|summit|tundra|valley"
            words="$words|willow|humming|morning|rolling|harbour|narrows|orchard|prairie"
            words="$words|savanna|terrace|thicket|drifting|electric|polished|restless|twilight"
            words="$words|sparkling|wandering"
            if [ "$label" = "$project" ] || grep -Eqx "($words)-($words)" <<<"$label" \
              || { [ -f "$record" ] && [ "$(cat "$record")" = "$label" ]; }; then
              by_hand=false
            else
              by_hand=true
            fi
            if [ "$1" = --check ]; then
              [ "$by_hand" = false ]
              exit
            fi
            if [ "$by_hand" = true ]; then
              echo "This session was named \"$label\" by hand, so it was left alone."
              exit 0
            fi
            rex session rename "$project ‧ $1"
            mkdir -p "$state"
            rex session inspect --json | jq -r '.label' >"$record"
          '';
        })

        # Claude Code's SessionStart hook in Rex: Rex's own intro without its
        # session-naming paragraph, plus an instruction to name the tab and
        # the session after the task, for whichever of them the user hasn't
        # named by hand.
        (pkgs.writeShellApplication {
          name = "rex-claude-session-start";
          text = ''
            rex __internal session-start --agent claude --feature-session-naming=false
            tab=false
            session=false
            if rex-tab-name --check; then tab=true; fi
            if rex-session-name --check; then session=true; fi
            if [ "$tab" = true ] || [ "$session" = true ]; then
              cat <<'EOF'

            As part of handling the first request that identifies the work, before
            loading the rex skill, name this Rex work after the task:
            EOF
            fi
            if [ "$tab" = true ]; then
              cat <<'EOF'

            - Run `rex-tab-name "Fix login redirect"` with a short, plain title of two
              to five words in sentence case, with spaces, not a hyphenated slug.
            EOF
            fi
            if [ "$session" = true ]; then
              cat <<'EOF'

            - Run `rex-session-name "Login redirect"` with a short description of one
              to four words in sentence case. It prefixes the project folder itself,
              so the session reads like "dmc-solidus ‧ Login redirect".
            EOF
            fi
            if [ "$tab" = true ] || [ "$session" = true ]; then
              cat <<'EOF'

            Each command renames only if the user hasn't named it by hand, so run
            each once, and don't use `rex window rename` or `rex session rename`.
            EOF
            fi
          '';
        })
      ];

      programs.rex = {
        enable = true;
        # The guard goes through programs.ssh, which home-manager doesn't
        # manage here, so the module would only print a warning.
        sshGuard = false;
      };

      # ~/.config/rex/*.lua, linked to the repo so edits apply without a
      # switch: run `rex config reload` to load them into a running server.
      # The server holds the keymap and Rex Rune follows it. init.lua only
      # requires the others, which Rex resolves from its config directory.
      xdg.configFile = lib.genAttrs (map (f: "rex/${f}.lua") ["init" "actions" "cheatsheet" "keys" "processes" "settings"]) (
        name: {source = config.lib.file.mkOutOfStoreSymlink "${config.repoPath}/dotfiles/${name}";}
      );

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
        <!-- Installed by "rex skill setup". Remove it with "rex skill remove". -->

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
      systemd.user.services.rex = {
        Install.WantedBy = lib.mkForce [];
        # Everything run in Rex shares this cgroup. Past the limit the kernel
        # slows it down and reclaims its own memory, so a runaway command
        # doesn't push the rest of the desktop into swap.
        Service.MemoryHigh = "16G";
      };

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
