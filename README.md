![VS Code Stickers — animated stickers, folder icons and shareable themes for VS Code on Windows](docs/cover.png)

<p align="center">
  <a href="https://github.com/jonathan0626/vscode-stickers/releases/download/v1.9.0/vscode-stickers-1.9.0-windows-x64.zip"><strong>Windows x64 ZIP</strong></a> &nbsp;·&nbsp;
  <a href="https://github.com/jonathan0626/vscode-stickers/releases/download/v1.9.0/vscode-stickers-1.9.0.vsix">VSIX</a> &nbsp;·&nbsp;
  <a href="https://github.com/jonathan0626/vscode-stickers/releases/tag/v1.9.0">Release notes v1.9.0</a> &nbsp;·&nbsp;
  <a href="extension/README.md">繁體中文指南</a>
</p>

## Get started

**Windows 10 or 11 x64** · VS Code desktop 1.90+ · Traditional Chinese interface

Both downloads include an unsigned Windows helper. [Verify the SHA-256 checksums](https://github.com/jonathan0626/vscode-stickers/releases/download/v1.9.0/SHA256SUMS.txt) before installing. For WSL or SSH workspaces, install on the local Windows side.

1. Extract the **ZIP** and run `Install.cmd`. For the **VSIX**, choose **Extensions → … → Install from VSIX…** in VS Code.
2. Press **Ctrl+Shift+P** and run **vscode-stickers: 開啟貼圖圖庫**.
3. Pick a position and a sticker, then click **套用**. Close the gallery to see the overlay.

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/gallery-light.png">
  <img src="docs/gallery.png" alt="The sticker gallery and a live preview of a penguin in the lower right of an editor" width="100%">
</picture>

| Position | When it appears | Controls |
| --- | --- | --- |
| Explorer | At the bottom of the file list while Explorer is open | Size, opacity, dim on hover |
| Empty editor | With all tabs closed and either 晴空 or 夜空 active | Size, restore the VS Code logo |
| Editor corner | At the lower right of the editor | Size, opacity, dim on hover |

## Design a theme

| Light and dark palettes | Folder icons |
| --- | --- |
| ![Live editor preview with a lavender color palette](docs/palette.png) | ![A folder rule with separate open and closed icon slots](docs/folders.png) |
| Tune 15 interface and syntax colors per mode. Inspect text contrast before applying a draft. | Use a static PNG or JPEG for all folders or match a name like `src`. Choose separate open and closed states. |

<details>
<summary><strong>Share a theme with another installation</strong></summary>

![Theme export preview with an Explorer sticker, empty editor and corner sticker](docs/preview.png)

Select the palette, folder rules and stickers to include in a `.skytheme` file. Review the original images, filenames and rule names before sharing. On import, preview the contents and select the sections to apply. **復原上次匯入** restores affected settings during the current session and keeps the new stickers in your library.

</details>

## Keyboard shortcuts

These bindings are active with the 晴空 and 夜空 themes. The Command Palette is available with other themes.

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

Open `.build/stickers.html`. The preview uses the shipped webview with an in-memory host. It does not modify VS Code or open native windows.

[Architecture and testing](docs/architecture.md) · [Windows CI](https://github.com/jonathan0626/vscode-stickers/actions/workflows/ci.yml) · [Release history](https://github.com/jonathan0626/vscode-stickers/releases)

---

The cover adapts Google’s [Noto Emoji Spouting Whale](extension/NOTICE.txt) as a 3D sticker under the [Apache License 2.0](extension/Apache-2.0.txt).
