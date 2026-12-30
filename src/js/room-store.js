/**
 * room-store.js
 * 全局单例的冒险房间状态：登录会话、房间列表、当前房间快照、revision 冲突刷新与行动结果记录。
 * 所有房间状态修改都走 mutateRoom，由它统一带上当前 revision。
 */

import { reactive } from 'vue';
import { api, getApiBase, getApiTransport, getAuthToken, onUnauthorized, setApiBase, setAuthToken } from './backend-api.js';
import { friendlyError, isRevisionConflict } from './room-utils.js';

const SESSION_KEY = 'infweb.backend.session';
const SELECTED_KEY = 'infweb.realm.selectedRoom';
const ACTIVITY_PREFIX = 'infweb.realm.activity.';
const MAX_ACTIVITY = 20;

function safeStorage() {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch (e) {
    return null;
  }
}

function readJson(key, fallback) {
  const storage = safeStorage();
  if (!storage) return fallback;
  try {
    const raw = storage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (e) {
    return fallback;
  }
}

function writeStorage(key, value) {
  const storage = safeStorage();
  if (!storage) return;
  try {
    if (value == null) storage.removeItem(key);
    else storage.setItem(key, value);
  } catch (e) {
    /* 忽略存储失败 */
  }
}

function readStorageText(key) {
  const storage = safeStorage();
  if (!storage) return '';
  try {
    return storage.getItem(key) || '';
  } catch (e) {
    return '';
  }
}

const savedSession = readJson(SESSION_KEY, {});
const savedToken = savedSession && typeof savedSession.token === 'string' ? savedSession.token : '';

export const backend = reactive({
  // 旧版占位 token 曾写成 `local-bypass:<用户名>`，统一规范为本地占位 token，
  // 否则会被当成“真实后端会话”而跳过自动换 token 的步骤。
  token: savedToken.startsWith('local-bypass') ? 'local-bypass' : savedToken,
  user: savedSession && savedSession.user ? savedSession.user : null,
  apiBase: getApiBase(),
  notice: '',
});

if (backend.token) setAuthToken(backend.token);

// ---------------------------------------------------------------------------
// 临时：轮回之境的登录验证暂不走后端，直接认定为登录成功。
// 没有会话时自动生成一个本地占位用户，login / register 也直接返回本地会话；
// 不使用真实后端 token，因此也不让 401 清掉这个占位登录。
// 接回后端鉴权时，把 LOCAL_AUTH_BYPASS 改为 false 即可恢复原来的行为。
// ---------------------------------------------------------------------------
export const LOCAL_AUTH_BYPASS = true;
const LOCAL_TOKEN = 'local-bypass';

function isLocalBypassToken(token) {
  return typeof token === 'string' && token.startsWith(LOCAL_TOKEN);
}

function localBypassSession(username) {
  const name = String(username || '').trim() || '本地用户';
  return { token: LOCAL_TOKEN, user: { id: 0, username: name } };
}

if (LOCAL_AUTH_BYPASS && (!backend.token || !backend.user)) {
  const seeded = localBypassSession('');
  setSession(seeded.token, seeded.user);
}

// 后端房间 / 角色接口会校验 Bearer token，占位 token 换不来数据。
// 为了让临时“直接登录成功”后仍能连上默认后端（http://127.0.0.1:3000），
// 用固定的本地开发账号自动登录（没有就注册）换一个后端签发的真实 token；
// 后端不可用时保持本地占位登录，不弹回登录界面。
const BYPASS_BACKEND_ACCOUNT = { username: 'infweb_local', password: 'infweb_local_dev' };
let bypassBackendPromise = null;

export async function ensureBypassBackendSession() {
  if (!LOCAL_AUTH_BYPASS) return;
  if (!isLocalBypassToken(backend.token) || !backend.user) return;
  if (!bypassBackendPromise) {
    bypassBackendPromise = (async () => {
      try {
        let result;
        try {
          result = await api.auth.login(BYPASS_BACKEND_ACCOUNT.username, BYPASS_BACKEND_ACCOUNT.password);
        } catch (e) {
          if (!e || e.status !== 401) throw e;
          result = await api.auth.register(BYPASS_BACKEND_ACCOUNT.username, BYPASS_BACKEND_ACCOUNT.password);
        }
        setSession(result.token, result.user);
      } catch (e) {
        /* 后端不可用或账号异常：保持占位登录，后续请求会显示具体错误 */
      }
    })().finally(() => { bypassBackendPromise = null; });
  }
  await bypassBackendPromise;
}

export const roomState = reactive({
  list: [],
  listLoading: false,
  listError: '',
  current: null,
  currentLoading: false,
  busy: false,
  error: '',
  notice: '',
  conflict: null,
  selectedId: readStorageText(SELECTED_KEY),
  lastResult: null,
  lastResultLabel: '',
  activity: [],
  sseConnected: false,
});

export const characterState = reactive({
  list: [],
  loading: false,
  loaded: false,
  error: '',
});

let activityRoomId = '';

function loadActivity(roomId) {
  if (!roomId) return [];
  const saved = readJson(`${ACTIVITY_PREFIX}${roomId}`, []);
  return Array.isArray(saved) ? saved.slice(0, MAX_ACTIVITY) : [];
}

function persistActivity() {
  if (!activityRoomId) return;
  writeStorage(`${ACTIVITY_PREFIX}${activityRoomId}`, JSON.stringify(roomState.activity.slice(0, MAX_ACTIVITY)));
}

function restoreActivityForRoom(roomId) {
  activityRoomId = roomId || '';
  roomState.activity = loadActivity(roomId);
  const latest = roomState.activity[0];
  roomState.lastResult = latest ? latest.result : null;
  roomState.lastResultLabel = latest ? latest.label : '';
}

function saveSelectedId(roomId) {
  roomState.selectedId = roomId || '';
  writeStorage(SELECTED_KEY, roomId || null);
}

export function recordResult(label, result) {
  if (result === undefined || result === null) return;
  roomState.lastResult = result;
  roomState.lastResultLabel = label || '行动结果';
  roomState.activity.unshift({
    id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
    label: roomState.lastResultLabel,
    at: new Date().toISOString(),
    result,
  });
  roomState.activity = roomState.activity.slice(0, MAX_ACTIVITY);
  persistActivity();
}

export function clearActivity() {
  roomState.lastResult = null;
  roomState.lastResultLabel = '';
  roomState.activity = [];
  persistActivity();
}

function applySnapshot(snapshot, label = '') {
  if (!snapshot || !snapshot.room) return snapshot;
  const switched = activityRoomId !== snapshot.room.id;
  const { result, ...clean } = snapshot;
  roomState.current = clean;
  saveSelectedId(snapshot.room.id);
  if (switched) restoreActivityForRoom(snapshot.room.id);
  if (result !== undefined && result !== null) recordResult(label, result);
  return snapshot;
}

function clearSelectedRoom() {
  roomState.current = null;
  saveSelectedId('');
  roomState.lastResult = null;
  roomState.lastResultLabel = '';
  roomState.activity = [];
  activityRoomId = '';
  roomState.conflict = null;
}

function clearSessionState() {
  backend.token = '';
  backend.user = null;
  setAuthToken('');
  writeStorage(SESSION_KEY, null);
  roomState.current = null;
  roomState.list = [];
  roomState.listError = '';
  roomState.busy = false;
  roomState.currentLoading = false;
  clearSelectedRoom();
  characterState.list = [];
  characterState.loaded = false;
  characterState.error = '';
}

onUnauthorized(() => {
  // 本地占位登录并不是后端签发的 token，后端请求返回 401 时仍保持登录成功状态。
  if (LOCAL_AUTH_BYPASS) return;
  if (!backend.token && !getAuthToken()) return;
  clearSessionState();
  backend.notice = '登录已失效，请重新登录后再访问房间。';
});

function setSession(token, user) {
  backend.token = token;
  backend.user = user;
  backend.notice = '';
  setAuthToken(token);
  writeStorage(SESSION_KEY, JSON.stringify({ token, user }));
}

export async function login(username, password) {
  backend.notice = '';
  if (LOCAL_AUTH_BYPASS) {
    const result = localBypassSession(username);
    setSession(result.token, result.user);
    return result;
  }
  const result = await api.auth.login(username, password);
  setSession(result.token, result.user);
  return result;
}

export async function register(username, password) {
  backend.notice = '';
  if (LOCAL_AUTH_BYPASS) {
    const result = localBypassSession(username);
    setSession(result.token, result.user);
    return result;
  }
  const result = await api.auth.register(username, password);
  setSession(result.token, result.user);
  return result;
}

export function logout(message = '') {
  clearSessionState();
  backend.notice = message;
}

export function updateApiBase(value) {
  const base = setApiBase(value);
  backend.apiBase = base;
  backend.notice = '后端地址已更新。';
  return base;
}

export function clearMessages() {
  roomState.error = '';
  roomState.notice = '';
  roomState.conflict = null;
  backend.notice = '';
}

export async function loadRooms() {
  await ensureBypassBackendSession();
  if (!backend.token) {
    roomState.list = [];
    return [];
  }
  roomState.listLoading = true;
  roomState.listError = '';
  try {
    const result = await api.rooms.list();
    roomState.list = Array.isArray(result.rooms) ? result.rooms : [];
    return roomState.list;
  } catch (e) {
    roomState.listError = friendlyError(e);
    return [];
  } finally {
    roomState.listLoading = false;
  }
}

export async function refreshRoom(roomId, { silent = false, showNotice = false } = {}) {
  await ensureBypassBackendSession();
  const id = roomId || (roomState.current && roomState.current.room.id) || roomState.selectedId;
  if (!id || !backend.token) return null;
  if (!silent) {
    roomState.currentLoading = true;
    roomState.error = '';
    roomState.conflict = null;
  }
  try {
    const snapshot = await api.rooms.get(id);
    applySnapshot(snapshot);
    if (showNotice) roomState.notice = '已刷新房间最新快照。';
    return snapshot;
  } catch (e) {
    if (!silent) {
      roomState.error = friendlyError(e);
      if (e && (e.status === 404 || e.status === 403)) clearSelectedRoom();
    }
    return null;
  } finally {
    if (!silent) roomState.currentLoading = false;
  }
}

export async function openRoom(roomId) {
  roomState.error = '';
  roomState.notice = '';
  roomState.conflict = null;
  const previousId = roomState.current && roomState.current.room.id;
  if (previousId && previousId !== roomId) roomState.current = null;
  return refreshRoom(roomId);
}

export async function createRoom(payload) {
  roomState.error = '';
  roomState.notice = '';
  roomState.conflict = null;
  await ensureBypassBackendSession();
  try {
    const snapshot = await api.rooms.create(payload);
    applySnapshot(snapshot, '创建房间');
    return snapshot;
  } catch (e) {
    roomState.error = friendlyError(e);
    return null;
  }
}

export async function joinRoom(roomId) {
  roomState.error = '';
  roomState.notice = '';
  roomState.conflict = null;
  const id = String(roomId || '').trim();
  if (!id) {
    roomState.error = '请输入房间 UUID';
    return null;
  }
  await ensureBypassBackendSession();
  try {
    const snapshot = await api.rooms.join(id);
    applySnapshot(snapshot, '加入房间');
    return snapshot;
  } catch (e) {
    roomState.error = friendlyError(e);
    return null;
  }
}

async function handleMutationError(error, roomId) {
  if (isRevisionConflict(error)) {
    roomState.conflict = {
      expected: error.details.expected,
      received: error.details.received,
      message: friendlyError(error),
    };
    try {
      const snapshot = await api.rooms.get(roomId);
      const { result, ...clean } = snapshot;
      void result;
      roomState.current = clean;
      const latestRevision = clean.room && clean.room.revision;
      roomState.notice = `房间状态已被其他操作更新（当前 revision ${latestRevision}），已刷新最新快照。请核对后重试。`;
    } catch (refreshError) {
      roomState.error = `版本冲突后刷新房间快照失败：${friendlyError(refreshError)}`;
    }
    return null;
  }
  roomState.error = friendlyError(error);
  if (error && error.status === 404 && /Room not found/i.test(String(error.message))) {
    clearSelectedRoom();
  }
  return null;
}

/**
 * 执行一次需要 revision 的房间状态修改。
 * action({ revision, roomId }) 返回带 room 快照的响应；成功时自动应用快照并记录 result。
 * 遇到 409 revision 冲突时自动 GET 最新快照、保留提示让用户核对后重试（不盲目重放）。
 */
export async function mutateRoom(label, action, { successMessage = '' } = {}) {
  if (!roomState.current) {
    roomState.error = '当前没有打开的房间';
    return null;
  }
  if (roomState.busy) return null;
  const roomId = roomState.current.room.id;
  const revision = roomState.current.room.revision;
  roomState.busy = true;
  roomState.error = '';
  roomState.notice = '';
  roomState.conflict = null;
  try {
    const response = await action({ revision, roomId });
    if (response && response.room) applySnapshot(response, label);
    if (successMessage) roomState.notice = successMessage;
    return response;
  } catch (e) {
    return handleMutationError(e, roomId);
  } finally {
    roomState.busy = false;
  }
}

export async function leaveCurrentRoom() {
  if (!roomState.current || roomState.busy) return false;
  const roomId = roomState.current.room.id;
  const revision = roomState.current.room.revision;
  roomState.busy = true;
  roomState.error = '';
  roomState.notice = '';
  roomState.conflict = null;
  try {
    await api.rooms.leave(roomId, revision);
    clearSelectedRoom();
    roomState.notice = '已退出房间。';
    return true;
  } catch (e) {
    await handleMutationError(e, roomId);
    return false;
  } finally {
    roomState.busy = false;
  }
}

export async function deleteCurrentRoom() {
  if (!roomState.current || roomState.busy) return false;
  const roomId = roomState.current.room.id;
  const revision = roomState.current.room.revision;
  roomState.busy = true;
  roomState.error = '';
  roomState.notice = '';
  roomState.conflict = null;
  try {
    await api.rooms.remove(roomId, revision);
    clearSelectedRoom();
    roomState.notice = '房间已删除。';
    return true;
  } catch (e) {
    await handleMutationError(e, roomId);
    return false;
  } finally {
    roomState.busy = false;
  }
}

export async function loadCharacters() {
  await ensureBypassBackendSession();
  if (!backend.token) return [];
  characterState.loading = true;
  characterState.error = '';
  try {
    const result = await api.characters.list();
    characterState.list = Array.isArray(result.characters) ? result.characters : [];
    characterState.loaded = true;
    return characterState.list;
  } catch (e) {
    characterState.error = friendlyError(e);
    return [];
  } finally {
    characterState.loading = false;
  }
}

export async function createQuickCharacter(name) {
  const cleanName = String(name || '').trim();
  if (!cleanName) {
    characterState.error = '请输入角色名称';
    return null;
  }
  characterState.error = '';
  try {
    const created = await api.characters.create({ concepts: { name: cleanName } });
    await loadCharacters();
    return created;
  } catch (e) {
    characterState.error = friendlyError(e);
    return null;
  }
}

// ---------------------------------------------------------------------------
// SSE 实时推送订阅（EventSource）：收到 room_updated 且 revision 更新时自动拉取最新快照

let activeEventSource = null;
let sseRoomId = '';
let sseRefreshTimer = null;

export function disconnectRoomEvents() {
  if (sseRefreshTimer !== null) {
    clearTimeout(sseRefreshTimer);
    sseRefreshTimer = null;
  }
  if (activeEventSource) {
    try {
      activeEventSource.close();
    } catch {
      /* ignore */
    }
    activeEventSource = null;
  }
  sseRoomId = '';
  roomState.sseConnected = false;
}

export function connectRoomEvents(roomId) {
  if (typeof EventSource === 'undefined' || getApiTransport()) return;
  const targetId = String(roomId || '').trim();
  const token = getAuthToken();
  if (!targetId || !token || isLocalBypassToken(token)) {
    disconnectRoomEvents();
    return;
  }
  if (activeEventSource && sseRoomId === targetId) return;
  disconnectRoomEvents();

  const url = `${getApiBase()}/api/rooms/${encodeURIComponent(targetId)}/events?token=${encodeURIComponent(token)}`;
  sseRoomId = targetId;
  try {
    const es = new EventSource(url);
    activeEventSource = es;

    es.addEventListener('connected', () => {
      if (activeEventSource === es) roomState.sseConnected = true;
    });

    es.addEventListener('room_updated', (evt) => {
      if (activeEventSource !== es) return;
      let data = null;
      try {
        data = evt.data ? JSON.parse(evt.data) : null;
      } catch {
        data = null;
      }
      const currentRev = roomState.current?.room?.revision ?? 0;
      if (data && typeof data.revision === 'number' && data.revision <= currentRev) return;
      if (roomState.busy || roomState.currentLoading) return;
      if (sseRefreshTimer !== null) clearTimeout(sseRefreshTimer);
      sseRefreshTimer = setTimeout(() => {
        sseRefreshTimer = null;
        if (roomState.current?.room?.id === targetId && !roomState.busy && !roomState.currentLoading) {
          refreshRoom(targetId, { silent: true });
        }
      }, 120);
    });

    es.onerror = () => {
      if (activeEventSource === es) roomState.sseConnected = false;
    };
  } catch {
    roomState.sseConnected = false;
  }
}
