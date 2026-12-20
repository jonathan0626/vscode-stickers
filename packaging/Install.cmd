@echo off
setlocal EnableExtensions DisableDelayedExpansion
chcp 65001 >nul
title vscode-stickers
set "VSIX=vscode-stickers-@@VERSION@@.vsix"
if not exist "%~dp0%VSIX%" goto missing

set "CLI=%LOCALAPPDATA%\Programs\Microsoft VS Code\bin\code.cmd"
if exist "%CLI%" goto ready
set "CLI=%ProgramFiles%\Microsoft VS Code\bin\code.cmd"
if exist "%CLI%" goto ready
set "CLI=%ProgramFiles(x86)%\Microsoft VS Code\bin\code.cmd"
if not exist "%CLI%" goto manual

:ready
echo vscode-stickers @@VERSION@@
echo Press any key to install or update using "%CLI%". Close this window to cancel.
echo 將使用 "%CLI%" 安裝或更新擴充功能。
echo 按任意鍵繼續，或關閉此視窗取消。
pause >nul
pushd "%~dp0"
if errorlevel 1 goto manual
call "%CLI%" --install-extension "%VSIX%"
set "RESULT=%ERRORLEVEL%"
popd
if not "%RESULT%"=="0" goto manual
echo Installed. Press Ctrl + Shift + P in VS Code and run "vscode-stickers: Open Sticker Gallery".
echo If the previous version is still active, save your work and run Developer: Reload Window.
echo 安裝完成。在 VS Code 按 Ctrl + Shift + P，搜尋「開啟貼圖圖庫」。
echo 若視窗仍使用舊版，請儲存工作後執行 Developer: Reload Window。
pause
exit /b 0

:missing
echo Cannot find %VSIX%. Extract the entire ZIP before running this installer.
echo 找不到 %VSIX%。請先完整解壓縮安裝包。
pause
exit /b 2

:manual
echo In VS Code, press Ctrl + Shift + X. Open the Extensions menu and choose Install from VSIX...
echo Select %VSIX% in this folder.
echo 請在 VS Code 按 Ctrl + Shift + X，從擴充功能面板的選單選擇 Install from VSIX...
echo 指定同一資料夾中的 %VSIX%。
pause
exit /b 1
