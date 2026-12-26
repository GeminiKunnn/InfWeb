import { afterEach, describe, expect, it, vi } from 'vitest';

function jsonResponse(status, payload) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(payload),
    json: async () => payload,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('轮回之境临时本地登录（暂不走后端）', () => {
  it('没有会话时自动获得本地占位登录', async () => {
    const store = await import('../src/js/room-store.js');
    expect(store.LOCAL_AUTH_BYPASS).toBe(true);
    expect(store.backend.token).toBe('local-bypass');
    expect(store.backend.user).toEqual({ id: 0, username: '本地用户' });
  });

  it('登录与注册都不请求后端，直接认定成功', async () => {
    const store = await import('../src/js/room-store.js');
    const fetchMock = vi.fn(() => {
      throw new Error('临时本地登录不应请求后端');
    });
    vi.stubGlobal('fetch', fetchMock);

    store.logout();
    const logged = await store.login('测试用户', 'whatever');
    expect(logged.user.username).toBe('测试用户');
    expect(store.backend.user).toEqual({ id: 0, username: '测试用户' });
    expect(store.backend.token).toBe('local-bypass');

    store.logout();
    const registered = await store.register('', '');
    expect(registered.user.username).toBe('本地用户');
    expect(store.backend.user.username).toBe('本地用户');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('自动用本地开发账号向后端换取真实会话，成功后不重复登录', async () => {
    const store = await import('../src/js/room-store.js');
    const calls = [];
    const session = { token: 'real-token', user: { id: 9, username: 'infweb_local' } };
    vi.stubGlobal('fetch', vi.fn(async (url, init) => {
      calls.push(`${init.method} ${url}`);
      if (url.endsWith('/api/auth/login')) {
        return jsonResponse(401, { error: { code: 'UNAUTHORIZED', message: 'Invalid username or password' } });
      }
      if (url.endsWith('/api/auth/register')) return jsonResponse(201, session);
      throw new Error(`unexpected ${url}`);
    }));

    await store.ensureBypassBackendSession();
    expect(calls).toEqual([
      'POST http://127.0.0.1:3000/api/auth/login',
      'POST http://127.0.0.1:3000/api/auth/register',
    ]);
    expect(store.backend.token).toBe('real-token');
    expect(store.backend.user).toEqual(session.user);

    await store.ensureBypassBackendSession();
    expect(calls).toHaveLength(2);
  });

  it('旧版 local-bypass:<用户名> 会话会被规范化并升级为真实会话', async () => {
    const data = new Map([
      ['infweb.backend.session', JSON.stringify({ token: 'local-bypass:本地用户', user: { id: 0, username: '本地用户' } })],
    ]);
    vi.stubGlobal('localStorage', {
      getItem: (key) => (data.has(key) ? data.get(key) : null),
      setItem: (key, value) => data.set(key, String(value)),
      removeItem: (key) => data.delete(key),
    });
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (url.endsWith('/api/auth/login')) {
        return jsonResponse(200, { token: 'real-token', user: { id: 2, username: 'infweb_local' } });
      }
      if (url.endsWith('/api/rooms')) return jsonResponse(200, { rooms: [] });
      throw new Error(`unexpected ${url}`);
    }));

    const store = await import('../src/js/room-store.js');
    expect(store.backend.token).toBe('local-bypass');
    await store.loadRooms();
    expect(store.backend.token).toBe('real-token');
    expect(store.backend.user.username).toBe('infweb_local');
  });

  it('loadRooms 先拿到真实会话，再加载房间列表', async () => {
    const store = await import('../src/js/room-store.js');
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (url.endsWith('/api/auth/login')) {
        return jsonResponse(401, { error: { code: 'UNAUTHORIZED', message: 'Invalid username or password' } });
      }
      if (url.endsWith('/api/auth/register')) {
        return jsonResponse(201, { token: 'real-token', user: { id: 9, username: 'infweb_local' } });
      }
      if (url.endsWith('/api/rooms')) return jsonResponse(200, { rooms: [{ id: 'r1', name: '房间' }] });
      throw new Error(`unexpected ${url}`);
    }));

    const rooms = await store.loadRooms();
    expect(rooms).toHaveLength(1);
    expect(store.roomState.listError).toBe('');
    expect(store.backend.token).toBe('real-token');
  });
});
