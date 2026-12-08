#!/bin/bash
# Usage: open-in-browser.sh <App> [input]
# No input focuses the app. A URL, bare domain, localhost or IP opens as an
# address; anything else becomes a Google search.

shopt -s nocasematch

urlencode() {
	local LC_ALL=C s="$1" out="" c i byte
	for ((i = 0; i < ${#s}; i++)); do
		c="${s:i:1}"
		case "$c" in
		[a-zA-Z0-9.~_-]) out+="$c" ;;
		' ') out+='+' ;;
		*)
			printf -v byte '%d' "'$c"
			# Bytes above 0x7F come back negative
			out+=$(printf '%%%02X' $((byte & 255)))
			;;
		esac
	done
	printf '%s' "$out"
}

app="$1"
input="$2"
input="${input#"${input%%[![:space:]]*}"}"
input="${input%"${input##*[![:space:]]}"}"

if [[ -z "$input" ]]; then
	open -a "$app"
	exit
fi

has_scheme='^([a-z][a-z0-9+.-]*://|about:)'
local_host='^(localhost|[0-9]{1,3}(\.[0-9]{1,3}){3})(:[0-9]+)?([/?#].*)?$'
domain='^([a-z0-9-]+\.)+[a-z]{2,}(:[0-9]+)?([/?#].*)?$'

if [[ "$input" =~ $has_scheme ]]; then
	url="$input"
elif [[ "$input" =~ $local_host ]]; then
	url="http://$input"
elif [[ "$input" =~ $domain ]]; then
	url="https://$input"
else
	url="https://www.google.com/search?q=$(urlencode "$input")"
fi

# Arc opens this in a Little Arc popup. To force a tab in the main window instead:
#   osascript -e "tell application \"Arc\" to tell front window to make new tab with properties {URL:\"$url\"}" >/dev/null
#   open -a Arc
# (>/dev/null stops silent mode showing the returned tab as a HUD; open -a focuses
# Arc because AppleScript's activate is refused from the background)
open -a "$app" "$url"
