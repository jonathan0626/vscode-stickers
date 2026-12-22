# vscode-stickers

[Contribute artwork or code](https://github.com/jonathan0626/vscode-stickers/blob/jonathan_basicneeds/CONTRIBUTING.md) · [貼圖投稿與開發指南](https://github.com/jonathan0626/vscode-stickers/blob/jonathan_basicneeds/CONTRIBUTING.md#繁體中文)

## Quick start

Windows 10 or 11 x64 · VS Code desktop 1.90 or later · English and Traditional Chinese

- Extract the entire ZIP and run `Install.cmd`, or open **Extensions → … → Install from VSIX…** and select the VSIX. For SSH or WSL, install on the local Windows machine.
- Press `Ctrl+Shift+P` and run **vscode-stickers: Open Sticker Gallery**. Select a position and a sticker, click **Apply**, then close the gallery.
- For the center sticker, select the light or dark theme included with the extension and close every editor tab, including Welcome.
- To pause all stickers or retry after a timeout, run **vscode-stickers: Pause or Resume All Stickers**. Your settings and images are preserved.

If the helper stops responding, the extension pauses the stickers and stops its own helper. Switch to a smaller image if the problem recurs. The editor stays open.

The extension follows the VS Code display language. Chinese locales use Traditional Chinese. Other locales use English. Run **Configure Display Language** to switch.

## Customize and share

- **Stickers** lets you import PNG, JPG, GIF and APNG files up to 8 MiB each. Click **Sticker folder** to add files directly, then refresh the gallery. Explorer and Corner support opacity and dim on hover.
- **Palette** saves separate sets of 15 colors for Light and Dark. **Folder Icons** accepts still PNG and JPEG files. Named rules take priority over the default. The icon picker skips animated PNGs before copying them. Use **Import Stickers** to add animations.
- **Share** exports selected colors, rules and stickers in a `.skytheme` file. Review images, metadata and names before sharing. If a selected section changes while you save, check the refreshed preview and export again. **Undo last import** restores settings during the current session and keeps new stickers.
- With a sticker theme active, use `Ctrl+Alt+7` for the gallery, `Ctrl+Alt+8` to switch themes and `Ctrl+Alt+9` to toggle the corner sticker.

The package includes an unsigned Windows helper. Check the SHA-256 hashes in the release before installing. After an update, save your work and run `Developer: Reload Window` if VS Code still shows the previous version.

## 使用指南

在 VS Code 裡配置動態貼圖、調整晴空與夜空配色，並為常用資料夾指定圖示。可以將喜歡的搭配匯出為一份 `.skytheme` 主題檔。

**適用環境**　Windows 10 或 11 x64，VS Code 桌面版 1.90 以上。

介面跟隨 VS Code 顯示語言。中文環境顯示繁體中文，其他語言顯示英文。要切換時，從命令選擇區執行 **Configure Display Language**。

## 安裝與更新

- **Windows 安裝包**　完整解壓縮 ZIP，再執行 `Install.cmd`。
- **VSIX**　按 `Ctrl + Shift + X`，從擴充功能面板的 `…` 選擇 `Install from VSIX…`，指定下載的 VSIX。
- **更新**　沿用原本的圖庫與設定。若視窗仍顯示舊版，儲存工作後執行 `Developer: Reload Window`。
- **SSH 或 WSL**　將擴充套件安裝在 Windows 本機端。

## 貼圖

按 `Ctrl + Shift + P` 執行 **vscode-stickers: 開啟貼圖圖庫**。選擇位置和圖片，確認預覽後按「套用」，關閉圖庫即可查看。

- **檔案區**　按 `Ctrl + Shift + E` 開啟 Explorer。貼圖顯示在檔案清單下方，切換側欄時隱藏。
- **中央**　先套用晴空或夜空，再關閉所有分頁與歡迎頁。按「恢復 VS Code 標誌」即可取消。
- **右下角**　貼圖隨編輯區邊界移動。和檔案區一樣，可調整大小、不透明度和滑鼠移入變淡。

按「單圖預覽」可放大查看貼圖，切換底色不會改動 VS Code 配色。大小和不透明度會在滑桿調整完成時儲存。

按「匯入貼圖」可一次選擇多張圖片。也能開啟「貼圖資料夾」，將圖片放在第一層。圖庫會保留同名檔案，另存新圖片。

## 配色與圖示

- **調色盤**　從色票開始，或直接輸入六位 HEX 色碼。查看程式碼與文字對比，按「套用」儲存。晴空與夜空各有獨立草稿。
- **資料夾圖示**　選擇所有資料夾或指定名稱，例如 `src`。可分別指定收合與展開時的靜態 PNG 或 JPG。指定名稱優先，不分英文大小寫。

資料夾圖示會略過動態 PNG，即使副檔名是 `.png` 也不會複製到圖庫。若要使用動圖，請選擇「匯入貼圖」。

## 主題分享

**匯出**　勾選已儲存的配色、圖示與貼圖，再選擇貼圖範圍。主題檔會包含所選原圖、圖片本身的資訊、檔名與資料夾規則，分享前請展開清單確認。

若儲存期間勾選的內容有變動，系統會停止匯出並更新預覽。原檔與未套用的配色會保留，確認後再按「匯出主題檔」即可。

**匯入**　選取 `.skytheme` 後可先預覽，再勾選要套用的項目。建議先匯出目前的主題備份。

**復原**　重新載入視窗前，可按「復原上次匯入」還原受影響的設定。新增的圖片會留在圖庫。若匯入後又修改相同設定，復原可能停止，以保留較新的變更。

## 快捷鍵

使用晴空或夜空配色時，`Ctrl + Alt + 7` 開啟圖庫，`Ctrl + Alt + 8` 切換深淺配色，`Ctrl + Alt + 9` 顯示或隱藏右下角貼圖。其他配色可用命令選擇區。

## 圖片限制

- 每張圖片上限 8 MiB。靜態 PNG、JPG 的寬高各不得超過 4096 px。
- 動態 GIF、APNG 的寬高各不得超過 1024 px，最多 240 幀。寬 × 高 × 幀數不得超過 48,000,000。動態 PNG 使用 8 位元 RGBA。
- 每份主題檔上限 128 MiB，最多 512 張貼圖。

## 看不到貼圖時

定位超過 6 秒沒有回應時，浮圖會自動暫停。按 Ctrl + Shift + P，執行 **vscode-stickers: 暫停或恢復所有浮圖** 即可重試。平常也能用這個指令暫停全部貼圖，保留選圖、配色與圖示。

貼圖程式失去回應或意外結束時，擴充套件會暫停貼圖，保留 VS Code 視窗。若在選用某張圖後重複發生，可先換成較小的圖片再恢復。

先關閉圖庫，讓 VS Code 視窗回到前景，確認該位置已啟用。若只有中央未出現，請檢查主題和分頁。圖片更換後可以執行 **vscode-stickers: 重新整理貼圖**。

## 移除

先匯出要保留的主題，執行 **vscode-stickers: 還原配色與圖示並隱藏浮圖**，再從擴充功能面板解除安裝。

本機浮圖由 `SkyOverlay.exe` 顯示。安裝包未簽章，請確認來源。範例圖片的作者與授權見 `NOTICE.txt`。
