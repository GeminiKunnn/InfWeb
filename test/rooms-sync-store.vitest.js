import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '../src/js/backend-api.js';
import { mutateRoom, roomState } from '../src/js/room-store.js';

function jsonResponse(status, payload) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(payload),
    json: async () => payload,
  };
}

function baseSnapshot() {
  return {
    room: {
      id: 'room-1', ownerUserId: 1, name: '同步测试', description: '', mode: 'exploration',
      sceneMapId: null, clockMinutes: 0, revision: 4, settings: { allowCharacterSync: false },
    },
    members: [
      { userId: 1, username: 'gm', role: 'owner' },
      { userId: 2, username: 'player', role: 'member' },
    ],
    maps: [], sceneMap: null, monsters: [], rewards: [], rests: [], activeEncounter: null,
    actors: [{
      id: 'actor-1', kind: 'character', isNpc: false, characterId: 'char-1', controllerUserId: 2,
      name: '英雄甲', maxHealth: 10, maxWillpower: 5, armor: 1, initiativeBonus: 1, movementCells: 3,
      attacks: [], state: { health: { intact: 10, b: 0, l: 0, a: 0, temp: 0 } }, effects: [],
    }],
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  roomState.current = null;
  roomState.lastResult = null;
  roomState.lastResultLabel = '';
  roomState.activity = [];
  roomState.notice = '';
  roomState.error = '';
  roomState.busy = false;
});

describe('房间设置与角色卡同步返回快照的应用', () => {
  it('同步角色卡携带当前 revision，并应用最新快照、保留 result 记录', async () => {
    const current = baseSnapshot();
    current.room.settings = { allowCharacterSync: true };
    roomState.current = current;
    const syncResult = {
      actorId: 'actor-1', characterId: 'char-1', characterRevision: 7,
      maxHealthBefore: 10, maxHealthAfter: 14, syncedAt: '2026-01-01T00:00:00Z',
    };
    const latest = baseSnapshot();
    latest.room.revision = 5;
    latest.room.settings = { allowCharacterSync: true };
    latest.actors[0].maxHealth = 14;
    latest.result = syncResult;
    const fetchMock = vi.fn(async () => jsonResponse(200, latest));
    vi.stubGlobal('fetch', fetchMock);

    const response = await mutateRoom(
      '同步角色卡',
      ({ revision }) => api.rooms.syncActor('actor-1', revision),
      { successMessage: '角色卡已同步到该房间动态对象。' },
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toMatch(/\/api\/actors\/actor-1\/sync$/);
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({ revision: 4 });
    expect(response.result).toEqual(syncResult);
    expect(roomState.current.room.revision).toBe(5);
    expect(roomState.current.actors[0].maxHealth).toBe(14);
    expect(roomState.current.result).toBeUndefined();
    expect(roomState.lastResult).toEqual(syncResult);
    expect(roomState.activity[0].result).toEqual(syncResult);
    expect(roomState.notice).toBe('角色卡已同步到该房间动态对象。');
  });

  it('修改 allowCharacterSync 携带 revision 与 settings，并应用返回快照', async () => {
    roomState.current = baseSnapshot();
    const latest = baseSnapshot();
    latest.room.revision = 5;
    latest.room.settings = { allowCharacterSync: true };
    latest.result = { settings: { allowCharacterSync: true } };
    const fetchMock = vi.fn(async () => jsonResponse(200, latest));
    vi.stubGlobal('fetch', fetchMock);

    const response = await mutateRoom(
      '修改世界设置',
      ({ revision, roomId }) => api.rooms.updateSettings(roomId, {
        revision,
        settings: { allowCharacterSync: true },
      }),
      { successMessage: '已开启角色卡同步。' },
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toMatch(/\/api\/rooms\/room-1\/settings$/);
    expect(init.method).toBe('PATCH');
    expect(JSON.parse(init.body)).toEqual({
      revision: 4,
      settings: { allowCharacterSync: true },
    });
    expect(response.result).toEqual({ settings: { allowCharacterSync: true } });
    expect(roomState.current.room.revision).toBe(5);
    expect(roomState.current.room.settings.allowCharacterSync).toBe(true);
    expect(roomState.lastResult).toEqual({ settings: { allowCharacterSync: true } });
    expect(roomState.notice).toBe('已开启角色卡同步。');
  });
});
