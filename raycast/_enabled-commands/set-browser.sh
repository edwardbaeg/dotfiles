#!/bin/bash

# Required parameters:
# @raycast.schemaVersion 1
# @raycast.title Set Browser
# @raycast.mode compact
# @raycast.argument1 { "type": "dropdown", "placeholder": "Browser", "data": [{ "title": "Zen", "value": "zen" }, { "title": "Dia Personal", "value": "diaPersonal" }, { "title": "Dia Work", "value": "diaWork" }, { "title": "Dia #6", "value": "dia6" }, { "title": "Default", "value": "default" }] }

# Optional parameters:
# @raycast.icon 🌐

# Documentation:
# @raycast.description Sets the browser for the Hammerspoon browser hotkey (until Hammerspoon restarts) and Choosy's default
# @raycast.author dwrdbg
# @raycast.authorURL https://raycast.com/dwrdbg

open -g "hammerspoon://browser?name=$1"
