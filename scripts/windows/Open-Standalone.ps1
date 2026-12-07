$ErrorActionPreference = 'Stop'
try {
    $settings = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'settings.json') -Raw | ConvertFrom-Json
    $address = 'http://127.0.0.1:' + $settings.Port
    Start-ScheduledTask -TaskName $settings.TaskName -TaskPath '\'
    for ($attempt = 0; $attempt -lt 45; $attempt++) {
        try { $health = Invoke-RestMethod ($address + '/health') -TimeoutSec 2 } catch { $health = $null }
        if ($health.ok -and $health.app -eq $settings.AppId) {
            Start-Process ($address + $settings.StartPath)
            return
        }
        Start-Sleep -Milliseconds 400
    }
    throw "The app did not start. See $(Join-Path $PSScriptRoot 'standalone.log')."
} catch {
    Add-Type -AssemblyName PresentationFramework
    [void][System.Windows.MessageBox]::Show($_.Exception.Message, $settings.TaskName)
    exit 1
}
