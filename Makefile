# TODO: add marksman.toml
# NOTE: a downside to stowing a dir to a dir is that the contents of the dir are linked, not the dir itself. so new files are not tracked. A workaround to this would be to stow the containing dir. Eg, ~/.config/nvim instead of ~/nvim. But there are downsides to having hidden dirs.

.PHONY: all clean test stow-nvim stow-tmux stow-zsh stow-hammerspoon stow-wezterm stow-git stow-gh-dash stow-kitty stow-borders stow-bin stow-ghostty stow-herdr stow-lazygit stow-yazi stow-stylua stow-ccstatusline stow-kanata

all: stow-nvim stow-nvim-lazyvim stow-tmux stow-zsh stow-hammerspoon stow-wezterm stow-git stow-gh-dash stow-kitty stow-borders stow-bin stow-claude stow-ghostty stow-herdr stow-lazygit stow-yazi stow-stylua stow-ccstatusline stow-kanata

stow-nvim:
	mkdir -p ~/.config/nvim
	stow --verbose --restow -t ~/.config/nvim nvim

stow-nvim-lazyvim:
	mkdir -p ~/.config/nvim-lazyvim
	stow --verbose --restow -t ~/.config/nvim-lazyvim nvim-lazyvim

stow-tmux:
	stow --verbose --restow -t ~ tmux

stow-zsh:
	stow --verbose --restow -t ~ zsh

stow-hammerspoon:
	mkdir -p ~/.hammerspoon
	stow --verbose --restow -t ~/.hammerspoon hammerspoon

stow-wezterm:
	stow --verbose --restow -t ~ wezterm

stow-git:
	stow --verbose --restow -t ~ gitconfig

stow-gh-dash:
	stow --verbose --restow -t ~ gh-dash

stow-kitty:
	mkdir -p ~/.config/kitty
	stow --verbose --restow -t ~/.config/kitty kitty

stow-borders:
	mkdir -p ~/.config/borders
	stow --verbose --restow -t ~/.config/borders borders

stow-bin:
	mkdir -p ~/bin
	stow --verbose --restow -t ~/bin bin

stow-claude:
	mkdir -p ~/.claude/skills
	stow --verbose --restow -t ~/.claude claude

stow-ghostty:
	mkdir -p ~/.config/ghostty
	stow --verbose --restow -t ~/.config/ghostty ghostty

stow-herdr:
	mkdir -p ~/.config/herdr
	stow --verbose --restow -t ~/.config/herdr herdr

stow-lazygit:
	mkdir -p ~/.config/lazygit
	stow --verbose --restow -t ~/.config/lazygit lazygit

stow-yazi:
	mkdir -p ~/.config/yazi
	stow --verbose --restow -t ~/.config/yazi yazi

stow-stylua:
	stow --verbose --restow -t ~ stylua

stow-ccstatusline:
	mkdir -p ~/.config/ccstatusline
	stow --verbose --restow -t ~/.config/ccstatusline ccstatusline

stow-kanata:
	mkdir -p ~/.config/kanata
	stow --verbose --restow -t ~/.config/kanata kanata

test:
	@echo "No tests defined."
