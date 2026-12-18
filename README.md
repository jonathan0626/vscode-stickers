# vscode-stickers

在 VS Code 的檔案總管底部、空白編輯區中央和編輯區右下角顯示貼圖。支援 GIF、APNG、自訂配色與資料夾圖示。

**Windows 10 / 11 x64** · VS Code 桌面版 1.90 以上

[下載 Windows 安裝包](https://github.com/jonathan0626/vscode-stickers/releases/download/v1.8.0/vscode-stickers-1.8.0-windows-x64.zip) · [下載 VSIX](https://github.com/jonathan0626/vscode-stickers/releases/download/v1.8.0/vscode-stickers-1.8.0.vsix) · [使用指南](extension/README.md)

![三個貼圖位置與主題匯出預覽](docs/preview.png)

## 安裝

1. 解壓縮安裝包，執行 `Install.cmd`。若下載 VSIX，請從擴充功能面板的 `…` 選擇 `Install from VSIX…`。
2. 按 `Ctrl + Shift + P`，執行 `vscode-stickers: 開啟貼圖圖庫`。
3. 選擇位置和圖片，按「套用」，關閉圖庫即可查看。中央貼圖需套用晴空或夜空配色，並關閉所有編輯分頁。

## 快捷鍵

選用晴空或夜空配色時可使用以下快捷鍵。

| 快捷鍵 | 功能 |
| --- | --- |
| `Ctrl + Alt + 7` | 開啟貼圖圖庫 |
| `Ctrl + Alt + 8` | 切換深淺配色 |
| `Ctrl + Alt + 9` | 顯示或隱藏右下角貼圖 |

## 建置

在 Windows x64 安裝 Node.js 22 以上，使用 PowerShell 5.1 或 7 執行 `.\build.ps1`。腳本使用 .NET Framework 4.x 的 C# 編譯器，測試通過後會在 `dist/` 產生 VSIX 和 ZIP。

[版本紀錄](https://github.com/jonathan0626/vscode-stickers/releases) · [範例素材與授權](extension/NOTICE.txt)
