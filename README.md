# Split View Pin for Zen Browser

Pin a split view panel so it stays visible while you switch tabs. Whatever tab you open shows up right next to it, which is handy for keeping a chat, notes or docs on screen while you work in other tabs.

![Pinning a split view panel and switching tabs](https://raw.githubusercontent.com/Amoralchik/desktop/pr-media/split-view-pin/demo.gif)

## Features

- A 📌 **pin** button on every split view panel: hover the dots in the panel's corner (Zen 1.26+), or use the panel header (older versions). On 1.26+ it's also in the panel's layout menu.
- **Ctrl+Alt+P** (Cmd+Option+P on macOS) pins the current tab, or unpins and keeps the split.
- Right-click any tab → **Pin as Split View Panel**. No split needed first: it opens next to the tab you're on, or next to the next tab you open.
- While a panel is pinned, the tab you open appears next to it. The pinned panel keeps its side, size and direction, and new panels show up in place without animating.
- In the sidebar, the pinned tab joins the tab you're on as a normal split group, with a small pin badge. The previous tab goes back to its own row, so the list doesn't shift.
- Pin the other panel to move the pin; the split stays.
- Click the pin on the pinned panel to **Unpin and Keep Split** or **Unpin and Split Out**.
- *Add Split View* / *New Empty Split* still work while a tab is pinned.
- Closing the other tab keeps the pin; closing the pinned tab removes it.

## Installation

This is a JavaScript mod: it needs a loader that can run scripts in the browser UI. Zen's built-in mod store only supports CSS, so use **Sine** (recommended) or **fx-autoconfig**.

> [!WARNING]
> JS mods run with full browser privileges. Only install scripts you trust, and read the code first. This one is a single file: [`split-view-pin.uc.js`](split-view-pin.uc.js).

### With Sine (recommended)

1. Install [Sine](https://github.com/CosmoCreeper/Sine) with its installer from the [latest release](https://github.com/CosmoCreeper/Sine/releases/latest), then restart Zen.
2. Open **Settings → Sine Mods**, open Sine's settings and turn on installing JS mods from unofficial sources.
3. In the box under the marketplace, enter `Amoralchik/zen-split-view-pin` and install it.
4. Restart Zen.

### With fx-autoconfig

1. Set up [fx-autoconfig](https://github.com/MrOtherGuy/fx-autoconfig) for Zen.
2. Copy `split-view-pin.uc.js` into `<your Zen profile>/chrome/JS/`.
3. Add the contents of `chrome.css` to `<your Zen profile>/chrome/userChrome.css`.
4. Clear the startup cache (`about:support` → *Clear startup cache*) and restart Zen.

You can find your profile folder under `about:profiles`.

## Notes and limitations

- Tested on Zen 1.27.1b. Zen 1.26 and newer need v0.2.0 or later of this mod. The mod hooks into Zen's internal split view code (`gZenViewSplitter`), so a Zen update can break it. If the mod can't start, it shows a notification and leaves Zen unchanged. In that case, check for an update or [open an issue](https://github.com/Amoralchik/zen-split-view-pin/issues).
- One pinned tab at a time.
- The pin isn't remembered after a restart. A pinned pair comes back as a regular split view.
- In the sidebar, the pair isn't grouped when one tab is an Essential, a live folder item, or when a pinned tab is paired with an unpinned one. It still works on screen.

## Development

`test/make_mod_test_build.py` makes a throwaway copy of your installed Zen that loads the mod straight from this folder, with its own profile, so your real browser isn't touched. `test/run-mod-test.cmd` starts it. `test/run_selftest.py` runs the automatic tests from `test/selftest.js` in headless browsers with temporary profiles. After a Zen update, run `make_mod_test_build.py` again first.

This started as a proposal for Zen itself ([PR](https://github.com/zen-browser/desktop/pull/16736), [discussion](https://github.com/zen-browser/desktop/discussions/4821)). The team decided not to add it to the browser, so it lives on as a mod.

## License

[MPL-2.0](LICENSE), same as Zen Browser.
