# Various shell functions

# Source utility functions
source "$(dirname "${BASH_SOURCE[0]:-$0}")/utils.sh"

# -- fzf functions

# fuzzy search git branches
# checkout git branch (including remote branches), sorted by most recent commit, limit 30 last branches
# https://github.com/junegunn/fzf/wiki/examples#git
alias gcof="fuzzy_git_checkout"
alias fgco="fuzzy_git_checkout"
function fuzzy_git_checkout() {
	local branches branch
	branches=$(git for-each-ref --count=30 --sort=-committerdate refs/heads/ --format="%(refname:short)") &&
		branch=$(echo "$branches" |
			fzf -d $((2 + $(wc -l <<<"$branches"))) +m --query="$1") &&
		local target_branch
	target_branch=$(echo "$branch" | sed "s/.* //" | sed "s#remotes/[^/]*/##")
	local command="git checkout $target_branch"
	print "$command"
	print -s "$command"
	eval "$command"
}

# [FUZZY PATTERN] - Open the selected file with the default editor
#   - Bypass fuzzy finder if there's only one match (--select-1)
#   - Exit if there's no match (--exit-0)
#   https://github.com/junegunn/fzf/wiki/Examples#opening-files
alias vp="vim_files"
function vim_files() {
	local IFS=$'\n'
	files=($(fzf --query="$1" --multi --select-1 --exit-0 --preview 'bat --color=always {}' --preview-window '~3'))
	IFS=' '
	[[ -n "$files" ]] && {
		local command="${EDITOR:-nvim}"
		for file in "${files[@]}"; do
			# Escape spaces in filename for display command
			local escaped_file="${file// /\\ }"
			command+=" $escaped_file"
		done
		print "$command"
		print -s "$command"
		eval "$command"
	}
}

# https://github.com/junegunn/fzf/issues/2789#issuecomment-2196524694
alias vg="vim_grep"
function vim_grep {
	local IFS=$'\n'
	local results
	results=($(command rg --hidden --color=always --line-number --no-heading --smart-case "${*:-}" |
		command fzf -d':' --ansi --multi \
			--preview "command bat -p --color=always {1} --highlight-line {2}" \
			--preview-window "~8,+{2}-5" |
		awk -F':' '{print $1 " +" $2}'))
	IFS=' '

	if [[ ${#results[@]} -gt 0 ]]; then
		local command="${EDITOR:-nvim}"
		for result in "${results[@]}"; do
			# Split on the last space to separate filename from +linenumber
			local filename="${result% +*}"
			local linenum="${result##* +}"
			# Escape spaces in filename for display command
			local escaped_filename="${filename// /\\ }"
			command+=" $escaped_filename +$linenum"
		done
		print "$command"
		print -s "$command"
		eval "$command"
	fi
}

# List tmux sessions, filter with fzf, and attach to the selected session
# TODO: add the ability to create a session if there is no match in fzf
alias ta="tmux_attach"
function tmux_attach() {
	selected_session=$(tmux ls | fzf --height 40% --reverse --border --header "Select a tmux session")

	if [[ -n "$selected_session" ]]; then
		session_name=$(echo "$selected_session" | cut -d: -f1)

		if [[ -n "$TMUX" ]]; then
			local command="tmux switch-client -t $session_name"
		else
			local command="tmux attach-session -t $session_name"
		fi

		print "$command"
		print -s "$command"
		eval $command
	else
		echo "Exit: No session selected."
	fi
}

# Fuzzy picker for tmuxp files
alias tp="fuzzy_tmuxp_picker"
alias tmuxpf="fuzzy_tmuxp_picker"
alias ftmuxp="fuzzy_tmuxp_picker"

function fuzzy_tmuxp_picker() {
	local IFS=$'\n'
	local files
	files=($(fd --type f --glob '*.yaml' ~/dev/dotfiles/tmux/tmuxp |
		fzf --prompt="tmuxp > " --height=40% --border --multi \
			--preview="head -40 {}" --preview-window=right:40%))
	IFS=' '

	if [[ ${#files[@]} -gt 0 ]]; then
		for file in "${files[@]}"; do
			local command="tmuxp load \"$file\""
			print "$command"
			print -s "$command"
			eval "$command"
		done
	else
		echo "Exit: No file selected."
	fi
}

alias nsf="fuzzy_npm_run_script"
alias fns="fuzzy_npm_run_script"
function fuzzy_npm_run_script() {
	if cat package.json >/dev/null 2>&1; then
		# --tiebreak=begin to put higher score for matches at the beginning of the line
		# TODO: update preview to match on matches closer to beginning of the line
		# --expect=ctrl-e allows alternate key to put command in CLI for editing
		output=$(jq .scripts package.json | sed '1d;$d' | fzf --height 40% --tiebreak=begin --prompt="npm run > " --header="Enter=run, Ctrl-E=edit" --expect=ctrl-e)

		# First line is the key pressed, second line is the selection
		key=$(echo "$output" | head -1)
		scripts=$(echo "$output" | tail -1)

		if [[ -n $scripts ]]; then
			# Extract script name and remove all whitespace and quotes
			script_name=$(echo $scripts | awk -F ': ' '{gsub(/[" ]/, "", $1); print $1}' | tr -d '[:space:]')
			command="npm run $script_name"

			if [[ $key == "ctrl-e" ]]; then
				# Put command in CLI buffer for editing
				print -z "$command"
			else
				# Add command to history and execute it
				print "$command"
				print -s "$command"
				eval "$command"
			fi
		else
			echo "Exit: No script selected."
		fi
	else
		echo "Error: No package.json."
	fi
}

alias npf="fuzzy_npm_package"
alias fnp="fuzzy_npm_package"
function fuzzy_npm_package() {
	if cat package.json >/dev/null 2>&1; then
		# Extract both dependencies and devDependencies, format as "package: version"
		packages=$(jq -r '(.dependencies // {}) + (.devDependencies // {}) | to_entries[] | "\(.key): \(.value)"' package.json |
			fzf --height 40% --prompt="Package > " --header="Search for a package")

		if [[ -n $packages ]]; then
			echo "$packages"
		else
			echo "Exit: No package selected." >&2
		fi
	else
		echo "Error: No package.json." >&2
	fi
}

# Fuzzy picker for shell history removal
alias histf="fuzzy_history_removal"
alias fhist="fuzzy_history_removal"
function fuzzy_history_removal() {
	local history_count=25
	local selected_lines
	selected_lines=($(tail -$history_count ~/.zsh_history | nl -b a | sort -nr |
		fzf --multi --prompt="History > " --header="Select lines to remove (Tab for multi-select)" \
			--preview="echo {}" --preview-window="down:3:wrap" |
		awk '{print $1}'))

	if [[ ${#selected_lines[@]} -gt 0 ]]; then
		# Get total number of lines in history file
		local total_lines=$(wc -l <~/.zsh_history)

		# Convert relative line numbers to absolute line numbers
		local absolute_lines=()
		for rel_line in "${selected_lines[@]}"; do
			local abs_line=$((total_lines - history_count + rel_line))
			absolute_lines+=($abs_line)
		done

		# Use the remove_lines_from_file function
		remove_lines_from_file ~/.zsh_history "${absolute_lines[@]}"
	else
		echo "Exit: No lines selected."
	fi
}

# List yt-dlp formats for a url, pick one with fzf, and download it
# Tab to multi-select a video and an audio format to merge them (eg 137 + 140)
function yt() {
	local url="$1"
	if [[ -z "$url" ]]; then
		echo "Usage: yt <url>"
		return 1
	fi

	local formats selected format_ids
	# strip yt-dlp log lines, keep only the format table (header row onward)
	formats=$(yt-dlp -F "$url" | sed -n '/^ID/,$p')
	if [[ -z "$formats" ]]; then
		echo "Error: no formats found."
		return 1
	fi

	selected=$(echo "$formats" | fzf --multi --header-lines=2 --reverse \
		--prompt="format > " --header="Enter=download, Tab=multi-select to merge video+audio")
	if [[ -z "$selected" ]]; then
		echo "Exit: No format selected."
		return 1
	fi

	# if a single video-only or audio-only format was picked, offer the complement to merge
	if [[ $(echo "$selected" | wc -l) -eq 1 ]]; then
		local complement=""
		if echo "$selected" | grep -q "video only"; then
			complement=$(echo "$formats" | grep "audio only")
		elif echo "$selected" | grep -q "audio only"; then
			complement=$(echo "$formats" | grep "video only")
		fi

		if [[ -n "$complement" ]]; then
			local table_header second
			table_header=$(echo "$formats" | head -2)
			second=$(printf '%s\n%s\n' "$table_header" "$complement" | fzf --header-lines=2 --reverse \
				--prompt="merge with > " --header="Enter=merge, Esc=download alone")
			[[ -n "$second" ]] && selected=$(printf '%s\n%s\n' "$selected" "$second")
		fi
	fi

	# join ids with '+' so a video+audio pair gets merged by yt-dlp
	format_ids=$(echo "$selected" | awk '{print $1}' | paste -sd '+' -)

	local command="yt-dlp -f \"$format_ids\" \"$url\""
	print "$command"
	print -s "$command"
	eval "$command"
}

# -- git
# delete branches merged into master
alias gbdm="git_branch_delete_merged"
function git_branch_delete_merged() {
	git checkout -q master
	git for-each-ref refs/heads/ "--format=%(refname:short)" | while read -r branch; do
		mergeBase=$(git merge-base master "$branch")
		if [[ $(git cherry master "$(git commit-tree "$(git rev-parse "$branch^{tree}")" -p "$mergeBase" -m _)") == "-"* ]]; then
			git branch -D "$branch"
		fi
	done
}

# open file with merge conflicts
alias vmc="vim_merge_conflicts"
function vim_merge_conflicts() {
	git diff --name-only --diff-filter=U | xargs $EDITOR
}

# open all files with changes as buffers
alias vgd="vim_git_dirty"
alias vdc="vim_git_dirty" # vim dirty changes
function vim_git_dirty() {
	local root files
	# resolve repo root so paths work from any subdirectory
	root=$(git rev-parse --show-toplevel) || return 1
	# porcelain format: "XY filename" — skip lines with D in status (deleted files), prefix remainder with root
	files=($(git status --porcelain | awk -v root="$root" '$1 !~ /D/ {print root "/" $NF}'))
	[[ ${#files[@]} -gt 0 ]] && ${EDITOR:-nvim} "${files[@]}"
}

# open dirty files in nvim quickfix list, each at its first changed line
alias vgdq="vim_git_dirty_qf"
function vim_git_dirty_qf() {
	local root
	root=$(git rev-parse --show-toplevel) || return 1

	local tmpfile
	tmpfile=$(mktemp /tmp/nvim_qf.XXXXXX)

	while IFS= read -r line; do
		local xy="${line:0:2}" # two-char porcelain status: index + worktree
		local file="${line:3}" # filename starts at char 4 (after "XY ")

		# skip deleted files
		[[ "$xy" =~ D ]] && continue

		local abs="$root/$file"

		# untracked directory — expand to individual files
		if [[ "$xy" == "??" && "$file" == */ ]]; then
			while IFS= read -r f; do
				printf '%s:1:1:\n' "$f" >>"$tmpfile"
			done < <(find "$abs" -type f | sort)
			continue
		fi

		local lnum=1

		# untracked files (??) have no diff — use line 1
		# for all others, parse the first @@ hunk header to find the first changed line
		if [[ "$xy" != "??" ]]; then
			local first
			# --unified=0 suppresses context lines so the @@ header is easier to parse
			# hunk header format: "@@ -old +new,count @@" — extract the new-file line number
			first=$(git diff HEAD --unified=0 -- "$abs" | awk '/^@@/{gsub(/.*\+/,""); gsub(/[^0-9].*/,""); print; exit}')
			[[ -n "$first" ]] && lnum=$first
		fi

		printf '%s:%s:1:\n' "$abs" "$lnum" >>"$tmpfile"
	done < <(git status --porcelain)

	if [[ -s "$tmpfile" ]]; then
		nvim -q "$tmpfile" -c "copen"
	else
		echo "No dirty files."
	fi

	rm -f "$tmpfile"
}

# -- other functions

# use bunx if bun is available, otherwise fallback to npx
function npx() {
	if command -v bun &>/dev/null; then
		echo "using bunx"
		command bunx "$@"
	else
		command npx "$@"
	fi
}

# alias for npm leaves to list globally installed packages
function npm() {
	if [[ "$*" == "leaves" ]] || [[ "$*" == "ls" ]]; then
		command npm -g ls --depth=0
	else
		command npm "$@"
	fi
}

# to create cht.sh curl commands
function cht() {
	local query

	if [[ $# -eq 1 ]]; then
		query=$1

		echo "cht.sh/${query}"
		curl "cht.sh/${query}"
	else
		local token
		token=$(echo "$1" | cut -d' ' -f1)
		query=$(echo "$*" | cut -d' ' -f2- | sed 's/ /+/g')

		echo "cht.sh/$token/$query"
		curl "cht.sh/$token/$query"
	fi
}

function wttr() {
	if [[ $# -eq 0 ]]; then
		curl "v2d.wttr.in/"
	else
		local location
		location=$(echo "$@" | tr ' ' '+')
		curl -s "v2d.wttr.in/$location"
	fi
}

# Force pushes use --force-with-lease so they can't overwrite commits pushed since the last fetch;
# `command git push --force` still does a plain force push
function git() {
	local args=() arg subcommand_seen=false in_push=false expect_value=false rewritten=false
	for arg in "$@"; do
		if $expect_value; then
			args+=("$arg")
			expect_value=false
			continue
		fi
		if ! $subcommand_seen; then
			case "$arg" in
			-C | -c | --git-dir | --work-tree | --namespace) expect_value=true ;;
			-*) ;;
			push) subcommand_seen=true in_push=true ;;
			*) subcommand_seen=true ;;
			esac
		elif $in_push; then
			case "$arg" in
			--) in_push=false ;;
			--force)
				arg=--force-with-lease
				rewritten=true
				;;
			-o | --push-option | --repo | --receive-pack | --exec) expect_value=true ;;
			-*)
				# Bundled short flags like -uf; only flags that take no value can be bundled with f
				if [[ "$arg" =~ ^-[46dnquv]*f[46dnquvf]*$ ]]; then
					[[ "${arg//f/}" != "-" ]] && args+=("${arg//f/}")
					arg=--force-with-lease
					rewritten=true
				fi
				;;
			esac
		fi
		args+=("$arg")
	done
	$rewritten && echo "git: using --force-with-lease instead of --force" >&2
	command git "${args[@]}"
}

# always pipe brew leaves to fzf
function brew() {
	if [[ "$*" == "leaves" ]]; then
		echo "piping result to fzf"
		command brew leaves | fzf
	else
		command brew "$@"
	fi
}

# print all aliases defined in this functions file
alias fa="function_aliases"
function function_aliases() {
	local functions_file="${BASH_SOURCE[0]:-$HOME/dev/dotfiles/zsh/zsh/functions.sh}"
	echo "Aliases defined in functions.sh:"
	echo "=============================="
	grep -n "^alias " "$functions_file" | while IFS=':' read -r line_num alias_line; do
		# Extract alias name and command
		alias_name=$(echo "$alias_line" | sed 's/alias \([^=]*\)=.*/\1/')
		alias_command=$(echo "$alias_line" | sed 's/alias [^=]*="\?\([^"]*\)"\?/\1/')
		printf "%-15s -> %s (line %s)\n" "$alias_name" "$alias_command" "$line_num"
	done
}

alias vz="zsh_files"
function zsh_files() {
	fuzzy_files_in_dir ~/dev/dotfiles/zsh --query "$1"
}

alias vh="hammerspoon_files"
function hammerspoon_files() {
	fuzzy_files_in_dir ~/dev/dotfiles/hammerspoon --query "$1" --ignore-directory "Spoons"
}

alias ev="nvim_files"
function nvim_files() {
	fuzzy_files_in_dir ~/dev/dotfiles/nvim/lua --query "$1" --ignore-file ".DS_Store"
}
