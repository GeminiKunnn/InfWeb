/**
 * 纯前端演示模式的轻量内存 + localStorage 状态仓库（零后端/零 SQLite）。
 * 首次加载自动从 seed-resources.json 与 seed-rooms.json 初始化真实演示数据。
 */
import seedResources from './seed-resources.json';
import seedRooms from './seed-rooms.json';

const STORAGE_KEY = 'infweb.display.mockState.v3';

let state = null;

function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

export function nowIso() {
  return new Date().toISOString();
}

export function newId() {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  const s4 = () => Math.floor((1 + Math.random()) * 0x10000).toString(16).slice(1);
  return `${s4()}${s4()}-${s4()}-4${s4().slice(1)}-a${s4().slice(1)}-${s4()}${s4()}${s4()}`;
}

export function randomInt(min, max) {
  return min + Math.floor(Math.random() * (max - min));
}

function buildInitialState() {
  const rooms = deepClone(seedRooms.rooms || []).map((snap) => ({
    ...snap,
    encounterHistory: [],
  }));
  return {
    users: deepClone(seedRooms.users || []),
    characters: deepClone(seedRooms.characters || []),
    rooms,
    mapDataUrls: {},
    resourceVersion: seedResources.version || 'demo-v1',
    baseSchema: deepClone(seedResources.schema || {}),
    resources: deepClone(seedResources.resources || []),
    buffs: deepClone(seedResources.buffs || []),
    skillTrees: deepClone(seedResources.skillTrees || []),
    commonFeatures: deepClone(seedResources.commonFeatures || []),
    samples: deepClone(seedResources.samples || []),
  };
}

function safeStorage() {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function getMockState() {
  if (state) return state;
  const storage = safeStorage();
  if (storage) {
    try {
      const raw = storage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.rooms) && Array.isArray(parsed.resources)) {
          state = parsed;
          return state;
        }
      }
    } catch {
      /* 忽略损坏缓存 */
    }
  }
  state = buildInitialState();
  return state;
}

export function persistMockState() {
  if (!state) return;
  const storage = safeStorage();
  if (!storage) return;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    /* 隐私模式或超出容量时退回纯内存 */
  }
}

export function resetMockState() {
  state = buildInitialState();
  const storage = safeStorage();
  if (storage) {
    try {
      storage.removeItem(STORAGE_KEY);
    } catch {
      /* ignore */
    }
  }
  return state;
}

export function bumpResourceVersion() {
  const s = getMockState();
  s.resourceVersion = `demo-${Date.now().toString(36)}`;
  return s.resourceVersion;
}

function decodeBase64ToBytes(base64) {
  const clean = String(base64 || '').replace(/^data:[^;]+;base64,/, '');
  if (typeof atob === 'function') {
    const bin = atob(clean);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }
  if (typeof Buffer !== 'undefined') {
    const buf = Buffer.from(clean, 'base64');
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  return new Uint8Array(0);
}

/**
 * 为演示地图生成带标题与网格的 SVG Blob；若用户上传过图片则直接返回对应 Blob。
 */
export function buildMapImageBlob(map) {
  const s = getMockState();
  const uploaded = s.mapDataUrls?.[map.id];
  if (uploaded && uploaded.base64) {
    const bytes = decodeBase64ToBytes(uploaded.base64);
    return new Blob([bytes], { type: uploaded.mimeType || 'image/png' });
  }
  const isBattle = map.kind === 'battle';
  const cols = Number(map.widthCells) || 12;
  const rows = Number(map.heightCells) || 8;
  const w = isBattle ? cols * 64 : 800;
  const h = isBattle ? rows * 64 : 450;
  const bg1 = isBattle ? '#131d2f' : '#162033';
  const bg2 = isBattle ? '#0d1524' : '#0f172a';
  const gridLines = [];
  if (isBattle) {
    for (let x = 1; x < cols; x += 1) {
      gridLines.push(`<line x1="${x * 64}" y1="0" x2="${x * 64}" y2="${h}" stroke="rgba(148,163,184,0.18)" stroke-width="1"/>`);
    }
    for (let y = 1; y < rows; y += 1) {
      gridLines.push(`<line x1="0" y1="${y * 64}" x2="${w}" y2="${y * 64}" stroke="rgba(148,163,184,0.18)" stroke-width="1"/>`);
    }
  }
  const safeName = String(map.name || '演示地图')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  const subtitle = isBattle ? `战斗地图 · ${cols} × ${rows} 格（纯前端演示）` : '探索场景地图（纯前端演示）';
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`,
    '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">',
    `<stop offset="0%" stop-color="${bg1}"/><stop offset="100%" stop-color="${bg2}"/>`,
    '</linearGradient></defs>',
    `<rect width="${w}" height="${h}" fill="url(#g)"/>`,
    ...gridLines,
    `<circle cx="${w * 0.22}" cy="${h * 0.3}" r="${Math.min(w, h) * 0.24}" fill="rgba(59,130,246,0.08)"/>`,
    `<circle cx="${w * 0.78}" cy="${h * 0.72}" r="${Math.min(w, h) * 0.28}" fill="rgba(16,185,129,0.07)"/>`,
    `<text x="${w / 2}" y="${h / 2 - 6}" text-anchor="middle" fill="rgba(226,232,240,0.82)" font-size="24" font-family="sans-serif" font-weight="600">${safeName}</text>`,
    `<text x="${w / 2}" y="${h / 2 + 22}" text-anchor="middle" fill="rgba(148,163,184,0.75)" font-size="13" font-family="sans-serif">${subtitle}</text>`,
    '</svg>',
  ].join('');
  return new Blob([svg], { type: 'image/svg+xml' });
}
