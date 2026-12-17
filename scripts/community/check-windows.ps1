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

# Use a temporary Electron entry point in this disposable copy. The ZIP and
# the app.asar being tested stay byte-for-byte identical to the build output.
$probe = Join-Path $install 'resources/app'
New-Item -ItemType Directory -Path $probe | Out-Null
Move-Item -LiteralPath (Join-Path $install 'resources/app.asar') -Destination $probe
Set-Content -LiteralPath (Join-Path $probe 'package.json') -Value '{"name":"easylauncher","main":"index.js","version":"1.0.0"}' -Encoding ascii
Copy-Item -LiteralPath "$PSScriptRoot/check-wizard.js" -Destination (Join-Path $probe 'index.js')
$log = Join-Path $probe 'wizard.log'
$stderr = Join-Path $work 'stderr.log'
$process = Start-Process -FilePath $exe -WorkingDirectory $install -PassThru -ArgumentList '--enable-logging' -RedirectStandardError $stderr
try {
    if (-not $process.WaitForExit(55000)) { throw 'Import wizard failed to close' }
    if ($process.ExitCode -ne 0 -or (Get-Content -LiteralPath $log -Tail 1) -ne 'Wizard ready') {
        throw "Import wizard failed. Exit code $($process.ExitCode)"
    }
} catch {
    $chromium = Join-Path $install 'data/logs/chromium.log'
    if (Test-Path -LiteralPath $chromium) { Get-Content -LiteralPath $chromium -Tail 25 }
    if (Test-Path -LiteralPath $stderr) { Get-Content -LiteralPath $stderr -Tail 25 }
    throw
} finally {
    if (-not $process.HasExited) { $process.Kill() }
    if (Test-Path -LiteralPath $log) { Get-Content -LiteralPath $log }
}
