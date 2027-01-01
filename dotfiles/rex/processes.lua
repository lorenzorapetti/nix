-- A block that lists the programs running in Rex, in every session of every
-- host, and switches to the pane of the one you choose. init.lua registers it
-- as a plugin, so it runs in its own process, and the processes_popup action
-- in actions.lua opens it.
--
-- Each host's Rex server is asked over the tailnet, with a script that
-- travels with the call, so a host needs nothing but Rex.
--
-- rex.block_type and rex.tui come with the Rex 1.1 preview and aren't in
-- Rex's documentation yet, so an update may change them.

-- Every host with a Rex server, reached at rex-<name> on this tailnet.
local hosts = { "zagreus", "hades", "nyx" }

-- How often to look again, and to check for answers, in seconds.
local REFRESH, TICK = 5, 0.1

-- Runs against a host's server, and prints its busy panes as JSON. A pane is
-- busy when something other than a shell has the foreground, or when something
-- in it listens on a port, such as a server in the background.
local probe = [==[
local term = "com.superlogical.terminal"
local shells = { fish = true, bash = true, sh = true, zsh = true, dash = true, nu = true }

-- As a person would call it: a script by its own name, not its interpreter's.
local function name_of(process)
  local name = process.script or process.argv0 or process.name
  return (name:match("([^/]+)/*$") or name):gsub("^%-", "")
end

-- The ports, each with the program that listens there. Claude Code's are only
-- for its editor integrations.
local function ports_of(found)
  local names, seen, ports = {}, {}, {}
  for _, process in ipairs(found.processes or {}) do names[process.pid] = name_of(process) end
  for _, port in ipairs(found.ports or {}) do
    local name = names[port.pid]
    if name ~= "claude" and not seen[port.port] then
      seen[port.port] = true
      ports[#ports + 1] = { port = port.port, name = name }
    end
  end
  table.sort(ports, function(a, b) return a.port < b.port end)
  return ports
end

local list, err = rex.call("session.list")
if list == nil then error(err, 0) end
local panes = {}
for _, session in ipairs(list.sessions or {}) do
  -- Only an attached caller may see what's in a session.
  local attached = rex.call("session.attach", { session_id = session.session_id })
  for _, window in ipairs(attached and attached.view.windows or {}) do
    for _, layer in ipairs(window.layers or {}) do
      for _, block in ipairs(layer.blocks or {}) do
        if block.creator_name == term then
          local at = { session_id = session.session_id, block_id = block.block_id }
          local process = rex.call(term .. ".process", at) or {}
          local ports = ports_of(rex.call(term .. ".ports", at) or {})
          local front = process.foreground
          local name = front and name_of(front)
          local idle = name == nil or (front.script == nil and shells[name] == true)
          if not idle or #ports > 0 then
            -- A tab nobody named shows its pane's title.
            local tab = window.label or ""
            if tab == "" or tab:find("^Window %x+$") then
              local title = rex.call(term .. ".title", at)
              tab = title and title.title or tab
            end
            local cwd, home = front and front.cwd or "", process.home
            if home and (cwd == home or cwd:sub(1, #home + 1) == home .. "/") then
              cwd = "~" .. cwd:sub(#home + 1)
            end
            panes[#panes + 1] = {
              session_id = session.session_id, window_id = window.window_id, block_id = block.block_id,
              name = idle and ports[1].name or name or "?",
              session = session.label, tab = tab, ports = ports, cwd = cwd,
            }
          end
        end
      end
    end
  end
end
print(rex.json.encode({ panes = panes }))
]==]

-- Runs against a host's server, and shows a pane there in the app that asked.
-- An app connects to each host separately, so it has another ID on each, and
-- only its name and label stay the same.
local jump = [==[
local to, app = rex.args.to, rex.args.app
local list, err = rex.call("client.list", { kinds = { "app" } })
if list == nil then error(err, 0) end
local client
for _, c in ipairs(list.clients or {}) do
  if c.client_id == app.client_id then client = c; break end
  if c.connection_state == "connected" and c.info.name == app.name and c.info.label == app.label then
    client = c
  end
end
if client == nil then error(app.name .. " isn't connected to this host", 0) end

local at = { session_id = to.session_id, block_id = to.block_id }
_, err = rex.call("session.attach", { session_id = to.session_id })
if err == nil then _, err = rex.call("session.focus_block", at) end
if err == nil then
  _, err = rex.call("client.perform", {
    client_id = client.client_id,
    action = "session.select",
    args = { session_id = to.session_id, window_id = to.window_id },
  })
end
if err ~= nil then error(err, 0) end
]==]

-- Runs the command after $1 and leaves its exit status and output in the file
-- $1, for poll to pick up. Rex stops what a block's handler started once the
-- handler returns, and waiting there would freeze the keys, so refresh starts
-- this in a session of its own. The file goes by itself if the block closed.
local background = [==[
exec >/dev/null 2>&1 </dev/null
file=$1; shift
mkdir -p "${file%/*}"
out=$(timeout 15 "$@" 2>&1)
printf '%s\n%s\n' "$?" "$out" >"$file.tmp" && mv "$file.tmp" "$file"
sleep 5
rm -f "$file"
]==]
local folder = (os.getenv("XDG_RUNTIME_DIR") or "/tmp") .. "/rex-processes"
-- When to give up on a file, in seconds: a bit after the timeout above.
local LOST = 20

local bold = rex.tui.style{ bold = true }
local heading = rex.tui.style{ bold = true, fg = "blue" }
local dim = rex.tui.style{ dim = true }
local red = rex.tui.style{ fg = "red" }
local green = rex.tui.style{ fg = "green" }
local selected_line = rex.tui.style{ bg = { light = "#d4dcf4", dark = "#2c3248" } }

local function hostname()
  local f = io.open("/etc/hostname")
  if f == nil then return "" end
  local name = f:read("*l") or ""
  f:close()
  return name
end

-- The command that runs a script against a host, or nil and why it can't.
local function command(host, script, args)
  local argv = { "rex", "--timeout", "5s" }
  if host ~= hostname() then
    local status = rex.call("server.status", {})
    local dns_name = status and status.tailscale and status.tailscale.dns_name
    local tailnet = dns_name and dns_name:match("^[^.]+(%..+)$")
    if tailnet == nil then return nil, "Rex isn't on the tailnet" end
    argv[#argv + 1] = "-S"
    argv[#argv + 1] = "https://rex-" .. host .. tailnet
  end
  for _, arg in ipairs{ "do", "-e", script } do argv[#argv + 1] = arg end
  if args ~= nil then
    argv[#argv + 1] = "--args"
    argv[#argv + 1] = rex.json.encode(args)
  end
  return argv
end

-- The first line of what a failed command said.
local function reason(output)
  local said = (output or ""):gsub("^%s*Error: ", ""):gsub('^stream response "[^"]*" failed: ', "")
  return said:match("[^\n]+") or "it failed without saying why"
end

-- Starts asking every host that isn't still answering. The answers are taken
-- in poll, so that a slow host doesn't freeze the block.
local function refresh(self)
  for _, host in ipairs(hosts) do
    local seen = self.seen[host]
    if seen.job == nil then
      local argv, err = command(host, probe)
      if argv ~= nil then
        self.jobs = self.jobs + 1
        local file = string.format("%s/%s-%d", folder, self.id:gsub("%W", "-"), self.jobs)
        local start = { "setsid", "-f", "sh", "-c", background, "sh", file }
        for _, arg in ipairs(argv) do start[#start + 1] = arg end
        local r
        r, err = rex.exec(start, { timeout = 5 })
        if r ~= nil then seen.job = { file = file, started = rex.time.monotonic() } end
      end
      if err ~= nil then seen.error = tostring(err) end
    end
  end
end

local function poll(self)
  for _, host in ipairs(hosts) do
    local seen = self.seen[host]
    local job = seen.job
    local answer = job and rex.fs.exists(job.file) and rex.fs.read(job.file)
    if answer then
      rex.fs.remove(job.file)
      seen.job = nil
      local code, output = answer:match("^(%d+)\n(.*)$")
      local ok, found = pcall(rex.json.decode, output or "")
      if code == "0" and ok and type(found) == "table" then
        seen.panes, seen.error = found.panes or {}, nil
      else
        -- timeout exits with 124. What ran before is no longer known.
        seen.panes, seen.error = nil, code == "124" and "timed out" or reason(output)
      end
    elseif job and rex.time.monotonic() - job.started > LOST then
      seen.job, seen.panes, seen.error = nil, nil, "timed out"
    end
  end
end

local function ports_text(pane)
  local texts = {}
  for i, port in ipairs(pane.ports or {}) do
    texts[i] = (port.name and port.name .. ":" or "") .. string.format("%d", port.port)
  end
  return table.concat(texts, " ")
end

-- Whether every word of the query is in the pane or its host's name.
local function matches(host, pane, query)
  local text = table.concat({ host, pane.name, pane.session, pane.tab, ports_text(pane), pane.cwd }, " "):lower()
  for word in query:lower():gmatch("%S+") do
    if not text:find(word, 1, true) then return false end
  end
  return true
end

-- The panes the filter leaves, from top to bottom, as { host, pane }.
local function choices(self)
  local list = {}
  for _, host in ipairs(hosts) do
    for _, pane in ipairs(self.seen[host].panes or {}) do
      if matches(host, pane, self.state.query or "") then list[#list + 1] = { host = host, pane = pane } end
    end
  end
  return list
end

-- The chosen pane and its place among the choices. Without the one chosen
-- before, it's the first.
local function chosen(self, list)
  for i, choice in ipairs(list) do
    if choice.pane.block_id == self.state.selected then return choice, i end
  end
  return list[1], 1
end

local function move(amount)
  return function(self)
    local list = choices(self)
    if #list == 0 then return end
    local _, at = chosen(self, list)
    self.state.selected = list[math.max(1, math.min(#list, at + amount(self)))].pane.block_id
    self.message = nil
  end
end
local function page(self) return math.max(1, (self.page or 2) - 1) end

local function move_method(title, key, amount)
  return { title = title, keys = key, repeats = true, palette = false, run = move(amount) }
end

-- Switches the app that opened this to the chosen pane, and closes this.
local function go(self)
  local choice = chosen(self, choices(self))
  if choice == nil then return end
  local client = rex.call("client.inspect", { client_id = self.options.client_id or "" })
  if client == nil then
    self.message = "The app that opened this is gone. Close this and open it again."
    return
  end
  local info = client.client.info
  local argv, err = command(choice.host, jump, {
    to = { session_id = choice.pane.session_id, window_id = choice.pane.window_id, block_id = choice.pane.block_id },
    app = { client_id = self.options.client_id, name = info.name, label = info.label },
  })
  local r
  if argv ~= nil then r, err = rex.exec(argv, { timeout = 10 }) end
  if r ~= nil and r.ok then return self:close() end
  self.message = "Can't switch: " .. (r and reason(r.stderr ~= "" and r.stderr or r.stdout) or tostring(err))
end

-- The filter's text is in self.state, which Rex saves, and the field that
-- edits it isn't, so make the field again after a restore.
local function field(self)
  if self.field == nil then
    self.field = rex.tui.field{ text = self.state.query or "" }
  end
  return self.field
end

local function set_query(self)
  if self.field.text ~= self.state.query then
    self.state.selected, self.message = nil, nil -- back to the first
  end
  self.state.query = self.field.text
end

-- Every line of the list, as { cells, pane }, and the widths that fit them.
-- The widths count what the filter hides too, so columns don't move with it.
local function lines(self)
  local list, widths = {}, { 1, 1, 1 }
  local function add(cells, pane) list[#list + 1] = { cells = cells, pane = pane } end
  for i, host in ipairs(hosts) do
    local seen, shown = self.seen[host], 0
    if i > 1 then add{} end
    add{ { heading, host } }
    for _, pane in ipairs(seen.panes or {}) do
      local place, ports = pane.session .. " › " .. pane.tab, ports_text(pane)
      for c, text in ipairs{ pane.name, place, ports } do
        widths[c] = math.max(widths[c], rex.text.width(text))
      end
      if matches(host, pane, self.state.query or "") then
        shown = shown + 1
        add({ { bold, "  " .. pane.name }, { nil, place }, { green, ports }, { dim, pane.cwd } }, pane)
      end
    end
    if seen.error ~= nil then
      add{ { red, "  No answer: " .. seen.error } }
    elseif shown == 0 then
      add{ { dim, "  " .. (seen.panes == nil and "Asking…" or #seen.panes == 0 and "Nothing running" or "No match") } }
    end
  end
  return list, widths
end

rex.block_type{
  name = "dev.lorenzo.processes.list",
  title = "Processes",
  description = "What's running in Rex on every host. Choose one to switch to its pane.",
  options = { client_id = "string?" },
  create = function(self)
    self.seen, self.jobs, self.top, self.hits = {}, 0, 1, {}
    for _, host in ipairs(hosts) do self.seen[host] = {} end
    self:after(0, refresh)
    self:every(TICK, poll)
    self:every(REFRESH, refresh)
  end,
  methods = {
    close = { title = "Close", keys = "esc", palette = false, run = function(self) self:close() end },
    go = { title = "Switch to Process", keys = "enter", run = go },
    refresh = { title = "Refresh Processes", keys = "ctrl+r", run = refresh },
    up = move_method("Move Up", "up", function() return -1 end),
    down = move_method("Move Down", "down", function() return 1 end),
    page_up = move_method("Move Page Up", "pageup", function(self) return -page(self) end),
    page_down = move_method("Move Page Down", "pagedown", page),
  },
  -- Rex calls this before the methods, and true keeps the key from them. So ?
  -- goes to the filter, and doesn't open Rex's list of keys.
  key = function(self, ev)
    if field(self):key(ev) then
      set_query(self)
      return true
    end
  end,
  on = {
    mouse = function(self, ev)
      if ev.kind == "wheel" then
        move(function() return ev.dy > 0 and 1 or -1 end)(self)
      elseif ev.kind == "press" and self.hits[ev.y] ~= nil then
        self.state.selected = self.hits[ev.y]
        go(self)
      end
    end,
    paste = function(self, ev)
      field(self):insert((ev.text:gsub("%s+", " ")))
      set_query(self)
    end,
  },
  draw = function(self, frame)
    local top, rest = frame:cut_top(2)
    local body, bottom = rest:cut_bottom(1)
    top:print(1, 1, dim, "Filter: ")
    local _, input = top:cut_left(8)
    input:field(field(self))
    if self.message ~= nil then
      bottom:print(1, 1, red, self.message)
    else
      bottom:hints{
        { key = "enter", label = "switch to it" },
        { key = "↑/↓", label = "choose" },
        { key = "ctrl+r", label = "refresh" },
        { key = "esc", label = "close" },
      }
    end
    self.page, self.hits = body.height, {}
    if body.height < 1 then return end

    local list, widths = lines(self)
    local choice = chosen(self, choices(self))
    local at
    for i, line in ipairs(list) do
      if choice ~= nil and line.pane == choice.pane then at = i end
    end
    -- Keep the chosen line in view, with a heading right above it, and leave
    -- no space at the end while lines are hidden at the start.
    if at ~= nil then
      local first = list[at - 1].pane == nil and at - 1 or at
      self.top = math.max(math.min(self.top, first), at - body.height + 1)
    end
    self.top = math.max(1, math.min(self.top, #list - body.height + 1))

    -- What doesn't fit is cut, and the last column takes what's left.
    local columns = {
      math.min(widths[1] + 4, math.max(1, math.floor(frame.width * 0.25))),
      math.min(widths[2] + 2, math.max(1, math.floor(frame.width * 0.4))),
      math.min(widths[3] + 2, math.max(1, math.floor(frame.width * 0.35))),
    }
    for i = self.top, math.min(#list, self.top + body.height - 1) do
      local line, left = list[i], nil
      left, body = body:cut_top(1)
      local cells = left
      for c, cell in ipairs(line.cells) do
        local part = cells
        if #line.cells > 1 and columns[c] ~= nil and columns[c] < cells.width then
          part, cells = cells:cut_left(columns[c])
          part = part:cut_left(math.max(1, columns[c] - 1))
        end
        if cell[1] ~= nil then part:print(1, 1, cell[1], cell[2]) else part:print(1, 1, cell[2]) end
        if part == cells then break end
      end
      if line.pane ~= nil then
        self.hits[top.height + i - self.top + 1] = line.pane.block_id
        if i == at then left:apply(selected_line) end
      end
    end
  end,
}
