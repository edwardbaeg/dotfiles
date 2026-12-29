-- ~/.hammerspoon/init.lua
require("config_reloader") -- config watcher and reloader, load this first

require("application_launcher") -- app launcher and switcher
require("caffeine") -- force awake menubar
require("claude_notify") -- stacked Claude Code hook notifications
-- require("modals") -- modal mode keymaps -- disabled due to bug with toggle hotkey hijacking `d`
require("remapper") -- simple system keymaps
require("speaker_warning") -- notify on wake if on work wifi and audio is on speakers
require("url_listeners") -- url listeners
require("window_grid") -- grid window positions
require("window_management") -- window sizing and positions

-- NOTE: these are disabled because they are very slow
-- require("application_shortcuts") -- app specific keymaps
-- require("window_highlight") -- replaced with janky borders

-- Install command line interface `hs`
-- Into homebrew's prefix, since the default /usr/local doesn't exist on Apple Silicon
hs.ipc.cliInstall("/opt/homebrew")

-- Builds annotations for Hammerspoon and install Spoons for lua lsp in ${configDir}/annotations
-- This requires configuring lua_lsp workspace.library to point to the annotations dir
-- https://github.com/Hammerspoon/Spoons/pull/240
hs.loadSpoon("EmmyLua")

-- Use Spotlight to find alternative application names for hs.application.find (and similar)
hs.application.enableSpotlightForNameSearches(true)

-- Run this last
hs.alert("Config loaded!")
