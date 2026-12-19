# CopyRight+: Enable Right Click & Copy

A lightweight, zero-build Chrome Manifest V3 extension that restores text selection, copying, and right-click context menus on restricted websites.

Available on the [Chrome Web Store](https://chrome.google.com/webstore/detail/copyright%20-enable-right-c/pkoccklolohdacbfooifnpebakpbeipc) & [Microsoft Edge Add-ons](https://microsoftedge.microsoft.com/addons/detail/copyright-enable-copy-/inmkjedjdhgpknjogbjomhnbgdccckkg).

![Extension Preview](https://github.com/TechnoMare/Enable-Copy/assets/96228020/2d067cd2-d38a-4049-99fc-9526f09e76e7)

## Features

- **Enable Copy**: Restores selection and clipboard actions on the main page (`user-select: text`, inline handler reset, capture-phase propagation control for `copy`, `cut`, `paste`, `select`, `selectstart`) while minimizing interference with normal page interactions.
- **CopyRight+ Mode (Absolute Mode)**: Stronger unlock across the main page and all `iframe`s by intercepting additional mouse, keyboard, drag, and `contextmenu` events in the capture phase.
- **Per-Site Rules & Opt-In Auto-Enable**: Saved per hostname in `chrome.storage.local` and editable from the Options page. Enabling a mode never prompts for site permissions; optionally toggle **Auto-Enable** in the popup to grant persistent permission for that single domain so it unlocks automatically on revisit.
- **Minimal Permissions**: Only `activeTab`, `storage`, `scripting`, and opt-in `optional_host_permissions` (zero install-time site warnings).

## Load Unpacked

No build step required:

1. Open `chrome://extensions` (or `edge://extensions`).
2. Enable **Developer mode**.
3. Click **Load unpacked** and select this repository directory.

## Project Structure

```text
├── manifest.json          # MV3 manifest (activeTab, storage, scripting)
├── background.js          # Service worker (messaging, tab updates, script injection)
├── popup.html / popup.js  # Toolbar popup UI
├── options.html / options.js # Saved site-rules UI
├── css/                   # popup.css, options.css
├── images/                # Extension icons
├── js/
│   ├── rules.js           # Canonical rule format (#c/#a), URL validation & storage
│   ├── unlock-core.js     # Shared idempotent page-unlock core
│   ├── enable.js          # Enable Copy mode trigger
│   └── enableA.js         # CopyRight+ mode trigger
├── scripts/
│   ├── check.js           # Manifest, asset, syntax & guardrail checks
│   └── pack.js            # Chrome Web Store ZIP packager (Bun.Archive)
└── tests/                 # Zero-dependency Bun test suite
```

## Verification & Packaging

Requires [Bun](https://bun.sh) >= 1.5 (zero external packages):

```bash
bun run verify        # Run checks + tests
bun run pack          # Build dist/copyright-plus-v<version>.zip for Chrome Web Store
bun run release:pack  # Verify everything, then build the ZIP
```

## License

MIT License — see [LICENSE](LICENSE).
