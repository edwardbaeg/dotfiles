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

input="$1"
input="${input#"${input%%[![:space:]]*}"}"
input="${input%"${input##*[![:space:]]}"}"

if [[ -z "$input" ]]; then
	open -a Zen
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

open -a Zen "$url"
