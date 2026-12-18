# Build and test the Windows VSIX using the .NET Framework compiler.
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$ext = Join-Path $root 'extension'
$dist = Join-Path $root 'dist'
$spec = Get-Content -Raw -Encoding utf8 -LiteralPath (Join-Path $ext 'package.json') | ConvertFrom-Json
[xml]$manifest = Get-Content -Raw -Encoding utf8 -LiteralPath (Join-Path $root 'extension.vsixmanifest')
$identity = $manifest.PackageManifest.Metadata.Identity
if ($spec.version -ne $identity.Version -or $spec.name -ne $identity.Id -or $spec.publisher -ne $identity.Publisher) {
    throw 'Check package.json and extension.vsixmanifest. Their identities must agree.'
}
$framework = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319'
$csc = Join-Path $framework 'csc.exe'
$flags = @('/nologo','/optimize+','/platform:x64','/codepage:65001','/r:System.Drawing.dll','/r:System.Windows.Forms.dll',
    "/r:$framework\WPF\UIAutomationClient.dll","/r:$framework\WPF\UIAutomationTypes.dll","/r:$framework\WPF\WindowsBase.dll")
New-Item -Force -ItemType Directory -Path $dist | Out-Null
$overlay = Join-Path $dist 'SkyOverlay.exe'
Push-Location -LiteralPath $root
try {
    foreach ($script in Get-ChildItem -LiteralPath $ext -Filter '*.js' -File) {
        node --check $script.FullName
        if ($LASTEXITCODE) { throw "Invalid JavaScript in $($script.Name)" }
    }
    node tests/layout.cjs
    if ($LASTEXITCODE) { throw 'Layout tests failed' }
    & $csc @flags '/target:winexe' "/out:$overlay" extension\native\Overlay.cs extension\native\Picture.cs
    if ($LASTEXITCODE) { throw 'Could not compile the overlay' }
    foreach ($name in 'Focus','Explorer') {
        $test = Join-Path $dist ($name + 'Test.exe')
        & $csc @flags '/target:exe' "/out:$test" "tests\$name.cs"
        if ($LASTEXITCODE) { throw "Could not compile $name tests" }
        & $test $overlay
        if ($LASTEXITCODE) { throw "$name tests failed" }
    }
    Add-Type -AssemblyName System.IO.Compression
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $files = Get-Content -Encoding utf8 -LiteralPath 'pack-files.txt'
    $vsix = Join-Path $dist ("vscode-stickers-" + $spec.version + '.vsix')
    $temp = $vsix + '.' + [Guid]::NewGuid().ToString('N') + '.tmp'
    $zip = [IO.Compression.ZipFile]::Open($temp,[IO.Compression.ZipArchiveMode]::Create)
    try {
        foreach ($file in $files) {
            if ($file -notin '[Content_Types].xml','extension.vsixmanifest' -and
                ($file -notmatch '^extension/[\w./-]+$' -or $file.Contains('..'))) { throw "Invalid archive entry $file" }
            $source = if ($file -eq 'extension/SkyOverlay.exe') { $overlay } else { Join-Path $root $file }
            [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,$source,$file,[IO.Compression.CompressionLevel]::Optimal)
        }
    } finally { $zip.Dispose() }
    [IO.File]::Copy($temp,$vsix,$true)
    [IO.File]::Delete($temp)
    Write-Output "VSIX ready at $vsix"
} finally {
    Pop-Location
}
