# SPDX-License-Identifier: AGPL-3.0-only
$ErrorActionPreference = 'Stop'

$rootDir = Split-Path -Parent $PSScriptRoot
Push-Location $rootDir
try {
  node --test parser.test.mjs
  if ($LASTEXITCODE -ne 0) {
    throw "Unit tests failed with exit code $LASTEXITCODE."
  }

  $manifest = Get-Content -Raw -Path (Join-Path $rootDir 'manifest.json') | ConvertFrom-Json
  $version = $manifest.version
  if (-not $version) {
    throw 'manifest.json is missing version.'
  }

  $distDir = Join-Path $rootDir 'dist'
  New-Item -ItemType Directory -Force -Path $distDir | Out-Null
  $zipPath = Join-Path $distDir "otto-zahlungskalender-v$version.zip"
  if (Test-Path $zipPath) {
    Remove-Item -Force $zipPath
  }

  Add-Type -AssemblyName System.IO.Compression
  Add-Type -AssemblyName System.IO.Compression.FileSystem

  $runtimeFiles = @(
    'manifest.json',
    'LICENSE',
    'parser.js',
    'content.js',
    'injected.css',
    'icons/icon16.png',
    'icons/icon48.png',
    'icons/icon128.png'
  )

  $zip = [System.IO.Compression.ZipFile]::Open($zipPath, [System.IO.Compression.ZipArchiveMode]::Create)
  try {
    foreach ($relPath in $runtimeFiles) {
      $fullPath = Join-Path $rootDir $relPath
      if (-not (Test-Path $fullPath)) {
        throw "Missing runtime file: $relPath"
      }
      $entryName = $relPath -replace '\\', '/'
      [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
        $zip,
        $fullPath,
        $entryName,
        [System.IO.Compression.CompressionLevel]::Optimal
      ) | Out-Null
    }
  } finally {
    $zip.Dispose()
  }

  Write-Output "Created: $zipPath"
} finally {
  Pop-Location
}
