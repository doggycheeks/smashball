// ======================= ASSET LIBRARY (works from file://) =======================
// Assets are stored as base64 so no fetch/XHR is needed:
//  - project build (index.html): assets/js/<file>.js sets window.ASSETS["<file>"]; those
//    script tags are injected only when a map that needs them is selected.
//  - single-file build (pickleball.html): each asset is an inert
//    <script type="application/octet-stream" id="asset:<file>"> block, decoded on demand.
// Decoding happens per map, behind the loading screen, with a progress bar.
window.ASSETS = window.ASSETS || {};
const AssetLib = {
  manifest:window.ASSET_MANIFEST || {files:{}, maps:{}},
  buffers:{},

  mapAssets(mapId) { const m = this.manifest.maps[mapId]; return m ? m.assets.slice() : []; },

  ensureSource(name) {
    if (window.ASSETS[name]) return Promise.resolve();
    const inline = document.getElementById('asset:' + name);
    if (inline) { window.ASSETS[name] = inline.textContent.trim(); return Promise.resolve(); }
    return new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = 'assets/js/' + name + '.js';
      s.onload = () => window.ASSETS[name] ? res() : rej(new Error('asset script did not register ' + name));
      s.onerror = () => rej(new Error('missing asset script ' + s.src));
      document.head.appendChild(s);
    });
  },

  // Chunked base64 decode so the progress bar can move during big files.
  async decode(name, onPart) {
    const b64 = window.ASSETS[name], CH = 1 << 20; // 1 MB of base64 per slice (multiple of 4)
    const out = new Uint8Array(Math.floor(b64.length * 3 / 4) - (b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0));
    let o = 0;
    for (let i = 0; i < b64.length; i += CH) {
      const bin = atob(b64.slice(i, i + CH));
      for (let k = 0; k < bin.length; k++) out[o++] = bin.charCodeAt(k);
      onPart(Math.min(1, (i + CH) / b64.length));
      await new Promise(r => setTimeout(r, 0));
    }
    delete window.ASSETS[name]; // free the string once decoded
    return out.buffer;
  },

  loadMap(mapId, onProgress) { return this.loadList(this.mapAssets(mapId), onProgress); },
  async loadList(list, onProgress) {
    const names = list.filter(n => !this.buffers[n]);
    const size = n => (this.manifest.files[n] || {}).size || 1;
    const total = names.reduce((s, n) => s + size(n), 0) || 1;
    let done = 0;
    onProgress(0, names.length ? 'Loading ' + names[0] : 'Ready');
    for (const n of names) {
      await this.ensureSource(n);
      this.buffers[n] = await this.decode(n, f => onProgress((done + f * size(n)) / total, 'Decoding ' + n));
      done += size(n);
    }
    onProgress(1, 'Ready');
  },

  buffer(name) { return this.buffers[name]; },
  gltf(name) { // for Parts 2+: meshopt-compressed .glb from the decoded buffer
    const loader = new THREE.GLTFLoader(); loader.setMeshoptDecoder(THREE.MeshoptDecoder);
    return new Promise((res, rej) => loader.parse(this.buffers[name], '', res, rej));
  },
  image(name, type) { return createImageBitmap(new Blob([this.buffers[name]], {type:type || 'image/webp'})); },
  audio(ctx, name) { return ctx.decodeAudioData(this.buffers[name].slice(0)); }
};
