#!/bin/bash

# Required parameters:
# @raycast.schemaVersion 1
# @raycast.title Arc
# @raycast.mode silent

# Optional parameters:
# @raycast.icon images/arc.png
# @raycast.argument1 { "type": "text", "placeholder": "URL or search", "optional": true }

# Documentation:
# @raycast.description Opens or focuses Arc; with input, opens it as an address or searches Google in Arc
# @raycast.author dwrdbg
# @raycast.authorURL https://raycast.com/dwrdbg

exec "$(dirname "$0")/lib/open-in-browser.sh" Arc "$1"
