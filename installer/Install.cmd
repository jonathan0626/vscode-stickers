@echo off
setlocal EnableExtensions DisableDelayedExpansion
chcp 65001 >nul
title vscode-stickers
echo.
echo    vscode-stickers  /  晴空貼圖      v1.7.1
echo    ---------------------------------------------------
echo    這個安裝程式只會安裝或更新本機 VS Code 擴充套件。
echo    貼圖將固定在 Explorer 底部、空白編輯區中央和編輯區右下角。
echo    沿用原本的顯示設定。先前隱藏的貼圖可在圖庫重新套用。
echo.
if not exist "%~dp0vscode-stickers-1.7.1.vsix" goto missing
set "CLI=%LOCALAPPDATA%\Programs\Microsoft VS Code\bin\code.cmd"
if exist "%CLI%" goto ready
set "CLI=%ProgramFiles%\Microsoft VS Code\bin\code.cmd"
if exist "%CLI%" goto ready
set "CLI=%ProgramFiles(x86)%\Microsoft VS Code\bin\code.cmd"
if not exist "%CLI%" goto manual
:ready
echo    將使用 "%CLI%"
echo    若要取消，請直接關閉此視窗。
echo.
pause
pushd "%~dp0"
if errorlevel 1 goto manual
call "%CLI%" --install-extension "vscode-stickers-1.7.1.vsix"
set "RESULT=%ERRORLEVEL%"
popd
if not "%RESULT%"=="0" goto failed
echo.
echo    安裝完成。請開啟 VS Code。已開啟的視窗可重新載入。
echo    按 Ctrl + Shift + P 搜尋 vscode-stickers，選「開啟貼圖圖庫」。
echo    如果在圖庫裡看不到浮圖，請切回程式碼分頁。
echo.
pause
exit /b 0
:missing
echo    找不到同一資料夾裡的 vscode-stickers-1.7.1.vsix。
echo    請先完整解壓縮 ZIP，再執行 Install.cmd。
pause
exit /b 2
:failed
echo    自動安裝未完成，請查看上面的 VS Code 訊息。
goto help
:manual
echo    未找到標準安裝位置，或無法啟動 VS Code 命令列。
:help
echo    請在 VS Code 按 Ctrl + Shift + X，開啟右上角的更多動作選單。
echo    選 Install from VSIX...，指定解壓縮後的 .vsix 檔。
echo    詳細步驟請見 README.md。
pause
exit /b 1
