[CmdletBinding()]
param([int]$Port = 8105)
$ErrorActionPreference = 'Stop'
$projectDir = $PSScriptRoot
$health = "http://127.0.0.1:$Port/health"
$previewUrl = "http://127.0.0.1:$Port/screening/"
if (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue) {
    $existing = Invoke-RestMethod $health -TimeoutSec 3
    if ($existing.ok -and $existing.app -eq 'screening-room-preview') { Write-Output $previewUrl; return }
    throw "Port $Port is already in use."
}
if (!(Test-Path -LiteralPath (Join-Path $projectDir 'node_modules/playwright-core'))) {
    npm.cmd ci --prefix $projectDir --no-audit --no-fund
    if ($LASTEXITCODE) { throw 'Could not install browser helper dependencies.' }
}
Push-Location (Join-Path $projectDir 'client')
try {
    if (!(Test-Path -LiteralPath 'node_modules/.bin/vite.cmd')) {
        npm.cmd ci --no-audit --no-fund
        if ($LASTEXITCODE) { throw 'Could not install React dependencies.' }
    }
    npm.cmd run build
    if ($LASTEXITCODE) { throw 'React build failed.' }
} finally { Pop-Location }
dotnet build (Join-Path $projectDir 'server/ScreeningRoom.csproj') --configuration Release --nologo
if ($LASTEXITCODE) { throw 'ASP.NET build failed.' }
$assembly = Join-Path $projectDir 'server/bin/Release/net10.0-windows/ScreeningRoom.dll'
$logDir = Join-Path $env:LOCALAPPDATA 'ScreeningRoomPreview'
[void](New-Item -ItemType Directory -Path $logDir -Force)
$process = Start-Process -WindowStyle Hidden -FilePath (Get-Command dotnet).Source -ArgumentList @(
    ('"' + $assembly + '"'), '--PreviewPort', $Port
) -WorkingDirectory $projectDir -PassThru -RedirectStandardOutput (Join-Path $logDir 'preview.log') -RedirectStandardError (Join-Path $logDir 'preview-errors.log')
for ($attempt=0; $attempt -lt 40; $attempt++) {
    if ($process.HasExited) { throw "The preview stopped during startup. See $logDir/preview-errors.log." }
    try {
        if ((Invoke-RestMethod $health -TimeoutSec 1).app -eq 'screening-room-preview') { Write-Output $previewUrl; return }
    } catch { }
    Start-Sleep -Milliseconds 250
}
throw "The preview has not reported healthy yet. See $logDir/preview.log."
