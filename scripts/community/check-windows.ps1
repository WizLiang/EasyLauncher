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
# Keep both notices accessible without extracting app.asar, including for standalone updates.
$notices = @{
    'LICENSE-EasyLauncher-Community.txt' = 'LICENSE'
    'LICENSE-SCOPE.md' = 'app/LICENSE-SCOPE.md'
    'THIRD-PARTY-NOTICES.md' = 'app/THIRD-PARTY-NOTICES.md'
}
foreach ($folder in @($install, (Join-Path $install 'CommunityUpdate'))) {
    foreach ($name in $notices.Keys) {
        $source = (Get-FileHash -LiteralPath $notices[$name]).Hash
        $copy = (Get-FileHash -LiteralPath (Join-Path $folder $name)).Hash
        if ($copy -ne $source) { throw "Incorrect license or notice in $folder/$name" }
    }
}
$exe = Join-Path $install 'EasyLauncher.exe'
Push-Location -LiteralPath $install
try {
    # Exercise the entry point shipped to users, including the preflight.
    $module = Join-Path $install 'CommunityUpdate/lib/runtime-files.js'
    $original = [System.IO.File]::ReadAllBytes($module)
    Add-Content -LiteralPath $module -Value ' '
    $message = cmd.exe /d /c 'CommunityUpdate\Update.cmd < NUL'
    if ($LASTEXITCODE -eq 0 -or -not ($message -match 'failed verification') -or
        (Test-Path -LiteralPath 'CommunityUpdate/update-result.txt')) {
        throw 'Incomplete update files were not rejected before running the updater'
    }
    [System.IO.File]::WriteAllBytes($module, $original)
    cmd.exe /d /c 'CommunityUpdate\Update.cmd < NUL' | Out-Host
    if ($LASTEXITCODE) { throw 'Code-only update failed' }
} finally {
    Pop-Location
}

# First launch the unmodified installation exactly as a user would.
$portable = Start-Process -FilePath $exe -WorkingDirectory $install -PassThru
try {
    for ($n = 0; $n -lt 80; $n++) {
        Start-Sleep -Milliseconds 500
        $portable.Refresh()
        if ($portable.HasExited) { throw 'Exited before opening the import wizard' }
        if ($portable.MainWindowTitle -like 'EasyLauncher Community*') { break }
    }
    if ($portable.MainWindowTitle -notlike 'EasyLauncher Community*') { throw 'Missing import window' }
    Write-Host $portable.MainWindowTitle
    if (-not $portable.CloseMainWindow() -or -not $portable.WaitForExit(10000) -or $portable.ExitCode -ne 0) {
        throw 'Portable import window failed to close'
    }
} finally {
    if (-not $portable.HasExited) { $portable.Kill() }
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
