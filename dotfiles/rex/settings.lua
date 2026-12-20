-- Program Resume: after a restart, Rex starts Claude Code again with
-- --resume only in these directories. The built-in claude rule keeps
-- CLAUDE_CONFIG_DIR and --mcp-config, so this covers claude-personal
-- too. `rex config check` lists the rules in force.
rex.set("resume.trust.claude.dir", { "~/code", "~/nix" })
