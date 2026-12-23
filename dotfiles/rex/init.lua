-- Rex config entry point. Actions come first, since keys.lua binds some
-- of them. After an edit, `rex config reload` applies it to the server.
require("actions")
require("moira").setup{}
require("keys")
require("settings")
