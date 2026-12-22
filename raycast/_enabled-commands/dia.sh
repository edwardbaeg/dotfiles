#!/bin/bash

# Required parameters:
# @raycast.schemaVersion 1
# @raycast.title Dia
# @raycast.mode silent

# Optional parameters:
# @raycast.icon images/dia.png
# @raycast.argument1 { "type": "text", "placeholder": "URL or search", "optional": true }

# Documentation:
# @raycast.description Opens or focuses Dia; with input, opens it as an address or searches Google in Dia
# @raycast.author dwrdbg
# @raycast.authorURL https://raycast.com/dwrdbg

exec "$(dirname "$0")/lib/open-in-browser.sh" Dia "$1"
