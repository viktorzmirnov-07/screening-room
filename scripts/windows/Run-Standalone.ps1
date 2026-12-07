$settings = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'settings.json') -Raw -ErrorAction Stop | ConvertFrom-Json -ErrorAction Stop
Set-Location -LiteralPath $settings.PublishDirectory -ErrorAction Stop
$serverArgs = @('--Port', [string]$settings.Port)
if ($settings.DataDirectory) { $serverArgs += @('--DataDir', $settings.DataDirectory) }
if ($settings.ProxyPort) {
    $serverArgs += @('--ProxyPort', [string]$settings.ProxyPort, '--PrivateOrigin', $settings.PrivateOrigin)
}
$entry = Join-Path $settings.PublishDirectory 'ScreeningRoom.exe'
if (!(Test-Path -LiteralPath $entry -PathType Leaf)) {
    $entry = (Get-Command dotnet -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
    $serverArgs = @((Join-Path $settings.PublishDirectory 'ScreeningRoom.dll')) + $serverArgs
}
$log = Join-Path $PSScriptRoot 'standalone.log'
& $entry @serverArgs >> $log 2>&1
exit $LASTEXITCODE
