local helpers = require("common.helpers")

---@type SimpleModalItem[]
return {
   "--Browser--",
   { type = "app", "D", "Dia", "Dia" },
   { type = "app", "Z", "Zen", "zen" },
   { type = "app", "S", "Safari", "Safari" },
   "",
   {
      type = "custom",
      "1",
      "Dia Work Tab 1",
      function()
         helpers.switchDiaToWorkTab(1)
      end,
   },
   {
      type = "custom",
      "2",
      "Dia Work Tab 2",
      function()
         helpers.switchDiaToWorkTab(2)
      end,
   },
   {
      type = "custom",
      "3",
      "Dia Work Tab 3",
      function()
         helpers.switchDiaToWorkTab(3)
      end,
   },
   {
      type = "url",
      "P",
      "GitHub PRs",
      "https://github.com/oneadvisory/frontend/pulls?q=is%3Apr+is%3Aopen+draft%3Afalse+",
   },
   { type = "url", "G", "GitHub Actions", "https://github.com/oneadvisory/frontend/actions" },
}
