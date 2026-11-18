# Starts a built copy of Still for the native tests (tests/native*.mjs).
#
#   .\scripts\test-app.ps1                 fresh, empty profile
#   .\scripts\test-app.ps1 -CopyProfile    a copy of your real profile
#   .\scripts\test-app.ps1 -Debug          the debug build (needs `npm run dev`)
#
# The test copy gets its own settings folder and its own WebView2 folder, so
# it never touches your real widgets and can run while your normal Still is
# open. (Two copies sharing a WebView2 folder with different options makes the
# second one fail to start.)
param([switch]$CopyProfile, [switch]$Debug)

$root = Split-Path -Parent $PSScriptRoot
$exe = Join-Path $root ("src-tauri\target\{0}\still.exe" -f ($(if ($Debug) { "debug" } else { "release" })))
if (-not (Test-Path $exe)) { throw "Build Still first: $exe doesn't exist." }

# A test copy left running keeps still.exe locked and holds the DevTools port.
$leftover = Get-Process still -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $exe }
if ($leftover) { throw "A test copy of Still is still running (process $($leftover.Id)). Quit it from its tray icon first." }

$work = Join-Path $env:TEMP "still-test"
$profile = Join-Path $work "profile"
Remove-Item -Recurse -Force $profile -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force $profile | Out-Null
if ($CopyProfile) {
  $mine = Join-Path $env:APPDATA "studio.still.desktop\widgets.json"
  if (Test-Path $mine) { Copy-Item $mine $profile }
}

$env:STILL_DATA_DIR = $profile
$env:WEBVIEW2_USER_DATA_FOLDER = Join-Path $work "webview"
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = "--remote-debugging-port=9223"
$app = Start-Process -FilePath $exe -PassThru
Start-Sleep -Seconds 5
if ($app.HasExited) { throw "Still exited during startup (code $($app.ExitCode))." }
"Test copy running (process $($app.Id)). Run a test, e.g. node tests/native-code.mjs"
