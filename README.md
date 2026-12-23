# TabDetour

Git diff for keyboard navigation.

TabDetour replays the same keys on two versions of a web page and shows where
keyboard focus first differs. The report lets you step through both paths side
by side.

**Platform** — The CLI requires Node.js 20 or later and Playwright Chromium.
Reports open in a browser.

## Install

From the repository root, run

```sh
npm ci
npx playwright install chromium
```

To use an existing Chromium installation, set `TABDETOUR_CHROMIUM` to the
browser executable path.

## Run

```sh
npm run demo
```

Open `tabdetour-report/index.html` in a browser. In the demo, the fourth
keypress returns focus to the project name in one build and moves it to
a button outside the dialog in the other. The button has no action.

To compare your own pages, start both builds and use their URLs. For example,

```sh
npm run compare -- http://localhost:3000 http://localhost:3001 --start "#rename" --keys Enter,Tab,Tab,Tab
```

Use a test environment. Enter and Space can submit forms or trigger actions.

- `--start` focuses one matching element. Omit it to use the page's initial focus.
- `--keys` accepts up to 100 comma-separated keys. The default is five Tabs.
  Supported keys are Tab, Shift+Tab, Enter, Space, Escape, Home, End and the four arrow keys.
- `--settle` sets the delay before each focus check in milliseconds. The default is 80.
- `--out` sets the output directory. Each run replaces the HTML report, JSON trace
  and Markdown summary there. Check labels and identifiers before sharing them.
- `--fail-on-change` returns exit code 1 for a difference. Successful runs otherwise
  return 0. Errors return 2.

Run `npm test` to run the browser and command-line tests.

## Limitations

- Only Chromium and the top-level document are covered. The recorder does
  not follow focus inside iframes or shadow roots.
- The comparison uses approximate roles, labels, the order of duplicate controls
  and whether focus is inside a modal. A label change can look like a focus change.
  A matching, unique `data-tabdetour` attribute on both builds gives a control a stable identity.
- Diagrams show up to 80 controls in the viewport. Nested dialogs and delayed
  focus changes can give misleading results.
- Matching paths can share the same bug. Check the intended keyboard behavior manually.

## License

TabDetour is available under the [MIT License](LICENSE).
