(function (global) {
  'use strict';

  const CKAD = (global.CKAD = global.CKAD || {});
  const MODE_KEY = 'ckad-drills-cluster-mode';
  const URL_KEY = 'ckad-drills-bridge-url';
  const DEFAULT_REPO_URL = 'https://codespaces.new';

  let mode = 'sandbox';
  let state = 'disconnected'; // 'disconnected' | 'connecting' | 'connected' | 'error'
  let lastError = null;
  let ws = null;
  let currentUrl = null;
  let probePromise = null;

  const outputListeners = new Set();
  const statusListeners = new Set();

  try {
    if (global.localStorage) {
      const savedMode = global.localStorage.getItem(MODE_KEY);
      if (savedMode === 'sandbox' || savedMode === 'bridge') mode = savedMode;
      const savedUrl = global.localStorage.getItem(URL_KEY);
      if (savedUrl) currentUrl = savedUrl;
    }
  } catch (_) {}

  function inferSameOriginWsUrl() {
    if (!global.location) return null;
    const proto = global.location.protocol;
    if (proto !== 'http:' && proto !== 'https:') return null;
    const host = global.location.host;
    if (!host) return null;
    const wsProto = proto === 'https:' ? 'wss:' : 'ws:';
    return `${wsProto}//${host}/ws`;
  }

  function getDefaultUrl() {
    if (currentUrl) return currentUrl;
    if (global.location && (global.location.protocol === 'http:' || global.location.protocol === 'https:')) {
      const hostname = global.location.hostname || '';
      const port = global.location.port || '';
      if (hostname.endsWith('.app.github.dev') || hostname.endsWith('.github.dev') || port === '8766') {
        return inferSameOriginWsUrl();
      }
    }
    return 'ws://127.0.0.1:8766/ws';
  }

  function getStatus() {
    return state;
  }

  function getStatusInfo() {
    return {
      mode,
      state,
      connected: state === 'connected',
      url: currentUrl || getDefaultUrl(),
      error: lastError
    };
  }

  function emitStatus() {
    for (const cb of statusListeners) {
      try { cb(state); } catch (_) {}
    }
  }

  function emitOutput(text) {
    for (const cb of outputListeners) {
      try { cb(text); } catch (_) {}
    }
  }

  function getMode() {
    return mode;
  }

  function setMode(nextMode) {
    if (nextMode !== 'sandbox' && nextMode !== 'bridge') {
      throw new Error(`Invalid cluster mode: ${nextMode}`);
    }
    mode = nextMode;
    try {
      if (global.localStorage) global.localStorage.setItem(MODE_KEY, mode);
    } catch (_) {}
    emitStatus();
    if (mode === 'bridge' && state === 'disconnected') {
      autoProbe().catch(() => {});
    }
    return mode;
  }

  async function autoProbe() {
    if (probePromise) return probePromise;
    probePromise = (async () => {
      if (!global.location || (global.location.protocol !== 'http:' && global.location.protocol !== 'https:')) {
        return null;
      }
      const hostname = global.location.hostname || '';
      if (hostname.endsWith('.github.io')) return null;
      if (typeof global.fetch !== 'function') return null;
      try {
        const resp = await global.fetch('/healthz', { cache: 'no-store' });
        if (!resp.ok) return null;
        const data = await resp.json();
        if (data && data.ok && data.service === 'ckad-bridge') {
          const sameWs = inferSameOriginWsUrl();
          if (sameWs) currentUrl = sameWs;
          return sameWs;
        }
      } catch (_) {}
      return null;
    })();
    try {
      return await probePromise;
    } finally {
      probePromise = null;
    }
  }

  function connect(url) {
    const targetUrl = (url && String(url).trim()) || getDefaultUrl();
    currentUrl = targetUrl;
    try {
      if (global.localStorage) global.localStorage.setItem(URL_KEY, targetUrl);
    } catch (_) {}

    if (ws) {
      try { ws.close(); } catch (_) {}
      ws = null;
    }

    if (typeof global.WebSocket !== 'function') {
      state = 'error';
      lastError = 'WebSocket is not supported in this environment';
      emitStatus();
      return Promise.reject(new Error(lastError));
    }

    state = 'connecting';
    lastError = null;
    emitStatus();

    return new Promise((resolve, reject) => {
      let settled = false;
      let socket;
      try {
        socket = new global.WebSocket(targetUrl);
      } catch (err) {
        state = 'error';
        lastError = err.message || String(err);
        emitStatus();
        reject(err);
        return;
      }
      ws = socket;

      socket.onopen = () => {
        if (ws !== socket) return;
        state = 'connected';
        lastError = null;
        emitStatus();
        if (!settled) {
          settled = true;
          resolve(getStatus());
        }
      };

      socket.onmessage = (evt) => {
        if (ws !== socket) return;
        const raw = typeof evt.data === 'string' ? evt.data : '';
        if (!raw) return;
        try {
          const msg = JSON.parse(raw);
          if (msg && msg.type === 'output' && typeof msg.data === 'string') {
            emitOutput(msg.data);
            return;
          }
          if (msg && msg.type === 'error' && msg.message) {
            lastError = msg.message;
            emitOutput(`\n[bridge error] ${msg.message}\n`);
            emitStatus();
            return;
          }
          if (msg && msg.type === 'exit') {
            emitOutput(`\n[shell exited with code ${msg.code}]\n`);
            return;
          }
          if (msg && msg.type === 'pong') return;
        } catch (_) {}
        emitOutput(raw);
      };

      socket.onerror = () => {
        if (ws !== socket) return;
        lastError = `Failed to connect to ${targetUrl}`;
        state = 'error';
        emitStatus();
        if (!settled) {
          settled = true;
          reject(new Error(lastError));
        }
      };

      socket.onclose = () => {
        if (ws !== socket) return;
        ws = null;
        if (state !== 'error') {
          state = 'disconnected';
        }
        emitStatus();
        if (!settled) {
          settled = true;
          reject(new Error(lastError || 'WebSocket connection closed'));
        }
      };
    });
  }

  function disconnect() {
    if (ws) {
      const sock = ws;
      ws = null;
      try { sock.close(); } catch (_) {}
    }
    state = 'disconnected';
    lastError = null;
    emitStatus();
  }

  function sendCommand(cmd) {
    if (!ws || state !== 'connected') {
      throw new Error('Not connected to cluster bridge');
    }
    const text = String(cmd == null ? '' : cmd);
    const payload = text.endsWith('\n') ? text : text + '\n';
    ws.send(JSON.stringify({ type: 'input', data: payload }));
  }

  function sendInput(data) {
    if (!ws || state !== 'connected') {
      throw new Error('Not connected to cluster bridge');
    }
    ws.send(JSON.stringify({ type: 'input', data: String(data || '') }));
  }

  function resize(cols, rows) {
    if (!ws || state !== 'connected') return;
    ws.send(JSON.stringify({ type: 'resize', cols: cols || 120, rows: rows || 32 }));
  }

  function onOutput(cb) {
    if (typeof cb !== 'function') return () => {};
    outputListeners.add(cb);
    return () => outputListeners.delete(cb);
  }

  function onStatusChange(cb) {
    if (typeof cb !== 'function') return () => {};
    statusListeners.add(cb);
    return () => statusListeners.delete(cb);
  }

  function getCodespacesUrl() {
    if (global.location && global.location.hostname && global.location.hostname.endsWith('.github.io')) {
      const owner = global.location.hostname.split('.')[0];
      const segs = (global.location.pathname || '').split('/').filter(Boolean);
      if (owner && segs.length > 0) {
        return `https://codespaces.new/${owner}/${segs[0]}?quickstart=1`;
      }
    }
    return DEFAULT_REPO_URL;
  }

  // Probe same-origin bridge automatically when served from tools/bridge.py
  if (global.document) {
    autoProbe().then((detectedUrl) => {
      if (detectedUrl) emitStatus();
    }).catch(() => {});
  }

  CKAD.bridge = {
    getMode,
    setMode,
    getStatus,
    getStatusInfo,
    getUrl: getDefaultUrl,
    getDefaultUrl,
    autoProbe,
    connect,
    disconnect,
    sendCommand,
    sendInput,
    resize,
    onOutput,
    onStatusChange,
    getCodespacesUrl
  };
})(typeof window !== 'undefined' ? window : globalThis);
