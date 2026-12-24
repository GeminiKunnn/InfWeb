import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ApiError,
  api,
  apiFetch,
  getApiBase,
  onUnauthorized,
  setApiBase,
  setAuthToken,
} from '../src/js/backend-api.js';

function response({ status = 200, json = null, text = '', blob = null } = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => {
      if (json === null) throw new Error('no json');
      return json;
    },
    text: async () => (text || (json !== null ? JSON.stringify(json) : '')),
    blob: async () => blob,
  };
}

describe('backend-api 客户端', () => {
  beforeEach(() => {
    setAuthToken('');
    setApiBase('http://api.example.test/');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    setAuthToken('');
  });

  it('自动附加 Bearer token 与 JSON 请求体', async () => {
    setAuthToken('tok-123');
    const fetchMock = vi.fn(async () => response({ json: { rooms: [] } }));
    vi.stubGlobal('fetch', fetchMock);
    const result = await apiFetch('/api/rooms', { method: 'POST', body: { name: 'aq' } });
    expect(result).toEqual({ rooms: [] });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://api.example.test/api/rooms');
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe('Bearer tok-123');
    expect(init.headers['Content-Type']).toBe('application/json');
    expect(init.body).toBe(JSON.stringify({ name: 'aq' }));
  });

  it('公开请求不带 Authorization；base URL 末尾斜杠被规范化', async () => {
    setAuthToken('tok-123');
    const fetchMock = vi.fn(async () => response({ json: { resources: [] } }));
    vi.stubGlobal('fetch', fetchMock);
    await api.resources.list();
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://api.example.test/api/resources');
    expect(init.headers.Authorization).toBeUndefined();
    expect(getApiBase()).toBe('http://api.example.test');
  });

  it('统一解析后端错误结构并抛出 ApiError（含 status/code/details）', async () => {
    const fetchMock = vi.fn(async () => response({
      status: 409,
      json: { error: { code: 'CONFLICT', message: 'Room revision conflict', details: { expected: 4, received: 3 } } },
    }));
    vi.stubGlobal('fetch', fetchMock);
    setAuthToken('tok');
    await expect(apiFetch('/api/rooms/r1', { method: 'PATCH', body: { revision: 3 } }))
      .rejects.toMatchObject({
        name: 'ApiError',
        status: 409,
        code: 'CONFLICT',
        message: 'Room revision conflict',
        details: { expected: 4, received: 3 },
      });
  });

  it('只有带认证请求的 401 才通知登录失效监听器', async () => {
    const listener = vi.fn();
    const unsubscribe = onUnauthorized(listener);
    try {
      vi.stubGlobal('fetch', vi.fn(async () => response({
        status: 401,
        json: { error: { code: 'UNAUTHORIZED', message: 'Unauthorized' } },
      })));
      await expect(apiFetch('/api/rooms')).rejects.toBeInstanceOf(ApiError);
      expect(listener).toHaveBeenCalledTimes(1);

      await expect(apiFetch('/api/auth/login', {
        method: 'POST', auth: false, body: { username: 'user1', password: 'secret' },
      })).rejects.toBeInstanceOf(ApiError);
      expect(listener).toHaveBeenCalledTimes(1);
    } finally {
      unsubscribe();
    }
  });

  it('地图图片使用认证请求读取为 Blob', async () => {
    setAuthToken('map-token');
    const blob = { type: 'image/png', size: 12 };
    const fetchMock = vi.fn(async () => response({ status: 200, blob }));
    vi.stubGlobal('fetch', fetchMock);
    const result = await api.maps.imageBlob('map-1');
    expect(result).toBe(blob);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://api.example.test/api/maps/map-1/image');
    expect(init.headers.Authorization).toBe('Bearer map-token');
  });

  it('房间设置读取 / 修改与玩家角色卡同步使用后端契约方法与请求体', async () => {
    setAuthToken('room-token');
    const fetchMock = vi.fn(async () => response({ json: { ok: true } }));
    vi.stubGlobal('fetch', fetchMock);

    await api.rooms.getSettings('room 1');
    expect(fetchMock.mock.calls[0][0]).toBe('http://api.example.test/api/rooms/room%201/settings');
    expect(fetchMock.mock.calls[0][1].method).toBe('GET');
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe('Bearer room-token');

    await api.rooms.updateSettings('room 1', {
      revision: 4,
      settings: { allowCharacterSync: true },
    });
    const [settingsUrl, settingsInit] = fetchMock.mock.calls[1];
    expect(settingsUrl).toBe('http://api.example.test/api/rooms/room%201/settings');
    expect(settingsInit.method).toBe('PATCH');
    expect(JSON.parse(settingsInit.body)).toEqual({
      revision: 4,
      settings: { allowCharacterSync: true },
    });

    await api.rooms.syncActor('actor/1', 5);
    const [syncUrl, syncInit] = fetchMock.mock.calls[2];
    expect(syncUrl).toBe('http://api.example.test/api/actors/actor%2F1/sync');
    expect(syncInit.method).toBe('POST');
    expect(syncInit.headers.Authorization).toBe('Bearer room-token');
    expect(JSON.parse(syncInit.body)).toEqual({ revision: 5 });
  });

  it('战斗初始化、行动与通用工具按新契约调用接口', async () => {
    setAuthToken('room-token');
    const fetchMock = vi.fn(async () => response({ json: { ok: true } }));
    vi.stubGlobal('fetch', fetchMock);

    await api.rooms.createEncounter('room 1', { revision: 5, name: '伏击', mapId: 'map-1' });
    expect(fetchMock.mock.calls[0][0]).toBe('http://api.example.test/api/rooms/room%201/encounters');
    expect(fetchMock.mock.calls[0][1].method).toBe('POST');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ revision: 5, name: '伏击', mapId: 'map-1' });

    await api.rooms.startCombat('enc 1', 9);
    expect(fetchMock.mock.calls[1][0]).toBe('http://api.example.test/api/encounters/enc%201/start');
    expect(fetchMock.mock.calls[1][1].method).toBe('POST');
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ revision: 9 });

    await api.rooms.addCombatant('enc 1', { revision: 9, actorId: 'actor 1', team: 'party' });
    expect(fetchMock.mock.calls[2][0]).toBe('http://api.example.test/api/encounters/enc%201/combatants');
    expect(JSON.parse(fetchMock.mock.calls[2][1].body)).toEqual({ revision: 9, actorId: 'actor 1', team: 'party' });

    await api.rooms.removeCombatant('enc 1', 'actor 1', 10);
    expect(fetchMock.mock.calls[3][0]).toBe('http://api.example.test/api/encounters/enc%201/combatants/actor%201');
    expect(fetchMock.mock.calls[3][1].method).toBe('DELETE');
    expect(JSON.parse(fetchMock.mock.calls[3][1].body)).toEqual({ revision: 10 });

    await api.rooms.cancelEncounter('enc 1', 11);
    expect(fetchMock.mock.calls[4][0]).toBe('http://api.example.test/api/encounters/enc%201');
    expect(fetchMock.mock.calls[4][1].method).toBe('DELETE');
    expect(JSON.parse(fetchMock.mock.calls[4][1].body)).toEqual({ revision: 11 });

    await api.rooms.moveCombatant('enc 1', 'actor 1', { revision: 12, x: 2, y: 3 });
    expect(fetchMock.mock.calls[5][0]).toBe('http://api.example.test/api/encounters/enc%201/combatants/actor%201/move');
    expect(fetchMock.mock.calls[5][1].method).toBe('POST');
    expect(JSON.parse(fetchMock.mock.calls[5][1].body)).toEqual({ revision: 12, x: 2, y: 3 });

    await api.rooms.blockCombatant('enc 1', 'actor 1', { revision: 13, mode: 'weaponry' });
    expect(fetchMock.mock.calls[6][0]).toBe('http://api.example.test/api/encounters/enc%201/combatants/actor%201/block');
    expect(JSON.parse(fetchMock.mock.calls[6][1].body)).toEqual({ revision: 13, mode: 'weaponry' });

    await api.rooms.measureEncounter('enc 1', { fromX: 1, fromY: 2, toX: 3, toY: 4 });
    expect(fetchMock.mock.calls[7][0]).toBe('http://api.example.test/api/encounters/enc%201/tools/measure?fromX=1&fromY=2&toX=3&toY=4');
    expect(fetchMock.mock.calls[7][1].method).toBe('GET');

    await api.rooms.rollEncounterDice('enc 1', { revision: 14, mode: 'sum', count: 2, sides: 6 });
    expect(fetchMock.mock.calls[8][0]).toBe('http://api.example.test/api/encounters/enc%201/tools/roll');
    expect(JSON.parse(fetchMock.mock.calls[8][1].body)).toEqual({ revision: 14, mode: 'sum', count: 2, sides: 6 });

    await api.rooms.addEncounterMarker('enc 1', { revision: 15, x: 1, y: 2, label: '火' });
    expect(fetchMock.mock.calls[9][0]).toBe('http://api.example.test/api/encounters/enc%201/tools/markers');
    expect(JSON.parse(fetchMock.mock.calls[9][1].body)).toEqual({ revision: 15, x: 1, y: 2, label: '火' });

    await api.rooms.deleteEncounterMarker('enc 1', 'mk 1', 16);
    expect(fetchMock.mock.calls[10][0]).toBe('http://api.example.test/api/encounters/enc%201/tools/markers/mk%201');
    expect(fetchMock.mock.calls[10][1].method).toBe('DELETE');
    expect(JSON.parse(fetchMock.mock.calls[10][1].body)).toEqual({ revision: 16 });

    await api.rooms.rollEncounterDice('enc 1', {
      revision: 17, mode: 'ww', count: 10, explodeOn: 10, label: '攻击检定',
    });
    expect(fetchMock.mock.calls[11][0]).toBe('http://api.example.test/api/encounters/enc%201/tools/roll');
    expect(fetchMock.mock.calls[11][1].method).toBe('POST');
    expect(JSON.parse(fetchMock.mock.calls[11][1].body)).toEqual({
      revision: 17, mode: 'ww', count: 10, explodeOn: 10, label: '攻击检定',
    });

    expect(api.rooms.rollInitiative).toBeUndefined();
  });

  it('304 条件请求与 204 空响应返回 null', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => response({ status: 304 })));
    expect(await api.resources.list('"etag"')).toBeNull();
    vi.stubGlobal('fetch', vi.fn(async () => response({ status: 204 })));
    expect(await api.rooms.remove('r1', 2)).toBeNull();
  });

  it('网络异常转换为 NETWORK_ERROR ApiError', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('fetch failed'); }));
    await expect(apiFetch('/api/rooms')).rejects.toMatchObject({ code: 'NETWORK_ERROR', status: 0 });
  });
});
