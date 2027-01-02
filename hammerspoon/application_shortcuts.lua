-- App specific keybindings

-- TODO: consider migrating to karabiner elements?
-- TODO: consider updating callback so that it checks for the active window instead of conditional subscribing
function Main()
   local function linearCopyUrl()
      local linearApp = hs.application.find("Linear")

      if linearApp == nil then
         return
      end

      linearApp:activate()
      hs.eventtap.keyStroke({ "cmd", "shift" }, "c", linearApp)
   end

   local function linearCopyBranchName()
      local linearApp = hs.application.find("Linear")

      if linearApp == nil then
         return
      end

      linearApp:activate()
      hs.eventtap.keyStroke({ "cmd", "shift" }, ".", linearApp)
   end

   -- usage: hammerspoon://linear-copy-url
   hs.urlevent.bind("linear-copy-url", function()
      linearCopyUrl()
   end)

   local mapLinearCopyUrl = hs.hotkey.new({ " ctrl " }, "c", linearCopyUrl)
   local mapLinearCopyBranchName = hs.hotkey.new({ " ctrl " }, "b", linearCopyBranchName)
   hs.window.filter
      .new("Linear")
      :subscribe(hs.window.filter.windowFocused, function()
         mapLinearCopyUrl:enable()
         mapLinearCopyBranchName:enable()
      end)
      :subscribe(hs.window.filter.windowUnfocused, function()
         mapLinearCopyUrl:disable()
         mapLinearCopyBranchName:disable()
      end)
end

Main()
