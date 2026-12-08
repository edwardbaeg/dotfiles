#!/bin/bash

# Required parameters:
# @raycast.schemaVersion 1
# @raycast.title Safari
# @raycast.mode silent

# Optional parameters:
# @raycast.icon images/safari.png
# @raycast.argument1 { "type": "text", "placeholder": "URL or search", "optional": true }

# Documentation:
# @raycast.description Opens or focuses Safari; with input, opens it as an address or searches Google in Safari
# @raycast.author dwrdbg
# @raycast.authorURL https://raycast.com/dwrdbg

exec "$(dirname "$0")/lib/open-in-browser.sh" Safari "$1"
