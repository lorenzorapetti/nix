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

          -- The same directions with ctrl move the focused pane.
          rex.bind("ctrl+b>ctrl+h", "pane.move.left")
          rex.bind("ctrl+b>ctrl+j", "pane.move.down")
          rex.bind("ctrl+b>ctrl+k", "pane.move.up")
          rex.bind("ctrl+b>ctrl+l", "pane.move.right")
          rex.bind("ctrl+b>ctrl+left", "pane.move.left")
          rex.bind("ctrl+b>ctrl+down", "pane.move.down")
          rex.bind("ctrl+b>ctrl+up", "pane.move.up")
          rex.bind("ctrl+b>ctrl+right", "pane.move.right")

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
          rex.bind("ctrl+b>/", "client.search")
          rex.bind("ctrl+b>,", "client.settings")
          rex.bind("ctrl+b>y", "pane.copy_mode")
          -- Jump between shell prompts in the focused terminal.
          rex.bind("ctrl+b>pageup", "pane.prompt_previous")
          rex.bind("ctrl+b>pagedown", "pane.prompt_next")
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

          -- A program in a floating pane over the window, in the focused
          -- terminal's directory, like herdr's popups. The pane, and its
          -- layer, close when the program quits.
          local function popup(name, title, command)
            rex.action{
              name = name,
              title = title,
              description = "Open " .. command[1] .. " in a floating pane, in the focused terminal's directory.",
              run = function(ctx, args)
                local cwd
                if ctx.block_id ~= nil then
                  local r = rex.block.call("com.superlogical.terminal", "pwd", {})
                  if r ~= nil and r.pwd ~= nil then
                    -- OSC 7 reports file://host/path, percent-encoded.
                    cwd = r.pwd:gsub("^file://[^/]*", "")
                    cwd = cwd:gsub("%%(%x%x)", function(h) return string.char(tonumber(h, 16)) end)
                  end
                end
                local layer, err = rex.session.new_layer{
                  bounds = { 0.05, 0.05, 0.9, 0.9 },
                  focus = true,
                  layout = rex.layout.block{
                    flavor = "com.superlogical.terminal.shell",
                    options = { command = command, cwd = cwd },
                  },
                }
                if err ~= nil then error(err, 0) end
                return layer
              end,
            }
          end
          popup("lazygit_popup", "Lazygit Popup", { "lazygit" })
          popup("gh_dash_popup", "gh dash Popup", { "gh", "dash" })
          popup("tuicr_popup", "tuicr Popup", { "tuicr" })
          -- Every popup sits under prefix>g.
          rex.bind("ctrl+b>g>g", "lazygit_popup")
          rex.bind("ctrl+b>g>r", "tuicr_popup")
          rex.bind("ctrl+b>g>d", "gh_dash_popup")

          -- Resize mode: hjkl or the arrows resize the focused pane, r cycles
          -- it through a third, half and two thirds of its split, and b
          -- balances every split so panes share the space evenly and leaves the
          -- mode. Exclusive, so stray keys don't reach the terminal; escape or
          -- enter leaves it too.
          rex.mode("resize", { exclusive = true })
          rex.bind("ctrl+b>r", "client.mode.enter", { name = "resize" })
          rex.bind("resize/h", "pane.resize", { direction = "left" })
          rex.bind("resize/j", "pane.resize", { direction = "down" })
          rex.bind("resize/k", "pane.resize", { direction = "up" })
          rex.bind("resize/l", "pane.resize", { direction = "right" })
          rex.bind("resize/left", "pane.resize", { direction = "left" })
          rex.bind("resize/down", "pane.resize", { direction = "down" })
          rex.bind("resize/up", "pane.resize", { direction = "up" })
          rex.bind("resize/right", "pane.resize", { direction = "right" })
          rex.action{
            name = "balance_and_exit",
            title = "Balance Panes and Exit Mode",
            description = "Balance every split, then leave the current key mode.",
            run = function(ctx, args)
              rex.client.queue("pane.balance")
              rex.client.queue("client.mode.exit")
            end,
          }
          rex.bind("resize/b", "balance_and_exit")
          rex.bind("resize/enter", "client.mode.exit")

          -- Give the focused pane the next of 1/3, 1/2 and 2/3 of the split
          -- that holds it, wrapping back to 1/3.
          rex.action{
            name = "cycle_pane_size",
            title = "Cycle Pane Size",
            description = "Cycle the focused pane through 1/3, 1/2 and 2/3 of its split.",
            run = function(ctx, args)
              local view, err = rex.session.view{}
              if err ~= nil then error(err, 0) end

              local function first_block(node)
                while node.split ~= nil do node = node.split.before end
                return node.block_id
              end
              local function contains(node, id)
                if node.split == nil then return node.block_id == id end
                return contains(node.split.before, id) or contains(node.split.after, id)
              end
              -- The innermost split with the focused block on one side.
              local function parent(node, id)
                if node == nil or node.split == nil then return nil end
                local s = node.split
                local inner = parent(s.before, id) or parent(s.after, id)
                if inner ~= nil then return inner end
                if contains(s.before, id) then
                  return s, true
                elseif contains(s.after, id) then
                  return s, false
                end
              end

              for _, window in ipairs(view.windows or {}) do
                for _, layer in ipairs(window.layers or {}) do
                  if layer.layout ~= nil and contains(layer.layout, ctx.block_id) then
                    local split, before = parent(layer.layout, ctx.block_id)
                    if split == nil then return end
                    local share = before and split.ratio or 1 - split.ratio
                    local sizes = { 1 / 3, 1 / 2, 2 / 3 }
                    local next_share = sizes[1]
                    for _, s in ipairs(sizes) do
                      if s > share + 0.01 then next_share = s; break end
                    end
                    local _, resize_err = rex.session.resize_pane{
                      direction = split.direction,
                      before_block_id = first_block(split.before),
                      after_block_id = first_block(split.after),
                      ratio = before and next_share or 1 - next_share,
                    }
                    if resize_err ~= nil then error(resize_err, 0) end
                    return
                  end
                end
              end
            end,
          }
          rex.bind("resize/r", "cycle_pane_size")

          -- Floating panes. These are Rex Rune client actions.
          -- Float the focused pane, or return it to the tiles when it's
          -- already floating.
          rex.action{
            name = "toggle_float",
            title = "Toggle Floating Pane",
            description = "Float the focused pane, or return it to the tiles if it's floating.",
            run = function(ctx, args)
              local view, err = rex.session.view{}
              if err ~= nil then error(err, 0) end
              local floating = false
              for _, window in ipairs(view.windows or {}) do
                for _, layer in ipairs(window.layers or {}) do
                  for _, block in ipairs(layer.blocks or {}) do
                    if block.block_id == ctx.block_id then
                      floating = layer.kind ~= "tiled"
                    end
                  end
                end
              end
              rex.client.queue(floating and "pane.return_to_tiles" or "pane.float")
            end,
          }
          rex.bind("ctrl+b>f>n", "pane.new_floating")
          rex.bind("ctrl+b>f>t", "toggle_float")

          -- The floating layers of the window that holds the focused pane, in
          -- the order they were made (layer IDs are time-ordered UUIDs), so the
          -- order stays put as layers are raised. Also returns the focused
          -- pane's layer.
          local function floating_layers(view, block_id)
            for _, window in ipairs(view.windows or {}) do
              local layers, focused = {}, nil
              for _, layer in ipairs(window.layers or {}) do
                if layer.kind ~= "tiled" then layers[#layers + 1] = layer end
                for _, block in ipairs(layer.blocks or {}) do
                  if block.block_id == block_id then focused = layer end
                end
              end
              if focused ~= nil then
                table.sort(layers, function(a, b) return a.layer_id < b.layer_id end)
                return layers, focused
              end
            end
            return {}, nil
          end

          -- Focus the next or previous floating layer, wrapping around, and
          -- restore it if it's minimized. From the tiles, next goes to the
          -- first floating layer and previous to the last.
          local function focus_floating(name, title, step)
            rex.action{
              name = name,
              title = title,
              description = title .. ", restoring it if it's minimized.",
              run = function(ctx, args)
                local view, err = rex.session.view{}
                if err ~= nil then error(err, 0) end
                local layers, focused = floating_layers(view, ctx.block_id)
                if #layers == 0 then return end
                local index = step > 0 and 1 or #layers
                for i, layer in ipairs(layers) do
                  if focused ~= nil and layer.layer_id == focused.layer_id then
                    index = (i - 1 + step) % #layers + 1
                  end
                end
                local _, set_err = rex.session.set_layer_state{layer_id = layers[index].layer_id, state = "normal", focus = true}
                if set_err ~= nil then error(set_err, 0) end
              end,
            }
          end
          focus_floating("focus_next_floating", "Focus Next Floating Pane", 1)
          focus_floating("focus_previous_floating", "Focus Previous Floating Pane", -1)
          rex.bind("ctrl+b>f>h", "focus_previous_floating")
          rex.bind("ctrl+b>f>l", "focus_next_floating")

          -- Minimize the focused floating layer, or, when focus isn't in one,
          -- restore the window's frontmost minimized floating layer and focus
          -- it. Rex Rune's pane.restore_layer only acts on the focused layer,
          -- which minimizing leaves, so this uses the server API instead.
          rex.action{
            name = "toggle_minimize_layer",
            title = "Toggle Minimized Floating Layer",
            description = "Minimize the focused floating layer, or restore a minimized one.",
            run = function(ctx, args)
              local view, err = rex.session.view{}
              if err ~= nil then error(err, 0) end
              for _, window in ipairs(view.windows or {}) do
                local focused, minimized
                for _, layer in ipairs(window.layers or {}) do
                  -- Layers run back to front, so the last one is frontmost.
                  if layer.state == "minimized" then minimized = layer end
                  for _, block in ipairs(layer.blocks or {}) do
                    if block.block_id == ctx.block_id then focused = layer end
                  end
                end
                if focused ~= nil then
                  local _, set_err
                  if focused.kind ~= "tiled" then
                    _, set_err = rex.session.set_layer_state{layer_id = focused.layer_id, state = "minimized"}
                  elseif minimized ~= nil then
                    _, set_err = rex.session.set_layer_state{layer_id = minimized.layer_id, state = "normal", focus = true}
                  end
                  if set_err ~= nil then error(set_err, 0) end
                  return
                end
              end
            end,
          }
          rex.bind("ctrl+b>f>f", "toggle_minimize_layer")

          -- Minimize every floating layer of the window when any of them is
          -- showing, or restore them all when they're all minimized.
          rex.action{
            name = "toggle_minimize_all_layers",
            title = "Toggle Minimized Floating Layers",
            description = "Minimize every floating layer, or restore them all if they're all minimized.",
            run = function(ctx, args)
              local view, err = rex.session.view{}
              if err ~= nil then error(err, 0) end
              local layers = floating_layers(view, ctx.block_id)
              local state = "normal"
              for _, layer in ipairs(layers) do
                if layer.state ~= "minimized" then state = "minimized" end
              end
              for _, layer in ipairs(layers) do
                local _, set_err = rex.session.set_layer_state{layer_id = layer.layer_id, state = state}
                if set_err ~= nil then error(set_err, 0) end
              end
            end,
          }
          rex.bind("ctrl+b>f>m", "toggle_minimize_all_layers")

          -- Close every floating layer of the window, and the panes in them.
          rex.action{
            name = "close_all_layers",
            title = "Close Floating Layers",
            description = "Close every floating layer of the window, and every pane in them.",
            run = function(ctx, args)
              local view, err = rex.session.view{}
              if err ~= nil then error(err, 0) end
              for _, layer in ipairs(floating_layers(view, ctx.block_id)) do
                local _, close_err = rex.session.close_layer{layer_id = layer.layer_id}
                if close_err ~= nil then error(close_err, 0) end
              end
            end,
          }
          rex.bind("ctrl+b>f>q", "close_all_layers")
          rex.bind("ctrl+b>f>r", "pane.raise_layer")
          rex.bind("ctrl+b>f>x", "pane.close_layer")

          -- URLs and paths in the focused terminal's recent output, in a picker. A
          -- URL opens through Rex Rune, in the browser of the machine it runs on. A
          -- path opens with xdg-open on the server, which is this machine for a local
          -- session. Paths count only when they start with /, ~/, ./ or ../ after a
          -- space, quote or bracket, so words like and/or in prose are left out.
          rex.action{
            name = "open_from_pane",
            title = "Open URL or Path from Pane",
            description = "Pick a URL or path from the focused terminal's recent output and open it.",
            run = function(ctx, args)
              local term = "com.superlogical.terminal"

              -- Only the last 64 KiB of the scrollback. format with a tiny max_bytes
              -- reports the total size, and blob_read reads from that far before the
              -- end. (format's area option, for the screen alone, is ignored here.)
              local limit = 65536
              local head, err = rex.block.call(term, "format", { trim = true, unwrap = true, max_bytes = 1 })
              if err ~= nil then error(err, 0) end
              local text = head.content
              if head.id ~= nil then
                local start = math.max(0, head.total - limit)
                local parts, offset = {}, start
                repeat
                  local r, e = rex.block.call(term, "blob_read", { id = head.id, offset = offset, max_bytes = limit })
                  if e ~= nil then error(e, 0) end
                  parts[#parts + 1] = r.data
                  offset = offset + #r.data
                until r.eof or #r.data == 0
                text = table.concat(parts)
                -- Starting mid-line could cut a URL short, so drop that first line.
                if start > 0 then text = text:gsub("^[^\n]*\n", "", 1) end
              end

              local cwd
              local p = rex.block.call(term, "pwd", {})
              if p ~= nil and p.pwd ~= nil then
                cwd = p.pwd:gsub("^file://[^/]*", "")
                cwd = cwd:gsub("%%(%x%x)", function(h) return string.char(tonumber(h, 16)) end)
              end
              local home = os.getenv("HOME")

              local found, kinds = {}, {}
              local function add(pos, target, kind)
                target = target:gsub("[%.,:;!%?]+$", "")
                if kind == "path" then
                  if target:sub(1, 2) == "~/" and home ~= nil then
                    target = home .. target:sub(2)
                  elseif target:sub(1, 1) == "." and cwd ~= nil then
                    target = cwd .. "/" .. target
                  end
                  -- Relative, and the shell didn't report its directory.
                  if target:sub(1, 1) ~= "/" then return end
                end
                if kinds[target] == nil then found[#found + 1] = { pos = pos, target = target } end
                kinds[target] = kind
                for _, f in ipairs(found) do
                  if f.target == target then f.pos = pos end
                end
              end
              for pos, url in text:gmatch("()(https?://[%w%-%._~:/%?#%[%]@!%$&%*%+,;=%%]+)") do
                add(pos, url, "url")
              end
              for pos, path in ("\n" .. text):gmatch("[%s\"'`(<=]()([~%.]*/[%w%._%-%+@]+[%w%._%-%+@/]*)") do
                add(pos, path, "path")
              end
              if #found == 0 then return end

              -- Newest first.
              table.sort(found, function(a, b) return a.pos > b.pos end)
              local items = {}
              for i = 1, math.min(#found, 2000) do
                local t = found[i].target
                items[i] = { id = t, title = t, subtitle = kinds[t] == "url" and "URL" or "Path" }
              end

              local choice = rex.ui.pick{ title = "Open", items = items }
              if choice == nil then return end
              if kinds[choice] == "url" then
                -- Asked from a separate rex process, Rex Rune opens the link;
                -- rex.client.queue from here, right after the picker, does
                -- nothing, and config actions have no rex.sleep or rex.after
                -- to wait first.
                local _, e = rex.exec.start({ "${config.programs.rex.package}/bin/rex", "-C", ctx.client_id, "do", "client.url.open", "url=" .. choice }, { detach = true, stdout = false, stderr = false })
                if e ~= nil then error(e, 0) end
              else
                local _, e = rex.exec.start({ "${lib.getExe' pkgs.xdg-utils "xdg-open"}", choice }, { detach = true, stdout = false, stderr = false })
                if e ~= nil then error(e, 0) end
              end
            end,
          }
          rex.bind("ctrl+b>u", "open_from_pane")

          -- Program Resume: after a restart, Rex starts Claude Code again with
          -- --resume only in these directories. The built-in claude rule keeps
          -- CLAUDE_CONFIG_DIR and --mcp-config, so this covers claude-personal
          -- too. `rex config check` lists the rules in force.
          rex.set("resume.trust.claude.dir", { "~/code", "~/nix" })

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
