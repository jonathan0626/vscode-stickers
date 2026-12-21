# Contributing to VS Code Stickers

[English](#english) · [繁體中文](#繁體中文) · [Design form / 設計投稿](https://github.com/jonathan0626/vscode-stickers/issues/new?template=design.yml)

## English

### Share a design

Use the design form for an idea or your own artwork. A sketch or a few color values are enough.

- **Sticker** — Tell us where it belongs (Explorer, empty editor or corner). Include its dimensions and frame count if available. A still frame works for a motion concept.
- **Palette** — Specify Light or Dark. For example, try an editor background of `#172033`, text of `#E8EDF6` and an accent of `#7CDCCE`. Show how comments and selected text read against the background.
- **Folder icon** — Show the closed and open states against the sidebar. Use a sample folder name such as `src`.

Credit the creator by their preferred public name. For adapted work, include the source, changes and permission or license for reuse. Preserve existing notices. See [sample credits](extension/NOTICE.txt).

**Before posting** crop out usernames, paths, private code and notifications. Remove image metadata. A `.skytheme` can contain original images and metadata, filenames and folder rules. Keep it local. Share a sanitized preview or hex values. Leave out installers, archives and executables.

### Report a bug

[Open a blank issue](https://github.com/jonathan0626/vscode-stickers/issues/new) with the Windows, VS Code and extension versions. Describe the position, theme, display scaling and smallest steps that reproduce the problem. Include the expected and actual results. For example, close every tab including Welcome, then check whether the empty-editor sticker appears with the included Dark theme.

### Change the code

Start with the [architecture map](docs/architecture.md). Keep a pull request focused on one change. For a fix, add a regression test when practical. For gallery text, check both languages under [l10n](extension/l10n). List the checks you ran and anything still untested.

## 繁體中文

### 分享設計

用[設計投稿表單](https://github.com/jonathan0626/vscode-stickers/issues/new?template=design.yml)分享原創作品或構想。簡單草圖或幾組色碼就可以開始討論。

- **貼圖**　說明要放在檔案區、編輯器中央或右下角。有成品可附尺寸和幀數，動態構想可用單幀示意。
- **配色**　註明晴空或夜空。例如夜空可搭配背景 `#172033`、文字 `#E8EDF6` 和強調色 `#7CDCCE`。建議一併展示註解和選取文字的可讀性。
- **資料夾圖示**　在側欄背景上展示收合與展開狀態，資料夾名稱可用 `src` 示範。

請提供希望公開的署名。若有改作，請附原始來源、修改內容與可供重用的授權依據，並保留既有聲明。可參考[範例素材署名](extension/NOTICE.txt)。

**公開前**請裁掉使用者名稱、路徑、私人程式碼和通知，移除圖片中繼資料。`.skytheme` 可能包含原圖、圖片資訊、檔名和資料夾規則。請留在本機，改貼去識別化的預覽或 HEX 色碼。請勿附上安裝檔、壓縮檔或執行檔。

### 回報問題

[建立空白 Issue](https://github.com/jonathan0626/vscode-stickers/issues/new)，列出 Windows、VS Code 與擴充套件版本、貼圖位置、主題及顯示縮放比例。提供最短重現步驟、預期結果和實際情況。例如使用夜空時，關閉所有分頁與歡迎頁後，中央貼圖是否出現？

### 參與開發

先看[架構與程式入口](docs/architecture.md)。每份 PR 聚焦一項變更。修正問題時，盡量補上回歸測試。若修改圖庫文字，請核對 [l10n](extension/l10n) 的中英文內容。提交時說明已完成及尚未執行的測試。

## Format limits / 格式限制

| Asset / 素材 | Format / 格式 | Limits / 限制 |
| --- | --- | --- |
| Still sticker or folder icon / 靜態貼圖或資料夾圖示 | PNG, JPEG | ≤ 8 MiB · ≤ 4096 × 4096 px |
| Animated sticker / 動態貼圖 | GIF, APNG (8-bit RGBA) | ≤ 8 MiB · ≤ 1024 × 1024 px · ≤ 240 frames / 幀 |
| Palette / 調色盤 | `#RRGGBB` | 15 colors per mode / 晴空與夜空各 15 色 |
| Local export / 本機匯出 | `.skytheme` | ≤ 128 MiB · ≤ 512 stickers / 張貼圖 |

For animation, width × height × frames must also be ≤ 48,000,000. 動圖的寬 × 高 × 幀數也須在 48,000,000 以內。

## Local checks / 本機測試

Run from the repository root with Node.js 22+. 在專案根目錄使用 Node.js 22 以上版本。

```powershell
npm test
npm run preview
npm run preview -- --zh
```

Each preview writes `.build/stickers.html` with a simulated VS Code host. 每次預覽都會更新同一份 HTML，以模擬環境呈現圖庫。

For webview changes, follow the [Chromium setup](docs/architecture.md#verification) and run `npm run test:webview`. On Windows x64, run `.\build.ps1` for native and packaging changes. 修改圖庫介面時，請依前述指引設定 Chromium 並執行網頁測試。修改原生程式或封裝流程時，請在 Windows x64 執行建置腳本。
