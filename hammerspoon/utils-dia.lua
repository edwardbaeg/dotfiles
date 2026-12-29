---@type Constants
local constants = require("common/constants")
local hyperkey, allkey = constants.hyperkey, constants.allkey
local toggleFeature = require("common/toggle_feature")
local config = require("common/config")
local mode = require("mode")

local M = {}

local BROWSER_KEY = ";"
-- local BROWSER_KEY = "9"

---@type fun(modifiers: table, key: string, appName: string, callback?: function)
local assignAppHotKey

---@param profileIndex integer|string
local function setDiaProfile(profileIndex)
   -- AppleScript rather than a keystroke, so it can't land in another app while Dia is still coming forward
   local ok = hs.osascript.applescript(string.format(
      [[
         tell application "Dia"
            if (count of windows) > 0 then focus profile %d of front window
         end tell
      ]],
      tonumber(profileIndex)
   ))
   if not ok then
      hs.alert("Couldn't switch Dia to profile " .. tostring(profileIndex))
   end
end

-- Browsers are declared in common/config.lua and referred to by id
local browsersById = config.browsersById

-- Stored with the PID so the override survives config reloads but not a Hammerspoon restart
local SETTINGS_KEY = "browserOverride"

---@return string|nil
local function getOverride()
   local saved = hs.settings.get(SETTINGS_KEY)
   if type(saved) == "table" and saved.pid == hs.processInfo.processID and browsersById[saved.browser] then
      return saved.browser
   end
   return nil
end

---@return string id of the active browser
function M.getBrowser()
   return getOverride() or config.modes[mode.get()].browser
end

local menubar = hs.menubar.new()

local function updateMenubar()
   if not menubar then
      return
   end
   local override = getOverride()
   -- ✓ = default browser, ✗ = overridden
   menubar:setTitle(toggleFeature.title("BD", override == nil))
   menubar:setTooltip("Browser: " .. M.getBrowserLabel(M.getBrowser()))

   local menu = {
      {
         title = "Default",
         checked = override == nil,
         fn = function()
            M.setBrowser(nil)
         end,
      },
   }
   for _, browser in ipairs(config.browsers) do
      table.insert(menu, {
         title = browser.label,
         checked = override == browser.id,
         fn = function()
            M.setBrowser(browser.id)
         end,
      })
   end
   menubar:setMenu(menu)
end

---@param browser BrowserConfig
local function focusProfile(browser)
   if browser.diaProfile then
      setDiaProfile(browser.diaProfile)
   end
end

---@param modifiers table
---@param browser BrowserConfig
local function bindBrowserHotkey(modifiers, browser)
   assignAppHotKey(modifiers, BROWSER_KEY, browser.app, function()
      focusProfile(browser)
   end)
end

local function setupBrowserHotkeys()
   -- Changing the browser can fire before setup() has received the hotkey binder
   if not assignAppHotKey then
      return
   end

   -- Clear existing browser hotkeys
   hs.hotkey.disableAll(hyperkey, BROWSER_KEY)
   hs.hotkey.disableAll(allkey, BROWSER_KEY)

   local browser = browsersById[M.getBrowser()]
   bindBrowserHotkey(hyperkey, browser)
   bindBrowserHotkey(allkey, browsersById[browser.secondary] or browser)
end

local CHOOSY_SCRIPT = os.getenv("HOME") .. "/bin/choosy-default.sh"

---@type hs.task|nil
local choosyTask = nil

-- Debounced so cycling through browsers restarts Choosy once, for the final pick
local choosyTimer
choosyTimer = hs.timer.delayed.new(0.5, function()
   -- Two runs at once would race on Choosy's restart, so wait for the current one
   if choosyTask and choosyTask:isRunning() then
      choosyTimer:start()
      return
   end
   choosyTask = hs.task.new(CHOOSY_SCRIPT, function(exitCode, _stdout, stderr)
      if exitCode ~= 0 then
         hs.alert("Choosy sync failed: " .. stderr)
      end
      -- Choosy lists apps rather than profiles, so every profile of an app maps to that app
   end, { browsersById[M.getBrowser()].app })
   if not (choosyTask and choosyTask:start()) then
      hs.alert("Choosy sync failed: couldn't run " .. CHOOSY_SCRIPT)
   end
end)

local function syncChoosy()
   if config.choosySync then
      choosyTimer:start()
   end
end

---@param browser string|nil browser id; nil falls back to the mode's default
function M.setBrowser(browser)
   if browser == nil then
      hs.settings.clear(SETTINGS_KEY)
   else
      hs.settings.set(SETTINGS_KEY, { browser = browser, pid = hs.processInfo.processID })
   end
   updateMenubar()
   setupBrowserHotkeys()
   syncChoosy()
   hs.alert("Browser: " .. M.getBrowserLabel(M.getBrowser()) .. (browser == nil and " (default)" or ""))
end

-- Steps through default -> each browser -> default
function M.cycleBrowser()
   local override = getOverride()
   local browsers = config.browsers
   if override == nil then
      M.setBrowser(browsers[1].id)
      return
   end
   for i, browser in ipairs(browsers) do
      if browser.id == override then
         M.setBrowser(browsers[i + 1] and browsers[i + 1].id or nil)
         return
      end
   end
end

---@param browser string browser id
---@return string
function M.getBrowserLabel(browser)
   return browsersById[browser].label
end

-- Passed in rather than required to avoid a circular require with application_launcher
---@param hotKeyBinder fun(modifiers: table, key: string, appName: string, callback?: function)
function M.setup(hotKeyBinder)
   assignAppHotKey = hotKeyBinder

   updateMenubar()
   setupBrowserHotkeys()
   -- The mode outlives a Hammerspoon restart, so Choosy can be out of step with it on load
   syncChoosy()

   mode.onChange(function()
      updateMenubar()
      setupBrowserHotkeys()
      syncChoosy()
   end)

   -- usage: hammerspoon://browser?name=<browser id>|default
   hs.urlevent.bind("browser", function(_name, params)
      local name = params and params.name
      if name == "default" then
         M.setBrowser(nil)
      elseif browsersById[name] then
         M.setBrowser(name)
      else
         hs.alert("Unknown browser: " .. tostring(name))
      end
   end)

   -- usage: hammerspoon://<browser id> focuses that browser
   for _, browser in ipairs(config.browsers) do
      hs.urlevent.bind(browser.id, function()
         if hs.application.launchOrFocus(browser.app) then
            focusProfile(browser)
         end
      end)
   end

   -- usage: hammerspoon://dia?profile=N
   hs.urlevent.bind("dia", function(_name, params)
      local success = hs.application.launchOrFocus("Dia")
      if success and params.profile ~= nil and params.profile ~= "" then
         setDiaProfile(params.profile)
      end
   end)
end

return M
