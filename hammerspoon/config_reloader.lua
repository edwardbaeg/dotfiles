-- Reload Config ---------------------------------------------------------
--------------------------------------------------------------------------
local hyperkey = { "cmd", "ctrl" }
local toggleFeature = require("common/toggle_feature")

local home = os.getenv("HOME")
-- The private dir only exists where the private dotfiles are checked out
local WATCHED_DIRS = {
   home .. "/dev/dotfiles/hammerspoon/",
   home .. "/dev/dotfiles-private/hammerspoon-private/",
}

local function onFilesChanged(files)
   local doReload = false
   for _, file in pairs(files) do
      if file:sub(-4) == ".lua" then
         doReload = true
      end
   end

   if doReload then
      hs.alert("Autoreloading...")
      hs.timer.doAfter(0.1, function()
         hs.reload()
      end)
   end
end

-- Global so the watchers aren't garbage collected
---@type hs.pathwatcher[]
ReloadWatchers = {}
for _, dir in ipairs(WATCHED_DIRS) do
   if hs.fs.attributes(dir) then
      table.insert(ReloadWatchers, hs.pathwatcher.new(dir, onFilesChanged))
   end
end

local function startWatchers()
   for _, watcher in ipairs(ReloadWatchers) do
      watcher:start()
   end
end

local function stopWatchers()
   for _, watcher in ipairs(ReloadWatchers) do
      watcher:stop()
   end
end

-- Create auto-reload toggle feature using the common abstraction
local autoreload = toggleFeature.new({
   name = "autoreload",
   abbreviation = "AR",
   settingsKey = "autoreloadEnabled",
   onEnable = function()
      startWatchers()
      -- Force immediate reload when enabling
      hs.alert("Auto-reload enabled - reloading...")
      hs.timer.doAfter(0.1, function()
         hs.reload()
      end)
   end,
   onDisable = function()
      stopWatchers()
      hs.alert("Auto-reload disabled")
   end,
   defaultState = true,
   registryName = "autoreload",
})

-- Manual reload function (separate from auto-reload)
local function reloadConfig()
   -- NOTE: hs.reload() destroys current Lua interpreter so anything after it is ignored
   hs.alert("Reloading config...")
   hs.timer.doAfter(0.1, function() -- put reload async so alert executes
      hs.reload()
   end)
end

-- Hotkey for manual reload
hs.hotkey.bind(hyperkey, "R", function()
   reloadConfig()
end)

-- URL event for manual reload
-- hammerspoon://reload-config
hs.urlevent.bind("reload-config", function()
   reloadConfig()
end)

-- Initialize auto-reload state from settings
local savedState = autoreload.isEnabled()
if savedState then
   startWatchers()
else
   stopWatchers()
end
