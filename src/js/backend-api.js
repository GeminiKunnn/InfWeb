/**
 * backend-api.js
 * 冒险房间 / 资源 / 角色卡等后端接口的统一客户端。
 *
 * - 自动从本地会话附加 Authorization: Bearer <token>
 * - 统一解析 { error: { code, message, details } } 结构，抛出 ApiError
 * - 地图图片通过带认证的 fetch 读取为 Blob（<img> 无法自动携带 Bearer）
 * - 不负责 revision 冲突后的刷新，由 room-store 统一处理
 */

const TOKEN_KEY = 'infweb.backend.token';
const API_BASE_KEY = 'infweb.backend.apiBase';
const DEFAULT_API_BASE = 'http://127.0.0.1:3000';

function safeStorage() {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch (e) {
    return null;
  }
}

function storageGet(key) {
  const storage = safeStorage();
  if (!storage) return '';
  try {
    return storage.getItem(key) || '';
  } catch (e) {
    return '';
  }
}

function storageSet(key, value) {
  const storage = safeStorage();
  if (!storage) return;
  try {
    if (value == null) storage.removeItem(key);
    else storage.setItem(key, value);
  } catch (e) {
    /* 隐私模式等场景忽略存储失败 */
  }
}

function envApiBase() {
  try {
    return (import.meta.env && import.meta.env.VITE_API_BASE) || '';
  } catch (e) {
    return '';
  }
}

export function normalizeApiBase(value) {
  return String(value || '').trim().replace(/\/+$/, '');
}

let apiBase = normalizeApiBase(storageGet(API_BASE_KEY) || envApiBase() || DEFAULT_API_BASE);

export function getApiBase() {
  return apiBase;
}

export function setApiBase(value) {
  const base = normalizeApiBase(value) || DEFAULT_API_BASE;
  apiBase = base;
  storageSet(API_BASE_KEY, base === DEFAULT_API_BASE ? null : base);
  return base;
}

let authToken = storageGet(TOKEN_KEY);

export function getAuthToken() {
  return authToken;
}

export function setAuthToken(token) {
  authToken = token || '';
  storageSet(TOKEN_KEY, authToken || null);
}

let customTransport = null;

/** 注入自定义请求传输层（用于 display 分支纯前端模拟后端）。 */
export function setApiTransport(transport) {
  customTransport = typeof transport === 'function' ? transport : null;
}

export function getApiTransport() {
  return customTransport;
}

export class ApiError extends Error {
  constructor(message, { status = 0, code = 'HTTP_ERROR', details = null } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const unauthorizedListeners = new Set();

/** 注册登录失效监听器，返回取消函数。 */
export function onUnauthorized(listener) {
  unauthorizedListeners.add(listener);
  return () => unauthorizedListeners.delete(listener);
}

function emitUnauthorized(error) {
  for (const listener of [...unauthorizedListeners]) {
    try {
      listener(error);
    } catch (e) {
      /* 监听器自身异常不应影响请求结果 */
    }
  }
}

function buildUrl(path) {
  if (/^https?:\/\//i.test(path)) return path;
  return `${getApiBase()}${path.startsWith('/') ? path : `/${path}`}`;
}

/**
 * 发起一次 API 请求。
 * @param {string} path 相对 base 的路径（也可传绝对 URL）
 * @param {object} options
 * @param {string} [options.method]
 * @param {*} [options.body] 会被 JSON.stringify
 * @param {boolean} [options.auth] 是否附加 Bearer token，默认 true
 * @param {'json'|'blob'|'text'} [options.responseType]
 * @param {object} [options.headers]
 * @param {AbortSignal} [options.signal]
 */
export async function apiFetch(path, options = {}) {
  const {
    method = 'GET',
    body,
    auth = true,
    responseType = 'json',
    headers: extraHeaders = {},
    signal,
  } = options;
  const headers = { ...extraHeaders };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (auth && authToken) headers.Authorization = `Bearer ${authToken}`;

  if (customTransport) {
    try {
      return await customTransport(path, { method, body, auth, responseType, headers, signal });
    } catch (e) {
      if (e instanceof ApiError) {
        if (e.status === 401 && auth) emitUnauthorized(e);
        throw e;
      }
      throw new ApiError(e?.message || '本地模拟后端执行失败', { status: 500, code: 'INTERNAL_ERROR' });
    }
  }

  let response;
  try {
    response = await fetch(buildUrl(path), {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal,
    });
  } catch (e) {
    if (e && e.name === 'AbortError') throw e;
    throw new ApiError('无法连接后端服务，请检查后端地址与网络状态', { code: 'NETWORK_ERROR' });
  }

  if (response.status === 304) return null;
  if (!response.ok) {
    let data = null;
    try {
      data = await response.json();
    } catch (e) {
      /* 非 JSON 错误响应 */
    }
    const info = data && data.error ? data.error : {};
    const error = new ApiError(info.message || `请求失败（HTTP ${response.status}）`, {
      status: response.status,
      code: info.code || 'HTTP_ERROR',
      details: info.details || null,
    });
    if (response.status === 401 && auth) emitUnauthorized(error);
    throw error;
  }

  if (responseType === 'blob') return response.blob();
  if (response.status === 204) return null;
  if (responseType === 'text') return response.text();
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch (e) {
    throw new ApiError('后端返回了无法解析的 JSON', { status: response.status, code: 'INVALID_RESPONSE' });
  }
}

function enc(value) {
  return encodeURIComponent(String(value));
}

export const api = {
  auth: {
    register: (username, password) => apiFetch('/api/auth/register', {
      method: 'POST', body: { username, password }, auth: false,
    }),
    login: (username, password) => apiFetch('/api/auth/login', {
      method: 'POST', body: { username, password }, auth: false,
    }),
  },

  characters: {
    list: () => apiFetch('/api/characters'),
    create: (data) => apiFetch('/api/characters', { method: 'POST', body: data }),
    get: (characterId) => apiFetch(`/api/characters/${enc(characterId)}`),
    put: (characterId, body) => apiFetch(`/api/characters/${enc(characterId)}`, { method: 'PUT', body }),
    patch: (characterId, body) => apiFetch(`/api/characters/${enc(characterId)}`, { method: 'PATCH', body }),
    purchase: (characterId, body) => apiFetch(`/api/characters/${enc(characterId)}/purchase`, {
      method: 'POST', body,
    }),
    remove: (characterId) => apiFetch(`/api/characters/${enc(characterId)}`, { method: 'DELETE' }),
  },

  resources: {
    schema: () => apiFetch('/api/resources/schema', { auth: false }),
    template: (type) => apiFetch(`/api/resources/template/${enc(type)}`, { auth: false }),
    getSample: (filename) => apiFetch(`/api/resources/sample/${enc(filename)}`, { auth: false }),
    author: (body) => apiFetch('/api/resources/author', { method: 'POST', body, auth: false }),
    list: (etag) => apiFetch('/api/resources', {
      auth: false,
      headers: etag ? { 'If-None-Match': etag } : {},
    }),
    buffs: (etag) => apiFetch('/api/resources/buffs', {
      auth: false,
      headers: etag ? { 'If-None-Match': etag } : {},
    }),
    getBuff: (buffId, etag) => apiFetch(`/api/resources/buffs/${enc(buffId)}`, {
      auth: false,
      headers: etag ? { 'If-None-Match': etag } : {},
    }),
    skillTrees: (etag) => apiFetch('/api/resources/skill-trees', {
      auth: false,
      headers: etag ? { 'If-None-Match': etag } : {},
    }),
    getSkillTree: (treeId, etag) => apiFetch(`/api/resources/skill-trees/${enc(treeId)}`, {
      auth: false,
      headers: etag ? { 'If-None-Match': etag } : {},
    }),
    commonFeatures: (etag) => apiFetch('/api/resources/common-features', {
      auth: false,
      headers: etag ? { 'If-None-Match': etag } : {},
    }),
    getCommonFeature: (cfId, etag) => apiFetch(`/api/resources/common-features/${enc(cfId)}`, {
      auth: false,
      headers: etag ? { 'If-None-Match': etag } : {},
    }),
    get: (resourceId, etag) => apiFetch(`/api/resources/${enc(resourceId)}`, {
      auth: false,
      headers: etag ? { 'If-None-Match': etag } : {},
    }),
  },

  maps: {
    imageBlob: (mapId) => apiFetch(`/api/maps/${enc(mapId)}/image`, { responseType: 'blob' }),
  },

  rooms: {
    list: () => apiFetch('/api/rooms'),
    create: (body) => apiFetch('/api/rooms', { method: 'POST', body }),
    get: (roomId) => apiFetch(`/api/rooms/${enc(roomId)}`),
    update: (roomId, body) => apiFetch(`/api/rooms/${enc(roomId)}`, { method: 'PATCH', body }),
    remove: (roomId, revision) => apiFetch(`/api/rooms/${enc(roomId)}`, {
      method: 'DELETE', body: { revision },
    }),
    join: (roomId) => apiFetch(`/api/rooms/${enc(roomId)}/join`, { method: 'POST' }),
    leave: (roomId, revision) => apiFetch(`/api/rooms/${enc(roomId)}/leave`, {
      method: 'POST', body: { revision },
    }),
    setScene: (roomId, body) => apiFetch(`/api/rooms/${enc(roomId)}/scene`, { method: 'POST', body }),
    advanceTime: (roomId, body) => apiFetch(`/api/rooms/${enc(roomId)}/time/advance`, {
      method: 'POST', body,
    }),
    getSettings: (roomId) => apiFetch(`/api/rooms/${enc(roomId)}/settings`),
    updateSettings: (roomId, body) => apiFetch(`/api/rooms/${enc(roomId)}/settings`, {
      method: 'PATCH', body,
    }),

    uploadMap: (roomId, body) => apiFetch(`/api/rooms/${enc(roomId)}/maps`, {
      method: 'POST', body,
    }),
    updateMap: (mapId, body) => apiFetch(`/api/maps/${enc(mapId)}`, { method: 'PATCH', body }),
    deleteMap: (mapId, revision) => apiFetch(`/api/maps/${enc(mapId)}`, {
      method: 'DELETE', body: { revision },
    }),

    createMonster: (roomId, body) => apiFetch(`/api/rooms/${enc(roomId)}/monsters`, {
      method: 'POST', body,
    }),
    updateMonster: (monsterId, body) => apiFetch(`/api/monsters/${enc(monsterId)}`, {
      method: 'PATCH', body,
    }),
    deleteMonster: (monsterId, revision) => apiFetch(`/api/monsters/${enc(monsterId)}`, {
      method: 'DELETE', body: { revision },
    }),

    addCharacterActor: (roomId, body) => apiFetch(`/api/rooms/${enc(roomId)}/actors`, {
      method: 'POST', body,
    }),
    updateActor: (actorId, body) => apiFetch(`/api/actors/${enc(actorId)}`, {
      method: 'PATCH', body,
    }),
    patchActorState: (actorId, body) => apiFetch(`/api/actors/${enc(actorId)}/state`, {
      method: 'PATCH', body,
    }),
    syncActor: (actorId, revision) => apiFetch(`/api/actors/${enc(actorId)}/sync`, {
      method: 'POST', body: { revision },
    }),
    deleteActor: (actorId, revision) => apiFetch(`/api/actors/${enc(actorId)}`, {
      method: 'DELETE', body: { revision },
    }),

    addEffect: (roomId, body) => apiFetch(`/api/rooms/${enc(roomId)}/effects`, {
      method: 'POST', body,
    }),
    deleteEffect: (roomId, effectId, revision) => apiFetch(
      `/api/rooms/${enc(roomId)}/effects/${enc(effectId)}`,
      { method: 'DELETE', body: { revision } },
    ),
    executeOp: (roomId, body) => apiFetch(`/api/rooms/${enc(roomId)}/ops`, {
      method: 'POST', body,
    }),
    admin: {
      getActorSheet: (roomId, actorId) => apiFetch(
        `/api/rooms/${enc(roomId)}/admin/actors/${enc(actorId)}/sheet`,
      ),
      setActorState: (roomId, body) => apiFetch(
        `/api/rooms/${enc(roomId)}/admin/actor-state`,
        { method: 'POST', body },
      ),
      updateCharacterProgress: (roomId, body) => apiFetch(
        `/api/rooms/${enc(roomId)}/admin/character-progress`,
        { method: 'POST', body },
      ),
      updateCharacterItems: (roomId, body) => apiFetch(
        `/api/rooms/${enc(roomId)}/admin/character-items`,
        { method: 'POST', body },
      ),
      executeOp: (roomId, body) => apiFetch(
        `/api/rooms/${enc(roomId)}/admin/ops`,
        { method: 'POST', body },
      ),
    },
    queryRange: (roomId, actorId, cells) => apiFetch(
      `/api/rooms/${enc(roomId)}/actors/${enc(actorId)}/range?cells=${enc(cells)}`,
    ),

    createEncounter: (roomId, body) => apiFetch(`/api/rooms/${enc(roomId)}/encounters`, {
      method: 'POST', body,
    }),
    listEncounters: (roomId) => apiFetch(`/api/rooms/${enc(roomId)}/encounters`),
    getEncounter: (encounterId) => apiFetch(`/api/encounters/${enc(encounterId)}`),
    updateEncounter: (encounterId, body) => apiFetch(`/api/encounters/${enc(encounterId)}`, {
      method: 'PATCH', body,
    }),
    cancelEncounter: (encounterId, revision) => apiFetch(`/api/encounters/${enc(encounterId)}`, {
      method: 'DELETE', body: { revision },
    }),
    addCombatant: (encounterId, body) => apiFetch(
      `/api/encounters/${enc(encounterId)}/combatants`,
      { method: 'POST', body },
    ),
    removeCombatant: (encounterId, actorId, revision) => apiFetch(
      `/api/encounters/${enc(encounterId)}/combatants/${enc(actorId)}`,
      { method: 'DELETE', body: { revision } },
    ),
    addMonsterToEncounter: (encounterId, body) => apiFetch(
      `/api/encounters/${enc(encounterId)}/monsters`,
      { method: 'POST', body },
    ),
    placeCombatant: (encounterId, actorId, body) => apiFetch(
      `/api/encounters/${enc(encounterId)}/combatants/${enc(actorId)}/position`,
      { method: 'PUT', body },
    ),
    setCombatantElevation: (encounterId, actorId, body) => apiFetch(
      `/api/encounters/${enc(encounterId)}/combatants/${enc(actorId)}/elevation`,
      { method: 'PATCH', body },
    ),
    startCombat: (encounterId, revision) => apiFetch(
      `/api/encounters/${enc(encounterId)}/start`,
      { method: 'POST', body: { revision } },
    ),
    moveCombatant: (encounterId, actorId, body) => apiFetch(
      `/api/encounters/${enc(encounterId)}/combatants/${enc(actorId)}/move`,
      { method: 'POST', body },
    ),
    blockCombatant: (encounterId, actorId, body) => apiFetch(
      `/api/encounters/${enc(encounterId)}/combatants/${enc(actorId)}/block`,
      { method: 'POST', body },
    ),
    nextTurn: (encounterId, body) => apiFetch(
      `/api/encounters/${enc(encounterId)}/next-turn`,
      { method: 'POST', body },
    ),
    attack: (encounterId, body) => apiFetch(
      `/api/encounters/${enc(encounterId)}/attacks`,
      { method: 'POST', body },
    ),
    endEncounter: (encounterId, body) => apiFetch(
      `/api/encounters/${enc(encounterId)}/end`,
      { method: 'POST', body },
    ),
    measureEncounter: (encounterId, { fromX, fromY, toX, toY }) => apiFetch(
      `/api/encounters/${enc(encounterId)}/tools/measure?fromX=${enc(fromX)}&fromY=${enc(fromY)}&toX=${enc(toX)}&toY=${enc(toY)}`,
    ),
    rollEncounterDice: (encounterId, body) => apiFetch(
      `/api/encounters/${enc(encounterId)}/tools/roll`,
      { method: 'POST', body },
    ),
    addEncounterMarker: (encounterId, body) => apiFetch(
      `/api/encounters/${enc(encounterId)}/tools/markers`,
      { method: 'POST', body },
    ),
    deleteEncounterMarker: (encounterId, markerId, revision) => apiFetch(
      `/api/encounters/${enc(encounterId)}/tools/markers/${enc(markerId)}`,
      { method: 'DELETE', body: { revision } },
    ),

    rest: (roomId, body) => apiFetch(`/api/rooms/${enc(roomId)}/rests`, {
      method: 'POST', body,
    }),
    createReward: (roomId, body) => apiFetch(`/api/rooms/${enc(roomId)}/rewards`, {
      method: 'POST', body,
    }),
    updateReward: (roomId, rewardId, body) => apiFetch(
      `/api/rooms/${enc(roomId)}/rewards/${enc(rewardId)}`,
      { method: 'PATCH', body },
    ),
    discardReward: (roomId, rewardId, revision) => apiFetch(
      `/api/rooms/${enc(roomId)}/rewards/${enc(rewardId)}/discard`,
      { method: 'POST', body: { revision } },
    ),
    settleReward: (roomId, rewardId, body) => apiFetch(
      `/api/rooms/${enc(roomId)}/rewards/${enc(rewardId)}/settle`,
      { method: 'POST', body },
    ),
  },
};

export { TOKEN_KEY, API_BASE_KEY, DEFAULT_API_BASE };
