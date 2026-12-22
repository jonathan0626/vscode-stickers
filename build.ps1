# Windows x64. No npm install required.
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$dist = Join-Path $root 'dist'
$stage = Join-Path $root '.build'
$utf8 = [Text.UTF8Encoding]::new($false)
$framework = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319'
$compiler = Join-Path $framework 'csc.exe'
$flags = @(
    '/nologo', '/optimize+', '/platform:x64', '/codepage:65001',
    '/r:System.Drawing.dll', '/r:System.Windows.Forms.dll',
    "/r:$framework\WPF\UIAutomationClient.dll", "/r:$framework\WPF\UIAutomationTypes.dll",
    "/r:$framework\WPF\WindowsBase.dll"
)

function Write-StickerArchive {
    param([string]$Destination, [System.Collections.IDictionary]$Entries)
    $temp = $Destination + '.' + [Guid]::NewGuid().ToString('N') + '.tmp'
    try {
        $zip = [IO.Compression.ZipFile]::Open($temp, [IO.Compression.ZipArchiveMode]::Create)
        try {
            foreach ($name in $Entries.Keys) {
                $source = $Entries[$name]
                [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
                    $zip, $source, $name, [IO.Compression.CompressionLevel]::Optimal)
            }
        } finally {
            $zip.Dispose()
        }

        # Verify the finished archive before replacing a previous local build.
        $check = [IO.Compression.ZipFile]::OpenRead($temp)
        try {
            if ($check.Entries.Count -ne $Entries.Count) { throw "Unexpected entry count in $temp" }
            foreach ($entry in $check.Entries) {
                $source = $Entries[$entry.FullName]
                if (!$source -or $entry.Length -ne (Get-Item -LiteralPath $source).Length) {
                    throw "Archive entry mismatch: $($entry.FullName)"
                }
            }
        } finally {
            $check.Dispose()
        }
        if ([IO.File]::Exists($Destination)) {
            # PowerShell 5.1 otherwise turns $null into an empty backup path.
            [IO.File]::Replace($temp, $Destination, [System.Management.Automation.Language.NullString]::Value)
        } else {
            [IO.File]::Move($temp, $Destination)
        }
    } finally {
        if ([IO.File]::Exists($temp)) { [IO.File]::Delete($temp) }
    }
    Write-Output "Built $Destination"
}

Push-Location -LiteralPath $root
try {
    $spec = Get-Content -Raw -Encoding utf8 -LiteralPath 'extension/package.json' | ConvertFrom-Json
    $version = $spec.version
    if ($version -notmatch '^\d+\.\d+\.\d+$') { throw 'Invalid release version' }
    $name = "vscode-stickers-$version"
    New-Item -ItemType Directory -Force -Path $dist,$stage | Out-Null
    Add-Type -AssemblyName System.IO.Compression
    Add-Type -AssemblyName System.IO.Compression.FileSystem

    foreach ($script in Get-ChildItem -LiteralPath 'extension' -Recurse -Filter '*.js' -File) {
        node --check $script.FullName
        if ($LASTEXITCODE) { throw "Invalid JavaScript in $($script.Name)" }
    }
    $tests = @(Get-ChildItem -LiteralPath 'tests' -File -Filter '*.cjs' | Sort-Object Name | ForEach-Object { $_.FullName })
    if (!$tests.Count) { throw 'No JavaScript tests found' }
    node --test @tests
    if ($LASTEXITCODE) { throw 'JavaScript tests failed' }

    $overlay = Join-Path $stage 'SkyOverlay.exe'
    & $compiler @flags '/target:winexe' "/out:$overlay" extension\native\Overlay.cs extension\native\Picture.cs extension\native\LayoutReader.cs
    if ($LASTEXITCODE) { throw 'Could not compile the overlay' }
    $isolation = Join-Path $stage 'IsolationTest.exe'
    & $compiler @flags '/target:exe' '/main:IsolationTests' "/out:$isolation" tests\Isolation.cs extension\native\Overlay.cs extension\native\Picture.cs extension\native\LayoutReader.cs
    if ($LASTEXITCODE) { throw 'Could not compile isolation tests' }
    & $isolation
    if ($LASTEXITCODE) { throw 'Overlay isolation checks failed' }
    foreach ($test in 'Focus', 'Explorer', 'Frames') {
        $runner = Join-Path $stage ($test + 'Test.exe')
        & $compiler @flags '/target:exe' "/out:$runner" "tests\$test.cs"
        if ($LASTEXITCODE) { throw "Could not compile $test tests" }
        & $runner $overlay
        if ($LASTEXITCODE) { throw "$test tests failed" }
    }

    $template = Get-Content -Raw -Encoding utf8 -LiteralPath 'packaging/extension.vsixmanifest'
    $strings = Get-Content -Raw -Encoding utf8 -LiteralPath 'extension/package.nls.json' | ConvertFrom-Json
    $manifest = $template.Replace('@@VERSION@@', $version).Replace(
        '@@DESCRIPTION@@', [Security.SecurityElement]::Escape($strings.description))
    $meta = ([xml]$manifest).PackageManifest.Metadata
    if ($spec.name -ne $meta.Identity.Id -or $spec.publisher -ne $meta.Identity.Publisher -or
        $spec.displayName -ne $meta.DisplayName -or $version -ne $meta.Identity.Version) {
        throw 'Check package.json and extension.vsixmanifest'
    }
    $manifestPath = Join-Path $stage 'extension.vsixmanifest'
    [IO.File]::WriteAllText($manifestPath, $manifest, $utf8)
    $entries = [ordered]@{}
    foreach ($file in Get-Content -Encoding utf8 -LiteralPath 'packaging/pack-files.txt') {
        if ($entries.Contains($file)) { throw "Duplicate package entry $file" }
        $entries[$file] = switch ($file) {
            '[Content_Types].xml' { Join-Path $root 'packaging/[Content_Types].xml' }
            'extension.vsixmanifest' { $manifestPath }
            'extension/SkyOverlay.exe' { $overlay }
            default {
                if ($file -notmatch '^extension/[\w./-]+$' -or $file.Contains('..')) { throw "Invalid entry $file" }
                Join-Path $root $file
            }
        }
    }
    $vsix = Join-Path $dist "$name.vsix"
    Write-StickerArchive $vsix $entries

    $guide = Join-Path $stage 'README.html'
    node packaging/guide.cjs $guide
    if ($LASTEXITCODE) { throw 'Could not create the offline guide' }
    $installer = Get-Content -Raw -Encoding utf8 -LiteralPath 'packaging/Install.cmd'
    $installer = $installer.Replace('@@VERSION@@', $version) -replace "\r?\n", ([Environment]::NewLine)
    $launcher = Join-Path $stage 'Install.cmd'
    [IO.File]::WriteAllText($launcher, $installer, $utf8)
    $bundle = [ordered]@{
        "$name/Install.cmd" = $launcher
        "$name/$name.vsix" = $vsix
        "$name/README.html" = $guide
    }
    foreach ($file in 'README.md','NOTICE.txt','Apache-2.0.txt') {
        $bundle["$name/$file"] = Join-Path $root "extension/$file"
    }
    # The profile links to this asset through releases/latest/download.
    # Keep the extracted folder and the VSIX versioned for side-by-side downloads.
    $windowsZip = Join-Path $dist 'vscode-stickers-windows-x64.zip'
    $readme = Get-Content -Raw -Encoding utf8 -LiteralPath 'README.md'
    $release = 'https://github.com/jonathan0626/vscode-stickers/releases'
    foreach ($file in @([IO.Path]::GetFileName($vsix), [IO.Path]::GetFileName($windowsZip), 'SHA256SUMS.txt')) {
        if (!$readme.Contains("$release/download/v$version/$file")) { throw "Missing README download for $file" }
    }
    if (!$readme.Contains("$release/tag/v$version")) { throw "Missing release notes for $version" }
    Write-StickerArchive $windowsZip $bundle
    $checksums = foreach ($package in $vsix,$windowsZip) {
        $hash = (Get-FileHash -LiteralPath $package -Algorithm SHA256).Hash.ToLowerInvariant()
        $hash + '  ' + [IO.Path]::GetFileName($package)
    }
    [IO.File]::WriteAllLines((Join-Path $dist 'SHA256SUMS.txt'), [string[]]$checksums, $utf8)
} finally {
    Pop-Location
}
