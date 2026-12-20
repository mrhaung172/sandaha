[CmdletBinding()]
param(
    [ValidateSet('All', 'Frontend', 'Backend', 'Rollback')]
    [string]$Part = 'All',
    [string]$Server = 'bsy-production',
    [string]$JavaHome = $env:JAVA_HOME,
    [string]$Maven = 'mvn.cmd',
    [switch]$StageOnly
)
$ErrorActionPreference = 'Stop'
$sshOptions = @('-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes')

function Invoke-CheckedCommand {
    param([string]$Program)
    & $Program @args
    if ($LASTEXITCODE -ne 0) { throw "$Program failed (exit $LASTEXITCODE)" }
}

$oldJava = $env:JAVA_HOME
Push-Location "$PSScriptRoot\.."
try {
    if ($Part -eq 'Rollback') {
        if ($StageOnly) { throw 'Rollback cannot be staged.' }
        Invoke-CheckedCommand ssh.exe @sshOptions $Server 'cd /opt/sandaha/current && bash release.sh Rollback'
        return
    }
    $version = Get-Date -Format 'yyyyMMdd-HHmmss-fff'
    $build = "$PSScriptRoot\.build\$version"
    $remote = "/opt/sandaha/releases/$version"
    New-Item -ItemType Directory -Path $build | Out-Null
    Copy-Item deploy/release.sh $build
    if ($Part -ne 'Frontend') {
        if ($JavaHome) { $env:JAVA_HOME = $JavaHome }
        if ($Maven -eq 'mvn.cmd' -and !(Get-Command $Maven -ErrorAction SilentlyContinue)) {
            $Maven = Get-ChildItem "$HOME\.m2\wrapper\dists\apache-maven-3.9*\*\*\bin\mvn.cmd" |
                Select-Object -First 1 -ExpandProperty FullName
            if (!$Maven) { throw 'Maven 3.9+ required. Specify -Maven with the path to mvn.cmd.' }
        }
        Invoke-CheckedCommand $Maven -B -ntp -f server/pom.xml clean package
        $jar = Get-Item server/game-server/target/game-server-*.jar
        New-Item -ItemType Directory -Path "$build\app" | Out-Null
        Copy-Item $jar.FullName "$build\app\game-server.jar"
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
    $hash = (Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash.ToLowerInvariant()
    Invoke-CheckedCommand ssh.exe @sshOptions $Server "mkdir -p /opt/sandaha/releases && mkdir $remote"
    Invoke-CheckedCommand scp.exe @sshOptions $archive "${Server}:$remote/package.tar.gz"
    $cmd = "cd $remote && echo '$hash  package.tar.gz' | sha256sum -c - && umask 022 && tar --no-same-owner --no-same-permissions -xzf package.tar.gz && rm package.tar.gz"
    if (!$StageOnly) { $cmd += " && bash release.sh $Part" }
    Invoke-CheckedCommand ssh.exe @sshOptions $Server $cmd
    Write-Output "Release directory $remote"
} finally {
    $env:JAVA_HOME = $oldJava
    Pop-Location
}
