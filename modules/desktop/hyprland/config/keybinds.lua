local programs = require("programs")

hl.config({
	binds = {
		hide_special_on_workspace_change = true,
		workspace_center_on = 1,
		movefocus_cycles_groupfirst = true,
		drag_threshold = 10,
	},
})

local main_mod = "SUPER"

local function get_workspace()
	return hl.get_active_special_workspace() or hl.get_active_workspace()
end

local function layout_bind(bind_table)
	return function()
		local workspace = get_workspace()

		if not workspace then
			return
		end

		local layout = workspace.tiled_layout

		if bind_table[layout] or bind_table["default"] then
			hl.dispatch(bind_table[layout] or bind_table["default"])
		end
	end
end

local function quick_terminal(command)
	return string.format(programs.quick_terminal .. ' "%s"', command)
end

local function vicinae_app(app)
	return string.format("vicinae vicinae://launch/applications/%s", app)
end

local function bind(key, action, description)
	hl.bind(key, action, { description = description })
end

local function bindm(key, action, description)
	hl.bind(main_mod .. " + " .. key, action, { description = description })
end

local function bindh(key, action, description)
	hl.bind(main_mod .. " + SHIFT + CTRL + ALT + " .. key, action, { description = description })
end

local function exec(cmd)
	return hl.dsp.exec_cmd(cmd)
end

local function run_app(app)
	return exec(programs.runapp .. " " .. app)
end

local function noctalia(cmd)
	return exec("noctalia msg " .. cmd)
end

local function define_submap(name, callback)
	hl.define_submap(name, function()
		callback()

		bind("ESCAPE", hl.dsp.submap("reset"), "Exit Submap")
		bind("CAPS_LOCK", hl.dsp.submap("reset"), "Exit Submap")
		-- Stays in the Submap, so its Popup can be captured.
		bind("PRINT", noctalia("screenshot-region"), "Screenshot of region")
	end)
end

local function submap_bind(key, action, description)
	hl.bind(key, function()
		hl.dispatch(action)
		hl.dispatch(hl.dsp.submap("reset"))
	end, { description = description })
end

local function submenu(key)
	return exec(programs.wlr_which_key .. " --initial-keys " .. key)
end

--------------------- Programs ---------------------
bindm("RETURN", run_app(programs.terminal), "Open Terminal")
bindm("B", exec(vicinae_app("helium")), "Open Browser")
bindm("E", exec(vicinae_app("dev.noctalia.luciole")), "Open File Manager")
bindm("D", exec(quick_terminal(programs.bluetui)), "Open Bluetooth Settings")
bindm("V", exec(quick_terminal(programs.wiremix)), "Open Volume Control")
bindm("T", hl.dsp.workspace.toggle_special("tasks"), "Open Tasks")
bindm("GRAVE", noctalia("window-switcher"), "Switch Windows")
bindm("SHIFT + E", exec(quick_terminal(programs.yazi)), "Open Terminal File Manager")
bindm("CTRL + E", exec("vicinae vicinae://launch/core/search-emojis"), "Open Emoji Search")
bindh("E", exec(vicinae_app("dev.noctalia.luciole")), "Open File Manager")

--------------------- Launchers ---------------------
bindm("SPACE", exec("vicinae toggle"), "Toggle Launcher")
bindm("SHIFT + SPACE", run_app(programs._1password .. " --quick-access"), "Toggle 1Password")
bindm("Y", exec("vicinae vicinae://launch/clipboard/history"), "Toggle Clipboard History")
bindm("O", exec(programs.wlr_which_key), "Which Key")
bindm("I", exec("voxtype record toggle"), "Toggle Voice Dictation")

bindm("ESCAPE", noctalia("session lock"), "Lock Screen")
bindm("CAPS_LOCK", noctalia("session lock"), "Lock Screen")
bindm("SHIFT + ESCAPE", noctalia("panel-toggle session"), "Power Menu")
bindm("SHIFT + CAPS_LOCK", noctalia("panel-toggle session"), "Power Menu")

bind("ALT + TAB", noctalia("window-switcher"), "Window Switcher")

--------------------- Screenshot ---------------------
bind("PRINT", noctalia("screenshot-region"), "Screenshot of region")

bindm("PRINT", submenu("s"), "Screenshot Submenu")

--------------------- Apps ---------------------
bindm("A", hl.dsp.submap("apps"), "Apps Submap")

define_submap("apps", function()
	submap_bind("B", exec(vicinae_app("helium")), "Default Browser - Helium")
	submap_bind("F", exec(vicinae_app("firefox")), "Firefox")
	submap_bind("T", exec(vicinae_app("org.telegram")), "Telegram")
	submap_bind("D", exec(vicinae_app("vesktop")), "Discord")
	submap_bind("S", exec(vicinae_app("slack")), "Slack")
	submap_bind("Z", exec(vicinae_app("zoom")), "Zoom")
	submap_bind("E", exec(vicinae_app("google-meet")), "Google Meet")
	submap_bind("W", exec(vicinae_app("teams-for-linux")), "Microsoft Teams")
	submap_bind("M", exec(vicinae_app("com.lorenzorapetti.syzygy")), "Tidal")
end)

--------------------- Windows ---------------------
bindm("Q", hl.dsp.window.close(), "Close Current Window")
bindm("SHIFT + F", hl.dsp.window.float({ action = "toggle" }), "Toggle Floating")

bindm("F", function()
	local window = hl.get_active_window()
	if not window then
		return
	end

	if window.floating then
		hl.dispatch(hl.dsp.window.cycle_next({ next = true, floating = false, tiling = true }))
	else
		hl.dispatch(hl.dsp.window.cycle_next({ next = true, floating = true, tiling = false }))
	end
end, "Toggle Floating")

bindm("M", hl.dsp.window.fullscreen({ action = "toggle", mode = "maximized" }), "Toggle Maximize")
bindm("P", function()
	local window = hl.get_active_window()
	if not window then
		return
	end

	if not window.floating then
		hl.dispatch(hl.dsp.window.float({ action = "set" }))
	end

	hl.dispatch(hl.dsp.window.pin())
end, "Pin Window")
bindm("tab", hl.dsp.focus({ last = true }), "Focus Current or Last Window")

local directions = {
	left = { "LEFT", "H", "mouse_left" },
	right = { "RIGHT", "L", "mouse_right" },
	up = { "UP", "K", "mouse_up" },
	down = { "DOWN", "J", "mouse_down" },
}

for dir, keys in pairs(directions) do
	for _, key in ipairs(keys) do
		bindm(key, function()
			local workspace = get_workspace()

			if not workspace then
				return
			end

			if workspace.tiled_layout == "scrolling" and (dir == "left" or dir == "right") then
				hl.dispatch(hl.dsp.layout("focus " .. (dir == "left" and "l" or "r")))
			elseif workspace.tiled_layout == "monocle" and (dir == "left" or dir == "right") then
				if dir == "left" then
					hl.dispatch(hl.dsp.layout("cycleprev"))
				else
					hl.dispatch(hl.dsp.layout("cyclenext"))
				end
			else
				hl.dispatch(hl.dsp.focus({ direction = dir }))
			end
		end, "Focus " .. dir .. " window")
		bindm("SHIFT + " .. key, function()
			local workspace = get_workspace()

			if workspace ~= nil and workspace.tiled_layout == "scrolling" and (dir == "left" or dir == "right") then
				hl.dispatch(hl.dsp.layout("swapcol " .. (dir == "left" and "l" or "r")))
			else
				hl.dispatch(hl.dsp.window.move({ direction = dir }))
			end
		end, "Move window " .. dir)
	end
end

-- Move/resize windows with mainMod + LMB/RMB and dragging
hl.bind(main_mod .. " + mouse:272", hl.dsp.window.drag(), { mouse = true })
hl.bind(main_mod .. " + mouse:273", hl.dsp.window.resize(), { mouse = true })

bindm("SHIFT + R", hl.dsp.submap("resize"), "Resize Submap")

bindm(
	"R",
	layout_bind({
		scrolling = hl.dsp.layout("colresize +conf"),
	}),
	"Resize Column"
)
bindm(
	"C",
	layout_bind({
		scrolling = hl.dsp.layout("colresize 0.5"),
	}),
	"Maximize Column"
)

define_submap("resize", function()
	bind("C", hl.dsp.layout("colresize +conf"), "Resize Column")
	submap_bind("M", hl.dsp.layout("colresize 1"), "Maximize Column")
	hl.bind(
		"LEFT",
		hl.dsp.window.resize({ x = -20, y = 0, relative = true }),
		{ description = "Resize Left", repeating = true }
	)
	hl.bind(
		"RIGHT",
		hl.dsp.window.resize({ x = 20, y = 0, relative = true }),
		{ description = "Resize Right", repeating = true }
	)
	hl.bind(
		"UP",
		hl.dsp.window.resize({ x = 0, y = -20, relative = true }),
		{ description = "Resize Up", repeating = true }
	)
	hl.bind(
		"DOWN",
		hl.dsp.window.resize({ x = 0, y = 20, relative = true }),
		{ description = "Resize Down", repeating = true }
	)
	hl.bind(
		"H",
		hl.dsp.window.resize({ x = -20, y = 0, relative = true }),
		{ description = "Resize Left", repeating = true }
	)
	hl.bind(
		"L",
		hl.dsp.window.resize({ x = 20, y = 0, relative = true }),
		{ description = "Resize Right", repeating = true }
	)
	hl.bind(
		"K",
		hl.dsp.window.resize({ x = 0, y = -20, relative = true }),
		{ description = "Resize Up", repeating = true }
	)
	hl.bind(
		"J",
		hl.dsp.window.resize({ x = 0, y = 20, relative = true }),
		{ description = "Resize Down", repeating = true }
	)
end)

--------------------- Workspaces ---------------------
for i = 1, 10 do
	local key = i % 10 -- 10 maps to key 0
	bindm(key, hl.dsp.focus({ workspace = i }), "Focus Workspace " .. i)
	bindm("SHIFT + " .. key, hl.dsp.window.move({ workspace = i }), "Move Window to Workspace " .. i)
end

bindm("S", hl.dsp.workspace.toggle_special("magic"), "Toggle Special Workspace")
bindm("SHIFT + S", hl.dsp.window.move({ workspace = "special:magic" }), "Move Window to Special Workspace")

hl.bind("SUPER + X", function ()
    if hl.get_workspace("special:minimized") then
        hl.dispatch(hl.dsp.window.move({ workspace = hl.get_active_workspace(), window = "tag:minimized" }))
        hl.dispatch(hl.dsp.window.clear_tags({ window = "tag:minimized" }))
    else
        hl.dispatch(hl.dsp.window.tag({ tag = "minimized", window = hl.get_active_window() }))
        hl.dispatch(hl.dsp.window.move({ workspace = "special:minimized", follow = false }))
    end
end)

--------------------- Layouts ---------------------

bindm("SEMICOLON", hl.dsp.submap("layout"), "Layout Submap")

define_submap("layout", function ()
  local function change_and_exit(layout)
      local workspace = get_workspace()

      return function ()
        if not workspace then
          return
        end

        if workspace.special then
          hl.workspace_rule({ workspace = tostring(workspace.name), layout = layout })
        else
          hl.workspace_rule({ workspace = tostring(workspace.id), layout = layout })
        end

        hl.dispatch(hl.dsp.submap("reset"))
      end
  end

  bind("D", change_and_exit("dwindle"), "Set Dwindle Layout")
  bind("S", change_and_exit("scrolling"), "Set Scrolling Layout")
  bind("M", change_and_exit("master"), "Set Master Layout")
  bind("O", change_and_exit("monocle"), "Set Monocle Layout")
end)

--------------------- wm-which-key test Submaps ---------------------
-- Temporary: exercises wm-which-key's Popup. Every action only sends a
-- notification.

local function notify(text)
	return exec("notify-send wm-which-key " .. string.format("%q", text))
end

bindm("SHIFT + T", hl.dsp.submap("wmwk-test"), "wm-which-key Test Submap")

define_submap("wmwk-test", function()
	-- Single characters, with and without modifiers
	bind("A", notify("A"), "Plain Letter")
	bind("SHIFT + A", notify("Shift A"), "Shifted Letter")
	bind("CTRL + ALT + A", notify("Ctrl Alt A"), "Two Modifiers")
	bind("1", notify("1"), "Digit")

	-- Named keys, to be shortened as keycaps
	bind("RETURN", notify("Return"), "Return Key")
	bind("BACKSPACE", notify("BackSpace"), "BackSpace Key")
	bind("DELETE", notify("Delete"), "Delete Key")
	bind("plus", notify("plus"), "Plus Key")
	bind("minus", notify("minus"), "Minus Key")
	bind("bracketleft", notify("bracketleft"), "Bracket Left Key")
	bind("bracketright", notify("bracketright"), "Bracket Right Key")

	-- Labels from something other than a description
	hl.bind("D", notify("no description"))
	hl.bind("F", function()
		hl.dispatch(notify("Lua function"))
	end)

	-- An overlong label, to be cut with an ellipsis
	bind(
		"W",
		notify("long label"),
		"A deliberately very long label that should not fit in the Popup at its maximum width"
	)

	-- Leaves after acting, and moves into the other test Submaps
	submap_bind("X", notify("X then exit"), "Act and Exit")
	bind("N", hl.dsp.submap("wmwk-nested"), "Nested Submap")
	bind("L", hl.dsp.submap("wmwk-long"), "Long Submap")
end)

define_submap("wmwk-nested", function()
	bind("Z", notify("Z"), "Nested Action")
	bind("B", hl.dsp.submap("wmwk-test"), "Back to Test Submap")
end)

-- More Hints than fit on screen, for the height cap
define_submap("wmwk-long", function()
	for i = 1, 26 do
		local key = string.char(64 + i)
		bind(key, notify(key), "Long List Entry " .. key)
		bind("SHIFT + " .. key, notify("Shift " .. key), "Long List Entry Shift " .. key)
	end
end)

--------------------- Monitors ---------------------
bindm("PERIOD", hl.dsp.focus({ monitor = "+1" }), "Focus Next Monitor")
bindm("COMMA", hl.dsp.focus({ monitor = "-1" }), "Focus Previous Monitor")

bindm("SHIFT + PERIOD", hl.dsp.window.move({ monitor = "+1", follow = true }), "Move Window to Next Monitor")
bindm("SHIFT + COMMA", hl.dsp.window.move({ monitor = "-1", follow = true }), "Move Window to Previous Monitor")

bindm("CTRL + PERIOD", hl.dsp.workspace.move({ monitor = "+1" }), "Move Workspace to Next Monitor")
bindm("CTRL + COMMA", hl.dsp.workspace.move({ monitor = "-1" }), "Move Workspace to Previous Monitor")

--------------------- Notifications ---------------------
bindm("N", hl.dsp.submap("notifications"), "Notifications Submap")

define_submap("notifications", function()
	submap_bind("C", noctalia("notification-clear-active"), "Clear Active")
	submap_bind("X", noctalia("notification-clear-history"), "Clear History")
	submap_bind("H", noctalia("panel-open control-center notifications"), "Show History")
	submap_bind("D", noctalia("notification-dnd-toggle"), "Toggle Do Not Disturb")
end)

--------------------- Media ---------------------
-- Laptop multimedia keys for volume and LCD brightness
hl.bind("XF86AudioRaiseVolume", noctalia("volume-up 5%"), { locked = true, repeating = true })
hl.bind("XF86AudioLowerVolume", noctalia("volume-down 5%"), { locked = true, repeating = true })
hl.bind("XF86AudioMute", noctalia("volume-mute"), { locked = true, repeating = true })
hl.bind("XF86AudioMicMute", noctalia("mic-mute"), { locked = true, repeating = true })
hl.bind("XF86MonBrightnessUp", noctalia("brightness-up"), { locked = true, repeating = true })
hl.bind("XF86MonBrightnessDown", noctalia("brightness-down"), { locked = true, repeating = true })

-- Media controls
hl.bind("XF86AudioNext", noctalia("media next"), { locked = true })
hl.bind("XF86AudioPause", noctalia("media toggle"), { locked = true })
hl.bind("XF86AudioPlay", noctalia("media toggle"), { locked = true })
hl.bind("XF86AudioPrev", noctalia("media previous"), { locked = true })

-- # ------------------- Groups -------------------
-- bindd = $mainMod SHIFT, G, Toggle Window into Group, togglegroup
-- bindd = $mainMod, G, Change Active Window in Group, changegroupactive, f
-- bindd = $mainMod CTRL, G, Move Window out of Group, moveoutofgroup
--
-- bindd = $mainMod SHIFT CTRL, left, Move Window into Left Group, moveintogroup, l
-- bindd = $mainMod SHIFT CTRL, right, Move Window into Right Group, moveintogroup, r
-- bindd = $mainMod SHIFT CTRL, up, Move Window into Above Group, moveintogroup, u
-- bindd = $mainMod SHIFT CTRL, down, Move Window into Below Group, moveintogroup, d
-- bindd = $mainMod SHIFT CTRL, h, Move Window into Left Group, moveintogroup, l
-- bindd = $mainMod SHIFT CTRL, l, Move Window into Right Group, moveintogroup, r
-- bindd = $mainMod SHIFT CTRL, k, Move Window into Above Group, moveintogroup, u
-- bindd = $mainMod SHIFT CTRL, j, Move Window into Below Group, moveintogroup, d
