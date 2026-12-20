// A single decoder serves the selected preview. The browser animates visible
// thumbnails natively. Detaching their sources stops work outside the grid.
function createPreview({ $, icon, note }) {
  const stage = $('large');
  const pause = $('pauseBtn');
  const replay = $('replay');
  const nearby = new Set();
  const mounted = new Set();
  const sources = new WeakMap();
  let active = false;
  let selected;
  let compressed;
  let current;
  let paused = false;
  let closed = false;

  const visible = () => active && !document.hidden && !closed;

  function syncThumbnail(img) {
    if (visible() && nearby.has(img) && !img.closest('[hidden]')) {
      if (!mounted.has(img)) {
        img.src = sources.get(img);
        mounted.add(img);
      }
    } else if (mounted.delete(img)) {
      img.removeAttribute('src');
    }
  }

  const observer = new IntersectionObserver(
    (changes) => {
      for (const { target, isIntersecting } of changes) {
        if (!sources.has(target) || !target.isConnected) continue;
        if (isIntersecting) nearby.add(target);
        else nearby.delete(target);
        syncThumbnail(target);
      }
    },
    { rootMargin: '96px 0px' }
  );

  function thumbnail(item) {
    const img = new Image();
    img.alt = item.name;
    img.draggable = false;
    img.decoding = 'async';
    sources.set(img, item.src);
    observer.observe(img);
    return img;
  }

  function resetGrid() {
    observer.disconnect();
    for (const img of mounted) img.removeAttribute('src');
    mounted.clear();
    nearby.clear();
  }

  function controls() {
    pause.hidden = !current?.decoder;
    replay.hidden = !selected?.motion;
    pause.replaceChildren(icon(paused ? 'play' : 'pause'));
    pause.title = paused ? msg('resume') : msg('pause');
    pause.setAttribute('aria-label', pause.title);
  }

  function stop() {
    if (!current) return;
    const player = current;
    current = undefined;
    clearTimeout(player.timer);
    player.request?.abort();
    player.decoder?.close();
    player.image?.removeAttribute('src');
  }

  function nativeImage(item) {
    const image = new Image();
    current = { image };
    image.alt = item.name;
    image.draggable = false;
    image.onerror = () => {
      if (current?.image === image) note(msg('loadError'));
    };
    image.src = item.src;
    stage.replaceChildren(image);
    controls();
  }

  async function start() {
    if (!visible() || !selected || current) return;
    const item = selected;
    if (!item.motion || !window.ImageDecoder) {
      nativeImage(item);
      return;
    }
    const player = (current = { request: new AbortController(), frame: 0 });
    const fallback = () => {
      if (current !== player) return;
      stop();
      nativeImage(item);
    };
    try {
      // Keep only the selected, revision-specific file across tab switches.
      // Decoded frames are much larger and can be discarded independently.
      let data = compressed;
      if (!data) {
        const response = await fetch(item.src, { signal: player.request.signal });
        if (!response.ok) throw Error('Image unavailable');
        data = await response.arrayBuffer();
        if (current !== player) return;
        if (data.byteLength <= 2 * 1024 * 1024) compressed = data;
      }
      const type = /\.gif$/i.test(item.id) ? 'image/gif' : 'image/png';
      const decoder = (player.decoder = new ImageDecoder({ type, data, preferAnimation: true }));
      await decoder.tracks.ready;
      if (current !== player) return;
      const count = decoder.tracks.selectedTrack?.frameCount;
      if (!count || count < 2) return fallback();
      const canvas = document.createElement('canvas');
      canvas.width = item.w;
      canvas.height = item.h;
      canvas.setAttribute('role', 'img');
      canvas.setAttribute('aria-label', item.name);
      const ctx = canvas.getContext('2d');
      async function paint() {
        if (current !== player || player.busy || !visible() || paused) return;
        const then = performance.now();
        player.busy = true;
        let image;
        try {
          ({ image } = await decoder.decode({ frameIndex: player.frame }));
          if (current !== player || paused || !visible()) return;
          if (!canvas.isConnected) stage.replaceChildren(canvas);
          ctx.clearRect(0, 0, item.w, item.h);
          ctx.drawImage(image, 0, 0, item.w, item.h);
          player.frame = (player.frame + 1) % count;
          const delay = Math.max(10, image.duration / 1000 || 70);
          player.timer = setTimeout(paint, Math.max(8, then + delay - performance.now()));
        } catch {
          fallback();
        } finally {
          image?.close();
          player.busy = false;
        }
      }
      player.paint = paint;
      controls();
      void paint();
    } catch {
      fallback();
    }
  }

  function select(item, restart = false) {
    if (!restart && item?.src === selected?.src) return;
    stop();
    if (item?.src !== selected?.src) compressed = undefined;
    paused = false;
    selected = item;
    stage.replaceChildren();
    controls();
    void start();
  }

  function sync() {
    for (const img of nearby) syncThumbnail(img);
    if (visible()) {
      if (current?.paint) {
        clearTimeout(current.timer);
        void current.paint();
      } else if (!current) void start();
    } else if (current?.paint) {
      clearTimeout(current.timer);
      // Retain the paused canvas for quick tab switches. Close idle decoders.
      current.timer = setTimeout(() => {
        if (!visible()) stop();
      }, 3500);
    } else {
      stop();
    }
  }

  pause.onclick = () => {
    if (!current?.paint) return;
    paused = !paused;
    clearTimeout(current.timer);
    if (!paused) void current.paint();
    controls();
  };
  replay.onclick = () => select(selected, true);
  document.addEventListener('visibilitychange', sync);
  window.addEventListener('pagehide', () => {
    closed = true;
    compressed = undefined;
    resetGrid();
    stop();
  });
  return {
    thumbnail,
    resetGrid,
    select,
    setActive(value) {
      if (active === value) return;
      active = value;
      sync();
    },
    refreshGrid() {
      for (const img of nearby) syncThumbnail(img);
    },
  };
}
