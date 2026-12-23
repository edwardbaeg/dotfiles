# Logitech Options+ settings

How to read the current Options+ settings off this Mac, to keep the [Mouse section of the README](README.md#mouse) accurate.

## Where the settings live

- Options+ has no file export; the only backup is to a Logi account (Settings -> Backups)
- Local store: `~/Library/Application Support/LogiOptionsPlus/settings.db`
  - SQLite, one row in table `data`, column `file` holds a single JSON document
  - Don't commit the db or the raw JSON: it also holds device serials, host names, and account state
- Inside the JSON
  - `profile_keys`: list of profile ids; each `profile-<uuid>` key is one profile
  - The profile whose app is `APPLICATION_NAME_DESKTOP` is the global one; others are per-app and only list what they override
  - `applications.applications[]` maps a profile's `applicationId` to an app name
  - `assignments[]`: one entry per control, keyed by `slotId` (`<device model>_<control>`)

## Dump the mouse settings

Needs `sqlite3` and `jq`. Read-only, safe to run while Options+ is open.

```sh
DB="$HOME/Library/Application Support/LogiOptionsPlus/settings.db"
sqlite3 -readonly "$DB" "select file from data" | jq -r '
  (.applications.applications | map({(.applicationId): .name}) | add) as $apps
  | .[.profile_keys[]]
  | "", "## \($apps[.applicationId] // .applicationId)",
    ( .assignments[]
      | select((.slotId // "") | startswith("mx-master"))
      | .card as $c
      | (.slotId | sub("^[^_]*_"; "")) + ": " + (
          if $c.selectedNestedCard then
            $c.selectedNestedCard + " ("
            + ( $c.nestedCards[$c.selectedNestedCard].nestedCards | to_entries
                | map("\(.key)=\(.value.name | sub("ASSIGNMENT_NAME_"; ""))") | join(", ") )
            + ")"
          elif $c.macro.keystroke then
            "keystroke modifiers=\($c.macro.keystroke.modifiers) key=\($c.macro.keystroke.displayCharacter)"
          elif ($c.attribute | test("SETTINGS")) then
            ($c.mouseSettings // $c.mouseScrollWheelSettings // $c.mouseThumbWheelSettings | tojson)
          else
            ($c.name | sub("ASSIGNMENT_NAME_"; ""))
          end ) )'
```

For another device, change `mx-master` to its slot prefix; list the prefixes with:

```sh
sqlite3 -readonly "$DB" "select file from data" | jq -r '[.[.profile_keys[]].assignments[].slotId // empty | sub("_[^_]*$"; "")] | unique[]'
```

## Reading the output

| Slot | Control (MX Master 3S) |
| --- | --- |
| `c82` | Middle button (wheel click) |
| `c83` / `c86` | Back / forward side buttons |
| `c195` | Gesture button (thumb rest) |
| `c196` | Mode shift button (below the wheel) |
| `thumb_wheel_adapter` | Thumb wheel action |
| `mouse_settings` | Pointer speed |
| `mouse_scroll_wheel_settings` | Scroll direction, SmartShift |
| `mouse_thumb_wheel_settings` | Thumb wheel direction, smooth scrolling |

- Gesture buttons print the selected gesture set, then what each direction does
- Keystroke modifiers are USB HID usage ids: `224`/`228` ctrl, `225`/`229` shift, `226`/`230` alt, `227`/`231` cmd
- `pointerSpeed.value` is a raw value, not the percentage the app shows (`0.66` here while the app showed 83%); read pointer speed from the Point & Scroll tab instead

## Updating the README

Run the dump, compare it with the Mouse section of `README.md`, and edit the bullets that changed.
