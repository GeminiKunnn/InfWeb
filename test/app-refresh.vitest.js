import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSSRApp } from 'vue';
import { renderToString } from 'vue/server-renderer';

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)); },
    removeItem: (key) => { map.delete(key); },
    clear: () => { map.clear(); },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('刷新页面保持当前位置（sessionStorage）', () => {
  it('enterApp / go 会写入会话页面，刷新后 restorePage 留在原页面', async () => {
    const storage = createMemoryStorage();
    vi.stubGlobal('sessionStorage', storage);

    const mod1 = await import('../src/composables/useApp.js');
    const app1 = mod1.useApp();
    expect(app1.state.screen).toBe('landing');

    app1.enterApp();
    expect(storage.getItem('infweb.app.page')).toBe('changelog');

    app1.go('realm-combat');
    expect(storage.getItem('infweb.app.page')).toBe('realm-combat');

    // 模拟页面刷新：重新加载模块，但保留同一标签页的 sessionStorage
    vi.resetModules();
    const mod2 = await import('../src/composables/useApp.js');
    const app2 = mod2.useApp();
    expect(app2.state.screen).toBe('landing');
    expect(app2.restorePage()).toBe(true);
    expect(app2.state.screen).toBe('app');
    expect(app2.state.page).toBe('realm-combat');
  });

  it('回到主页面 goHome 会清除记录，全新会话或无效页面 key 仍停留在主页面', async () => {
    const storage = createMemoryStorage();
    vi.stubGlobal('sessionStorage', storage);

    const mod1 = await import('../src/composables/useApp.js');
    const app1 = mod1.useApp();
    app1.go('resources');
    expect(storage.getItem('infweb.app.page')).toBe('resources');

    app1.goHome();
    expect(storage.getItem('infweb.app.page')).toBeNull();

    vi.resetModules();
    const mod2 = await import('../src/composables/useApp.js');
    const app2 = mod2.useApp();
    expect(app2.restorePage()).toBe(false);
    expect(app2.state.screen).toBe('landing');

    storage.setItem('infweb.app.page', 'not-a-valid-page');
    expect(app2.restorePage()).toBe(false);
    expect(app2.state.screen).toBe('landing');
  });

  it('房间工作台刷新时按当前房间恢复之前停留的页签', async () => {
    const storage = createMemoryStorage();
    storage.setItem('infweb.realm.tab', JSON.stringify({ roomId: 'room-1', tab: 'battle' }));
    vi.stubGlobal('sessionStorage', storage);

    const store = await import('../src/js/room-store.js');
    const { default: RealmCombat } = await import('../src/pages/RealmCombat.vue');
    store.backend.token = 'test-token';
    store.backend.user = { id: 1, username: 'gm' };
    store.roomState.selectedId = 'room-1';
    store.roomState.current = {
      room: {
        id: 'room-1', ownerUserId: 1, name: '测试房', description: '', mode: 'exploration',
        sceneMapId: null, clockMinutes: 0, revision: 1, settings: { allowCharacterSync: false },
      },
      members: [{ userId: 1, username: 'gm', role: 'owner', joinedAt: '2026-01-01T00:00:00Z' }],
      maps: [], sceneMap: null, monsters: [], actors: [],
      activeEncounter: null, setupEncounter: null, rewards: [], rests: [],
    };

    const html = await renderToString(createSSRApp(RealmCombat));
    expect(html).toContain('创建战斗初始化');
  });
});
