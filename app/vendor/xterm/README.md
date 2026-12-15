# xterm.js (vendored)

Terminal emulator for the Real Cluster terminal. The bridge (`tools/bridge.py`)
gives the browser a real PTY, and full-screen programs such as `vim`, `nvim`,
`less` and `k9s` need a real emulator to draw on.

The files are unmodified copies from the npm packages, checked in so the app
keeps working from `file://` and GitHub Pages without a CDN or a build step.

| File | Package | Version | Path in the package |
| --- | --- | --- | --- |
| `xterm.js` | `@xterm/xterm` | 6.0.0 | `lib/xterm.js` |
| `xterm.css` | `@xterm/xterm` | 6.0.0 | `css/xterm.css` |
| `LICENSE` | `@xterm/xterm` | 6.0.0 | `LICENSE` |
| `addon-fit.js` | `@xterm/addon-fit` | 0.11.0 | `lib/addon-fit.js` |
| `LICENSE.addon-fit` | `@xterm/addon-fit` | 0.11.0 | `LICENSE` |

Both packages are MIT licensed.

## Update

```bash
npm pack @xterm/xterm@<version> @xterm/addon-fit@<version>
```

Unpack both archives and copy the files in the table over the ones here. Then
update the versions above.
