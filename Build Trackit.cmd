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
if /i "%~1"=="test" goto installer
if /i "%~1"=="installer" goto installer
call npm.cmd run tauri build -- --no-bundle -- --locked || goto failed

:portable
if exist "src-tauri\target\release\WebView2Loader.dll" (
    copy /y "src-tauri\target\release\WebView2Loader.dll" ".\" >nul || goto failed
)
copy /y "src-tauri\target\release\trackit.exe" "Trackit.exe" >nul || goto failed
echo Ready. Open Trackit.exe in this folder.
exit /b 0

:installer
set "SIGN_CONFIG="
if /i "%~1"=="test" set "SIGN_CONFIG=--config src-tauri/tauri.test-signing.conf.json"
call npm.cmd run tauri build -- --bundles nsis %SIGN_CONFIG% -- --locked || goto failed
set "VERSION="
for /f "delims=" %%V in ('node -p "require('./src-tauri/tauri.conf.json').version"') do set "VERSION=%%V"
if not defined VERSION goto failed
copy /y "%CARGO_TARGET_DIR%\release\bundle\nsis\Trackit_%VERSION%_x64-setup.exe" "Trackit-Setup.exe" >nul || goto failed
if /i "%~1"=="test" (
    rem Tauri restores the original portable executable after packaging.
    powershell.exe -NoProfile -NonInteractive -File "src-tauri\sign-test.ps1" "%CARGO_TARGET_DIR%\release\trackit.exe" || goto failed
    goto portable
)
echo Ready. Share Trackit-Setup.exe from this folder.
exit /b 0

:failed
echo Build failed. Check the error above and the prerequisites in README.md.
pause
exit /b 1
