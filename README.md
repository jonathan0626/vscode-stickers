# vscode-stickers · 晴空貼圖

在 VS Code 的檔案總管和編輯區放上喜歡的圖片。每個位置都能獨立換圖、調整大小，貼圖會跟著面板移動，滑鼠可以直接點選下方的檔案與文字。

**Windows 10 / 11 x64**　·　**VS Code 桌面版 1.90 以上**　·　繁體中文介面

[**下載 Windows 安裝包**](https://github.com/jonathan0626/vscode-stickers/releases/download/v1.7.1/vscode-stickers-1.7.1-windows-x64.zip)　·　[單獨下載 VSIX](https://github.com/jonathan0626/vscode-stickers/releases/download/v1.7.1/vscode-stickers-1.7.1.vsix)　·　[完整使用手冊](extension/README.md)　·　[版本紀錄](https://github.com/jonathan0626/vscode-stickers/releases)

![主題分享預覽，檔案清單下方和空白編輯區中央各有一隻鯨魚，右下角有一隻企鵝](docs/preview.png)

## 第一次安裝

1. 下載上方的 **Windows 安裝包**，完整解壓縮，讓 `Install.cmd` 和 `.vsix` 留在同一個資料夾。雙擊 `Install.cmd`，依提示安裝。ZIP 內的 `README.html` 可以離線閱讀。
2. 開啟 VS Code。若剛更新擴充套件，可在工作方便中斷時按 `Ctrl + Shift + P`，執行 `Developer: Reload Window`。
3. 再按 `Ctrl + Shift + P`，搜尋 **開啟貼圖圖庫**。在「外觀」選擇晴空或夜空，就能使用快捷鍵和中央貼圖。

也可以下載單獨的 VSIX，在 VS Code 按 `Ctrl + Shift + X`，從擴充功能面板的 `…` 選擇 **Install from VSIX…**。此版本為未簽章的本機擴充套件，安裝前請確認檔案來源。

## 換成自己的貼圖

點 **匯入貼圖** 選擇 PNG、JPG、GIF 或 APNG，或按 **貼圖資料夾** 把檔案放進第一層。回到 **我的**，選擇位置和圖片，預覽後按「套用到…」。每個檔案上限為 8 MiB。

| 在圖庫選擇 | 顯示位置 | 建議操作 |
| --- | --- | --- |
| 檔案區 | Explorer 檔案清單底部 | 按 `Ctrl + Shift + E` 展開 Explorer |
| 中央 | 空白編輯區的標誌位置 | 選用晴空或夜空，關閉所有編輯分頁和歡迎頁 |
| 右下角 | 編輯區右下方 | 開啟下方終端機時，貼圖會移到終端機上方 |

**圖庫開著時，浮圖會暫時隱藏。** 切回程式碼分頁或關閉圖庫即可查看結果。若畫面太窄，請先將側欄或編輯區拉寬。

![圖庫可預覽靜態鯨魚、動態企鵝，並分別設定三個位置](docs/gallery.png)

## 配色、資料夾與主題分享

- **調色盤** 會分開儲存晴空和夜空的配色。可用色票或 HEX 色碼調整介面、終端機和程式碼語法顏色。
- **資料夾圖示** 支援靜態 PNG 和 JPG。可套用到所有資料夾，或指定名稱，並分別設定收合與展開的圖片。
- **主題分享** 可把配色、圖示規則和選用的貼圖匯出為一份 `.skytheme`。接收者安裝擴充套件後，就能在「主題分享」預覽並匯入。分享前請檢查圖片、檔名與規則名稱。

| 調色盤 | 資料夾圖示 |
| --- | --- |
| ![夜空模式的薰衣草配色預覽](docs/palette.png) | ![指定 images 資料夾使用鯨魚圖示](docs/folders.png) |

| 晴空與夜空快捷鍵 | 功能 |
| --- | --- |
| `Ctrl + Alt + 7` | 開啟貼圖圖庫 |
| `Ctrl + Alt + 8` | 切換深淺配色 |
| `Ctrl + Alt + 9` | 顯示或隱藏右下角貼圖 |

## 從舊版更新

直接安裝新版 VSIX 即可。為了沿用原本的個人圖庫、配色與快捷鍵，擴充套件識別碼仍是 `sky-tools.sky-stickers`，已儲存的晴空、夜空主題名稱也維持原值。

## 從原始碼建置

在 Windows x64 安裝 Node.js 22 或更新版本，並確認可使用 Windows PowerShell 5.1 或 PowerShell 7，以及 .NET Framework 4.x 的 64 位元 C# 編譯器。於專案根目錄執行下列指令。

```powershell
.\build.ps1
```

建置會驗證 JavaScript、測試三個位置、編譯 Windows 浮圖程式並執行定位及焦點測試。成功後可在 `dist/` 找到 VSIX。封裝範圍由 [pack-files.txt](pack-files.txt) 指定。建置不需要下載 npm 套件，也不會安裝到目前的 VS Code。

## 本機運作與素材

擴充套件使用 [SkyOverlay 的 C# 程式](extension/native/Overlay.cs) 取得 Windows 視窗和面板的位置，並顯示可點穿的貼圖。個人匯入的圖片由 VS Code 在本機管理。遠端開發時請將擴充套件安裝在 Windows 本機端。

附帶的兩張範例來自 Google Noto Emoji。噴水鯨魚 PNG 使用 [Apache 2.0](extension/Apache-2.0.txt)，搖擺企鵝 GIF 使用 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。兩張圖片均保留原檔內容。來源和檔案校驗值見 [NOTICE.txt](extension/NOTICE.txt)。這些授權各自適用於對應的範例素材。
