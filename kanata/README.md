# Kanata

This is a powerful keyboard remapper.

Configuration: [kanata.kbd](kanata.kbd) (documented at the top of the file)

## MacOS setup

- install with brew `brew install kanata`
- install driver, one of:
  - Karabiner Elements, which bundles it. Disable Devices -> Modify events for keyboards kanata should handle, otherwise kanata can't grab them
  - standalone https://github.com/pqrs-org/Karabiner-DriverKit-VirtualHIDDevice
    - needs its daemon set up separately, see https://github.com/jtroo/kanata/blob/main/docs/setup-macos.md
  - driver version needs to match kanata, check the release notes. kanata 1.13.0 lists driver 8.0.0, works with 8.9.0 (Karabiner Elements 17.0.0)
- stow config with `make stow-kanata`, brew service reads `~/.config/kanata/kanata.kbd`
- start service (also starts at boot) `sudo brew services start kanata`
- add to privacy and security -> input monitoring and accessibility
  - accessibility is called "System & App Protection Override" on macOS 27
  - if kanata isn't listed, drag it in from finder: `open -R "$(readlink -f /opt/homebrew/bin/kanata)"`
  - service retries every ~10s, no need to restart it

### After upgrading

- if remaps stop working, remove and re-add kanata in both permission lists, even if it still shows as on
  - macOS can treat the new version as a different app

## Usage

- reload config: hold `z`, press `r`
- restart (needed for `defcfg` changes): `sudo launchctl kickstart -k system/sh.brew.kanata`
- stop until next boot: `sudo launchctl bootout system/sh.brew.kanata`
  - start again: `sudo launchctl bootstrap system /Library/LaunchDaemons/sh.brew.kanata.plist`
- stop and disable at boot: `sudo brew services stop kanata`
- check config: `kanata --check --cfg ~/.config/kanata/kanata.kbd`
- list keyboards: `kanata --list`
- logs: `tail -f /opt/homebrew/var/log/kanata.log`
- force quit: physical `lctl` + `space` + `esc`, service restarts it after ~10s
- run in a terminal: stop the service, then `sudo kanata --cfg ~/.config/kanata/kanata.kbd`

## Configuration notes

- issue with media/special keys, resolved in configuration
  - https://github.com/jtroo/kanata/issues/1141#issuecomment-2231437088

## TODO

- add layer for special characters
