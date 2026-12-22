# Architecture

The extension has three execution contexts. The Node extension host owns settings and files. The webview owns the editable preview. A Windows helper draws stickers outside the gallery.

```mermaid
flowchart LR
    Panel["Gallery webview"] -->|actions| Host["VS Code extension host"]
    Host -->|catalog and settings| Panel
    Host -->|validated updates| Config["Global settings and storage"]
    Host <-->|read or write| Pack[".skytheme v1"]
    Host -->|show / hide / quit| Native["SkyOverlay.exe"]
    Native -->|status| Host
```

## Where to make a change

| Area | Entry points | Contract |
| --- | --- | --- |
| Commands and configuration | [extension.js](../extension/extension.js), [host-settings.js](../extension/lib/host-settings.js) | Keep `sky-tools.sky-stickers`, `skyStickers.*` and existing storage keys stable across upgrades. |
| Panel lifecycle | [gallery.js](../extension/lib/gallery.js), [gallery-actions.js](../extension/lib/gallery-actions.js) | Queue initial updates until the panel sends `ready`. Ignore responses for a disposed panel. |
| Editors | [gallery-ui.js](../extension/webview/gallery-ui.js), [studio.js](../extension/webview/studio.js) | The gallery applies host snapshots before forwarding updates to palette, folder and sharing controls. |
| Files and thumbnails | [catalog.js](../extension/lib/catalog.js), [library.js](../extension/lib/library.js), [image-info.js](../extension/lib/image-info.js) | Scan selected images at startup. A full scan uses batches of four and caches metadata by modification time, change time and size. |
| Appearance | [palette.js](../extension/lib/palette.js), [folder-art.js](../extension/lib/folder-art.js) | Keep separate light and dark color records. Match specific folder names before the catch-all rule. |
| Theme exchange | [theme-pack.js](../extension/lib/theme-pack.js), [transfer.js](../extension/lib/transfer.js) | Validate before preview, then apply selected sections and track changes for recovery. |
| Native rendering | [overlay.js](../extension/lib/overlay.js), [Overlay.cs](../extension/native/Overlay.cs), [Picture.cs](../extension/native/Picture.cs) | Send placement state over standard input. Share decoded frames across positions while retaining independent render surfaces. |

## A sticker selection

1. The host generates HTML from bundled assets with a new nonce per panel. The webview can load the packaged media and the two local artwork directories. The [VS Code webview guide](https://code.visualstudio.com/api/extension-guides/webview) describes this resource model.
2. The webview filters the catalog, decodes visible thumbnails and previews the selected image. The position view is an illustration. It does not measure a running editor window.
3. **Apply** sends a position and catalog ID. The host checks the selection and updates application settings. Commands, file refreshes and imports share a queue.
4. The host recomputes placement when focus, tabs, configuration or gallery visibility changes. An unchanged placement needs no new pipe write. Closing the extension ends the helper's input.
5. A `show` message contains 19 space-separated fields, including its verb and two reserved fields. The native helper checks the packet, resolves a local image key and decodes only visible placements. `hide` suppresses drawing and `quit` stops the helper.

## Window isolation

The helper tracks the foreground Code window by handle. Each sticker is an independent, click-through popup with no Win32 owner. This keeps the helper and VS Code on separate input queues.

[LayoutReader.cs](../extension/native/LayoutReader.cs) confines UI Automation calls to one background MTA thread. The drawing thread reads immutable snapshots, rejects stale positions and never waits for a probe. If a probe takes six seconds, the helper hides its windows and exits. The extension waits for an explicit retry before starting another helper.

[Overlay process management](../extension/lib/overlay-process.js) allows one helper per extension host. While stickers are active, the host sends a ping every eight seconds. The drawing thread must reply within four seconds. A stalled renderer, broken pipe or unexpected exit pauses stickers until the user retries. A retiring child has 1.8 seconds to exit before the host requests termination of that child. Its replacement waits for the exit event. While the pipe is full, the host retains only the most recent position request.

## Resource use

- Activation reads the bundled image index and checks only the user files needed for the three positions. Opening the gallery, refreshing it or working with a theme file can trigger a full scan.
- The gallery drops offscreen thumbnails and closes the preview decoder after 3.5 seconds away. It keeps at most 2 MiB of compressed data for the selected animation. Changing the selection or image revision clears that cache.
- The native helper stops measuring the layout while hidden. After 15 seconds the host closes the helper, releasing its decoded frames and Windows resources. Returning to the editor starts it on demand.
- Opening an editor tab hides the center layer immediately. The decoder stays available for 1.4 seconds to avoid decoding the same animation repeatedly during fast tab switches.

## Display language

VS Code resolves the manifest labels using [package.nls.json](../extension/package.nls.json) and [package.nls.zh.json](../extension/package.nls.zh.json). The host uses `vscode.env.language` to select the matching English or Traditional Chinese strings in [l10n](../extension/l10n). The gallery loads its labels and messages on first use. Only bundled labels are inserted into HTML. Image and rule names remain data.

Theme IDs retain their original values so existing settings, palette overrides and shortcuts survive a language change. The exported theme format is language independent.

## Theme files and recovery

A v1 file contains the `SKYTHEME` signature, a little-endian 32-bit metadata length, UTF-8 JSON, image bytes and a SHA-256 digest. The digest checks integrity. It does not authenticate the sender.

The gallery and host [compare the selected sections](../extension/webview/export-review.js) before export. The host collects the reviewed inputs, checks them again after reading the images and after the save dialog, then writes the prepared bytes. A change refreshes the preview for another review and leaves the destination untouched. Unchecked sections and unsaved palette edits stay out of the file.

The importer checks size, structure, references and image metadata. Previewing changes no settings. A subsequent selection invalidates the prior preview. The commit step records affected settings, tracks created paths and attempts to restore changes on failure. If recovery cannot establish that a file is safe to remove, it keeps the file. A successful manual undo leaves imported stickers in the library.

Local images live under the extension's global storage. Folder icons are copied into the extension's theme cache for VS Code to resolve. Exported files may contain original image metadata, filenames and rule names. Review the file list before sharing.

## Verification

Run from the repository root on Windows x64 with Node.js 22+.

```powershell
# Built-in Node runner, mock editor API and temporary storage
npm test

# Compile the helper, run native console tests and verify both packages
.\build.ps1

# Optional webview checks in a disposable headless shell
npm ci --ignore-scripts
npx playwright install --only-shell chromium
npm run test:webview

# Rebuild the documentation screenshots after UI changes
npm run screenshots
```

The browser suite loads the real webview with an in-memory host at 320, 460, 760 and 1180 px. The native console tests use synthetic geometry, focus classifications, a small APNG fixture and the bundled GIF. These tests do not launch VS Code or a live desktop overlay.

For a release, check actual Explorer alignment, high DPI, tab transitions and focus changes in a separate Windows profile. Verify the bundled guide and the VSIX before publishing. The [packaging allowlist](../packaging/pack-files.txt) controls what ships.
