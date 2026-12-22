'use strict';

// The webview and the extension host build the same path-free description of
// the selected sections. The host always writes from its own data.
function exportSources(entries, s, scope) {
  const positions = [s.left, s.center, s.corner];
  return entries.filter(
    (item) => positions.includes(item.id) || scope === 'all' || (scope === 'mine' && item.user)
  );
}

function exportReview(parts, { settings: s, palette, folders, sources, scope }) {
  const review = {};
  if (parts.palette) review.palette = { mode: s.theme, light: palette.light, dark: palette.dark };
  if (parts.folders) {
    const builtin = s.icons === 'all' || s.icons === 'folders';
    review.folders = {
      active: s.icons,
      base: builtin ? s.icons : folders.base,
      paused: s.icons === 'custom' && !!folders.paused,
      back: builtin ? null : folders.back || null,
      rows: folders.rows.map(({ name, closed, open }) => ({ name, closed, open })),
    };
  }
  if (parts.stickers) {
    review.stickers = {
      scope,
      positions: [s.left, s.center, s.corner],
      images: sources.map(({ id, rev, name }) => [id, rev, name]),
      shown: s.shown && s.corner !== 'off',
      dim: s.dim,
      size: s.size,
      centerSize: s.centerSize,
      opacity: s.opacity,
    };
    if (s.left && s.left !== 'off')
      Object.assign(review.stickers, {
        leftShown: s.leftShown,
        leftSize: s.leftSize,
        leftOpacity: s.leftOpacity,
        leftDim: s.leftDim,
      });
  }
  return review;
}

if (typeof module !== 'undefined') module.exports = { exportReview, exportSources };
