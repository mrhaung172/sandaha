[CmdletBinding()]
param(
    [ValidateSet('All', 'Frontend', 'Backend', 'Rollback')]
    [string]$Part = 'All',
    [string]$Server = 'bsy-production',
    [switch]$BuildOnly,
    [switch]$StageOnly
)
$ErrorActionPreference = 'Stop'
$sshOptions = @('-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes')

function Invoke-CheckedCommand {
    param([string]$Program)
    & $Program @args
    if ($LASTEXITCODE -ne 0) { throw "$Program failed (exit $LASTEXITCODE)" }
}

$oldLinker = $env:CARGO_TARGET_X86_64_UNKNOWN_LINUX_MUSL_LINKER
Push-Location "$PSScriptRoot\.."
try {
    if ($Part -eq 'Rollback') {
        if ($StageOnly -or $BuildOnly) { throw 'Rollback cannot be staged.' }
        Invoke-CheckedCommand ssh.exe @sshOptions $Server 'cd /opt/sandaha/current && bash release.sh Rollback'
        return
    }
    $version = Get-Date -Format 'yyyyMMdd-HHmmss-fff'
    $build = "$PSScriptRoot\.build\$version"
    $remote = "/opt/sandaha/releases/$version"
    New-Item -ItemType Directory -Path $build | Out-Null
    Copy-Item deploy/release.sh $build
    if ($Part -ne 'Frontend') {
        $target = 'x86_64-unknown-linux-musl'
        $env:CARGO_TARGET_X86_64_UNKNOWN_LINUX_MUSL_LINKER = 'rust-lld'
        Invoke-CheckedCommand cargo.exe test --locked --manifest-path server/Cargo.toml
        Invoke-CheckedCommand cargo.exe build --locked --release --target $target --manifest-path server/Cargo.toml --target-dir server/target
        New-Item -ItemType Directory -Path "$build\app" | Out-Null
        Copy-Item "server\target\$target\release\sandaha-server" "$build\app\sandaha-server"
        Copy-Item deploy/sandaha.service $build
    }
    if ($Part -ne 'Backend') {
        Invoke-CheckedCommand npm.cmd --prefix web-client ci --no-audit --no-fund
        Invoke-CheckedCommand npm.cmd --prefix web-client run typecheck
        Invoke-CheckedCommand npm.cmd --prefix web-client run build
        Copy-Item web-client/dist "$build\web" -Recurse
    }
    $commit = Invoke-CheckedCommand git.exe rev-parse --short HEAD
    if (Invoke-CheckedCommand git.exe status --porcelain) { $commit += '-dirty' }
    "source=$commit part=$Part" | Set-Content -Path "$build\version.txt" -Encoding Ascii
    $archive = "$build.tar.gz"
    Invoke-CheckedCommand tar.exe -czf $archive -C $build .
    if ($BuildOnly) { Write-Output "Local archive $archive"; return }
    $hash = (Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash.ToLowerInvariant()
    Invoke-CheckedCommand ssh.exe @sshOptions $Server "mkdir -p /opt/sandaha/releases && mkdir $remote"
    Invoke-CheckedCommand scp.exe @sshOptions $archive "${Server}:$remote/package.tar.gz"
    $cmd = "cd $remote && echo '$hash  package.tar.gz' | sha256sum -c - && umask 022 && tar --no-same-owner --no-same-permissions -xzf package.tar.gz && rm package.tar.gz"
    if ($Part -ne 'Frontend') { $cmd += " && chmod 755 app/sandaha-server" }
    if (!$StageOnly) { $cmd += " && bash release.sh $Part" }
    Invoke-CheckedCommand ssh.exe @sshOptions $Server $cmd
    Write-Output "Release directory $remote"
} finally {
    $env:CARGO_TARGET_X86_64_UNKNOWN_LINUX_MUSL_LINKER = $oldLinker
    Pop-Location
}
