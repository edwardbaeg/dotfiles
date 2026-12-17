#!/usr/bin/env zsh
# TODO: convert most of file to bash, for linter support

# setup direnv
if command -v direnv >/dev/null 2>&1; then
    emulate zsh -c "$(direnv export zsh)"
    eval "$(direnv hook zsh)"
fi

# -- Environment ---------------------------------------------------------------
# everything above the CLAUDECODE return is shared with Claude Code's Bash tool

# Use nvim as default editor
export EDITOR=nvim
export VISUAL=nvim

# change default config directory for MacOS
export XDG_CONFIG_HOME="$HOME/.config"

# -- Path
# Add custom programs
export PATH=~/bin:$PATH
export PATH=~/.local/bin:$PATH

# Emacs
export PATH="$HOME/.emacs.d/bin:$PATH"

# Add go packages to path
export GOPATH=$HOME/go
export PATH=$PATH:$GOPATH/bin

# Add homebrew's sbin to path
# export PATH="/usr/local/sbin:$PATH"
export PATH=$HOME/bin:/opt/homebrew/bin:/usr/local/bin:$PATH

# Add python to path
export PATH=$PATH:/$HOME/Library/Python/3.9/bin

# Add deno to path
export DENO_INSTALL="$HOME/.deno"
export PATH="$DENO_INSTALL/bin:$PATH"

# VeraCrypt CLI (lives inside the app bundle)
export PATH="$PATH:/Applications/VeraCrypt.app/Contents/MacOS"

# asdf
# add shims directory to path
export PATH="${ASDF_DATA_DIR:-$HOME/.asdf}/shims:$PATH"

export PATH=$PATH:$HOME/.spicetify

# bun
export BUN_INSTALL="$HOME/.bun"
export PATH="$BUN_INSTALL/bin:$PATH"

# I think this is for claude-code
export PATH="$PATH:$HOME/.local/bin"

# source ~/.env if it exists
[ -f "$HOME/.env" ] && source "$HOME/.env"

# start claude sessions with playwright debugging port for QA testing
export PLAYWRIGHT_MCP_CONFIG="$HOME/.claude/playwright-mcp.json"

# -- Claude Code ---------------------------------------------------------------
# Claude Code runs this file once per session (CLAUDECODE=1) and replays a snapshot of the result
# before every Bash tool command. The prompt, plugins, aliases and fzf below are interactive-only,
# and would bloat that snapshot or change what commands do, so stop here
if [[ -n $CLAUDECODE ]]; then
    # shims resolve the tool version per directory; hook mode freezes it at the session's start dir
    eval "$(mise activate zsh --shims)"
    return
fi

# -- Private -------------------------------------------------------------------
if [[ -f "$HOME/zsh-private/init.zsh" ]]; then
    source "$HOME/zsh-private/init.zsh"
fi

# -- Instant prompt ------------------------------------------------------------
# Enable Powerlevel10k instant prompt. Should stay close to the top of ~/.zshrc.
# Initialization code that may require console input (password prompts, [y/n]
# confirmations, etc.) must go above this block; everything else may go below.
if [[ -r "${XDG_CACHE_HOME:-$HOME/.cache}/p10k-instant-prompt-${(%):-%n}.zsh" ]]; then
    source "${XDG_CACHE_HOME:-$HOME/.cache}/p10k-instant-prompt-${(%):-%n}.zsh"
fi

# -- Core ----------------------------------------------------------------------
# GITSTATUS_LOG_LEVEL=DEBUG

# Improve colors; not inside tmux, which gives panes TERM=tmux-256color (default-terminal)
[[ -z $TMUX ]] && export TERM="xterm-256color"

# -- History
# Share history
setopt inc_append_history
setopt hist_ignore_dups
setopt share_history

HISTFILE=~/.zsh_history
HISTSIZE=100000
SAVEhist=100000
setopt appendhistory

# -- Zsh specific
# In normal mode, use `v` to open command in editor
autoload edit-command-line
zle -N edit-command-line
bindkey -M vicmd v edit-command-line

# Key bindings
set -o ignoreeof # disable ctr-d from exiting shell, used with tmux

# Configure completions with zsh from `brew zsh-completions`
# This must be called before compinit and oh-my-zsh.sh
if type brew &>/dev/null; then
    FPATH=/opt/homebrew/share/zsh/site-functions:$FPATH
    # below is slower- it spawns a new process
    # FPATH=$(brew --prefix)/share/zsh/site-functions:$FPATH

    autoload -Uz compinit
    # compinit
fi

# -- Pager
# Improve less
export LESS="$LESS -FRXK"

# -- Misc
# Don't automatically load ranger rc to prevent loading it twice
# TODO: make conditional for if the rc already exists
export RANGER_LOAD_DEFAULT_RC=FALSE

# Don't automatically set terminal title, for tmux, required by tmuxp
export DISABLE_AUTO_TITLE='true'

# -- Plugins -----------------------------------------------------------

# Load zgen
# https://github.com/tarjoilija/zgen | git clone https://github.com/tarjoilija/zgen.git "${HOME}/.zgen"
# Usage:
# - zgen reset - run after removing or adding plugins, then source
# - zgen update - update all plugins
source "${HOME}/.zgen/zgen.zsh"

# If the init script doesn't exist
if ! zgen saved; then

    # load oh-my-zsh first
    zgen oh-my-zsh

    zgen oh-my-zsh plugins/git # adds git aliases
    # zgen oh-my-zsh plugins/vi-mode
    zgen oh-my-zsh plugins/colored-man-pages
    # zgen oh-my-zsh plugins/tmux
    zgen oh-my-zsh plugins/alias-finder # says if command has an alias
    zgen oh-my-zsh plugins/asdf         # add asdf completion
    zgen oh-my-zsh plugins/globalias    # type space to expand aliases

    # zgen load Aloxaf/fzf-tab # doesn't appear to work with zgen
    zgen load zdharma-continuum/fast-syntax-highlighting
    zgen load zsh-users/zsh-autosuggestions
    # zgen load agkozak/zsh-z # directory jumper
    # zgen load changyuheng/fz # add fuzzy search for z
    zgen load jeffreytse/zsh-vi-mode # better vi mode

    # zgen oh-my-zsh themes/sorin
    zgen load romkatv/powerlevel10k powerlevel10k
    # zgen load paulirish/git-open

    # generate the init script from plugins above
    zgen save
fi

# Configure zsh-vi-mode
# NOTE: use `vv` to edit in vim
ZVM_INSERT_MODE_CURSOR=$ZVM_CURSOR_USER_DEFAULT
ZVM_NORMAL_MODE_CURSOR=$ZVM_CURSOR_BLINKING_BLOCK # show blinking cursor in normal mode
ZVM_LINE_INIT_MODE=$ZVM_MODE_INSERT               # always start in insert mode (default is ZVM_MODE_LAST)

# Configure alias-finder
zstyle ':omz:plugins:alias-finder' autoload yes # disabled by default
zstyle ':omz:plugins:alias-finder' longer yes   # disabled by default
zstyle ':omz:plugins:alias-finder' exact yes    # disabled by default
zstyle ':omz:plugins:alias-finder' cheaper yes  # disabled by default

alias sz="exec zsh" # do not source .zshrc
# -- Aliases -------------------------------------------------------------------
if [[ -f "$HOME/zsh/aliases.sh" ]]; then
    source "$HOME/zsh/aliases.sh"
fi

# -- Functions -----------------------------------------------------------------
if [[ -f "$HOME/zsh/functions.sh" ]]; then
    source "$HOME/zsh/functions.sh"
fi

# -- Neovim stuffs -------------------------------------------------

# Use Neovim as manpager
export MANPAGER='nvim +Man!'
# export MANPAGER="nvim --cmd 'let g:disable_plugins=1' +Man!"

alias nvim_no_plugins="nvim +'let g:disable_plugins=1'"

# -- Alternate nvim configurations
# https://michaeluloth.com/neovim-switch-configs/
alias vlazy='NVIM_APPNAME=nvim-lazyvim nvim' # LazyVim

## fuzzy finder for launching nvim configs
alias vf="vim_fuzzy"
function vim_fuzzy() {
    # Assumes all configs exist in directories named ~/.config/nvim-*
    local config=$(fd --max-depth 1 --glob 'nvim*' ~/.config | fzf --prompt="Neovim Configs > " --height=~50% --layout=reverse --border --exit-0)

    # If I exit fzf without selecting a config, don't open nvim
    [[ -z $config ]] && echo "No config selected" && return

    # Open Neovim with the selected config
    NVIM_APPNAME=$(basename $config) nvim $@
}

# -- Post install --------------------------------------------------------------

# fix setting fzf keymaps after zsh-vi-mode
# https://github.com/jeffreytse/zsh-vi-mode/issues/4
function zvm_after_init() {
    # whence, not $+commands: the command hash isn't populated yet when zsh-vi-mode runs this
    whence -p fzf >/dev/null && source <(fzf --zsh)

    # a missing fzf or a clobbered binding silently falls back to zsh's own history search
    if [[ $(bindkey '^R') != *fzf-history-widget ]]; then
        print -P "%F{yellow}warning:%f Ctrl-R is not using fzf ($(bindkey '^R')). Is fzf installed? (brew install fzf)"
    fi
}

# Use rg for fzf
# FZF_DEFAULT_COMMAND='rg -g ""'
# export FZF_DEFAULT_COMMAND='rg --files --ignore'
export FZF_DEFAULT_COMMAND='rg --hidden -l --files --ignore' # include hidden files

export FZF_DEFAULT_OPTS='
--layout=reverse
--height=50%
'

# mysql
# export PATH="/usr/local/opt/mysql@5.7/bin:$PATH"

# p10k
# To customize prompt, run `p10k configure` or edit ~/.p10k.zsh.
[[ ! -f ~/.p10k.zsh ]] || source ~/.p10k.zsh

# setup zoxide completions. must be called after compinit
eval "$(zoxide init zsh)"

# To install shell completions, add this to your profile:
if command -v ngrok &>/dev/null; then
    eval "$(ngrok completion)"
fi

# run this command to add awscli autocompletion
# complete -C aws_completer aws

# -- NOTES ---------------------------------------------------------------
# Run the following to benchmark shell boot times
# for i in $(seq 1 10); do /usr/bin/time $SHELL -i -c exit; done

# bun completions
[ -s "$HOME/.bun/_bun" ] && source "$HOME/.bun/_bun"

eval "$(mise activate zsh)"

# >>> claude-multiprofile >>>
# Managed by claude-multiprofile. Edits inside this block may be overwritten.
# Run `claude-multiprofile list` to see what's configured.
# updated 2026-11-23T19:11:18.321Z

alias claude-personal='CLAUDE_CONFIG_DIR="/Users/edwardbaeg/.claude-personal" claude'

# <<< claude-multiprofile <<<
