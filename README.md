![VS Code Stickers — animated stickers, folder icons and shareable themes for VS Code on Windows](docs/cover.png)

<p align="center">
  <a href="https://github.com/jonathan0626/vscode-stickers/releases/download/v1.10.1/vscode-stickers-1.10.1-windows-x64.zip"><strong>Windows x64 ZIP</strong></a> &nbsp;·&nbsp;
  <a href="https://github.com/jonathan0626/vscode-stickers/releases/download/v1.10.1/vscode-stickers-1.10.1.vsix">VSIX</a> &nbsp;·&nbsp;
  <a href="https://github.com/jonathan0626/vscode-stickers/releases/tag/v1.10.1">Release notes v1.10.1</a> &nbsp;·&nbsp;
  <a href="extension/README.md">繁體中文指南</a>
</p>

**Contribute** · [Share a sticker or palette](https://github.com/jonathan0626/vscode-stickers/issues/new?template=design.yml) · [Report a bug or improve the extension](CONTRIBUTING.md)

## Get started

**Windows 10 or 11 x64** · VS Code desktop 1.90+ · English and Traditional Chinese

Both downloads include an unsigned Windows helper. [Verify the SHA-256 checksums](https://github.com/jonathan0626/vscode-stickers/releases/download/v1.10.1/SHA256SUMS.txt) before installing. For WSL or SSH workspaces, install on the local Windows side.

1. Extract the **ZIP** and run `Install.cmd`. For the **VSIX**, choose **Extensions → … → Install from VSIX…** in VS Code.
2. Press **Ctrl+Shift+P** and run **vscode-stickers: Open Sticker Gallery**.
3. Select a position and a sticker, click **Apply**, then close the gallery.

The extension follows the VS Code display language. Chinese locales use Traditional Chinese. All other locales use English. Run **Configure Display Language** to switch.

Run **vscode-stickers: Pause or Resume All Stickers** to hide all stickers or retry after a layout timeout. Your selections, colors and folder icons stay in place.

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/gallery-light.png">
  <img src="docs/gallery.png" alt="The sticker gallery and a live preview of a penguin in the lower right of an editor" width="100%">
</picture>

| Position | When it appears | Controls |
| --- | --- | --- |
| Explorer | At the bottom of the file list while Explorer is open | Size, opacity, dim on hover |
| Empty editor | With all tabs closed and the included Light or Dark theme active | Size, restore the VS Code logo |
| Editor corner | At the lower right of the editor | Size, opacity, dim on hover |

## Design a theme

| Light and dark palettes | Folder icons |
| --- | --- |
| ![Live editor preview with a lavender color palette](docs/palette.png) | ![A folder rule with separate open and closed icon slots](docs/folders.png) |
| Tune 15 interface and syntax colors per mode. Inspect text contrast before applying a draft. | Use a static PNG or JPEG for all folders or match a name like `src`. Choose separate open and closed states. |

<details>
<summary><strong>Share a theme with another installation</strong></summary>

![Theme export preview with an Explorer sticker, empty editor and corner sticker](docs/preview.png)

**Export** only the palette, folder rules and stickers you want to share. Check the original images, filenames and rule names. If a selected section changes while you save, the extension pauses the export and refreshes the preview. Review it before saving again.

**Import** a `.skytheme` file to preview its contents and choose which sections to apply. **Undo last import** restores affected settings during the current session and keeps the new stickers in your library.

</details>

## Keyboard shortcuts

These bindings are active with the included Light and Dark themes. The Command Palette is available with other themes.

| Shortcut | Action |
| --- | --- |
| `Ctrl+Alt+7` | Open the gallery |
| `Ctrl+Alt+8` | Toggle light and dark themes |
| `Ctrl+Alt+9` | Toggle the corner sticker |

## Build and test

Use Windows x64, Node.js 22+, PowerShell 5.1 or 7 and the .NET Framework 4.x compiler. The extension has no runtime npm dependencies.

```powershell
.\build.ps1
```

The script runs Node tests, compiles the C# helper and checks focus logic, layout and animation frames. It verifies both archives and writes the VSIX, Windows ZIP and `SHA256SUMS.txt` to `dist/`.

### Preview without installing

```powershell
npm run preview
```

Open `.build/stickers.html`. Use `npm run preview -- --zh` for Traditional Chinese. The preview uses the shipped webview with an in-memory host. It leaves VS Code and your settings untouched.

[Architecture and testing](docs/architecture.md) · [Windows CI](https://github.com/jonathan0626/vscode-stickers/actions/workflows/ci.yml) · [Release history](https://github.com/jonathan0626/vscode-stickers/releases)

---

The cover adapts Google’s [Noto Emoji Spouting Whale](extension/NOTICE.txt) as a 3D sticker under the [Apache License 2.0](extension/Apache-2.0.txt).
