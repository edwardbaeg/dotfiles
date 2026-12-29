-- Work vs personal mode: one switch that other modules follow (Claude hotkeys, browser hotkeys
-- and default browser). Subscribe with M.onChange to make something else follow it.
-- usage: hammerspoon://mode?name=work|personal|toggle|default

---@type Constants
local constants = require("common/constants")
local toggleFeature = require("common/toggle_feature")

local M = {}

---@alias Mode "work"|"personal"

local SETTINGS_KEY = "mode"
---@type table<Mode, string>
local LABELS = { work = "Work", personal = "Personal" }

---@type Mode
local machineDefault = constants.isPersonal and "personal" or "work"

---@type fun(mode: Mode)[]
local listeners = {}

---@return Mode
function M.get()
   local saved = hs.settings.get(SETTINGS_KEY)
   return LABELS[saved] and saved or machineDefault
end

---@return string
function M.getLabel()
   return LABELS[M.get()]
end

---@param fn fun(mode: Mode) called after the mode changes
function M.onChange(fn)
   table.insert(listeners, fn)
end

local menubar = hs.menubar.new()

local function updateMenubar()
   if not menubar then
      return
   end
   local mode = M.get()
   -- ✓ = this machine's own mode, ✗ = switched away from it
   menubar:setTitle(toggleFeature.title(mode == "work" and "WK" or "PE", mode == machineDefault))
   menubar:setTooltip("Mode: " .. LABELS[mode])
end

---@param mode Mode|nil nil goes back to this machine's own mode
function M.set(mode)
   local previous = M.get()
   if mode == nil then
      hs.settings.clear(SETTINGS_KEY)
   else
      hs.settings.set(SETTINGS_KEY, mode)
   end
   local current = M.get()
   if current ~= previous then
      updateMenubar()
      for _, fn in ipairs(listeners) do
         fn(current)
      end
   end
   hs.alert("Mode: " .. LABELS[current] .. (mode == nil and " (default)" or ""))
end

function M.toggle()
   M.set(M.get() == "work" and "personal" or "work")
end

if menubar then
   menubar:setClickCallback(M.toggle)
end
updateMenubar()

hs.urlevent.bind("mode", function(_name, params)
   local name = params and params.name or "toggle"
   if name == "toggle" then
      M.toggle()
   elseif name == "default" then
      M.set(nil)
   elseif LABELS[name] then
      M.set(name)
   else
      hs.alert("Unknown mode: " .. tostring(name))
   end
end)

return M
