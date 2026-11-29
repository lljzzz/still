# Prints what Windows' media controls report as playing, as JSON, or "null".
# Used by tests/native-media.mjs to check Still against Windows directly.
# Needs Windows PowerShell 5.1 (powershell.exe), which can call WinRT.
#   -App Spotify   report that player instead of the one Windows calls current
param([string]$App)
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq "AsTask" -and $_.GetParameters().Count -eq 1 -and
  $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
} | Select-Object -First 1
function Wait-Operation($operation, [Type]$type) {
  $task = $asTask.MakeGenericMethod($type).Invoke($null, @($operation))
  $task.Wait(-1) | Out-Null
  $task.Result
}
$managerType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
$propsType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties, Windows.Media.Control, ContentType = WindowsRuntime]
$manager = Wait-Operation ($managerType::RequestAsync()) $managerType
$session = if ($App) {
  $manager.GetSessions() | Where-Object { $_.SourceAppUserModelId -like "*$App*" } | Select-Object -First 1
} else {
  $manager.GetCurrentSession()
}
if (-not $session) { "null"; exit }
$props = Wait-Operation ($session.TryGetMediaPropertiesAsync()) $propsType
if (-not $props.Title) { "null"; exit }
[pscustomobject]@{
  app     = $session.SourceAppUserModelId
  title   = $props.Title
  artist  = $props.Artist
  playing = "$($session.GetPlaybackInfo().PlaybackStatus)" -eq "Playing"
} | ConvertTo-Json -Compress
