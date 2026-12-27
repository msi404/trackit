@echo off
setlocal
cd /d "%~dp0" || goto failed

echo Checking Trackit dependencies...
call npm.cmd ls --depth=0 >nul 2>&1
if errorlevel 1 (
    call npm.cmd ci --prefer-offline --no-fund --no-audit || goto failed
)

echo Building Trackit for Windows...
set "CARGO_TARGET_DIR=%CD%\src-tauri\target"
call npm.cmd run tauri build -- --no-bundle -- --locked || goto failed

if exist "src-tauri\target\release\WebView2Loader.dll" (
    copy /y "src-tauri\target\release\WebView2Loader.dll" ".\" >nul || goto failed
)
copy /y "src-tauri\target\release\trackit.exe" "Trackit.exe" >nul || goto failed
echo Ready. Open Trackit.exe in this folder.
exit /b 0

:failed
echo Build failed. Check the error above and the prerequisites in README.md.
pause
exit /b 1
