local config = require("modals.config")
local registry = require("common.feature_registry")
local dia = require("utils-dia")
local mode = require("mode")

---@type SimpleModalItem[]
return {
   "--Hammerspoon--",
   {
      type = "custom",
      "C",
      function()
         local caffeine = registry.get("caffeine")
         return config.getToggleLabel(caffeine and caffeine.isEnabled() or false, "Caffeine")
      end,
      function()
         local caffeine = registry.get("caffeine")
         if caffeine then
            caffeine.toggle()
         end
      end,
   },
   {
      type = "custom",
      "A",
      function()
         local autoreload = registry.get("autoreload")
         return config.getToggleLabel(autoreload and autoreload.isEnabled() or false, "Autoreload")
      end,
      function()
         local autoreload = registry.get("autoreload")
         if autoreload then
            autoreload.toggle()
         end
      end,
   },
   {
      type = "custom",
      "M",
      function()
         return "Mode: " .. mode.getLabel()
      end,
      function()
         mode.toggle()
      end,
   },
   {
      type = "custom",
      "P",
      function()
         return "Browser: " .. dia.getBrowserLabel(dia.getBrowser())
      end,
      function()
         dia.cycleBrowser()
      end,
   },
   {
      type = "custom",
      "W",
      "Window hints",
      function()
         hs.hints.windowHints()
      end,
   },
   {
      type = "custom",
      "R",
      "Reload config",
      function()
         hs.alert("Reloading config...")
         hs.timer.doAfter(0.1, function()
            hs.reload()
         end)
      end,
   },
}
