-- Rex keybinds. Custom actions bound here are defined in actions.lua,
-- which init.lua loads first. `rex keymap` shows what's bound.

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
-- Closes the tab with its last pane, and the session with its last tab.
rex.bind("ctrl+b>x", "close_pane_or_session")

rex.bind("ctrl+b>b", "client.sidebar.toggle")
rex.bind("ctrl+b>e", "toggle_file_browser")
rex.bind("ctrl+b>t", "client.tab.new")
rex.bind("ctrl+b>n", "session.new")
rex.bind("ctrl+b>p", "client.palette.toggle")
rex.bind("ctrl+b>/", "client.search")
rex.bind("ctrl+b>,", "client.settings")
-- ? opens the list of every keybind here. Rex wants the unshifted key.
rex.bind("ctrl+b>shift+/", "keybinds_popup")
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
-- Back and forth between the last two tabs, in any session.
rex.bind("ctrl+b>`", "last_tab")
rex.bind("ctrl+b>enter", "session.switch")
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

-- Every popup sits under prefix>g.
rex.bind("ctrl+b>g>g", "lazygit_popup")
rex.bind("ctrl+b>g>r", "tuicr_popup")
rex.bind("ctrl+b>g>d", "gh_dash_popup")
rex.bind("ctrl+b>g>w", "moira_dashboard", { place = "popup" })
rex.bind("ctrl+b>g>c", "moira_dashboard", { place = "popup", view = "cleanup" })
rex.bind("ctrl+b>g>f", "file_browser_popup")
rex.bind("ctrl+b>g>p", "processes_popup")

-- Custom actions from actions.lua, and moira's.
rex.bind("ctrl+b>space", "moira_pick")
rex.bind("ctrl+b>u", "open_from_pane")
rex.bind("ctrl+b>w", "moira_open")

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
rex.bind("resize/r", "cycle_pane_size")
rex.bind("resize/b", "balance_and_exit")
rex.bind("resize/enter", "client.mode.exit")

-- Floating panes, under prefix>f.
rex.bind("ctrl+b>f>n", "pane.new_floating")
rex.bind("ctrl+b>f>t", "toggle_float")
rex.bind("ctrl+b>f>h", "focus_previous_floating")
rex.bind("ctrl+b>f>l", "focus_next_floating")
rex.bind("ctrl+b>f>m", "toggle_minimize_layer")
rex.bind("ctrl+b>f>f", "toggle_minimize_all_layers")
rex.bind("ctrl+b>f>q", "close_all_layers")
rex.bind("ctrl+b>f>r", "pane.raise_layer")
rex.bind("ctrl+b>f>x", "pane.close_layer")

-- Pressing the prefix twice sends a literal ctrl+b to the program.
rex.bind("ctrl+b>ctrl+b", "pane.send_key", { key = "ctrl+b" })
