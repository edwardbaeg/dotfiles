-- Declares what the work/personal mode maps to: which browsers exist, which one each mode uses and
-- which Claude app each mode's hotkeys open. The defaults below keep the config loading on any Mac.
-- A `private_config.lua` on the Lua path (stowed from the private dotfiles) returns a table whose
-- top-level keys replace the defaults.

---@class BrowserConfig
---@field id string used in `hammerspoon://browser?name=<id>` and as its own `hammerspoon://<id>` url
---@field label string
---@field app string app to focus, also the name Choosy lists it under
---@field diaProfile? integer Dia profile to focus once the app is up
---@field secondary? string id of the browser on the secondary hotkey (defaults to this one)

---@class AppPathConfig
---@field name string
---@field path string bundle path of the running app
---@field openPath? string what to open when it isn't running (defaults to path)

---@class ModeConfig
---@field browser string id of the mode's browser
---@field claude string key in claudeApps for the primary hotkey
---@field claudeSecondary? string key in claudeApps for the secondary hotkey

---@class Config
---@field browsers BrowserConfig[] in menu and cycle order
---@field claudeApps table<string, AppPathConfig>
---@field modes table<Mode, ModeConfig>
---@field choosySync boolean whether Choosy's default browser follows the active one
local M = {
   browsers = {
      { id = "safari", label = "Safari", app = "Safari" },
   },
   claudeApps = {
      default = { name = "Claude", path = "/Applications/Claude.app" },
   },
   modes = {
      work = { browser = "safari", claude = "default" },
      personal = { browser = "safari", claude = "default" },
   },
   choosySync = false,
}

local PRIVATE_MODULE = "private_config"

local ok, private = pcall(require, PRIVATE_MODULE)
if ok and type(private) == "table" then
   for key, value in pairs(private) do
      M[key] = value
   end
elseif not ok and not tostring(private):find("module '" .. PRIVATE_MODULE .. "' not found", 1, true) then
   -- A missing file is expected on machines without the private dotfiles; a broken one is not
   hs.alert("private_config failed to load, using defaults")
   print(private)
end

---@type table<string, BrowserConfig>
M.browsersById = {}
for _, browser in ipairs(M.browsers) do
   M.browsersById[browser.id] = browser
end

for name, modeConfig in pairs(M.modes) do
   assert(M.browsersById[modeConfig.browser], "config: unknown browser for mode " .. name)
   assert(M.claudeApps[modeConfig.claude], "config: unknown claude app for mode " .. name)
end

return M
