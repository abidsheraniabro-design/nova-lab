$ErrorActionPreference = 'Stop'
$installer = Join-Path $PWD 'release/NOVA-LAB-Setup.exe'
$installDirectory = Join-Path $env:RUNNER_TEMP 'nova-lab-installed-smoke'

if (!(Test-Path -LiteralPath $installer -PathType Leaf)) {
  throw "NSIS installer was not produced: $installer"
}

$install = Start-Process -FilePath $installer -ArgumentList @('/S', "/D=$installDirectory") -Wait -PassThru
if ($install.ExitCode -ne 0) {
  throw "Silent NSIS install failed with exit code $($install.ExitCode)."
}

$application = Join-Path $installDirectory 'NOVA LAB.exe'
$uninstaller = Join-Path $installDirectory 'Uninstall NOVA LAB.exe'
if (!(Test-Path -LiteralPath $application -PathType Leaf)) {
  throw 'Installer completed without the expected NOVA LAB application executable.'
}
if (!(Test-Path -LiteralPath $uninstaller -PathType Leaf)) {
  throw 'Installer did not create its uninstaller.'
}

$process = Start-Process -FilePath $application -ArgumentList @('--disable-gpu') -PassThru
Start-Sleep -Seconds 12
$process.Refresh()
if ($process.HasExited) {
  throw "Installed application exited during startup (exit code $($process.ExitCode))."
}
Stop-Process -Id $process.Id -Force
Wait-Process -Id $process.Id -ErrorAction SilentlyContinue

$remove = Start-Process -FilePath $uninstaller -ArgumentList @('/S') -Wait -PassThru
if ($remove.ExitCode -ne 0) {
  throw "Silent uninstall failed with exit code $($remove.ExitCode)."
}
if (Test-Path -LiteralPath $installDirectory) {
  throw 'Uninstaller left the temporary application installation directory behind.'
}

Write-Host 'NSIS install, executable presence, 12-second app startup, and uninstall smoke checks passed.'
