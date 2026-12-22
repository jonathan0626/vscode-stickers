// Render the bundled, offline copy of the short user guide. The input uses
// headings, paragraphs, lists, inline code, emphasis and contribution links.
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const { version } = require('../extension/package.json');
const read = (file) => fs.readFileSync(path.join(root, file));
const source = read('extension/README.md').toString('utf8');
const shots = { 貼圖: ['gallery'], 配色與圖示: ['palette', 'folders'], 主題分享: ['preview'] };

function inline(value) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replace(
      /\[([^\]\n]+)\]\((https:\/\/github\.com\/jonathan0626\/vscode-stickers\/blob\/jonathan_basicneeds\/CONTRIBUTING\.md(?:#繁體中文)?)\)/g,
      '<a href="$2">$1</a>'
    )
    .replace(/\x60([^\x60]+)\x60/g, '<code>$1</code>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
}

const body = [];
let section;
function illustrations() {
  for (const name of shots[section] || []) {
    const png = read('docs/' + name + '.png').toString('base64');
    body.push('<img alt="' + section + '" src="data:image/png;base64,' + png + '">');
  }
}
for (const block of source.trim().split(/\r?\n\r?\n/)) {
  if (block.startsWith('# ')) {
    body.push('<h1>' + inline(block.slice(2)) + ' <small>v' + version + '</small></h1>');
  } else if (block.startsWith('## ')) {
    illustrations();
    section = block.slice(3);
    body.push('<h2>' + inline(section) + '</h2>');
  } else if (block.startsWith('- ')) {
    const items = block.split(/\r?\n/).map((line) => '<li>' + inline(line.slice(2)) + '</li>');
    body.push('<ul>' + items.join('') + '</ul>');
  } else {
    body.push('<p>' + inline(block) + '</p>');
  }
}
illustrations();
const html = [
  '<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8">',
  '<meta name="viewport" content="width=device-width,initial-scale=1">',
  '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; style-src \'unsafe-inline\'">',
  '<title>vscode-stickers ' + version + '</title>',
  '<style>',
  ':root{color-scheme:light dark;--ink:#132c42;--muted:#416279;--line:#d4e0e8;--code:#ecf5fc}',
  '@media(prefers-color-scheme:dark){:root{--ink:#e6f3ff;--muted:#9fbed4;--line:#344756;--code:#19354b}}',
  'body{max-width:760px;padding:0 20px;margin:40px auto;color:var(--ink);font:16px/1.8 "Segoe UI","Microsoft JhengHei",sans-serif;overflow-wrap:anywhere}',
  'h1{font-size:clamp(24px,5vw,34px);margin:0}small{font-size:14px;color:var(--muted)}',
  'h2{margin:32px 0 12px;padding-top:16px;border-top:1px solid var(--line);font-size:20px}',
  'ul{padding-left:22px}li{margin:6px 0}code{font-size:.9em;background:var(--code);padding:2px 5px;border-radius:4px}',
  'a{color:var(--muted);text-underline-offset:3px}',
  'img{display:block;width:100%;border-radius:10px;margin:18px 0}h2{break-after:avoid}img{break-inside:avoid}',
  '</style></head><body><main>',
  ...body,
  '</main></body></html>',
].join('\n');
fs.writeFileSync(process.argv[2], html);
