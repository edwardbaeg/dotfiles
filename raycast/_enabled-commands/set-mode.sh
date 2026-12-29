#!/bin/bash

# Required parameters:
# @raycast.schemaVersion 1
# @raycast.title Set Mode
# @raycast.mode silent
# @raycast.argument1 { "type": "dropdown", "placeholder": "Mode", "data": [{ "title": "Toggle", "value": "toggle" }, { "title": "Work", "value": "work" }, { "title": "Personal", "value": "personal" }, { "title": "Default", "value": "default" }] }

# Optional parameters:
# @raycast.icon 💼

# Documentation:
# @raycast.description Sets the Hammerspoon work/personal mode, which the Claude and browser hotkeys and Choosy's default follow; Default goes back to the machine's own mode
# @raycast.author dwrdbg
# @raycast.authorURL https://raycast.com/dwrdbg

open -g "hammerspoon://mode?name=$1"
