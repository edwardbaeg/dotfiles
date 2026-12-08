#!/bin/bash

# Required parameters:
# @raycast.schemaVersion 1
# @raycast.title Zen
# @raycast.mode silent

# Optional parameters:
# @raycast.icon images/zen.png
# @raycast.argument1 { "type": "text", "placeholder": "URL or search", "optional": true }

# Documentation:
# @raycast.description Opens or focuses Zen; with input, opens it as an address or searches Google in Zen
# @raycast.author dwrdbg
# @raycast.authorURL https://raycast.com/dwrdbg

exec "$(dirname "$0")/lib/open-in-browser.sh" Zen "$1"
