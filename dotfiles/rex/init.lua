-- Rex config entry point. Actions come first, since keys.lua binds some
-- of them. After an edit, `rex config reload` applies it to the server.
require("actions")
require("moira").setup{}
require("keys")
require("settings")

-- The keybind cheatsheet block, which keybinds_popup opens.
rex.plugin{ name = "cheatsheet", module = "cheatsheet" }

-- What's running in Rex on every host, which processes_popup opens.
rex.plugin{ name = "processes", module = "processes" }
