---@type Constants
local constants = require("common/constants")
local hyperkey, allkey = constants.hyperkey, constants.allkey
local config = require("common/config")
local dia = require("utils-dia")
local mode = require("mode")

local M = {}

-- TODO?: if the application is already focused, then hide it
---@param modifiers table
---@param key string
---@param appName string
---@param callback? function
local function assignAppHotKey(modifiers, key, appName, callback)
   hs.hotkey.bind(modifiers, key, function()
      local targetApp = hs.application.find(appName)
      print("targetApp", targetApp)
      -- NOTE: this doesnt always work for some applications
      if targetApp == nil then
         hs.alert("Launching " .. appName)
      end
      local success = hs.application.launchOrFocus(appName)
      callback = callback or function() end
      if success then
         callback()
      end
   end)
end

---@param path string
---@return hs.application?
local function findAppByPath(path)
   for _, app in ipairs(hs.application.runningApplications()) do
      -- path() throws for processes without a bundle
      local ok, appPath = pcall(app.path, app)
      if ok and appPath == path then
         return app
      end
   end
end

-- For apps that share a name and bundle ID with another running app, so only the path tells them apart
---@param modifiers table
---@param key string
---@param appName string
---@param path string bundle path of the running app
---@param openPath? string what to open when it isn't running (defaults to path)
---@return hs.hotkey
local function assignAppPathHotKey(modifiers, key, appName, path, openPath)
   return hs.hotkey.bind(modifiers, key, function()
      local app = findAppByPath(path)
      if app and #app:allWindows() > 0 then
         app:activate()
         return
      end
      if not app then
         hs.alert("Launching " .. appName)
      end
      -- `open` also reopens a window when the app is running with none
      hs.task.new("/usr/bin/open", nil, { "-a", openPath or path }):start()
   end)
end

-- { key, appName, modifiers?, path?, openPath? }; modifiers defaults to hyperkey
local mappings = {
   -- { "0", "Ghostty" },
   { "return", "Ghostty" },
   -- { "'", "Ghostty" },
   -- { "8", "Slack" },
   -- { "P", "Perplexity" },
}

local CLAUDE_KEY = "P"

---@type hs.hotkey[]
local claudeHotkeys = {}

---@param modifiers table
---@param app AppPathConfig|nil
local function bindClaudeHotkey(modifiers, app)
   if app then
      -- By path, since Claude profiles can run as "Claude" with the same bundle ID
      table.insert(claudeHotkeys, assignAppPathHotKey(modifiers, CLAUDE_KEY, app.name, app.path, app.openPath))
   end
end

-- Which Claude app each key opens is declared per mode in common/config.lua
local function setupClaudeHotkeys()
   for _, hotkey in ipairs(claudeHotkeys) do
      hotkey:delete()
   end
   claudeHotkeys = {}
   local modeConfig = config.modes[mode.get()]
   bindClaudeHotkey(hyperkey, config.claudeApps[modeConfig.claude])
   bindClaudeHotkey(allkey, config.claudeApps[modeConfig.claudeSecondary])
end

function Main()
   for _, mapping in ipairs(mappings) do
      local key, appName, modifiers = mapping[1], mapping[2], mapping[3] or hyperkey
      if mapping.path then
         assignAppPathHotKey(modifiers, key, appName, mapping.path, mapping.openPath)
      else
         assignAppHotKey(modifiers, key, appName)
      end
   end

   setupClaudeHotkeys()
   mode.onChange(setupClaudeHotkeys)

   dia.setup(assignAppHotKey)

   hs.hotkey.bind(hyperkey, "0", function()
      hs.alert("Deprecated. Use <enter>")
   end)

   hs.hotkey.bind(hyperkey, "9", function()
      hs.alert("Deprecated. Use ;")
   end)

   -- replaced with iterm2 hotkey window
   -- hs.hotkey.bind(hyperkey, "w", function()
   --    -- NOTE: need to use full paths
   --    -- TODO: consider auto attaching to a tmux session
   --    hs.task
   --       .new("/bin/bash", nil, { "-c", "cd $HOME/dev/dotfiles && /opt/homebrew/bin/kitten quick-access-terminal" })
   --       :start()
   -- end)
end

Main()

return M
