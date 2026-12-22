---@type Constants
local constants = require("common/constants")
local hyperkey, allkey = constants.hyperkey, constants.allkey
local toggleFeature = require("common/toggle_feature")

local M = {}

local BROWSER_KEY = ";"
-- local BROWSER_KEY = "9"

local PERSONAL_PROFILE = "2"
local WORK_PROFILE = "4"
local PROFILE_6 = "6"

---@type fun(modifiers: table, key: string, appName: string, callback?: function)
local assignAppHotKey

---@param profileIndex string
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
      hs.alert("Couldn't switch Dia to profile " .. profileIndex)
   end
end

---@alias Browser "zen"|"diaPersonal"|"diaWork"|"dia6"

---@type table<Browser, string>
local BROWSER_LABELS = {
   zen = "Zen",
   diaPersonal = "Dia Personal",
   diaWork = "Dia Work",
   dia6 = "Dia #6",
}
local BROWSER_ORDER = { "zen", "diaPersonal", "diaWork", "dia6" }

-- Stored with the PID so the override survives config reloads but not a Hammerspoon restart
local SETTINGS_KEY = "browserOverride"

---@return Browser|nil
local function getOverride()
   local saved = hs.settings.get(SETTINGS_KEY)
   if type(saved) == "table" and saved.pid == hs.processInfo.processID and BROWSER_LABELS[saved.browser] then
      return saved.browser
   end
   return nil
end

---@return Browser
function M.getBrowser()
   return getOverride() or (constants.isPersonal and "zen" or "diaWork")
end

local menubar = hs.menubar.new()

local function updateMenubar()
   if not menubar then
      return
   end
   local override = getOverride()
   -- ✓ = default browser, ✗ = overridden
   menubar:setTitle(toggleFeature.title("BD", override == nil))
   menubar:setTooltip("Browser: " .. BROWSER_LABELS[M.getBrowser()])

   local menu = {
      {
         title = "Default",
         checked = override == nil,
         fn = function()
            M.setBrowser(nil)
         end,
      },
   }
   for _, browser in ipairs(BROWSER_ORDER) do
      table.insert(menu, {
         title = BROWSER_LABELS[browser],
         checked = override == browser,
         fn = function()
            M.setBrowser(browser)
         end,
      })
   end
   menubar:setMenu(menu)
end

local function setupBrowserHotkeys()
   -- Changing the browser can fire before setup() has received the hotkey binder
   if not assignAppHotKey then
      return
   end

   -- Clear existing browser hotkeys
   hs.hotkey.disableAll(hyperkey, BROWSER_KEY)
   hs.hotkey.disableAll(allkey, BROWSER_KEY)

   local setPersonal = function()
      setDiaProfile(PERSONAL_PROFILE)
   end
   local setWork = function()
      setDiaProfile(WORK_PROFILE)
   end
   local setProfile6 = function()
      setDiaProfile(PROFILE_6)
   end

   local browser = M.getBrowser()
   if browser == "zen" then
      assignAppHotKey(hyperkey, BROWSER_KEY, "Zen")
      assignAppHotKey(allkey, BROWSER_KEY, "Zen")
   elseif browser == "dia6" then
      assignAppHotKey(hyperkey, BROWSER_KEY, "Dia", setProfile6)
      assignAppHotKey(allkey, BROWSER_KEY, "Dia", setWork)
   elseif browser == "diaPersonal" then
      assignAppHotKey(hyperkey, BROWSER_KEY, "Dia", setPersonal)
      assignAppHotKey(allkey, BROWSER_KEY, "Dia", setWork)
   else
      assignAppHotKey(hyperkey, BROWSER_KEY, "Dia", setWork)
      assignAppHotKey(allkey, BROWSER_KEY, "Zen")
   end
end

-- Choosy lists apps rather than profiles, so every Dia profile maps to Dia
---@type table<Browser, string>
local CHOOSY_APPS = {
   zen = "Zen",
   diaPersonal = "Dia",
   diaWork = "Dia",
   dia6 = "Dia",
}
local CHOOSY_SCRIPT = os.getenv("HOME") .. "/bin/choosy-default.sh"

---@type hs.task|nil
local choosyTask = nil

-- Debounced so cycling through browsers restarts Choosy once, for the final pick
local choosySync
choosySync = hs.timer.delayed.new(0.5, function()
   -- Two runs at once would race on Choosy's restart, so wait for the current one
   if choosyTask and choosyTask:isRunning() then
      choosySync:start()
      return
   end
   choosyTask = hs.task.new(CHOOSY_SCRIPT, function(exitCode, _stdout, stderr)
      if exitCode ~= 0 then
         hs.alert("Choosy sync failed: " .. stderr)
      end
   end, { CHOOSY_APPS[M.getBrowser()] })
   if not (choosyTask and choosyTask:start()) then
      hs.alert("Choosy sync failed: couldn't run " .. CHOOSY_SCRIPT)
   end
end)

---@param browser Browser|nil nil falls back to the machine default
function M.setBrowser(browser)
   if browser == nil then
      hs.settings.clear(SETTINGS_KEY)
   else
      hs.settings.set(SETTINGS_KEY, { browser = browser, pid = hs.processInfo.processID })
   end
   updateMenubar()
   setupBrowserHotkeys()
   choosySync:start()
   hs.alert("Browser: " .. BROWSER_LABELS[M.getBrowser()] .. (browser == nil and " (default)" or ""))
end

-- Steps through default -> each browser -> default
function M.cycleBrowser()
   local override = getOverride()
   if override == nil then
      M.setBrowser(BROWSER_ORDER[1])
      return
   end
   for i, browser in ipairs(BROWSER_ORDER) do
      if browser == override then
         M.setBrowser(BROWSER_ORDER[i + 1])
         return
      end
   end
end

---@param browser Browser
---@return string
function M.getBrowserLabel(browser)
   return BROWSER_LABELS[browser]
end

-- Passed in rather than required to avoid a circular require with application_launcher
---@param hotKeyBinder fun(modifiers: table, key: string, appName: string, callback?: function)
function M.setup(hotKeyBinder)
   assignAppHotKey = hotKeyBinder

   updateMenubar()
   setupBrowserHotkeys()

   -- usage: hammerspoon://browser?name=zen|diaPersonal|diaWork|dia6|default
   hs.urlevent.bind("browser", function(_name, params)
      local name = params and params.name
      if name == "default" then
         M.setBrowser(nil)
      elseif BROWSER_LABELS[name] then
         M.setBrowser(name)
      else
         hs.alert("Unknown browser: " .. tostring(name))
      end
   end)

   -- usage: hammerspoon://diaPersonal
   hs.urlevent.bind("diaPersonal", function()
      local success = hs.application.launchOrFocus("Dia")
      if success then
         setDiaProfile(PERSONAL_PROFILE)
      end
   end)

   -- usage: hammerspoon://diaWork
   hs.urlevent.bind("diaWork", function()
      local success = hs.application.launchOrFocus("Dia")
      if success then
         setDiaProfile(WORK_PROFILE)
      end
   end)

   hs.urlevent.bind("dia", function(_name, params)
      local success = hs.application.launchOrFocus("Dia")
      if success and params.profile ~= nil and params.profile ~= "" then
         setDiaProfile(params.profile)
      end
   end)
end

return M
