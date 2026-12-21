'use strict';
const { msg } = require('./i18n');

// Check container structure and decode budgets before the gallery or native
// helper opens an image. Pixel decoding remains the renderer's responsibility.
const path = require('node:path');
const exts = ['png', 'apng', 'jpg', 'jpeg', 'gif'];
const MAX = 8 * 1024 * 1024;
const PNG = Buffer.from('89504e470d0a1a0a', 'hex');

function ensure(condition) {
  if (!condition) throw Error(msg('damagedImage'));
}

function bounds(w, h, count = 1) {
  if (
    !w ||
    !h ||
    w > 4096 ||
    h > 4096 ||
    count < 1 ||
    count > 240 ||
    (count > 1 && (w > 1024 || h > 1024 || w * h * count > 48000000))
  ) {
    throw Error(msg('dimensions'));
  }
  return { w, h, count, motion: count > 1 };
}

function png(b) {
  ensure(b.subarray(0, 8).equals(PNG));
  let w,
    h,
    count = 0,
    frames = 0,
    sequence = 0;
  let imageData = false,
    frameData = false,
    defaultFrame = false;
  for (let i = 8; i + 12 <= b.length; ) {
    const size = b.readUInt32BE(i),
      type = b.toString('latin1', i + 4, i + 8),
      p = i + 8;
    ensure(size <= b.length - i - 12 && (i !== 8 || type === 'IHDR'));
    switch (type) {
      case 'IHDR':
        ensure(i === 8 && size === 13);
        w = b.readUInt32BE(p);
        h = b.readUInt32BE(p + 4);
        bounds(w, h);
        break;
      case 'acTL':
        ensure(size === 8 && !count && !imageData);
        count = b.readUInt32BE(p);
        bounds(w, h, count);
        if (count > 1 && (b[24] !== 8 || b[25] !== 6)) throw Error(msg('animatedFormat'));
        break;
      case 'fcTL': {
        ensure(
          frames < count && (!frames || frameData) && size === 26 && b.readUInt32BE(p) === sequence++
        );
        const width = b.readUInt32BE(p + 4),
          height = b.readUInt32BE(p + 8);
        const x = b.readUInt32BE(p + 12),
          y = b.readUInt32BE(p + 16);
        ensure(width && height && width + x <= w && height + y <= h && b[p + 24] <= 2 && b[p + 25] <= 1);
        // The optional first fcTL can make the default PNG part of the animation.
        defaultFrame = !imageData;
        if (defaultFrame) ensure(width === w && height === h);
        frames++;
        frameData = false;
        break;
      }
      case 'IDAT':
        ensure(!frames || defaultFrame);
        imageData ||= size > 0;
        if (defaultFrame) frameData = imageData;
        break;
      case 'fdAT':
        ensure(imageData && frames && !defaultFrame && size >= 4 && b.readUInt32BE(p) === sequence++);
        frameData ||= size > 4;
        break;
      case 'IEND':
        ensure(size === 0 && imageData && frames === count && (!frames || frameData));
        return bounds(w, h, count || 1);
    }
    i += size + 12;
  }
  ensure(false);
}

function gif(b) {
  ensure(b.length >= 13 && /^GIF8[79]a$/.test(b.toString('latin1', 0, 6)));
  const w = b.readUInt16LE(6),
    h = b.readUInt16LE(8);
  const tableSize = (flag) => (flag & 128 ? 3 * (2 << (flag & 7)) : 0);
  let cursor = 13 + tableSize(b[10]),
    count = 0;
  function skipBlocks() {
    while (cursor < b.length) {
      const size = b[cursor++];
      if (!size) return;
      cursor += size;
    }
    ensure(false);
  }
  while (cursor < b.length) {
    const type = b[cursor++];
    if (type === 0x3b) return bounds(w, h, count);
    if (type === 0x21) {
      cursor++;
      skipBlocks();
      continue;
    }
    ensure(type === 0x2c && cursor + 9 < b.length);
    const x = b.readUInt16LE(cursor),
      y = b.readUInt16LE(cursor + 2);
    const width = b.readUInt16LE(cursor + 4),
      height = b.readUInt16LE(cursor + 6);
    ensure(width && height && x + width <= w && y + height <= h);
    cursor += 9 + tableSize(b[cursor + 8]);
    ensure(b[cursor] >= 2 && b[cursor] <= 8 && b[cursor + 1] > 0);
    cursor++; // LZW minimum code size
    skipBlocks();
    bounds(w, h, ++count);
  }
  ensure(false);
}

function jpeg(b) {
  ensure(b[0] === 255 && b[1] === 216);
  let info;
  for (let i = 2; i + 3 < b.length; ) {
    ensure(b[i++] === 255);
    while (b[i] === 255) i++;
    ensure(i + 3 <= b.length);
    const marker = b[i++],
      len = b.readUInt16BE(i);
    ensure(len >= 2 && len <= b.length - i);
    if ([192, 193, 194].includes(marker)) {
      ensure(!info && len >= 11 && len === 8 + 3 * b[i + 7]);
      info = bounds(b.readUInt16BE(i + 5), b.readUInt16BE(i + 3));
    }
    if (marker === 218) {
      ensure(info && len >= 8 && b.indexOf(Buffer.from([255, 217]), i + len + 1) >= 0);
      return info;
    }
    i += len;
  }
  ensure(false);
}

function inspect(bytes, name) {
  const ext = path.extname(name).toLowerCase().slice(1);
  if (!exts.includes(ext) || !Buffer.isBuffer(bytes) || bytes.length < 10 || bytes.length > MAX)
    throw Error(msg('invalidImage'));
  if (ext === 'gif') return gif(bytes);
  if (ext === 'jpg' || ext === 'jpeg') return jpeg(bytes);
  return png(bytes);
}

function requireFolderIcon(name, metadata, message) {
  if (metadata.motion || !/\.(png|jpe?g)$/i.test(name)) {
    throw Error(message || msg('staticOnly'));
  }
}

module.exports = { inspect, requireFolderIcon, exts, MAX };
