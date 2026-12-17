# Tests a clean copy only. No legacy applications, game assets or account data.
$ErrorActionPreference = 'Stop'
$work = Join-Path $env:RUNNER_TEMP ("Community " + [guid]::NewGuid())
New-Item -ItemType Directory -Path $work | Out-Null
$runtime = Join-Path $work 'electron.zip'
$output = Join-Path $work 'output'
$install = Join-Path $work '社区版 Portable'

Invoke-WebRequest 'https://github.com/electron/electron/releases/download/v11.5.0/electron-v11.5.0-win32-x64.zip' -OutFile $runtime
python scripts/community/build.py $runtime --output $output
if ($LASTEXITCODE) { throw 'Packaging failed' }
Expand-Archive -LiteralPath (Get-ChildItem $output -Filter '*-Portable.zip').FullName -DestinationPath $install
Expand-Archive -LiteralPath (Get-ChildItem $output -Filter '*-Update.zip').FullName -DestinationPath $install
$exe = Join-Path $install 'EasyLauncher.exe'
$env:ELECTRON_RUN_AS_NODE = '1'
try {
    & $exe (Join-Path $install 'CommunityUpdate/update.js') | Out-Host
    if ($LASTEXITCODE) { throw 'Code-only update failed' }
} finally {
    Remove-Item Env:ELECTRON_RUN_AS_NODE
}

$process = Start-Process -FilePath $exe -WorkingDirectory $install -PassThru
try {
    for ($n = 0; $n -lt 80; $n++) {
        Start-Sleep -Milliseconds 500
        $process.Refresh()
        if ($process.HasExited) { throw 'Exited before opening the import wizard' }
        if ($process.MainWindowTitle -like 'EasyLauncher Community*') {
            Write-Host $process.MainWindowTitle
            if (-not $process.CloseMainWindow() -or -not $process.WaitForExit(10000)) {
                throw 'Import wizard failed to close'
            }
            if ($process.ExitCode -ne 0) { throw 'Unexpected exit code' }
            return
        }
    }
    throw "Import wizard did not open. Window title $($process.MainWindowTitle)"
} finally {
    if (-not $process.HasExited) { $process.Kill() }
}
