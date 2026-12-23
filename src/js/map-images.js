/**
 * map-images.js
 * 通过带 Bearer 的 Blob 请求读取地图图片，并为每张地图缓存 object URL。
 */
import { reactive } from 'vue';
import { api } from './backend-api.js';
import { friendlyError } from './room-utils.js';

export const mapImages = reactive({
  urls: {},
  errors: {},
  loading: {},
});

export function ensureMapImage(mapId) {
  if (!mapId) return;
  if (mapImages.urls[mapId] || mapImages.loading[mapId]) return;
  mapImages.loading[mapId] = true;
  mapImages.errors[mapId] = '';
  api.maps.imageBlob(mapId).then((blob) => {
    if (mapImages.urls[mapId]) return;
    try {
      mapImages.urls[mapId] = URL.createObjectURL(blob);
    } catch (e) {
      mapImages.errors[mapId] = '当前环境无法创建图片预览地址';
    }
  }).catch((e) => {
    mapImages.errors[mapId] = friendlyError(e);
  }).finally(() => {
    mapImages.loading[mapId] = false;
  });
}

export function releaseMapImages(validIds) {
  const keep = validIds ? new Set(validIds) : null;
  for (const [mapId, url] of Object.entries(mapImages.urls)) {
    if (keep && keep.has(mapId)) continue;
    try {
      URL.revokeObjectURL(url);
    } catch (e) {
      /* 忽略撤销失败 */
    }
    delete mapImages.urls[mapId];
    delete mapImages.errors[mapId];
    delete mapImages.loading[mapId];
  }
}
