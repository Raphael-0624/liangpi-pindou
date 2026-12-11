/* 小红书小工具平台能力封装。所有业务存储只走容器 Storage。 */
(function () {
  'use strict';
  const B = (window.Bead = window.Bead || {});
  const MIN = {
    storage: 9460,
    saveAlbum: 9420,
    windowInfo: 9490
  };

  function miniTool() {
    return window.xhs && window.xhs.miniTool;
  }

  function readBuildVersion(options) {
    const env = options && options.miniToolEnv;
    const value = env && env.buildVersion;
    if (typeof value !== 'number' && typeof value !== 'string') return null;
    if (!/^[1-9]\d{6,}$/.test(String(value))) return null;
    const number = Number(value);
    return Number.isSafeInteger(number) ? number : null;
  }

  async function buildVersion() {
    const xhs = window.xhs;
    const sync = readBuildVersion(xhs && xhs.launchOptions);
    if (sync !== null) return sync;
    const api = miniTool();
    if (!api || typeof api.getLaunchOptions !== 'function') return null;
    try {
      return readBuildVersion(await api.getLaunchOptions());
    } catch (error) {
      return null;
    }
  }

  function clientVersion(version) {
    return Number.isSafeInteger(version) && version > 0 ? Math.floor(version / 1000) : null;
  }

  function atLeast(version, minimum) {
    const current = clientVersion(version);
    return current !== null && current >= minimum;
  }

  async function apiFor(minimum, methods) {
    const version = await buildVersion();
    if (!atLeast(version, minimum)) return null;
    const api = miniTool();
    if (!api) return null;
    for (let i = 0; i < methods.length; i++) {
      if (typeof api[methods[i]] !== 'function') return null;
    }
    return api;
  }

  function errorText(error, fallback) {
    if (!error) return fallback;
    return error.errMsg || error.message || fallback;
  }

  async function storageApi() {
    return apiFor(MIN.storage, ['getStorage', 'setStorage', 'removeStorage']);
  }

  async function getJson(key) {
    const api = await storageApi();
    if (!api) return { ok: false, reason: '当前环境不支持小工具存储，或客户端版本低于 9.46.0' };
    try {
      const result = await api.getStorage({ key: key });
      const raw = result && result.data;
      if (raw === null || raw === undefined || raw === '') return { ok: true, data: null };
      return { ok: true, data: JSON.parse(raw) };
    } catch (error) {
      return { ok: false, reason: errorText(error, '读取本地数据失败') };
    }
  }

  async function setJson(key, value) {
    let raw;
    try {
      raw = JSON.stringify(value);
    } catch (error) {
      return { ok: false, reason: '数据无法序列化' };
    }
    const api = await storageApi();
    if (!api) return { ok: false, reason: '当前环境不支持小工具存储，或客户端版本低于 9.46.0' };
    try {
      const result = await api.setStorage({ key: key, data: raw });
      if (!result || result.errMsg !== 'setStorage:ok') {
        return { ok: false, reason: errorText(result, '存储没有确认写入成功') };
      }
      return { ok: true };
    } catch (error) {
      return { ok: false, reason: errorText(error, '保存失败') };
    }
  }

  async function remove(key) {
    const api = await storageApi();
    if (!api) return { ok: false, reason: '当前环境不支持小工具存储' };
    try {
      await api.removeStorage({ key: key });
      return { ok: true };
    } catch (error) {
      return { ok: false, reason: errorText(error, '删除失败') };
    }
  }

  async function tempFile(dataUrl) {
    const api = await apiFor(9420, ['writeTempFile']);
    if (!api) return { ok: false, reason: '当前环境不支持临时文件导出' };
    try {
      const result = await api.writeTempFile({ data: dataUrl });
      if (!result || !result.filePath) return { ok: false, reason: '没有取得临时文件路径' };
      return { ok: true, filePath: result.filePath };
    } catch (error) {
      return { ok: false, reason: errorText(error, '写入临时文件失败') };
    }
  }

  async function prepareAlbum(dataUrl) {
    const api = await apiFor(MIN.saveAlbum, ['saveImageToPhotosAlbum']);
    if (!api) {
      return { ok: false, reason: '保存相册需要小红书客户端 9.42.0 或以上' };
    }
    const file = await tempFile(dataUrl);
    if (!file.ok) return file;
    return {
      ok: true,
      api: api,
      filePath: file.filePath
    };
  }

  async function applyWindowInsets() {
    const api = await apiFor(MIN.windowInfo, ['getWindowInfo']);
    if (!api) return;
    try {
      const info = await api.getWindowInfo();
      const safe = info.safeArea || {};
      const buttons = info.menuButtons || {};
      const capsule = buttons.capsule;
      const visible = function (rect) {
        return rect && rect.width > 0 && rect.height > 0;
      };
      const rects = visible(capsule) ? [capsule] : [buttons.back, buttons.me, buttons.share].filter(visible);
      let top = Number(safe.top) || 0;
      rects.forEach(function (rect) { top = Math.max(top, rect.bottom); });
      document.documentElement.style.setProperty('--content-top', Math.max(8, top + 8) + 'px');
      // safeArea.bottom 是容器坐标；CSS bottom 需要的是距离容器底部的 inset。
      const windowHeight = Number(info.windowHeight) || 0;
      const safeBottom = windowHeight > 0 && Number(safe.bottom) > 0
        ? Math.max(0, windowHeight - Number(safe.bottom))
        : 0;
      document.documentElement.style.setProperty('--safe-bottom-runtime', safeBottom + 'px');
    } catch (error) {
      /* 容器信息不可用时使用 CSS 安全区基线。 */
    }
  }

  B.platform = {
    available: function () { return !!miniTool(); },
    buildVersion: buildVersion,
    clientVersion: clientVersion,
    getJson: getJson,
    setJson: setJson,
    remove: remove,
    prepareAlbum: prepareAlbum,
    applyWindowInsets: applyWindowInsets
  };
})();
