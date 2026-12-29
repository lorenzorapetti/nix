-- Custom Rex actions. init.lua loads this before keys.lua, which binds
-- them. Commands run by name (zoxide, rex, xdg-open) come from the Rex
-- server's PATH, which includes the home-manager and system profiles.

-- This machine's hostname, the label open_project gives local sessions.
local function hostname()
  local f = io.open("/etc/hostname")
  if f == nil then return "local" end
  local name = f:read("*l") or "local"
  f:close()
  return name
end

-- The focused terminal's directory, or nil when no terminal has focus
-- or its shell hasn't reported one.
local function focused_cwd(ctx)
  if ctx.block_id == nil then return nil end
  local r = rex.block.call("com.superlogical.terminal", "pwd", {})
  if r == nil or r.pwd == nil then return nil end
  -- OSC 7 reports file://host/path, percent-encoded.
  local cwd = r.pwd:gsub("^file://[^/]*", "")
  cwd = cwd:gsub("%%(%x%x)", function(h) return string.char(tonumber(h, 16)) end)
  return cwd
end

-- A program in a floating pane over the window, in the focused
-- terminal's directory, like herdr's popups. The pane, and its
-- layer, close when the program quits.
local function popup(name, title, command)
  rex.action{
    name = name,
    title = title,
    description = "Open " .. command[1] .. " in a floating pane, in the focused terminal's directory.",
    run = function(ctx, args)
      local cwd = focused_cwd(ctx)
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

-- Open a block of the given flavor. When one has focus, or the tab already
-- has one opened the same way (split or popup), close that instead.
local function toggle_block(name, title, description, flavor, options, floating, open)
  rex.action{
    name = name,
    title = title,
    description = description,
    run = function(ctx, args)
      local view, view_err = rex.session.view{}
      if view_err ~= nil then error(view_err, 0) end
      for _, window in ipairs(view.windows or {}) do
        local here, existing = false, nil
        for _, layer in ipairs(window.layers or {}) do
          for _, block in ipairs(layer.blocks or {}) do
            local focused = block.block_id == ctx.block_id
            if focused then here = true end
            if block.flavor == flavor then
              if focused then
                existing = block.block_id
              elseif (layer.kind ~= "tiled") == floating then
                existing = existing or block.block_id
              end
            end
          end
        end
        if here and existing ~= nil then
          local _, close_err = rex.call("block.close", { session_id = ctx.session_id, block_id = existing })
          if close_err ~= nil then error(close_err, 0) end
          return
        end
      end

      local opened, err = open(rex.layout.block{ flavor = flavor, options = options(ctx) })
      if err ~= nil then error(err, 0) end
      return opened
    end,
  }
end

-- Rex's file browser, in the focused terminal's directory, or the home
-- directory when it has none.
local function browser_options(ctx) return { working_dir = focused_cwd(ctx) } end
toggle_block(
  "toggle_file_browser",
  "Toggle File Browser",
  "Open the file browser in a split on the right, or close the one in this tab.",
  "com.superlogical.fs.browser",
  browser_options,
  false,
  function(layout)
    return rex.session.new_split{
      direction = "horizontal",
      side = "after",
      ratio = 0.7, -- the existing pane's share
      focus = true,
      layout = layout,
    }
  end
)
toggle_block(
  "file_browser_popup",
  "File Browser Popup",
  "Open the file browser in a floating pane, or close the one in this tab.",
  "com.superlogical.fs.browser",
  browser_options,
  true,
  function(layout)
    return rex.session.new_layer{
      bounds = { 0.05, 0.05, 0.9, 0.9 },
      focus = true,
      layout = layout,
    }
  end
)

-- The keybind cheatsheet from cheatsheet.lua. It asks the client that
-- opened it for the titles of the client's own actions.
toggle_block(
  "keybinds_popup",
  "Keybind Cheatsheet",
  "List every keybind in a floating pane, or close the one in this tab.",
  "dev.lorenzo.cheatsheet.keybinds",
  function(ctx) return { client_id = ctx.client_id } end,
  true,
  function(layout)
    return rex.session.new_layer{
      bounds = { 0.2, 0.1, 0.6, 0.8 },
      focus = true,
      layout = layout,
    }
  end
)

-- What's running in Rex on every host, from processes.lua. It switches the
-- app that opened it to the pane you choose.
toggle_block(
  "processes_popup",
  "Processes",
  "List what's running in Rex on every host and switch to one, or close the list in this tab.",
  "dev.lorenzo.processes.list",
  function(ctx) return { client_id = ctx.client_id } end,
  true,
  function(layout)
    return rex.session.new_layer{
      bounds = { 0.1, 0.1, 0.8, 0.8 },
      focus = true,
      layout = layout,
    }
  end
)

-- Open a project: pick a session on this host or any other host
-- Rex Rune is connected to, or one of this machine's zoxide folders.
-- A folder opens a new session named after it, with a terminal in
-- that folder, or shows the session here already named after it.
rex.action{
  name = "open_project",
  title = "Open Project",
  description = "Show a session on any host, or open a zoxide folder as a session named after it.",
  run = function(ctx, args)
    local items, choices, here_labels = {}, {}, {}
    local function add(item, choice)
      item.id = tostring(#items + 1)
      items[#items + 1] = item
      choices[item.id] = choice
    end
    local function add_sessions(host, icon, r)
      if r == nil then return end
      for _, s in ipairs(r.sessions or {}) do
        add({ title = s.label, icon = icon, detail = host }, { session_id = s.session_id })
      end
    end

    local here = rex.call("session.list")
    for _, s in ipairs(here and here.sessions or {}) do
      here_labels[s.label] = s.session_id
    end
    -- A session Claude renamed "<project> ‧ <task>" still counts as
    -- that project's.
    for _, s in ipairs(here and here.sessions or {}) do
      local project = s.label:match("^(.-) ‧ ")
      if project ~= nil and here_labels[project] == nil then
        here_labels[project] = s.session_id
      end
    end
    add_sessions(hostname(), "terminal", here)
    local ok, servers = pcall(rex.servers)
    for _, host in ipairs(ok and servers or {}) do
      local listed, r = pcall(function() return rex.server(host).call("session.list") end)
      if listed then add_sessions(host, "server", r) end
    end

    local z = rex.exec({ "zoxide", "query", "--list" }, { timeout = 5 })
    if z ~= nil and z.ok then
      local home = os.getenv("HOME")
      for path in z.stdout:gmatch("[^\n]+") do
        local short = path
        if home ~= nil and path:sub(1, #home + 1) == home .. "/" then
          short = "~" .. path:sub(#home + 1)
        end
        local name = path:match("([^/]+)/?$") or path
        add({ title = name, subtitle = short, icon = "folder" }, { path = path, label = name })
      end
    end

    local id = rex.ui.pick{ title = "Open Project", placeholder = "Session or folder", items = items }
    if id == nil then return end
    local choice = choices[id]
    local session_id = choice.session_id or here_labels[choice.label]
    if session_id == nil then
      local s, err = rex.call("session.create", {
        label = choice.label,
        initial_windows = { {
          layout = rex.layout.block{
            flavor = "com.superlogical.terminal.shell",
            options = { cwd = choice.path },
          },
        } },
      })
      if err ~= nil then error(err, 0) end
      session_id = s.session_id
    end
    rex.client.queue("session.select", { session_id = session_id })
  end,
}

-- Open a worktree of the focused terminal's repository in a new tab:
-- pick a branch, or type a name for a new one. worktrunk (wt) makes
-- the worktree, or finds the one the branch already has, at the place
-- its worktree-path setting gives (~/.worktrees/<repo>/<branch>,
-- set in modules/development/default.nix), and runs its hooks. Project
-- hooks it hasn't approved yet can't be asked about without a
-- terminal, so this asks instead: approve and run them, or skip them.
-- The tab is left unnamed, so it follows its pane's title and Claude
-- may name it after its task.
rex.action{
  name = "create_worktree",
  title = "Create Worktree",
  description = "Pick a branch, or name a new one, and open its worktrunk worktree in a new tab.",
  run = function(ctx, args)
    local cwd = focused_cwd(ctx)
    if cwd == nil then error("The focused pane has no directory to find a repository in.", 0) end
    local top = rex.exec({ "git", "rev-parse", "--show-toplevel" }, { cwd = cwd, timeout = 10 })
    if top == nil or not top.ok then error(cwd .. " is not in a git repository.", 0) end

    -- Local branches first, then remote ones without a local branch of
    -- the same name, which wt checks out as a new tracking branch.
    local refs = rex.exec({
      "git", "for-each-ref", "--sort=-committerdate",
      "--format=%(refname:lstrip=2)%09%(refname:lstrip=3)%09%(refname)",
      "refs/heads", "refs/remotes",
    }, { cwd = cwd, timeout = 10 })
    local items, branches = {}, {}
    local remotes = {}
    for line in (refs and refs.ok and refs.stdout or ""):gmatch("[^\n]+") do
      local short, name, full = line:match("^(.-)\t(.-)\t(.*)$")
      if full ~= nil and full:match("^refs/heads/") then
        branches[short] = short
        items[#items + 1] = { id = short, title = short }
      elseif full ~= nil and name ~= "HEAD" and name ~= "" then
        remotes[#remotes + 1] = { short = short, name = name }
      end
    end
    for _, r in ipairs(remotes) do
      if branches[r.name] == nil then
        branches[r.name] = r.name
        items[#items + 1] = { id = r.name, title = r.name, detail = r.short }
      end
      branches[r.short] = r.name
    end

    local picked = rex.ui.pick{
      title = "Create Worktree",
      placeholder = "Branch, or a name for a new one",
      items = items,
      allow_other = true,
    }
    if picked == nil then return end
    local branch
    if type(picked) == "table" then
      branch = (picked.text or ""):match("^%s*(.-)%s*$")
    else
      branch = picked
    end
    if branch == "" then return end
    local existing = branches[branch]

    local function wt(extra)
      local argv = { "wt", "-C", cwd, "switch", "--no-cd", "--format", "json" }
      if existing == nil then argv[#argv + 1] = "--create" end
      for _, a in ipairs(extra) do argv[#argv + 1] = a end
      argv[#argv + 1] = existing or branch
      local r, err = rex.exec(argv, { timeout = 600 })
      if r == nil then error(err, 0) end
      return r
    end

    local r = wt({})
    if not r.ok and r.stderr:find("needs approval", 1, true) then
      -- What wt would have asked, minus its closing hint, as the subtitle.
      local commands = r.stderr:gsub("\27%[[%d;]*m", ""):gsub("\n[^\n]*Cannot prompt.*$", "")
      local choice = rex.ui.pick{
        title = "Run this project's worktrunk hooks?",
        items = {
          { id = "yes", title = "Approve and run hooks", subtitle = commands },
          { id = "skip", title = "Skip hooks" },
        },
      }
      if choice == nil then return end
      r = wt({ choice == "yes" and "--yes" or "--no-hooks" })
    end
    -- JSON comes on stdout even when a later step failed, once the
    -- worktree exists.
    local ok, result = pcall(rex.json.decode, r.stdout)
    if not ok or type(result) ~= "table" or result.path == nil then
      local msg = r.stderr:gsub("\27%[[%d;]*m", ""):match("^%s*(.-)%s*$")
      error(msg ~= "" and msg or ("wt exited " .. tostring(r.code)), 0)
    end

    local _, err = rex.session.new_window{
      layout = rex.layout.block{
        flavor = "com.superlogical.terminal.shell",
        options = { cwd = result.path },
      },
    }
    if err ~= nil then error(err, 0) end
  end,
}

rex.action{
  name = "balance_and_exit",
  title = "Balance Panes and Exit Mode",
  description = "Balance every split, then leave the current key mode.",
  run = function(ctx, args)
    rex.client.queue("pane.balance")
    rex.client.queue("client.mode.exit")
  end,
}

-- Close the focused pane. The last pane of a tab takes the tab with it,
-- which the server does by itself, and the last pane of the last tab
-- takes the session too. undoable lets client.undo_close bring any of
-- them back for about a minute.
rex.action{
  name = "close_pane_or_session",
  title = "Close Pane, Tab or Session",
  description = "Close the focused pane, its tab if it's the only pane, or the session if it's the only tab too.",
  run = function(ctx, args)
    local view, err = rex.session.view{}
    if err ~= nil then error(err, 0) end
    local panes = 0
    for _, window in ipairs(view.windows or {}) do
      for _, layer in ipairs(window.layers or {}) do
        panes = panes + #(layer.blocks or {})
      end
    end
    local _, close_err
    if panes <= 1 then
      _, close_err = rex.call("session.destroy", { session_id = ctx.session_id, undoable = true })
    elseif ctx.block_id ~= nil then
      _, close_err = rex.call("block.close", { session_id = ctx.session_id, block_id = ctx.block_id, undoable = true })
    end
    if close_err ~= nil then error(close_err, 0) end
  end,
}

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

-- The floating layers of the window that holds the focused pane, in
-- the order they were made (layer IDs are time-ordered UUIDs), so the
-- order stays put as layers are raised. Also returns the focused
-- pane's layer, and the frontmost floating one.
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
      -- Layers run back to front, so the last one is frontmost.
      local front = layers[#layers]
      table.sort(layers, function(a, b) return a.layer_id < b.layer_id end)
      return layers, focused, front
    end
  end
  return {}, nil, nil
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

-- Minimize every floating layer of the window when any of them is
-- showing, or restore them all when they're all minimized and focus
-- the frontmost. With none, open a new one, as prefix>f>n does.
rex.action{
  name = "toggle_minimize_all_layers",
  title = "Toggle Minimized Floating Layers",
  description = "Minimize every floating layer, restore them all if they're all minimized, or open one if there are none.",
  run = function(ctx, args)
    local view, err = rex.session.view{}
    if err ~= nil then error(err, 0) end
    local layers, _, front = floating_layers(view, ctx.block_id)
    if #layers == 0 then
      rex.client.queue("pane.new_floating")
      return
    end
    local state = "normal"
    for _, layer in ipairs(layers) do
      if layer.state ~= "minimized" then state = "minimized" end
    end
    for _, layer in ipairs(layers) do
      local focus = state == "normal" and layer.layer_id == front.layer_id
      local _, set_err = rex.session.set_layer_state{layer_id = layer.layer_id, state = state, focus = focus}
      if set_err ~= nil then error(set_err, 0) end
    end
  end,
}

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

-- Go back and forth between the two most recently focused tabs, in any
-- session, like alt+tab. The client's own client.focus_history.reverse
-- keeps stepping further back on each press; without a cursor the
-- server starts from the current focus, so a second press returns here.
rex.action{
  name = "last_tab",
  title = "Last Tab",
  description = "Switch between the two most recently focused tabs, in any session.",
  run = function(ctx, args)
    if ctx.block_id == nil then error("No pane has focus.", 0) end
    local view, err = rex.session.view{}
    if err ~= nil then error(err, 0) end
    local here
    for _, window in ipairs(view.windows or {}) do
      for _, layer in ipairs(window.layers or {}) do
        for _, block in ipairs(layer.blocks or {}) do
          if block.block_id == ctx.block_id then here = window.window_id end
        end
      end
    end
    if here == nil then error("The focused pane isn't in a tab.", 0) end

    -- Put this tab in the history, in case the client showed it without
    -- focusing it, so the next press can come back.
    local _, focus_err = rex.session.focus_block{ block_id = ctx.block_id }
    if focus_err ~= nil then error(focus_err, 0) end

    local last, last_err = rex.call("server.focus_history.reverse", { not_window_id = here })
    if last_err ~= nil then error(last_err, 0) end
    if not last.reversed then return end
    rex.client.queue("session.select", { session_id = last.session_id, window_id = last.window_id })
  end,
}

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
      local _, e = rex.exec.start({ "rex", "-C", ctx.client_id, "do", "client.url.open", "url=" .. choice }, { detach = true, stdout = false, stderr = false })
      if e ~= nil then error(e, 0) end
    else
      local _, e = rex.exec.start({ "xdg-open", choice }, { detach = true, stdout = false, stderr = false })
      if e ~= nil then error(e, 0) end
    end
  end,
}
