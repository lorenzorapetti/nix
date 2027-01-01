-- A block that lists every keybind in keys.lua, with a filter. init.lua
-- registers it as a plugin, so it runs in its own process, and the
-- keybinds_popup action in actions.lua opens it. It reads the server's
-- keymap each time it opens, so new binds show up by themselves.
--
-- rex.block_type and rex.tui come with the Rex 1.1 preview and aren't in
-- Rex's documentation yet, so an update may change them.

-- Headings, in the order they're listed. A key sequence under one of these
-- prefixes goes under its heading, and one under any other prefix gets a
-- heading named after the prefix.
local prefixes = { ["ctrl+b>g"] = "Popups", ["ctrl+b>f"] = "Floating" }
local order = { "General", "Panes", "Tabs", "Popups", "Floating" }

local symbols = { left = "←", down = "↓", up = "↑", right = "→" }

local bold = rex.tui.style{ bold = true }
local heading = rex.tui.style{ bold = true, fg = "blue" }
local dim = rex.tui.style{ dim = true }

-- One key press, with arrows as symbols: ctrl+left is ctrl+←. Rex names a
-- shifted key by its unshifted one, so shift+/ is ?.
local function show_key(key)
  if key == "shift+/" then return "?" end
  local modifiers, name = key:match("^(.*%+)(.+)$")
  if name == nil then return symbols[key] or key end
  return modifiers .. (symbols[name] or name)
end

local function capitalize(s)
  return (s:gsub("^%l", string.upper))
end

-- How many characters s has, since # counts bytes.
local function length(s)
  return select(2, s:gsub("[^\128-\191]", ""))
end

local function group_of(binding)
  if binding.mode ~= nil and binding.mode ~= "" then
    return capitalize(binding.mode) .. " mode"
  end
  local keys = binding.keys
  if #keys > 2 then
    local prefix = table.concat(keys, ">", 1, #keys - 1)
    return prefixes[prefix] or prefix:gsub(">", " ")
  end
  local action = binding.action
  if action:find("^client%.tab%.") then return "Tabs" end
  if action:find("pane", 1, true) then return "Panes" end
  return "General"
end

-- The value of a binding's only argument when it's a number that is also
-- its last key, such as 3 for ctrl+b>3 going to tab 3.
local function numbered(binding)
  local name, value = next(binding.args or {})
  if type(value) ~= "number" or next(binding.args, name) ~= nil then return nil end
  local digit = string.format("%d", value)
  if binding.keys[#binding.keys]:match("%d+$") ~= digit then return nil end
  return value, digit
end

-- The keymap as { group, keys, title } rows, sorted by heading. Binds that
-- do the same thing share a row, and so do numbered ones: ctrl+b 1–9.
local function build_rows(keymap, client_actions)
  local titles = {}
  for _, list in ipairs{ client_actions, keymap.actions or {} } do
    for _, action in ipairs(list) do titles[action.name] = action.title end
  end

  local rows, by_id = {}, {}
  -- The server lists the newest binding first.
  local bindings = keymap.bindings or {}
  for i = #bindings, 1, -1 do
    local b = bindings[i]
    local group = group_of(b)
    local number, digit = numbered(b)
    local names, values = {}, {}
    for name in pairs(b.args or {}) do names[#names + 1] = name end
    table.sort(names)
    for _, name in ipairs(names) do values[#values + 1] = tostring(b.args[name]) end
    local detail = number and "#" or table.concat(values, " ")

    local id = table.concat({ group, b.action, detail }, "\0")
    local row = by_id[id]
    if row == nil then
      local title = titles[b.action] or capitalize((b.action:gsub("[%._]", " ")))
      row = { group = group, title = title, detail = detail, keys = {}, seen = {} }
      by_id[id] = row
      rows[#rows + 1] = row
    end

    local keys = {}
    for k, key in ipairs(b.keys) do keys[k] = show_key(key) end
    local shown = table.concat(keys, " ")
    if number ~= nil then
      shown = shown:sub(1, -#digit - 1) .. "#"
      row.first = math.min(row.first or number, number)
      row.last = math.max(row.last or number, number)
    end
    if not row.seen[shown] then
      row.seen[shown] = true
      row.keys[#row.keys + 1] = shown
    end
  end

  local rank, ranks = {}, 0
  local function add_rank(group)
    if rank[group] == nil then ranks = ranks + 1; rank[group] = ranks end
  end
  for _, group in ipairs(order) do add_rank(group) end
  for _, row in ipairs(rows) do add_rank(row.group) end

  local sorted = {}
  for i, row in ipairs(rows) do
    local keys, detail = table.concat(row.keys, " · "), row.detail
    if row.first ~= nil then
      local range = row.first == row.last and string.format("%d", row.first)
        or string.format("%d–%d", row.first, row.last)
      keys, detail = keys:gsub("#", range), range
    end
    sorted[i] = {
      group = row.group,
      keys = keys,
      title = detail == "" and row.title or row.title .. " " .. detail,
      index = i,
    }
  end
  table.sort(sorted, function(a, b)
    if a.group ~= b.group then return rank[a.group] < rank[b.group] end
    return a.index < b.index
  end)
  return sorted
end

-- Whether every word of the query is in the row's heading, keys or title.
local function matches(row, query)
  local text = (row.group .. " " .. row.keys .. " " .. row.title):lower()
  for word in query:lower():gmatch("%S+") do
    if not text:find(word, 1, true) then return false end
  end
  return true
end

local function load(self)
  local keymap, err = rex.call("client.keymap", {})
  if err ~= nil then
    self.state.error = tostring(err)
    return
  end
  -- The keymap only has the titles of config and block actions. Rex Rune's
  -- own come from the client that opened this. Without it, rows fall back
  -- to the action's name.
  local actions = {}
  if self.options.client_id ~= nil then
    local client = rex.call("client.inspect", { client_id = self.options.client_id })
    actions = client and client.actions or {}
  end
  self.state.error = nil
  self.state.rows = build_rows(keymap, actions)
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
    self.list = nil -- back to the top
  end
  self.state.query = self.field.text
end

local function scroll(amount)
  return function(self)
    if self.list ~= nil then self.list:scroll(amount(self)) end
  end
end
local function page(self) return math.max(1, (self.page or 2) - 1) end

local function scroll_method(title, key, amount)
  return { title = title, keys = key, repeats = true, palette = false, run = scroll(amount) }
end

rex.block_type{
  name = "dev.lorenzo.cheatsheet.keybinds",
  title = "Keybinds",
  description = "Every keybind in the Rex config, with a filter.",
  options = { client_id = "string?" },
  create = function(self)
    self:after(0, load)
  end,
  methods = {
    close = { title = "Close", keys = "esc", palette = false, run = function(self) self:close() end },
    up = scroll_method("Scroll Up", "up", function() return -1 end),
    down = scroll_method("Scroll Down", "down", function() return 1 end),
    page_up = scroll_method("Scroll Page Up", "pageup", function(self) return -page(self) end),
    page_down = scroll_method("Scroll Page Down", "pagedown", page),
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
      if ev.kind == "wheel" and self.list ~= nil then self.list:scroll(3 * ev.dy) end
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
    bottom:hints{ { key = "esc", label = "close" }, { key = "↑/↓", label = "scroll" } }
    self.page = body.height

    if self.state.error ~= nil then
      body:print(1, 1, "Couldn't read the keymap: " .. self.state.error)
      return
    end
    if self.state.rows == nil then return end

    -- The keys column fits every row, so it doesn't move while scrolling or
    -- filtering.
    local items, group, width = {}, nil, 1
    for _, row in ipairs(self.state.rows) do
      width = math.max(width, length(row.keys))
      if matches(row, self.state.query or "") then
        if row.group ~= group then
          if group ~= nil then items[#items + 1] = { "", "" } end
          group = row.group
          items[#items + 1] = { { heading, group }, "" }
        end
        items[#items + 1] = { { bold, row.keys }, row.title }
      end
    end
    if #items == 0 then
      body:print(1, 1, dim, "No matching keybinds")
      return
    end
    self.list = body:list{
      items = items,
      columns = { math.min(width + 1, math.max(1, math.floor(frame.width * 0.6))), "auto" },
      last = self.list,
    }
  end,
}
