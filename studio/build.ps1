$ErrorActionPreference = 'Stop'
$output = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\artifacts\MARGIN-Studio.exe'))
$null = New-Item -ItemType Directory -Force -Path (Split-Path -Parent $output)

Push-Location (Join-Path $PSScriptRoot 'frontend')
try {
    npm ci
    if ($LASTEXITCODE -ne 0) { throw 'npm ci failed.' }
    npm run build
    if ($LASTEXITCODE -ne 0) { throw 'Frontend build failed.' }
} finally {
    Pop-Location
}

Push-Location $PSScriptRoot
try {
    go build -trimpath -ldflags='-H windowsgui' -o $output .
    if ($LASTEXITCODE -ne 0) { throw 'Desktop build failed.' }
} finally {
    Pop-Location
}
Write-Output $output
