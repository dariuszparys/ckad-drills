(function (global) {
  'use strict';

  var CKAD = global.CKAD = global.CKAD || {};

  // =========================================================================
  // API Resources & Kind Normalization
  // =========================================================================

  var API_RESOURCES = [
    { kind: 'Pod', plural: 'pods', singular: 'pod', shortNames: ['po'], apiVersion: 'v1', group: '', version: 'v1', namespaced: true },
    { kind: 'Service', plural: 'services', singular: 'service', shortNames: ['svc'], apiVersion: 'v1', group: '', version: 'v1', namespaced: true },
    { kind: 'Endpoints', plural: 'endpoints', singular: 'endpoints', shortNames: ['ep'], apiVersion: 'v1', group: '', version: 'v1', namespaced: true },
    { kind: 'EndpointSlice', plural: 'endpointslices', singular: 'endpointslice', shortNames: [], apiVersion: 'discovery.k8s.io/v1', group: 'discovery.k8s.io', version: 'v1', namespaced: true },
    { kind: 'ConfigMap', plural: 'configmaps', singular: 'configmap', shortNames: ['cm'], apiVersion: 'v1', group: '', version: 'v1', namespaced: true },
    { kind: 'Secret', plural: 'secrets', singular: 'secret', shortNames: [], apiVersion: 'v1', group: '', version: 'v1', namespaced: true },
    { kind: 'ServiceAccount', plural: 'serviceaccounts', singular: 'serviceaccount', shortNames: ['sa'], apiVersion: 'v1', group: '', version: 'v1', namespaced: true },
    { kind: 'PersistentVolume', plural: 'persistentvolumes', singular: 'persistentvolume', shortNames: ['pv'], apiVersion: 'v1', group: '', version: 'v1', namespaced: false },
    { kind: 'PersistentVolumeClaim', plural: 'persistentvolumeclaims', singular: 'persistentvolumeclaim', shortNames: ['pvc'], apiVersion: 'v1', group: '', version: 'v1', namespaced: true },
    { kind: 'Namespace', plural: 'namespaces', singular: 'namespace', shortNames: ['ns'], apiVersion: 'v1', group: '', version: 'v1', namespaced: false },
    { kind: 'Node', plural: 'nodes', singular: 'node', shortNames: ['no'], apiVersion: 'v1', group: '', version: 'v1', namespaced: false },
    { kind: 'Event', plural: 'events', singular: 'event', shortNames: ['ev'], apiVersion: 'v1', group: '', version: 'v1', namespaced: true },
    { kind: 'ResourceQuota', plural: 'resourcequotas', singular: 'resourcequota', shortNames: ['quota'], apiVersion: 'v1', group: '', version: 'v1', namespaced: true },
    { kind: 'LimitRange', plural: 'limitranges', singular: 'limitrange', shortNames: ['limits'], apiVersion: 'v1', group: '', version: 'v1', namespaced: true },
    { kind: 'ReplicationController', plural: 'replicationcontrollers', singular: 'replicationcontroller', shortNames: ['rc'], apiVersion: 'v1', group: '', version: 'v1', namespaced: true },
    { kind: 'Deployment', plural: 'deployments', singular: 'deployment', shortNames: ['deploy'], apiVersion: 'apps/v1', group: 'apps', version: 'v1', namespaced: true },
    { kind: 'ReplicaSet', plural: 'replicasets', singular: 'replicaset', shortNames: ['rs'], apiVersion: 'apps/v1', group: 'apps', version: 'v1', namespaced: true },
    { kind: 'StatefulSet', plural: 'statefulsets', singular: 'statefulset', shortNames: ['sts'], apiVersion: 'apps/v1', group: 'apps', version: 'v1', namespaced: true },
    { kind: 'DaemonSet', plural: 'daemonsets', singular: 'daemonset', shortNames: ['ds'], apiVersion: 'apps/v1', group: 'apps', version: 'v1', namespaced: true },
    { kind: 'Job', plural: 'jobs', singular: 'job', shortNames: [], apiVersion: 'batch/v1', group: 'batch', version: 'v1', namespaced: true },
    { kind: 'CronJob', plural: 'cronjobs', singular: 'cronjob', shortNames: ['cj'], apiVersion: 'batch/v1', group: 'batch', version: 'v1', namespaced: true },
    { kind: 'Ingress', plural: 'ingresses', singular: 'ingress', shortNames: ['ing'], apiVersion: 'networking.k8s.io/v1', group: 'networking.k8s.io', version: 'v1', namespaced: true },
    { kind: 'IngressClass', plural: 'ingressclasses', singular: 'ingressclass', shortNames: [], apiVersion: 'networking.k8s.io/v1', group: 'networking.k8s.io', version: 'v1', namespaced: false },
    { kind: 'NetworkPolicy', plural: 'networkpolicies', singular: 'networkpolicy', shortNames: ['netpol'], apiVersion: 'networking.k8s.io/v1', group: 'networking.k8s.io', version: 'v1', namespaced: true },
    { kind: 'Gateway', plural: 'gateways', singular: 'gateway', shortNames: ['gtw'], apiVersion: 'gateway.networking.k8s.io/v1', group: 'gateway.networking.k8s.io', version: 'v1', namespaced: true },
    { kind: 'GatewayClass', plural: 'gatewayclasses', singular: 'gatewayclass', shortNames: ['gc'], apiVersion: 'gateway.networking.k8s.io/v1', group: 'gateway.networking.k8s.io', version: 'v1', namespaced: false },
    { kind: 'HTTPRoute', plural: 'httproutes', singular: 'httproute', shortNames: [], apiVersion: 'gateway.networking.k8s.io/v1', group: 'gateway.networking.k8s.io', version: 'v1', namespaced: true },
    { kind: 'Role', plural: 'roles', singular: 'role', shortNames: [], apiVersion: 'rbac.authorization.k8s.io/v1', group: 'rbac.authorization.k8s.io', version: 'v1', namespaced: true },
    { kind: 'RoleBinding', plural: 'rolebindings', singular: 'rolebinding', shortNames: [], apiVersion: 'rbac.authorization.k8s.io/v1', group: 'rbac.authorization.k8s.io', version: 'v1', namespaced: true },
    { kind: 'ClusterRole', plural: 'clusterroles', singular: 'clusterrole', shortNames: [], apiVersion: 'rbac.authorization.k8s.io/v1', group: 'rbac.authorization.k8s.io', version: 'v1', namespaced: false },
    { kind: 'ClusterRoleBinding', plural: 'clusterrolebindings', singular: 'clusterrolebinding', shortNames: [], apiVersion: 'rbac.authorization.k8s.io/v1', group: 'rbac.authorization.k8s.io', version: 'v1', namespaced: false },
    { kind: 'ResourceQuota', plural: 'resourcequotas', singular: 'resourcequota', shortNames: ['quota'], apiVersion: 'v1', group: '', version: 'v1', namespaced: true },
    { kind: 'HorizontalPodAutoscaler', plural: 'horizontalpodautoscalers', singular: 'horizontalpodautoscaler', shortNames: ['hpa'], apiVersion: 'autoscaling/v2', group: 'autoscaling', version: 'v2', namespaced: true },
    { kind: 'PodDisruptionBudget', plural: 'poddisruptionbudgets', singular: 'poddisruptionbudget', shortNames: ['pdb'], apiVersion: 'policy/v1', group: 'policy', version: 'v1', namespaced: true },
    { kind: 'StorageClass', plural: 'storageclasses', singular: 'storageclass', shortNames: ['sc'], apiVersion: 'storage.k8s.io/v1', group: 'storage.k8s.io', version: 'v1', namespaced: false },
    { kind: 'CustomResourceDefinition', plural: 'customresourcedefinitions', singular: 'customresourcedefinition', shortNames: ['crd', 'crds'], apiVersion: 'apiextensions.k8s.io/v1', group: 'apiextensions.k8s.io', version: 'v1', namespaced: false }
  ];

  // Deduplicate API_RESOURCES (ResourceQuota appeared once above, keep clean unique list)
  (function dedupeApiResources() {
    var seen = Object.create(null);
    var unique = [];
    for (var i = 0; i < API_RESOURCES.length; i++) {
      if (!seen[API_RESOURCES[i].kind]) {
        seen[API_RESOURCES[i].kind] = true;
        unique.push(API_RESOURCES[i]);
      }
    }
    API_RESOURCES = unique;
  })();

  var RESOURCE_BY_TOKEN = Object.create(null);
  var RESOURCE_BY_KIND = Object.create(null);
  for (var ri = 0; ri < API_RESOURCES.length; ri++) {
    var resMeta = API_RESOURCES[ri];
    RESOURCE_BY_KIND[resMeta.kind] = resMeta;
    RESOURCE_BY_TOKEN[resMeta.kind.toLowerCase()] = resMeta;
    RESOURCE_BY_TOKEN[resMeta.plural.toLowerCase()] = resMeta;
    RESOURCE_BY_TOKEN[resMeta.singular.toLowerCase()] = resMeta;
    for (var si = 0; si < resMeta.shortNames.length; si++) {
      RESOURCE_BY_TOKEN[resMeta.shortNames[si].toLowerCase()] = resMeta;
    }
  }

  function normalizeKind(input, extraCrdMap) {
    if (!input) return '';
    var raw = String(input).trim();
    if (!raw) return '';
    var lower = raw.toLowerCase();
    // Direct match
    if (RESOURCE_BY_TOKEN[lower]) return RESOURCE_BY_TOKEN[lower].kind;
    if (extraCrdMap && extraCrdMap[lower]) return extraCrdMap[lower].kind;

    // Strip .group or .group/version (e.g. deployments.apps, ippools.crd.projectcalico.org)
    var slashIdx = lower.indexOf('/');
    var base = slashIdx !== -1 ? lower.slice(0, slashIdx) : lower;
    if (extraCrdMap && extraCrdMap[base]) return extraCrdMap[base].kind;
    var dotIdx = base.indexOf('.');
    if (dotIdx !== -1) {
      var prefix = base.slice(0, dotIdx);
      if (RESOURCE_BY_TOKEN[prefix]) return RESOURCE_BY_TOKEN[prefix].kind;
      if (extraCrdMap && extraCrdMap[prefix]) return extraCrdMap[prefix].kind;
    }
    return raw;
  }

  // =========================================================================
  // Utility Helpers
  // =========================================================================

  function clone(obj) {
    if (obj === null || typeof obj !== 'object') return obj;
    return JSON.parse(JSON.stringify(obj));
  }

  function nowIso() {
    return new Date().toISOString();
  }

  function hashStr(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(36);
  }

  function shortHash(str, len) {
    var out = '';
    var seed = str;
    while (out.length < (len || 10)) {
      var h = hashStr(seed);
      out += h;
      seed = h + ':' + seed;
    }
    return out.slice(0, len || 10).toLowerCase();
  }

  function uuid() {
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      var r = Math.random() * 16 | 0;
      var v = c === 'x' ? r : (r & 0x3 | 0x8);
      return v.toString(16);
    });
  }

  // Parse CPU quantities to millicores (e.g., "100m" -> 100, "2" -> 2000, 0.5 -> 500)
  function parseCpu(val) {
    if (val === undefined || val === null || val === '') return 0;
    var s = String(val).trim();
    if (/m$/i.test(s)) return parseFloat(s.slice(0, -1)) || 0;
    var n = parseFloat(s);
    return Number.isNaN(n) ? 0 : Math.round(n * 1000);
  }

  // Parse memory/storage quantities to bytes
  function parseBytes(val) {
    if (val === undefined || val === null || val === '') return 0;
    var s = String(val).trim();
    var m = s.match(/^(\d+(?:\.\d+)?)\s*(Ki|Mi|Gi|Ti|Pi|Ei|K|M|G|T|P|E|k|m|g|t)?$/);
    if (!m) {
      var n = parseFloat(s);
      return Number.isNaN(n) ? 0 : n;
    }
    var num = parseFloat(m[1]);
    var unit = m[2] || '';
    var mult = {
      '': 1,
      'k': 1e3, 'K': 1e3, 'M': 1e6, 'G': 1e9, 'T': 1e12, 'P': 1e15, 'E': 1e18,
      'm': 1e-3,
      'Ki': 1024, 'Mi': 1024 * 1024, 'Gi': 1024 * 1024 * 1024,
      'Ti': 1024 * 1024 * 1024 * 1024, 'Pi': 1024 * 1024 * 1024 * 1024 * 1024,
      'Ei': 1024 * 1024 * 1024 * 1024 * 1024 * 1024
    }[unit] || 1;
    return Math.round(num * mult);
  }

  function matchLabels(labels, selector) {
    if (!selector) return true;
    var lbls = labels || {};
    var keys = Object.keys(selector);
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (lbls[k] !== selector[k]) return false;
    }
    return true;
  }

  function matchLabelSelector(labels, selectorObj) {
    if (!selectorObj) return true;
    if (selectorObj.matchLabels && !matchLabels(labels, selectorObj.matchLabels)) return false;
    if (Array.isArray(selectorObj.matchExpressions)) {
      var lbls = labels || {};
      for (var i = 0; i < selectorObj.matchExpressions.length; i++) {
        var expr = selectorObj.matchExpressions[i];
        var val = lbls[expr.key];
        var exists = Object.prototype.hasOwnProperty.call(lbls, expr.key);
        var vals = expr.values || [];
        if (expr.operator === 'In' && (!exists || vals.indexOf(val) === -1)) return false;
        if (expr.operator === 'NotIn' && exists && vals.indexOf(val) !== -1) return false;
        if (expr.operator === 'Exists' && !exists) return false;
        if (expr.operator === 'DoesNotExist' && exists) return false;
      }
    }
    return true;
  }

  function ipToInt(ip) {
    var parts = String(ip).split('.');
    if (parts.length !== 4) return null;
    var n = 0;
    for (var i = 0; i < 4; i++) {
      var p = parseInt(parts[i], 10);
      if (Number.isNaN(p) || p < 0 || p > 255) return null;
      n = (n << 8) | p;
    }
    return n >>> 0;
  }

  function ipInCidr(ip, cidr) {
    var parts = String(cidr).split('/');
    var baseInt = ipToInt(parts[0]);
    var ipInt = ipToInt(ip);
    if (baseInt === null || ipInt === null) return false;
    var prefix = parts.length > 1 ? parseInt(parts[1], 10) : 32;
    if (prefix === 0) return true;
    var mask = (0xFFFFFFFF << (32 - prefix)) >>> 0;
    return (ipInt & mask) === (baseInt & mask);
  }

  function encodeBase64(str) {
    var s = String(str == null ? '' : str);
    if (typeof btoa === 'function') {
      try {
        return btoa(unescape(encodeURIComponent(s)));
      } catch (e) {
        return btoa(s);
      }
    }
    if (typeof Buffer !== 'undefined') {
      return Buffer.from(s, 'utf8').toString('base64');
    }
    return s;
  }

  function decodeBase64(b64) {
    var s = String(b64 == null ? '' : b64);
    if (typeof atob === 'function') {
      try {
        return decodeURIComponent(escape(atob(s)));
      } catch (e) {
        return atob(s);
      }
    }
    if (typeof Buffer !== 'undefined') {
      return Buffer.from(s, 'base64').toString('utf8');
    }
    return s;
  }

  function getCommandString(container) {
    var parts = [];
    if (Array.isArray(container.command)) parts = parts.concat(container.command);
    else if (typeof container.command === 'string') parts.push(container.command);
    if (Array.isArray(container.args)) parts = parts.concat(container.args);
    else if (typeof container.args === 'string') parts.push(container.args);
    return parts.join(' ');
  }

  function parseImageRef(ref) {
    var s = String(ref || '').trim();
    // Strip docker.io/library/ for canonical comparison, keep original too
    var withoutDockerLib = s.replace(/^docker\.io\/library\//, '').replace(/^docker\.io\//, '');
    var lastColon = withoutDockerLib.lastIndexOf(':');
    var lastSlash = withoutDockerLib.lastIndexOf('/');
    var repo, tag;
    if (lastColon > lastSlash) {
      repo = withoutDockerLib.slice(0, lastColon);
      tag = withoutDockerLib.slice(lastColon + 1);
    } else {
      repo = withoutDockerLib;
      tag = 'latest';
    }
    return { raw: s, normalized: repo + ':' + tag, repo: repo, tag: tag };
  }

  // Strategic merge & JSON patch helpers
  function applyJsonPatch(doc, ops) {
    var root = clone(doc);
    if (!Array.isArray(ops)) throw new Error('JSON patch must be an array of operations');

    function resolvePointer(path) {
      if (path === '' || path === '/') return { parent: null, key: '', target: root };
      if (path[0] !== '/') throw new Error('Invalid JSON pointer: ' + path);
      var segs = path.slice(1).split('/').map(function (s) {
        return s.replace(/~1/g, '/').replace(/~0/g, '~');
      });
      var cur = root;
      for (var i = 0; i < segs.length - 1; i++) {
        var seg = segs[i];
        if (Array.isArray(cur)) {
          var idx = parseInt(seg, 10);
          if (Number.isNaN(idx) || idx < 0 || idx >= cur.length) {
            throw new Error('Path index out of bounds at ' + seg);
          }
          cur = cur[idx];
        } else if (cur && typeof cur === 'object') {
          if (cur[seg] === undefined) cur[seg] = {};
          cur = cur[seg];
        } else {
          throw new Error('Cannot traverse non-object at ' + seg);
        }
      }
      return { parent: cur, key: segs[segs.length - 1] };
    }

    for (var i = 0; i < ops.length; i++) {
      var op = ops[i];
      if (!op || !op.op) throw new Error('Invalid patch op');
      var loc = resolvePointer(op.path);
      var parent = loc.parent;
      var key = loc.key;
      if (op.op === 'add' || op.op === 'replace') {
        if (parent === null) {
          root = clone(op.value);
        } else if (Array.isArray(parent)) {
          if (key === '-') parent.push(clone(op.value));
          else {
            var idx = parseInt(key, 10);
            if (op.op === 'add') parent.splice(idx, 0, clone(op.value));
            else parent[idx] = clone(op.value);
          }
        } else {
          parent[key] = clone(op.value);
        }
      } else if (op.op === 'remove') {
        if (Array.isArray(parent)) {
          parent.splice(parseInt(key, 10), 1);
        } else if (parent && typeof parent === 'object') {
          delete parent[key];
        }
      } else if (op.op === 'test') {
        var actual = parent ? parent[key] : root;
        if (JSON.stringify(actual) !== JSON.stringify(op.value)) {
          throw new Error('JSON patch test failed at ' + op.path);
        }
      }
    }
    return root;
  }

  function applyMergePatch(target, patch) {
    if (patch === null || typeof patch !== 'object' || Array.isArray(patch)) {
      return clone(patch);
    }
    var out = (target && typeof target === 'object' && !Array.isArray(target)) ? clone(target) : {};
    var keys = Object.keys(patch);
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      var v = patch[k];
      if (v === null) {
        delete out[k];
      } else {
        out[k] = applyMergePatch(out[k], v);
      }
    }
    return out;
  }

  var STRATEGIC_MERGE_KEYS = {
    containers: 'name',
    initContainers: 'name',
    ephemeralContainers: 'name',
    volumes: 'name',
    volumeMounts: 'mountPath',
    env: 'name',
    ports: ['containerPort', 'port', 'name']
  };

  function findMergeItem(arr, item, keySpec) {
    var keys = Array.isArray(keySpec) ? keySpec : [keySpec];
    for (var i = 0; i < arr.length; i++) {
      for (var k = 0; k < keys.length; k++) {
        var prop = keys[k];
        if (item[prop] !== undefined && arr[i][prop] === item[prop]) return i;
      }
    }
    return -1;
  }

  function applyStrategicPatch(target, patch, fieldName) {
    if (patch === null) return null;
    if (Array.isArray(patch)) {
      var keySpec = STRATEGIC_MERGE_KEYS[fieldName];
      if (keySpec && Array.isArray(target)) {
        var mergedArr = clone(target);
        for (var i = 0; i < patch.length; i++) {
          var pItem = patch[i];
          if (pItem && typeof pItem === 'object') {
            var idx = findMergeItem(mergedArr, pItem, keySpec);
            if (idx !== -1) {
              mergedArr[idx] = applyStrategicPatch(mergedArr[idx], pItem, '');
            } else {
              mergedArr.push(clone(pItem));
            }
          } else {
            mergedArr.push(clone(pItem));
          }
        }
        return mergedArr;
      }
      return clone(patch);
    }
    if (typeof patch !== 'object') return patch;
    var out = (target && typeof target === 'object' && !Array.isArray(target)) ? clone(target) : {};
    var pKeys = Object.keys(patch);
    for (var j = 0; j < pKeys.length; j++) {
      var pk = pKeys[j];
      var pv = patch[pk];
      if (pv === null) {
        delete out[pk];
      } else if (typeof pv === 'object') {
        out[pk] = applyStrategicPatch(out[pk], pv, pk);
      } else {
        out[pk] = pv;
      }
    }
    return out;
  }

  // =========================================================================
  // Virtual File System (VFS)
  // =========================================================================

  function VirtualFS(onMutate) {
    this.cwd = '/root';
    this.files = new Map();
    this.dirs = new Set();
    this.mtimes = new Map();
    this._onMutate = onMutate || null;
    this._reset();
  }

  VirtualFS.prototype._reset = function () {
    this.cwd = '/root';
    this.files.clear();
    this.dirs.clear();
    this.mtimes.clear();
    var initialDirs = ['/', '/root', '/tmp', '/opt', '/opt/course', '/etc', '/var', '/var/log'];
    for (var i = 0; i < initialDirs.length; i++) {
      this.dirs.add(initialDirs[i]);
      this.mtimes.set(initialDirs[i], nowIso());
    }
  };

  VirtualFS.prototype.resolve = function (p, cwd) {
    var base = cwd || this.cwd || '/root';
    var raw = String(p == null ? '' : p).trim();
    if (!raw || raw === '~') return '/root';
    if (raw.indexOf('~/') === 0) raw = '/root/' + raw.slice(2);
    var combined = raw[0] === '/' ? raw : (base === '/' ? '/' + raw : base + '/' + raw);
    var parts = combined.split('/');
    var stack = [];
    for (var i = 0; i < parts.length; i++) {
      var seg = parts[i];
      if (!seg || seg === '.') continue;
      if (seg === '..') {
        if (stack.length > 0) stack.pop();
      } else {
        stack.push(seg);
      }
    }
    return '/' + stack.join('/');
  };

  VirtualFS.prototype.mkdir = function (p) {
    var abs = this.resolve(p);
    if (abs === '/') {
      this.dirs.add('/');
      return abs;
    }
    var parts = abs.split('/').filter(Boolean);
    var cur = '';
    this.dirs.add('/');
    for (var i = 0; i < parts.length; i++) {
      cur += '/' + parts[i];
      if (!this.dirs.has(cur)) {
        this.dirs.add(cur);
        this.mtimes.set(cur, nowIso());
      }
    }
    if (this._onMutate) this._onMutate();
    return abs;
  };

  VirtualFS.prototype.writeFile = function (p, content) {
    var abs = this.resolve(p);
    var lastSlash = abs.lastIndexOf('/');
    var parent = lastSlash > 0 ? abs.slice(0, lastSlash) : '/';
    if (!this.dirs.has(parent)) {
      this.mkdir(parent);
    }
    this.files.set(abs, String(content == null ? '' : content));
    this.mtimes.set(abs, nowIso());
    if (this._onMutate) this._onMutate();
    return abs;
  };

  VirtualFS.prototype.readFile = function (p) {
    var abs = this.resolve(p);
    if (!this.files.has(abs)) return null;
    return this.files.get(abs);
  };

  VirtualFS.prototype.exists = function (p) {
    var abs = this.resolve(p);
    return this.files.has(abs) || this.dirs.has(abs);
  };

  VirtualFS.prototype.isDir = function (p) {
    var abs = this.resolve(p);
    return this.dirs.has(abs);
  };

  VirtualFS.prototype.listDir = function (p) {
    var abs = this.resolve(p || this.cwd);
    if (!this.dirs.has(abs)) return [];
    var prefix = abs === '/' ? '/' : abs + '/';
    var entries = new Set();
    this.dirs.forEach(function (d) {
      if (d !== abs && d.indexOf(prefix) === 0) {
        var rest = d.slice(prefix.length);
        var slash = rest.indexOf('/');
        entries.add(slash === -1 ? rest : rest.slice(0, slash));
      }
    });
    this.files.forEach(function (_, f) {
      if (f.indexOf(prefix) === 0) {
        var rest = f.slice(prefix.length);
        var slash = rest.indexOf('/');
        if (slash === -1) entries.add(rest);
      }
    });
    return Array.from(entries).sort();
  };

  VirtualFS.prototype.remove = function (p, recursive) {
    var abs = this.resolve(p);
    if (abs === '/') return false;
    var removed = false;
    if (this.files.has(abs)) {
      this.files.delete(abs);
      this.mtimes.delete(abs);
      removed = true;
    } else if (this.dirs.has(abs)) {
      var prefix = abs + '/';
      if (recursive) {
        var toDelFiles = [];
        this.files.forEach(function (_, f) {
          if (f.indexOf(prefix) === 0) toDelFiles.push(f);
        });
        for (var i = 0; i < toDelFiles.length; i++) this.files.delete(toDelFiles[i]);
        var toDelDirs = [];
        this.dirs.forEach(function (d) {
          if (d === abs || d.indexOf(prefix) === 0) toDelDirs.push(d);
        });
        for (var j = 0; j < toDelDirs.length; j++) this.dirs.delete(toDelDirs[j]);
        removed = true;
      } else {
        if (this.listDir(abs).length === 0) {
          this.dirs.delete(abs);
          removed = true;
        }
      }
    }
    if (removed && this._onMutate) this._onMutate();
    return removed;
  };

  VirtualFS.prototype.stat = function (p) {
    var abs = this.resolve(p);
    if (this.files.has(abs)) {
      var content = this.files.get(abs);
      return { exists: true, isFile: true, isDir: false, size: content.length, mtime: this.mtimes.get(abs) || nowIso() };
    }
    if (this.dirs.has(abs)) {
      return { exists: true, isFile: false, isDir: true, size: 4096, mtime: this.mtimes.get(abs) || nowIso() };
    }
    return { exists: false, isFile: false, isDir: false, size: 0, mtime: null };
  };

  VirtualFS.prototype.listAllFiles = function () {
    return Array.from(this.files.keys()).sort();
  };

  // =========================================================================
  // Simulated Docker / Container Engine
  // =========================================================================

  var BASE_IMAGES = [
    { repo: 'nginx', tag: '1.27', size: '188MB', id: 'a8758716bb6a' },
    { repo: 'nginx', tag: 'latest', size: '188MB', id: 'a8758716bb6a' },
    { repo: 'nginx', tag: '1.26', size: '187MB', id: '4f393e18b8e2' },
    { repo: 'nginx', tag: '1.28', size: '190MB', id: '92b11f67642b' },
    { repo: 'nginx', tag: '1.27-alpine', size: '47MB', id: '0d8360e59960' },
    { repo: 'nginx', tag: '1.28-alpine', size: '48MB', id: '8c5a2b3f10a4' },
    { repo: 'nginxinc/nginx-unprivileged', tag: '1.27', size: '189MB', id: 'b2241f93d8a1' },
    { repo: 'nginxinc/nginx-unprivileged', tag: 'latest', size: '189MB', id: 'b2241f93d8a1' },
    { repo: 'busybox', tag: 'latest', size: '4.26MB', id: '65ad0d468eb1' },
    { repo: 'busybox', tag: '1.36', size: '4.26MB', id: '65ad0d468eb1' },
    { repo: 'python', tag: '3.12-slim', size: '130MB', id: '7a4c2d9e1f08' },
    { repo: 'python', tag: '3.12-alpine', size: '51MB', id: '3b9f11a44c12' },
    { repo: 'alpine', tag: 'latest', size: '7.8MB', id: '05455a08881e' },
    { repo: 'httpd', tag: 'latest', size: '148MB', id: '2a1b3c4d5e6f' },
    { repo: 'httpd', tag: '2.4', size: '148MB', id: '2a1b3c4d5e6f' },
    { repo: 'perl', tag: '5.40', size: '940MB', id: '5e8a7d6c3b21' },
    { repo: 'redis', tag: '7', size: '116MB', id: '8f1d2e3c4b5a' },
    { repo: 'bitnami/kubectl', tag: 'latest', size: '98MB', id: 'c4d5e6f7a8b9' },
    { repo: 'registry.k8s.io/pause', tag: '3.9', size: '744kB', id: 'e6f181688a97' },
    { repo: 'registry.k8s.io/pause', tag: '3.10', size: '748kB', id: '873ed7510279' },
    { repo: 'registry.k8s.io/e2e-test-images/agnhost', tag: '2.53', size: '128MB', id: '1e2f3a4b5c6d' }
  ];

  function DockerEngine(vfs, onMutate) {
    this.vfs = vfs;
    this._onMutate = onMutate || null;
    this.images = new Map();
    this.registry = new Map(); // repo -> Set<tag> (localhost:5000)
    this.containers = new Map();
    this.reset();
  }

  DockerEngine.prototype.reset = function () {
    this.images.clear();
    this.registry.clear();
    this.containers.clear();
    var ts = nowIso();
    for (var i = 0; i < BASE_IMAGES.length; i++) {
      var img = BASE_IMAGES[i];
      var ref = img.repo + ':' + img.tag;
      this.images.set(ref, {
        id: img.id,
        repo: img.repo,
        tag: img.tag,
        size: img.size,
        dockerfile: '',
        files: {},
        createdAt: ts
      });
    }
  };

  DockerEngine.prototype._findImage = function (ref) {
    var parsed = parseImageRef(ref);
    if (this.images.has(parsed.normalized)) return this.images.get(parsed.normalized);
    if (this.images.has(parsed.raw)) return this.images.get(parsed.raw);
    return null;
  };

  DockerEngine.prototype.build = function (dir, tag) {
    var dirAbs = this.vfs.resolve(dir || '.');
    if (!this.vfs.isDir(dirAbs)) {
      return { ok: false, error: 'unable to prepare context: path "' + dirAbs + '" not found' };
    }
    var dfPath = this.vfs.resolve('Dockerfile', dirAbs);
    var dfContent = this.vfs.readFile(dfPath);
    if (dfContent === null) {
      return { ok: false, error: 'Cannot locate Dockerfile: ' + dfPath };
    }
    var lines = dfContent.split(/\r?\n/);
    var fromLine = null;
    var copiedFiles = {};
    var cmd = null;
    var entrypoint = null;
    var workdir = '/';
    var env = {};
    var exposedPorts = [];
    var runCmds = [];

    for (var i = 0; i < lines.length; i++) {
      var line = lines[i].trim();
      if (!line || line[0] === '#') continue;
      var sp = line.search(/\s/);
      var instr = (sp === -1 ? line : line.slice(0, sp)).toUpperCase();
      var rest = sp === -1 ? '' : line.slice(sp).trim();

      if (instr === 'FROM') {
        fromLine = rest.split(/\s+/)[0];
      } else if (instr === 'WORKDIR') {
        workdir = rest;
      } else if (instr === 'COPY' || instr === 'ADD') {
        var parts = rest.split(/\s+/);
        if (parts.length >= 2) {
          var src = parts[0];
          var dst = parts[parts.length - 1];
          var srcAbs = this.vfs.resolve(src, dirAbs);
          var fileData = this.vfs.readFile(srcAbs);
          if (fileData === null && !this.vfs.isDir(srcAbs)) {
            return { ok: false, error: instr + ' failed: file not found in build context: ' + src };
          }
          if (fileData !== null) {
            var targetPath = dst.endsWith('/') ? dst + src.split('/').pop() : dst;
            if (targetPath[0] !== '/') targetPath = (workdir === '/' ? '/' : workdir + '/') + targetPath;
            copiedFiles[targetPath] = fileData;
          }
        }
      } else if (instr === 'RUN') {
        runCmds.push(rest);
        var mkMatch = rest.match(/mkdir\s+(?:-p\s+)?(\S+)/);
        if (mkMatch) {
          copiedFiles[mkMatch[1].replace(/\/+$/, '') + '/.dir'] = '';
        }
      } else if (instr === 'CMD') {
        if (rest[0] === '[') {
          try { cmd = JSON.parse(rest); } catch (e) { cmd = rest; }
        } else {
          cmd = ['sh', '-c', rest];
        }
      } else if (instr === 'ENTRYPOINT') {
        if (rest[0] === '[') {
          try { entrypoint = JSON.parse(rest); } catch (e) { entrypoint = rest; }
        } else {
          entrypoint = ['sh', '-c', rest];
        }
      } else if (instr === 'EXPOSE') {
        var pNum = parseInt(rest, 10);
        if (!Number.isNaN(pNum)) exposedPorts.push(pNum);
      } else if (instr === 'ENV') {
        var eq = rest.indexOf('=');
        if (eq !== -1) env[rest.slice(0, eq).trim()] = rest.slice(eq + 1).trim();
      }
    }

    if (!fromLine) {
      return { ok: false, error: 'Dockerfile parse error: no FROM instruction found' };
    }

    var targetParsed = parseImageRef(tag || 'latest-build:latest');
    var id = shortHash(targetParsed.normalized + ':' + dfContent + ':' + nowIso(), 12);
    var imgObj = {
      id: id,
      repo: targetParsed.repo,
      tag: targetParsed.tag,
      size: '132MB',
      baseImage: fromLine,
      dockerfile: dfContent,
      files: copiedFiles,
      cmd: cmd,
      entrypoint: entrypoint,
      workdir: workdir,
      env: env,
      exposedPorts: exposedPorts,
      runCmds: runCmds,
      createdAt: nowIso()
    };
    this.images.set(targetParsed.normalized, imgObj);
    if (this._onMutate) this._onMutate();
    return { ok: true, id: id, ref: targetParsed.normalized, image: imgObj };
  };

  DockerEngine.prototype.tag = function (src, dst) {
    var srcImg = this._findImage(src);
    if (!srcImg) {
      return { ok: false, error: 'Error response from daemon: No such image: ' + src };
    }
    var dstParsed = parseImageRef(dst);
    var cloned = clone(srcImg);
    cloned.repo = dstParsed.repo;
    cloned.tag = dstParsed.tag;
    this.images.set(dstParsed.normalized, cloned);
    if (this._onMutate) this._onMutate();
    return { ok: true, ref: dstParsed.normalized, id: cloned.id };
  };

  DockerEngine.prototype.save = function (outPath, imgRef) {
    var img = this._findImage(imgRef);
    if (!img) {
      return { ok: false, error: 'Error response from daemon: reference does not exist: ' + imgRef };
    }
    var archive = {
      format: 'docker-archive-v1',
      ref: img.repo + ':' + img.tag,
      id: img.id,
      repo: img.repo,
      tag: img.tag,
      entries: [
        'blobs/sha256/' + img.id,
        'index.json',
        'manifest.json',
        'repositories'
      ],
      image: img
    };
    var abs = this.vfs.writeFile(outPath, JSON.stringify(archive, null, 2));
    return { ok: true, path: abs, ref: archive.ref };
  };

  DockerEngine.prototype.load = function (inPath) {
    var raw = this.vfs.readFile(inPath);
    if (raw === null) {
      return { ok: false, error: 'open ' + inPath + ': no such file or directory' };
    }
    try {
      var archive = JSON.parse(raw);
      if (archive && archive.image) {
        var ref = archive.ref || (archive.repo + ':' + archive.tag);
        this.images.set(ref, clone(archive.image));
        if (this._onMutate) this._onMutate();
        return { ok: true, ref: ref };
      }
    } catch (e) {}
    return { ok: false, error: 'invalid docker archive: ' + inPath };
  };

  DockerEngine.prototype.push = function (imgRef) {
    var img = this._findImage(imgRef);
    if (!img) {
      return { ok: false, error: 'An image does not exist locally with the tag: ' + imgRef };
    }
    var parsed = parseImageRef(imgRef);
    var repoPath = parsed.repo;
    // Strip registry host (e.g. localhost:5000/ticker -> ticker)
    var slash = repoPath.indexOf('/');
    var registryHost = '';
    var repoName = repoPath;
    if (slash !== -1 && (repoPath.slice(0, slash).indexOf(':') !== -1 || repoPath.slice(0, slash).indexOf('.') !== -1 || repoPath.slice(0, slash) === 'localhost')) {
      registryHost = repoPath.slice(0, slash);
      repoName = repoPath.slice(slash + 1);
    }
    if (!this.registry.has(repoName)) {
      this.registry.set(repoName, new Set());
    }
    this.registry.get(repoName).add(parsed.tag);
    if (this._onMutate) this._onMutate();
    return { ok: true, ref: parsed.normalized, registry: registryHost || 'localhost:5000', repo: repoName, tag: parsed.tag, digest: 'sha256:' + shortHash(img.id + parsed.normalized, 64) };
  };

  DockerEngine.prototype.getRegistryCatalog = function () {
    return { repositories: Array.from(this.registry.keys()).sort() };
  };

  DockerEngine.prototype.run = function (opts) {
    var options = typeof opts === 'string' ? { image: opts } : (opts || {});
    var img = this._findImage(options.image);
    if (!img) {
      return { ok: false, error: 'Unable to find image "' + options.image + '" locally' };
    }
    var name = options.name || ('c_' + shortHash(uuid(), 6));
    var cFiles = clone(img.files || {});
    // Populate realistic runtime artifacts for built/base images
    if (img.repo.indexOf('ticker') !== -1 || (img.cmd && String(img.cmd).indexOf('ticker') !== -1)) {
      var ts = new Date().toISOString().slice(0, 19).replace('T', ' ');
      cFiles['/data/ticks.out'] = ts + ' ' + name + '\n' + ts + ' ' + name + '\n';
    }
    var container = {
      id: shortHash(name + nowIso(), 12),
      name: name,
      image: img.repo + ':' + img.tag,
      status: options.detach ? 'Up 2 seconds' : 'Exited (0)',
      running: Boolean(options.detach),
      ports: options.ports || [],
      files: cFiles,
      cmd: options.cmd || img.cmd,
      createdAt: nowIso()
    };
    if (!options.rm) {
      this.containers.set(name, container);
    }
    if (this._onMutate) this._onMutate();
    return { ok: true, container: container };
  };

  DockerEngine.prototype.exec = function (name, cmdArgs) {
    var c = this.containers.get(name);
    if (!c) return { ok: false, error: 'Error response from daemon: No such container: ' + name };
    var cmdStr = Array.isArray(cmdArgs) ? cmdArgs.join(' ') : String(cmdArgs || '');
    var catMatch = cmdStr.match(/^\s*cat\s+(\S+)/);
    if (catMatch) {
      var f = catMatch[1];
      if (c.files && Object.prototype.hasOwnProperty.call(c.files, f)) {
        return { ok: true, stdout: c.files[f] };
      }
      return { ok: false, error: 'cat: ' + f + ': No such file or directory' };
    }
    return { ok: true, stdout: '' };
  };

  DockerEngine.prototype.rm = function (name) {
    if (!this.containers.has(name)) {
      return { ok: false, error: 'Error response from daemon: No such container: ' + name };
    }
    this.containers.delete(name);
    if (this._onMutate) this._onMutate();
    return { ok: true };
  };

  // =========================================================================
  // Simulated Helm Engine
  // =========================================================================

  var BUILTIN_CHARTS = {
    'podinfo/podinfo': {
      name: 'podinfo/podinfo',
      chartName: 'podinfo',
      version: '6.17.0',
      appVersion: '6.17.0',
      description: 'Podinfo Helm chart for Kubernetes',
      defaultValues: {
        replicaCount: 1,
        image: { repository: 'ghcr.io/stefanprodan/podinfo', tag: '6.17.0', pullPolicy: 'IfNotPresent' },
        service: { type: 'ClusterIP', externalPort: 9898, internalPort: 9898 },
        ui: { message: '' },
        redis: { enabled: false }
      },
      render: function (releaseName, ns, values) {
        var reps = Number(values.replicaCount !== undefined ? values.replicaCount : 1);
        var svcType = (values.service && values.service.type) || 'ClusterIP';
        var svcPort = (values.service && (values.service.externalPort || values.service.port)) || 9898;
        var imgRepo = (values.image && values.image.repository) || 'ghcr.io/stefanprodan/podinfo';
        var imgTag = (values.image && values.image.tag) || '6.17.0';
        var deployName = releaseName + '-podinfo';
        var docs = [
          {
            apiVersion: 'apps/v1',
            kind: 'Deployment',
            metadata: {
              name: deployName,
              namespace: ns,
              labels: { 'app.kubernetes.io/name': 'podinfo', 'app.kubernetes.io/instance': releaseName, 'app.kubernetes.io/managed-by': 'Helm' }
            },
            spec: {
              replicas: reps,
              selector: { matchLabels: { app: deployName } },
              template: {
                metadata: { labels: { app: deployName, 'app.kubernetes.io/name': 'podinfo', 'app.kubernetes.io/instance': releaseName } },
                spec: {
                  containers: [{
                    name: 'podinfo',
                    image: imgRepo + ':' + imgTag,
                    ports: [{ name: 'http', containerPort: 9898, protocol: 'TCP' }],
                    env: values.ui && values.ui.message ? [{ name: 'PODINFO_UI_MESSAGE', value: String(values.ui.message) }] : []
                  }]
                }
              }
            }
          },
          {
            apiVersion: 'v1',
            kind: 'Service',
            metadata: {
              name: deployName,
              namespace: ns,
              labels: { 'app.kubernetes.io/name': 'podinfo', 'app.kubernetes.io/instance': releaseName, 'app.kubernetes.io/managed-by': 'Helm' }
            },
            spec: {
              type: svcType,
              selector: { app: deployName },
              ports: [{ name: 'http', port: svcPort, targetPort: 9898, protocol: 'TCP' }]
            }
          }
        ];
        if (values.redis && (values.redis.enabled === true || values.redis.enabled === 'true')) {
          var redisName = releaseName + '-podinfo-redis';
          docs.push({
            apiVersion: 'apps/v1',
            kind: 'Deployment',
            metadata: {
              name: redisName,
              namespace: ns,
              labels: { 'app.kubernetes.io/name': 'podinfo-redis', 'app.kubernetes.io/instance': releaseName, 'app.kubernetes.io/managed-by': 'Helm' }
            },
            spec: {
              replicas: 1,
              selector: { matchLabels: { app: redisName } },
              template: {
                metadata: { labels: { app: redisName } },
                spec: {
                  containers: [{ name: 'redis', image: 'redis:7', ports: [{ containerPort: 6379 }] }]
                }
              }
            }
          });
          docs.push({
            apiVersion: 'v1',
            kind: 'Service',
            metadata: { name: redisName, namespace: ns, labels: { 'app.kubernetes.io/instance': releaseName } },
            spec: { selector: { app: redisName }, ports: [{ port: 6379, targetPort: 6379 }] }
          });
        }
        return docs;
      }
    },
    'ingress-nginx/ingress-nginx': {
      name: 'ingress-nginx/ingress-nginx',
      chartName: 'ingress-nginx',
      version: '4.12.0',
      appVersion: '1.12.0',
      description: 'Ingress controller for Kubernetes using NGINX as a reverse proxy and load balancer',
      defaultValues: {
        controller: {
          kind: 'Deployment',
          replicaCount: 1,
          image: { repository: 'registry.k8s.io/ingress-nginx/controller', tag: 'v1.12.0' },
          service: { type: 'LoadBalancer', ports: { http: 80, https: 443 } },
          ingressClassResource: { name: 'nginx', enabled: true, default: false, controllerValue: 'k8s.io/ingress-nginx' }
        }
      },
      render: function (releaseName, ns, values) {
        var ctrl = values.controller || {};
        var ctrlKind = ctrl.kind || 'Deployment';
        var ctrlName = releaseName + '-ingress-nginx-controller';
        var icName = (ctrl.ingressClassResource && ctrl.ingressClassResource.name) || 'nginx';
        var svcType = (ctrl.service && ctrl.service.type) || 'LoadBalancer';
        var workload = {
          apiVersion: 'apps/v1',
          kind: ctrlKind === 'DaemonSet' ? 'DaemonSet' : 'Deployment',
          metadata: {
            name: ctrlName,
            namespace: ns,
            labels: { 'app.kubernetes.io/name': 'ingress-nginx', 'app.kubernetes.io/instance': releaseName, 'app.kubernetes.io/managed-by': 'Helm' }
          },
          spec: {
            selector: { matchLabels: { 'app.kubernetes.io/name': 'ingress-nginx', 'app.kubernetes.io/instance': releaseName } },
            template: {
              metadata: { labels: { 'app.kubernetes.io/name': 'ingress-nginx', 'app.kubernetes.io/instance': releaseName } },
              spec: {
                containers: [{
                  name: 'controller',
                  image: ((ctrl.image && ctrl.image.repository) || 'registry.k8s.io/ingress-nginx/controller') + ':' + ((ctrl.image && ctrl.image.tag) || 'v1.12.0'),
                  ports: [{ name: 'http', containerPort: 80 }, { name: 'https', containerPort: 443 }]
                }]
              }
            }
          }
        };
        if (workload.kind === 'Deployment') {
          workload.spec.replicas = Number(ctrl.replicaCount !== undefined ? ctrl.replicaCount : 1);
        }
        return [
          workload,
          {
            apiVersion: 'v1',
            kind: 'Service',
            metadata: {
              name: ctrlName,
              namespace: ns,
              labels: { 'app.kubernetes.io/name': 'ingress-nginx', 'app.kubernetes.io/instance': releaseName }
            },
            spec: {
              type: svcType,
              selector: { 'app.kubernetes.io/name': 'ingress-nginx', 'app.kubernetes.io/instance': releaseName },
              ports: [{ name: 'http', port: 80, targetPort: 80 }, { name: 'https', port: 443, targetPort: 443 }]
            }
          },
          {
            apiVersion: 'networking.k8s.io/v1',
            kind: 'IngressClass',
            metadata: { name: icName },
            spec: { controller: (ctrl.ingressClassResource && ctrl.ingressClassResource.controllerValue) || 'k8s.io/ingress-nginx' }
          }
        ];
      }
    },
    'bitnami/nginx': {
      name: 'bitnami/nginx',
      chartName: 'nginx',
      version: '18.0.0',
      appVersion: '1.27.0',
      description: 'NGINX Open Source is a web server that can be also used as a reverse proxy, load balancer, and HTTP cache.',
      defaultValues: {
        replicaCount: 1,
        image: { repository: 'nginx', tag: '1.27' },
        service: { type: 'LoadBalancer', port: 80 }
      },
      render: function (releaseName, ns, values) {
        var name = releaseName + '-nginx';
        return [
          {
            apiVersion: 'apps/v1',
            kind: 'Deployment',
            metadata: { name: name, namespace: ns, labels: { 'app.kubernetes.io/instance': releaseName } },
            spec: {
              replicas: Number(values.replicaCount !== undefined ? values.replicaCount : 1),
              selector: { matchLabels: { app: name } },
              template: {
                metadata: { labels: { app: name } },
                spec: { containers: [{ name: 'nginx', image: 'nginx:1.27', ports: [{ containerPort: 80 }] }] }
              }
            }
          },
          {
            apiVersion: 'v1',
            kind: 'Service',
            metadata: { name: name, namespace: ns, labels: { 'app.kubernetes.io/instance': releaseName } },
            spec: {
              type: (values.service && values.service.type) || 'LoadBalancer',
              selector: { app: name },
              ports: [{ port: (values.service && values.service.port) || 80, targetPort: 80 }]
            }
          }
        ];
      }
    }
  };

  function deepMergeValues(base, override) {
    var out = clone(base || {});
    if (!override || typeof override !== 'object') return out;
    var keys = Object.keys(override);
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      var v = override[k];
      if (v && typeof v === 'object' && !Array.isArray(v) && out[k] && typeof out[k] === 'object' && !Array.isArray(out[k])) {
        out[k] = deepMergeValues(out[k], v);
      } else {
        out[k] = clone(v);
      }
    }
    return out;
  }

  function HelmEngine(cluster) {
    this.cluster = cluster;
    this.repos = new Map();
    this.releases = new Map();
  }

  HelmEngine.prototype.reset = function () {
    this.repos.clear();
    this.releases.clear();
  };

  HelmEngine.prototype.addRepo = function (name, url) {
    var charts = [];
    var keys = Object.keys(BUILTIN_CHARTS);
    for (var i = 0; i < keys.length; i++) {
      if (keys[i].indexOf(name + '/') === 0) charts.push(BUILTIN_CHARTS[keys[i]]);
    }
    this.repos.set(name, { name: name, url: url || '', charts: charts, updatedAt: nowIso() });
    this.cluster.emitChange();
    return { ok: true, name: name, url: url };
  };

  HelmEngine.prototype.updateRepos = function () {
    var self = this;
    this.repos.forEach(function (repo) {
      repo.updatedAt = nowIso();
    });
    return { ok: true, repos: Array.from(self.repos.keys()) };
  };

  HelmEngine.prototype._resolveChart = function (chartRef) {
    if (BUILTIN_CHARTS[chartRef]) return BUILTIN_CHARTS[chartRef];
    // Allow repo/chart when user named the repo differently
    var slash = String(chartRef).indexOf('/');
    if (slash !== -1) {
      var repoName = chartRef.slice(0, slash);
      var chartName = chartRef.slice(slash + 1);
      var keys = Object.keys(BUILTIN_CHARTS);
      for (var i = 0; i < keys.length; i++) {
        if (BUILTIN_CHARTS[keys[i]].chartName === chartName && (this.repos.has(repoName) || keys[i] === chartRef)) {
          return BUILTIN_CHARTS[keys[i]];
        }
      }
    }
    return null;
  };

  HelmEngine.prototype.searchRepo = function (query) {
    var q = String(query || '').toLowerCase();
    var results = [];
    var self = this;
    Object.keys(BUILTIN_CHARTS).forEach(function (key) {
      var c = BUILTIN_CHARTS[key];
      var repoPrefix = key.split('/')[0];
      if (self.repos.size === 0 || self.repos.has(repoPrefix)) {
        if (!q || key.toLowerCase().indexOf(q) !== -1 || c.description.toLowerCase().indexOf(q) !== -1) {
          results.push({ name: key, chartVersion: c.version, appVersion: c.appVersion, description: c.description });
        }
      }
    });
    return results;
  };

  HelmEngine.prototype.showValues = function (chartRef) {
    var chart = this._resolveChart(chartRef);
    if (!chart) return null;
    if (CKAD.yaml && CKAD.yaml.dump) return CKAD.yaml.dump(chart.defaultValues);
    return JSON.stringify(chart.defaultValues, null, 2);
  };

  HelmEngine.prototype.template = function (releaseName, chartRef, opts) {
    var options = opts || {};
    var chart = this._resolveChart(chartRef);
    if (!chart) throw new Error('chart "' + chartRef + '" not found');
    var merged = deepMergeValues(chart.defaultValues, options.values || {});
    var docs = chart.render(releaseName, options.namespace || 'default', merged);
    if (CKAD.yaml && CKAD.yaml.dump) {
      return docs.map(function (d) { return '---\n' + CKAD.yaml.dump(d); }).join('');
    }
    return JSON.stringify(docs, null, 2);
  };

  HelmEngine.prototype._applyChartResources = function (releaseObj, chart, mergedValues) {
    var docs = chart.render(releaseObj.name, releaseObj.namespace, mergedValues);
    var appliedMeta = [];
    for (var i = 0; i < docs.length; i++) {
      var res = this.cluster.apply(docs[i], releaseObj.namespace, { autoCreateNs: false });
      appliedMeta.push({ kind: res.kind, name: res.name, namespace: res.namespace });
    }
    releaseObj.resources = appliedMeta;
  };

  HelmEngine.prototype.install = function (releaseName, chartRef, opts) {
    var options = opts || {};
    var ns = options.namespace || 'default';
    var key = ns + ':' + releaseName;
    if (this.releases.has(key)) {
      throw new Error('cannot re-use a name that is still in use: ' + releaseName);
    }
    var chart = this._resolveChart(chartRef);
    if (!chart) {
      throw new Error('failed to download "' + chartRef + '" (not found in added repos)');
    }
    if (options.createNamespace && !this.cluster.get('Namespace', ns)) {
      this.cluster.apply({ apiVersion: 'v1', kind: 'Namespace', metadata: { name: ns } });
    }
    if (!this.cluster.get('Namespace', ns)) {
      throw new Error('namespaces "' + ns + '" not found');
    }
    var userValues = clone(options.values || {});
    var merged = deepMergeValues(chart.defaultValues, userValues);
    var version = options.version || chart.version;
    var ts = nowIso();
    var releaseObj = {
      name: releaseName,
      namespace: ns,
      chart: chart.chartName + '-' + version,
      chartRef: chartRef,
      version: version,
      appVersion: chart.appVersion,
      revision: 1,
      status: 'deployed',
      updated: ts,
      values: userValues,
      mergedValues: merged,
      history: [{
        revision: 1,
        updated: ts,
        status: 'deployed',
        chart: chart.chartName + '-' + version,
        appVersion: chart.appVersion,
        description: 'Install complete',
        values: clone(userValues)
      }],
      resources: []
    };
    this.releases.set(key, releaseObj);
    this._applyChartResources(releaseObj, chart, merged);
    this.cluster.emitChange();
    return releaseObj;
  };

  HelmEngine.prototype.upgrade = function (releaseName, chartRef, opts) {
    var options = opts || {};
    var ns = options.namespace || 'default';
    var key = ns + ':' + releaseName;
    var rel = this.releases.get(key);
    if (!rel) {
      if (options.install) return this.install(releaseName, chartRef, opts);
      throw new Error('"' + releaseName + '" has no deployed releases');
    }
    var chart = this._resolveChart(chartRef || rel.chartRef);
    if (!chart) throw new Error('chart "' + chartRef + '" not found');
    var baseUserVals = options.reuseValues ? clone(rel.values) : {};
    var newUserVals = deepMergeValues(baseUserVals, options.values || {});
    var merged = deepMergeValues(chart.defaultValues, newUserVals);
    var version = options.version || chart.version;
    var ts = nowIso();

    if (rel.history.length > 0) {
      rel.history[rel.history.length - 1].status = 'superseded';
    }
    rel.revision += 1;
    rel.status = 'deployed';
    rel.updated = ts;
    rel.version = version;
    rel.chart = chart.chartName + '-' + version;
    rel.values = newUserVals;
    rel.mergedValues = merged;
    rel.history.push({
      revision: rel.revision,
      updated: ts,
      status: 'deployed',
      chart: rel.chart,
      appVersion: chart.appVersion,
      description: 'Upgrade complete',
      values: clone(newUserVals)
    });
    this._applyChartResources(rel, chart, merged);
    this.cluster.emitChange();
    return rel;
  };

  HelmEngine.prototype.rollback = function (releaseName, revision, opts) {
    var options = opts || {};
    var ns = options.namespace || 'default';
    var key = ns + ':' + releaseName;
    var rel = this.releases.get(key);
    if (!rel) throw new Error('release: not found: ' + releaseName);
    var targetRevNum = revision ? Number(revision) : (rel.revision - 1);
    var targetHist = null;
    for (var i = 0; i < rel.history.length; i++) {
      if (rel.history[i].revision === targetRevNum) {
        targetHist = rel.history[i];
        break;
      }
    }
    if (!targetHist) throw new Error('release "' + releaseName + '" has no revision ' + targetRevNum);

    var chart = this._resolveChart(rel.chartRef);
    var ts = nowIso();
    if (rel.history.length > 0) {
      rel.history[rel.history.length - 1].status = 'superseded';
    }
    var restoredVals = clone(targetHist.values || {});
    var merged = chart ? deepMergeValues(chart.defaultValues, restoredVals) : restoredVals;
    rel.revision += 1;
    rel.status = 'deployed';
    rel.updated = ts;
    rel.values = restoredVals;
    rel.mergedValues = merged;
    rel.history.push({
      revision: rel.revision,
      updated: ts,
      status: 'deployed',
      chart: rel.chart,
      appVersion: rel.appVersion,
      description: 'Rollback to ' + targetRevNum,
      values: clone(restoredVals)
    });
    if (chart) this._applyChartResources(rel, chart, merged);
    this.cluster.emitChange();
    return rel;
  };

  HelmEngine.prototype.uninstall = function (releaseName, opts) {
    var options = opts || {};
    var ns = options.namespace || 'default';
    var key = ns + ':' + releaseName;
    var rel = this.releases.get(key);
    if (!rel) throw new Error('release: not found: ' + releaseName);
    for (var i = 0; i < (rel.resources || []).length; i++) {
      var r = rel.resources[i];
      this.cluster.delete(r.kind, r.name, r.namespace);
    }
    this.releases.delete(key);
    this.cluster.emitChange();
    return { ok: true, name: releaseName, namespace: ns };
  };

  HelmEngine.prototype.list = function (opts) {
    var options = opts || {};
    var out = [];
    this.releases.forEach(function (rel) {
      if (!options.allNamespaces && options.namespace && rel.namespace !== options.namespace) return;
      if (options.failed || options.pending) {
        var matchesState = (options.failed && rel.status === 'failed') ||
                           (options.pending && rel.status.indexOf('pending') === 0);
        if (!matchesState) return;
      }
      out.push(rel);
    });
    return out;
  };

  HelmEngine.prototype.history = function (releaseName, opts) {
    var ns = (opts && opts.namespace) || 'default';
    var rel = this.releases.get(ns + ':' + releaseName);
    if (!rel) throw new Error('release: not found: ' + releaseName);
    return clone(rel.history);
  };

  HelmEngine.prototype.getValues = function (releaseName, opts) {
    var options = opts || {};
    var ns = options.namespace || 'default';
    var rel = this.releases.get(ns + ':' + releaseName);
    if (!rel) throw new Error('release: not found: ' + releaseName);
    if (options.revision) {
      var revNum = Number(options.revision);
      for (var i = 0; i < rel.history.length; i++) {
        if (rel.history[i].revision === revNum) {
          if (options.all) {
            var c = this._resolveChart(rel.chartRef);
            return c ? deepMergeValues(c.defaultValues, rel.history[i].values) : clone(rel.history[i].values);
          }
          return clone(rel.history[i].values || {});
        }
      }
      throw new Error('revision ' + revNum + ' not found');
    }
    if (options.all) return clone(rel.mergedValues || rel.values || {});
    return clone(rel.values || {});
  };

  // =========================================================================
  // K8s Explain Docs
  // =========================================================================

  var EXPLAIN_DOCS = {
    'pod': { kind: 'Pod', version: 'v1', field: 'Pod <Object>', desc: 'Pod is a collection of containers that can run on a host. This resource is created by clients and scheduled onto hosts.' },
    'pod.spec': { kind: 'Pod', version: 'v1', field: 'spec <PodSpec>', desc: 'Specification of the desired behavior of the pod.' },
    'pod.spec.containers': { kind: 'Pod', version: 'v1', field: 'containers <[]Container> -required-', desc: 'List of containers belonging to the pod. Containers cannot currently be added or removed.' },
    'pod.spec.containers.securityContext': { kind: 'Pod', version: 'v1', field: 'securityContext <SecurityContext>', desc: 'SecurityContext defines the security options the container should be run with.' },
    'pod.spec.containers.securityContext.runAsUser': { kind: 'Pod', version: 'v1', field: 'runAsUser <integer>', desc: 'The UID to run the entrypoint of the container process. Defaults to user specified in image metadata if unspecified.' },
    'pod.spec.containers.securityContext.runAsNonRoot': { kind: 'Pod', version: 'v1', field: 'runAsNonRoot <boolean>', desc: 'Indicates that the container must run as a non-root user.' },
    'pod.spec.containers.securityContext.readOnlyRootFilesystem': { kind: 'Pod', version: 'v1', field: 'readOnlyRootFilesystem <boolean>', desc: 'Whether this container has a read-only root filesystem.' },
    'pod.spec.containers.securityContext.allowPrivilegeEscalation': { kind: 'Pod', version: 'v1', field: 'allowPrivilegeEscalation <boolean>', desc: 'Controls whether a process can gain more privileges than its parent process.' },
    'pod.spec.containers.securityContext.capabilities': { kind: 'Pod', version: 'v1', field: 'capabilities <Capabilities>', desc: 'The capabilities to add/drop when running containers.' },
    'pod.spec.containers.resources': { kind: 'Pod', version: 'v1', field: 'resources <ResourceRequirements>', desc: 'Compute Resources required by this container (requests and limits).' },
    'pod.spec.containers.livenessProbe': { kind: 'Pod', version: 'v1', field: 'livenessProbe <Probe>', desc: 'Periodic probe of container liveness. Container will be restarted if the probe fails.' },
    'pod.spec.containers.readinessProbe': { kind: 'Pod', version: 'v1', field: 'readinessProbe <Probe>', desc: 'Periodic probe of container service readiness. Container will be removed from service endpoints if the probe fails.' },
    'pod.spec.containers.startupProbe': { kind: 'Pod', version: 'v1', field: 'startupProbe <Probe>', desc: 'StartupProbe indicates that the Pod has successfully initialized.' },
    'pod.spec.initContainers': { kind: 'Pod', version: 'v1', field: 'initContainers <[]Container>', desc: 'List of initialization containers belonging to the pod. Init containers are executed in order prior to containers being started. Set restartPolicy: Always for a native sidecar container.' },
    'pod.spec.volumes': { kind: 'Pod', version: 'v1', field: 'volumes <[]Volume>', desc: 'List of volumes that can be mounted by containers belonging to the pod.' },
    'pod.spec.serviceAccountName': { kind: 'Pod', version: 'v1', field: 'serviceAccountName <string>', desc: 'ServiceAccountName is the name of the ServiceAccount to use to run this pod.' },
    'deployment.spec': { kind: 'Deployment', version: 'apps/v1', field: 'spec <DeploymentSpec>', desc: 'Specification of the desired behavior of the Deployment.' },
    'deployment.spec.selector': { kind: 'Deployment', version: 'apps/v1', field: 'selector <LabelSelector> -required-', desc: 'Label selector for pods. Existing ReplicaSets whose pods are selected by this will be the ones affected by this deployment. It must match the pod template\'s labels.' },
    'deployment.spec.strategy': { kind: 'Deployment', version: 'apps/v1', field: 'strategy <DeploymentStrategy>', desc: 'The deployment strategy to use to replace existing pods with new ones (RollingUpdate or Recreate).' },
    'job.spec': { kind: 'Job', version: 'batch/v1', field: 'spec <JobSpec>', desc: 'Specification of the desired behavior of a job (completions, parallelism, backoffLimit, activeDeadlineSeconds, ttlSecondsAfterFinished).' },
    'cronjob.spec': { kind: 'CronJob', version: 'batch/v1', field: 'spec <CronJobSpec>', desc: 'Specification of the desired behavior of a cron job (schedule, concurrencyPolicy, successfulJobsHistoryLimit, failedJobsHistoryLimit, jobTemplate).' },
    'service.spec': { kind: 'Service', version: 'v1', field: 'spec <ServiceSpec>', desc: 'Spec defines the behavior of a service (type, selector, ports, clusterIP).' },
    'ingress.spec': { kind: 'Ingress', version: 'networking.k8s.io/v1', field: 'spec <IngressSpec>', desc: 'Spec is the desired state of the Ingress (ingressClassName, defaultBackend, rules).' },
    'networkpolicy.spec': { kind: 'NetworkPolicy', version: 'networking.k8s.io/v1', field: 'spec <NetworkPolicySpec>', desc: 'Spec represents the specification of the desired behavior for this NetworkPolicy (podSelector, policyTypes, ingress, egress).' },
    'persistentvolume.spec': { kind: 'PersistentVolume', version: 'v1', field: 'spec <PersistentVolumeSpec>', desc: 'Spec defines a specification of a persistent volume owned by the cluster (capacity, accessModes, persistentVolumeReclaimPolicy, storageClassName, hostPath).' },
    'persistentvolumeclaim.spec': { kind: 'PersistentVolumeClaim', version: 'v1', field: 'spec <PersistentVolumeClaimSpec>', desc: 'Spec defines the desired characteristics of a volume requested by a pod author (accessModes, resources, storageClassName).' },
    'limitrange.spec': { kind: 'LimitRange', version: 'v1', field: 'spec <LimitRangeSpec>', desc: 'Spec defines the limits enforced (limits: type, default, defaultRequest, min, max).' },
    'resourcequota.spec': { kind: 'ResourceQuota', version: 'v1', field: 'spec <ResourceQuotaSpec>', desc: 'Spec defines the desired quota (hard: pods, requests.cpu, requests.memory, limits.cpu, limits.memory).' },
    'gateway.spec': { kind: 'Gateway', version: 'gateway.networking.k8s.io/v1', field: 'spec <GatewaySpec>', desc: 'Spec defines the desired state of Gateway (gatewayClassName, listeners).' },
    'httproute.spec': { kind: 'HTTPRoute', version: 'gateway.networking.k8s.io/v1', field: 'spec <HTTPRouteSpec>', desc: 'Spec defines the desired state of HTTPRoute (parentRefs, hostnames, rules).' }
  };

  // =========================================================================
  // K8sCluster Core Engine
  // =========================================================================

  var DEPRECATED_API_ERRORS = {
    'extensions/v1beta1': 'no matches for kind "{KIND}" in version "extensions/v1beta1" (removed in Kubernetes v1.16+; use apps/v1 or networking.k8s.io/v1)',
    'networking.k8s.io/v1beta1': 'no matches for kind "{KIND}" in version "networking.k8s.io/v1beta1" (removed in Kubernetes v1.22+; use networking.k8s.io/v1)',
    'batch/v1beta1': 'no matches for kind "{KIND}" in version "batch/v1beta1" (removed in Kubernetes v1.25+; use batch/v1)',
    'policy/v1beta1': 'no matches for kind "{KIND}" in version "policy/v1beta1" (removed in Kubernetes v1.25+; use policy/v1)'
  };

  function K8sCluster() {
    var self = this;
    this.listeners = [];
    this._suppressEvents = false;
    this.vfs = new VirtualFS(function () {
      if (!self._suppressEvents) self.emitChange();
    });
    this.docker = new DockerEngine(this.vfs, function () {
      if (!self._suppressEvents) self.emitChange();
    });
    this.helm = new HelmEngine(this);
    this.resources = new Map(); // kind -> Map<key, obj>
    this.events = [];
    this.crdIndex = Object.create(null);
    this._ipCounter = 20;
    this._rvCounter = 100;
    this._eventCounter = 1;
    this._probeState = new Map(); // podKey -> { key, restarts }
    this._containerRuntime = new Map(); // podKey -> { filesByContainer }
    this.reset();
  }

  K8sCluster.prototype.onChange = function (cb) {
    if (typeof cb !== 'function') return function () {};
    this.listeners.push(cb);
    var self = this;
    return function () {
      self.listeners = self.listeners.filter(function (fn) { return fn !== cb; });
    };
  };

  K8sCluster.prototype.emitChange = function () {
    if (this._suppressEvents) return;
    for (var i = 0; i < this.listeners.length; i++) {
      try { this.listeners[i](this); } catch (e) {}
    }
  };

  K8sCluster.prototype.normalizeKind = function (input) {
    return normalizeKind(input, this.crdIndex);
  };

  K8sCluster.prototype.getResourceMeta = function (kindOrShort) {
    var k = this.normalizeKind(kindOrShort);
    if (RESOURCE_BY_KIND[k]) return RESOURCE_BY_KIND[k];
    if (this.crdIndex[k.toLowerCase()]) return this.crdIndex[k.toLowerCase()];
    return null;
  };

  K8sCluster.prototype.isNamespaced = function (kind) {
    var meta = this.getResourceMeta(kind);
    if (meta) return meta.namespaced !== false;
    return true;
  };

  K8sCluster.prototype._storeFor = function (kind) {
    if (!this.resources.has(kind)) {
      this.resources.set(kind, new Map());
    }
    return this.resources.get(kind);
  };

  K8sCluster.prototype._nextIp = function (prefix) {
    this._ipCounter += 1;
    var a = Math.floor(this._ipCounter / 250);
    var b = (this._ipCounter % 250) + 1;
    return (prefix || '10.96') + '.' + a + '.' + b;
  };

  K8sCluster.prototype._addEvent = function (ns, involvedObj, type, reason, message) {
    var id = this._eventCounter++;
    var ts = nowIso();
    // Deduplicate identical recent event for same object+reason+message
    for (var i = this.events.length - 1; i >= 0; i--) {
      var ev = this.events[i];
      if (ev.metadata.namespace === ns &&
          ev.involvedObject.kind === involvedObj.kind &&
          ev.involvedObject.name === involvedObj.name &&
          ev.reason === reason &&
          ev.message === message) {
        ev.count += 1;
        ev.lastTimestamp = ts;
        return ev;
      }
    }
    var eventObj = {
      apiVersion: 'v1',
      kind: 'Event',
      metadata: {
        name: involvedObj.name + '.' + shortHash(reason + ':' + id, 8),
        namespace: ns,
        creationTimestamp: ts,
        uid: uuid()
      },
      involvedObject: {
        kind: involvedObj.kind,
        name: involvedObj.name,
        namespace: ns
      },
      type: type || 'Normal',
      reason: reason,
      message: message,
      count: 1,
      firstTimestamp: ts,
      lastTimestamp: ts
    };
    this.events.push(eventObj);
    if (this.events.length > 500) {
      this.events.shift();
    }
    return eventObj;
  };

  K8sCluster.prototype.reset = function () {
    this._suppressEvents = true;
    try {
      this.resources.clear();
      this.events = [];
      this.crdIndex = Object.create(null);
      this._ipCounter = 20;
      this._rvCounter = 100;
      this._eventCounter = 1;
      this._probeState.clear();
      this._containerRuntime.clear();
      this.vfs._reset();
      this.docker.reset();
      this.helm.reset();

      var ts = nowIso();

      // 1. Seed 2 Nodes: ckad (control-plane), ckad-m02 (worker)
      this._seedObject({
        apiVersion: 'v1',
        kind: 'Node',
        metadata: {
          name: 'ckad',
          creationTimestamp: ts,
          labels: {
            'kubernetes.io/hostname': 'ckad',
            'kubernetes.io/os': 'linux',
            'kubernetes.io/arch': 'arm64',
            'node-role.kubernetes.io/control-plane': ''
          }
        },
        status: {
          capacity: { cpu: '2', memory: '3Gi', pods: '110' },
          allocatable: { cpu: '2000m', memory: '3Gi', pods: '110' },
          conditions: [{ type: 'Ready', status: 'True', reason: 'KubeletReady', message: 'kubelet is posting ready status' }],
          addresses: [{ type: 'InternalIP', address: '192.168.49.2' }, { type: 'Hostname', address: 'ckad' }],
          nodeInfo: { kubeletVersion: 'v1.37.0', containerRuntimeVersion: 'containerd://1.7.24', osImage: 'Ubuntu 22.04.5 LTS', architecture: 'arm64' }
        }
      });
      this._seedObject({
        apiVersion: 'v1',
        kind: 'Node',
        metadata: {
          name: 'ckad-m02',
          creationTimestamp: ts,
          labels: {
            'kubernetes.io/hostname': 'ckad-m02',
            'kubernetes.io/os': 'linux',
            'kubernetes.io/arch': 'arm64'
          }
        },
        status: {
          capacity: { cpu: '2', memory: '3Gi', pods: '110' },
          allocatable: { cpu: '2000m', memory: '3Gi', pods: '110' },
          conditions: [{ type: 'Ready', status: 'True', reason: 'KubeletReady', message: 'kubelet is posting ready status' }],
          addresses: [{ type: 'InternalIP', address: '192.168.49.3' }, { type: 'Hostname', address: 'ckad-m02' }],
          nodeInfo: { kubeletVersion: 'v1.37.0', containerRuntimeVersion: 'containerd://1.7.24', osImage: 'Ubuntu 22.04.5 LTS', architecture: 'arm64' }
        }
      });

      // 2. Seed Namespaces + default ServiceAccounts
      var namespaces = ['default', 'kube-system', 'kube-public', 'kube-node-lease'];
      for (var i = 0; i < namespaces.length; i++) {
        this._createNamespaceInternal(namespaces[i], ts);
      }

      // 3. Seed kubernetes Service in default & kube-dns in kube-system
      this._seedObject({
        apiVersion: 'v1',
        kind: 'Service',
        metadata: { name: 'kubernetes', namespace: 'default', creationTimestamp: ts },
        spec: { clusterIP: '10.96.0.1', type: 'ClusterIP', ports: [{ name: 'https', port: 443, targetPort: 6443, protocol: 'TCP' }] }
      });
      this._seedObject({
        apiVersion: 'v1',
        kind: 'Service',
        metadata: { name: 'kube-dns', namespace: 'kube-system', creationTimestamp: ts, labels: { 'k8s-app': 'kube-dns' } },
        spec: {
          clusterIP: '10.96.0.10',
          type: 'ClusterIP',
          selector: { 'k8s-app': 'kube-dns' },
          ports: [
            { name: 'dns', port: 53, targetPort: 53, protocol: 'UDP' },
            { name: 'dns-tcp', port: 53, targetPort: 53, protocol: 'TCP' }
          ]
        }
      });

      // 4. Seed kube-system CoreDNS pods (coredns-7c65d6cfc9-abc12, coredns-7c65d6cfc9-def34)
      var corednsNames = ['coredns-7c65d6cfc9-abc12', 'coredns-7c65d6cfc9-def34'];
      for (var c = 0; c < corednsNames.length; c++) {
        this._seedObject({
          apiVersion: 'v1',
          kind: 'Pod',
          metadata: {
            name: corednsNames[c],
            namespace: 'kube-system',
            creationTimestamp: ts,
            labels: { 'k8s-app': 'kube-dns', 'pod-template-hash': '7c65d6cfc9' }
          },
          spec: {
            nodeName: c === 0 ? 'ckad' : 'ckad-m02',
            serviceAccountName: 'default',
            containers: [{
              name: 'coredns',
              image: 'registry.k8s.io/coredns/coredns:v1.11.3',
              ports: [{ name: 'dns', containerPort: 53, protocol: 'UDP' }, { name: 'dns-tcp', containerPort: 53, protocol: 'TCP' }],
              resources: { requests: { cpu: '100m', memory: '70Mi' }, limits: { memory: '170Mi' } }
            }]
          }
        });
      }

      // 5. Seed Calico CRD ippools.crd.projectcalico.org + sample IPPool
      var calicoCrd = {
        apiVersion: 'apiextensions.k8s.io/v1',
        kind: 'CustomResourceDefinition',
        metadata: { name: 'ippools.crd.projectcalico.org', creationTimestamp: ts },
        spec: {
          group: 'crd.projectcalico.org',
          scope: 'Cluster',
          names: {
            plural: 'ippools',
            singular: 'ippool',
            kind: 'IPPool',
            shortNames: []
          },
          versions: [{ name: 'v1', served: true, storage: true }]
        }
      };
      this._seedObject(calicoCrd);
      this._registerCrd(calicoCrd);
      this._seedObject({
        apiVersion: 'crd.projectcalico.org/v1',
        kind: 'IPPool',
        metadata: { name: 'default-ipv4-ippool', creationTimestamp: ts },
        spec: { cidr: '10.244.0.0/16', ipipMode: 'Always', natOutgoing: true }
      });

      // 6. Seed IngressClass nginx, GatewayClass traefik, StorageClass standard
      this._seedObject({
        apiVersion: 'networking.k8s.io/v1',
        kind: 'IngressClass',
        metadata: {
          name: 'nginx',
          creationTimestamp: ts,
          annotations: { 'ingressclass.kubernetes.io/is-default-class': 'true' }
        },
        spec: { controller: 'k8s.io/ingress-nginx' }
      });
      this._seedObject({
        apiVersion: 'gateway.networking.k8s.io/v1',
        kind: 'GatewayClass',
        metadata: { name: 'traefik', creationTimestamp: ts },
        spec: { controllerName: 'traefik.io/gateway-controller' }
      });
      this._seedObject({
        apiVersion: 'storage.k8s.io/v1',
        kind: 'StorageClass',
        metadata: {
          name: 'standard',
          creationTimestamp: ts,
          annotations: { 'storageclass.kubernetes.io/is-default-class': 'true' }
        },
        provisioner: 'k8s.io/minikube-hostpath',
        reclaimPolicy: 'Delete',
        volumeBindingMode: 'Immediate'
      });

      this.reconcile();
    } finally {
      this._suppressEvents = false;
    }
  };

  K8sCluster.prototype._createNamespaceInternal = function (nsName, ts) {
    var stamp = ts || nowIso();
    this._seedObject({
      apiVersion: 'v1',
      kind: 'Namespace',
      metadata: {
        name: nsName,
        creationTimestamp: stamp,
        labels: { 'kubernetes.io/metadata.name': nsName }
      },
      status: { phase: 'Active' }
    });
    this._seedObject({
      apiVersion: 'v1',
      kind: 'ServiceAccount',
      metadata: { name: 'default', namespace: nsName, creationTimestamp: stamp }
    });
  };

  K8sCluster.prototype._registerCrd = function (crdObj) {
    if (!crdObj || !crdObj.spec || !crdObj.spec.names) return;
    var names = crdObj.spec.names;
    var group = crdObj.spec.group || '';
    var version = (crdObj.spec.versions && crdObj.spec.versions[0] && crdObj.spec.versions[0].name) || 'v1';
    var meta = {
      kind: names.kind,
      plural: names.plural || (names.kind.toLowerCase() + 's'),
      singular: names.singular || names.kind.toLowerCase(),
      shortNames: names.shortNames || [],
      apiVersion: group ? (group + '/' + version) : version,
      group: group,
      version: version,
      namespaced: crdObj.spec.scope !== 'Cluster'
    };
    this.crdIndex[meta.kind.toLowerCase()] = meta;
    this.crdIndex[meta.plural.toLowerCase()] = meta;
    this.crdIndex[meta.singular.toLowerCase()] = meta;
    if (crdObj.metadata && crdObj.metadata.name) {
      this.crdIndex[crdObj.metadata.name.toLowerCase()] = meta;
    }
    for (var i = 0; i < meta.shortNames.length; i++) {
      this.crdIndex[meta.shortNames[i].toLowerCase()] = meta;
    }
  };

  K8sCluster.prototype._seedObject = function (obj) {
    var kind = this.normalizeKind(obj.kind);
    var copy = clone(obj);
    copy.kind = kind;
    copy.metadata = copy.metadata || {};
    if (!copy.metadata.uid) copy.metadata.uid = uuid();
    if (!copy.metadata.creationTimestamp) copy.metadata.creationTimestamp = nowIso();
    copy.metadata.resourceVersion = String(++this._rvCounter);
    var store = this._storeFor(kind);
    var namespaced = this.isNamespaced(kind);
    var ns = namespaced ? (copy.metadata.namespace || 'default') : null;
    if (namespaced) copy.metadata.namespace = ns;
    var key = namespaced ? (ns + '/' + copy.metadata.name) : copy.metadata.name;
    store.set(key, copy);
    return copy;
  };

  // Apply LimitRange defaults & validate ResourceQuota for Pod creation/update
  K8sCluster.prototype._applyLimitRangeAndQuota = function (podObj, isCreate) {
    var ns = podObj.metadata.namespace || 'default';
    var limitRanges = this.get('LimitRange', null, ns);
    var quotas = this.get('ResourceQuota', null, ns);
    var containers = (podObj.spec && podObj.spec.containers) || [];

    // Apply LimitRange defaults & enforce min/max
    for (var l = 0; l < limitRanges.length; l++) {
      var limits = (limitRanges[l].spec && limitRanges[l].spec.limits) || [];
      for (var li = 0; li < limits.length; li++) {
        var lim = limits[li];
        if (lim.type && lim.type !== 'Container') continue;
        for (var ci = 0; ci < containers.length; ci++) {
          var c = containers[ci];
          c.resources = c.resources || {};
          c.resources.requests = c.resources.requests || {};
          c.resources.limits = c.resources.limits || {};

          if (lim.default) {
            if (lim.default.cpu !== undefined && c.resources.limits.cpu === undefined) {
              c.resources.limits.cpu = lim.default.cpu;
            }
            if (lim.default.memory !== undefined && c.resources.limits.memory === undefined) {
              c.resources.limits.memory = lim.default.memory;
            }
          }
          if (lim.defaultRequest) {
            if (lim.defaultRequest.cpu !== undefined && c.resources.requests.cpu === undefined) {
              c.resources.requests.cpu = lim.defaultRequest.cpu;
            }
            if (lim.defaultRequest.memory !== undefined && c.resources.requests.memory === undefined) {
              c.resources.requests.memory = lim.defaultRequest.memory;
            }
          }
          // If limits were set without requests, K8s defaults requests to limits
          if (c.resources.limits.cpu !== undefined && c.resources.requests.cpu === undefined) {
            c.resources.requests.cpu = c.resources.limits.cpu;
          }
          if (c.resources.limits.memory !== undefined && c.resources.requests.memory === undefined) {
            c.resources.requests.memory = c.resources.limits.memory;
          }

          if (lim.max) {
            if (lim.max.cpu && parseCpu(c.resources.limits.cpu || c.resources.requests.cpu) > parseCpu(lim.max.cpu)) {
              throw new Error('pods "' + podObj.metadata.name + '" is forbidden: maximum cpu usage per Container is ' + lim.max.cpu);
            }
            if (lim.max.memory && parseBytes(c.resources.limits.memory || c.resources.requests.memory) > parseBytes(lim.max.memory)) {
              throw new Error('pods "' + podObj.metadata.name + '" is forbidden: maximum memory usage per Container is ' + lim.max.memory);
            }
          }
          if (lim.min) {
            if (lim.min.cpu && parseCpu(c.resources.requests.cpu) < parseCpu(lim.min.cpu)) {
              throw new Error('pods "' + podObj.metadata.name + '" is forbidden: minimum cpu usage per Container is ' + lim.min.cpu);
            }
            if (lim.min.memory && parseBytes(c.resources.requests.memory) < parseBytes(lim.min.memory)) {
              throw new Error('pods "' + podObj.metadata.name + '" is forbidden: minimum memory usage per Container is ' + lim.min.memory);
            }
          }
        }
      }
    }

    // Validate ResourceQuota if any exist in namespace
    if (isCreate && quotas.length > 0) {
      var existingPods = this.get('Pod', null, ns);
      var usedPods = existingPods.length;
      var usedReqCpu = 0, usedReqMem = 0, usedLimCpu = 0, usedLimMem = 0;
      for (var ep = 0; ep < existingPods.length; ep++) {
        var ecs = (existingPods[ep].spec && existingPods[ep].spec.containers) || [];
        for (var ec = 0; ec < ecs.length; ec++) {
          var r = ecs[ec].resources || {};
          usedReqCpu += parseCpu(r.requests && r.requests.cpu);
          usedReqMem += parseBytes(r.requests && r.requests.memory);
          usedLimCpu += parseCpu(r.limits && r.limits.cpu);
          usedLimMem += parseBytes(r.limits && r.limits.memory);
        }
      }

      for (var q = 0; q < quotas.length; q++) {
        var hard = (quotas[q].spec && quotas[q].spec.hard) || {};
        var qName = quotas[q].metadata.name;
        var addReqCpu = 0, addReqMem = 0, addLimCpu = 0, addLimMem = 0;
        for (var ci2 = 0; ci2 < containers.length; ci2++) {
          var res2 = containers[ci2].resources || {};
          var req = res2.requests || {};
          var lim2 = res2.limits || {};
          if (hard['requests.cpu'] !== undefined && req.cpu === undefined) {
            throw new Error('pods "' + podObj.metadata.name + '" is forbidden: failed quota: ' + qName + ': must specify requests.cpu for: ' + containers[ci2].name);
          }
          if (hard['requests.memory'] !== undefined && req.memory === undefined) {
            throw new Error('pods "' + podObj.metadata.name + '" is forbidden: failed quota: ' + qName + ': must specify requests.memory for: ' + containers[ci2].name);
          }
          if (hard['limits.cpu'] !== undefined && lim2.cpu === undefined) {
            throw new Error('pods "' + podObj.metadata.name + '" is forbidden: failed quota: ' + qName + ': must specify limits.cpu for: ' + containers[ci2].name);
          }
          if (hard['limits.memory'] !== undefined && lim2.memory === undefined) {
            throw new Error('pods "' + podObj.metadata.name + '" is forbidden: failed quota: ' + qName + ': must specify limits.memory for: ' + containers[ci2].name);
          }
          addReqCpu += parseCpu(req.cpu);
          addReqMem += parseBytes(req.memory);
          addLimCpu += parseCpu(lim2.cpu);
          addLimMem += parseBytes(lim2.memory);
        }
        if (hard.pods !== undefined && usedPods + 1 > Number(hard.pods)) {
          throw new Error('pods "' + podObj.metadata.name + '" is forbidden: exceeded quota: ' + qName + ', requested: pods=1, used: pods=' + usedPods + ', limited: pods=' + hard.pods);
        }
        if (hard['requests.cpu'] !== undefined && usedReqCpu + addReqCpu > parseCpu(hard['requests.cpu'])) {
          throw new Error('pods "' + podObj.metadata.name + '" is forbidden: exceeded quota: ' + qName + ', requested: requests.cpu');
        }
        if (hard['requests.memory'] !== undefined && usedReqMem + addReqMem > parseBytes(hard['requests.memory'])) {
          throw new Error('pods "' + podObj.metadata.name + '" is forbidden: exceeded quota: ' + qName + ', requested: requests.memory');
        }
        if (hard['limits.cpu'] !== undefined && usedLimCpu + addLimCpu > parseCpu(hard['limits.cpu'])) {
          throw new Error('pods "' + podObj.metadata.name + '" is forbidden: exceeded quota: ' + qName + ', requested: limits.cpu');
        }
        if (hard['limits.memory'] !== undefined && usedLimMem + addLimMem > parseBytes(hard['limits.memory'])) {
          throw new Error('pods "' + podObj.metadata.name + '" is forbidden: exceeded quota: ' + qName + ', requested: limits.memory');
        }
      }
    }
  };

  K8sCluster.prototype.apply = function (objOrYaml, defaultNs, opts) {
    var options = opts || {};
    var parsed = objOrYaml;
    if (typeof objOrYaml === 'string') {
      if (CKAD.yaml && CKAD.yaml.parseAll) {
        var docs = CKAD.yaml.parseAll(objOrYaml);
        if (docs.length === 0) throw new Error('Empty YAML document');
        if (docs.length > 1) {
          var lastRes = null;
          for (var d = 0; d < docs.length; d++) {
            lastRes = this.apply(docs[d], defaultNs, opts);
          }
          return lastRes;
        }
        parsed = docs[0];
      } else {
        parsed = JSON.parse(objOrYaml);
      }
    }
    if (!parsed || typeof parsed !== 'object') {
      throw new Error('Invalid Kubernetes object');
    }
    if (!parsed.kind) throw new Error('Object is missing required field "kind"');
    if (!parsed.apiVersion) throw new Error('Object is missing required field "apiVersion"');

    // Check deprecated/removed APIs
    if (DEPRECATED_API_ERRORS[parsed.apiVersion]) {
      throw new Error(DEPRECATED_API_ERRORS[parsed.apiVersion].replace('{KIND}', parsed.kind));
    }

    var kind = this.normalizeKind(parsed.kind);
    if (!parsed.metadata || (!parsed.metadata.name && !parsed.metadata.generateName)) {
      throw new Error(kind + ' is missing required field "metadata.name"');
    }

    // apps/v1 selector requirement
    if (parsed.apiVersion === 'apps/v1' &&
        (kind === 'Deployment' || kind === 'ReplicaSet' || kind === 'StatefulSet' || kind === 'DaemonSet')) {
      if (!parsed.spec || !parsed.spec.selector) {
        throw new Error(kind + '.apps "' + parsed.metadata.name + '" is invalid: spec.selector: Required value');
      }
    }

    var copy = clone(parsed);
    copy.kind = kind;
    var namespaced = this.isNamespaced(kind);
    var ns = namespaced ? (copy.metadata.namespace || defaultNs || 'default') : null;
    if (namespaced) {
      copy.metadata.namespace = ns;
      if (!this.get('Namespace', ns)) {
        if (options.autoCreateNs) {
          this._createNamespaceInternal(ns);
        } else {
          throw new Error('Error from server (NotFound): namespaces "' + ns + '" not found');
        }
      }
    }

    if (!copy.metadata.name && copy.metadata.generateName) {
      copy.metadata.name = copy.metadata.generateName + shortHash(uuid(), 5);
    }
    var name = copy.metadata.name;
    var store = this._storeFor(kind);
    var key = namespaced ? (ns + '/' + name) : name;
    var existing = store.get(key);
    var action = existing ? 'configured' : 'created';

    if (kind === 'Pod') {
      this._applyLimitRangeAndQuota(copy, !existing);
    }

    if (existing) {
      copy.metadata.uid = existing.metadata.uid;
      copy.metadata.creationTimestamp = existing.metadata.creationTimestamp;
      copy.metadata.resourceVersion = String(++this._rvCounter);
      if (!copy.status && existing.status) copy.status = clone(existing.status);

      // Detect in-place image update on existing Pod -> increment restartCount (Drill 2.8)
      if (kind === 'Pod' && existing.spec && copy.spec && Array.isArray(existing.spec.containers) && Array.isArray(copy.spec.containers)) {
        var prevStatuses = (existing.status && existing.status.containerStatuses) || [];
        for (var ci = 0; ci < copy.spec.containers.length; ci++) {
          var newC = copy.spec.containers[ci];
          var oldC = existing.spec.containers.find(function (oc) { return oc.name === newC.name; });
          if (oldC && oldC.image !== newC.image) {
            var ps = prevStatuses.find(function (s) { return s.name === newC.name; });
            var curRestarts = ps ? (ps.restartCount || 0) : 0;
            var pKey = key + ':' + newC.name;
            var pState = this._probeState.get(pKey) || { restarts: curRestarts };
            pState.restarts = Math.max(pState.restarts, curRestarts) + 1;
            pState.inPlaceImageRestart = true;
            this._probeState.set(pKey, pState);
            this._addEvent(ns, { kind: 'Pod', name: name }, 'Normal', 'Pulling', 'Pulling image "' + newC.image + '"');
          }
        }
      }

      if (kind === 'Service' && existing.spec && existing.spec.clusterIP && (!copy.spec || !copy.spec.clusterIP)) {
        copy.spec = copy.spec || {};
        copy.spec.clusterIP = existing.spec.clusterIP;
      }
      if (kind === 'PersistentVolumeClaim' && existing.status && existing.status.phase === 'Bound') {
        copy.status = clone(existing.status);
        copy.spec = copy.spec || {};
        if (existing.spec && existing.spec.volumeName) copy.spec.volumeName = existing.spec.volumeName;
      }
    } else {
      copy.metadata.uid = uuid();
      copy.metadata.creationTimestamp = nowIso();
      copy.metadata.resourceVersion = String(++this._rvCounter);
    }

    // Kind-specific initialization
    if (kind === 'Namespace' && !existing) {
      copy.metadata.labels = copy.metadata.labels || {};
      if (!copy.metadata.labels['kubernetes.io/metadata.name']) {
        copy.metadata.labels['kubernetes.io/metadata.name'] = name;
      }
      copy.status = { phase: 'Active' };
      store.set(key, copy);
      if (!this.get('ServiceAccount', 'default', name)) {
        this._seedObject({
          apiVersion: 'v1',
          kind: 'ServiceAccount',
          metadata: { name: 'default', namespace: name }
        });
      }
    } else if (kind === 'Service') {
      copy.spec = copy.spec || {};
      if (!copy.spec.type) copy.spec.type = 'ClusterIP';
      if (!copy.spec.clusterIP && copy.spec.clusterIP !== 'None') {
        copy.spec.clusterIP = this._nextIp('10.96');
      }
      if (Array.isArray(copy.spec.ports)) {
        for (var pi = 0; pi < copy.spec.ports.length; pi++) {
          var sp = copy.spec.ports[pi];
          if (!sp.protocol) sp.protocol = 'TCP';
          if (sp.targetPort === undefined) sp.targetPort = sp.port;
          if ((copy.spec.type === 'NodePort' || copy.spec.type === 'LoadBalancer') && !sp.nodePort) {
            sp.nodePort = 30000 + ((this._ipCounter * 7 + pi) % 2767);
          }
        }
      }
      store.set(key, copy);
    } else if (kind === 'CustomResourceDefinition') {
      this._registerCrd(copy);
      store.set(key, copy);
    } else if (kind === 'Secret') {
      copy.data = copy.data || {};
      if (copy.stringData) {
        var sdKeys = Object.keys(copy.stringData);
        for (var sdi = 0; sdi < sdKeys.length; sdi++) {
          copy.data[sdKeys[sdi]] = encodeBase64(copy.stringData[sdKeys[sdi]]);
        }
        delete copy.stringData;
      }
      if (copy.type === 'kubernetes.io/service-account-token' && !copy.data.token) {
        var saName = (copy.metadata.annotations && copy.metadata.annotations['kubernetes.io/service-account.name']) || 'default';
        var jwtHeader = encodeBase64('{"alg":"RS256","typ":"JWT"}');
        var jwtPayload = encodeBase64(JSON.stringify({ iss: 'kubernetes/serviceaccount', sub: 'system:serviceaccount:' + ns + ':' + saName }));
        var jwtSig = shortHash(ns + ':' + saName + ':' + name, 32);
        copy.data.token = encodeBase64(jwtHeader + '.' + jwtPayload + '.' + jwtSig);
      }
      store.set(key, copy);
    } else if (kind === 'Deployment') {
      copy.spec = copy.spec || {};
      if (copy.spec.replicas === undefined) copy.spec.replicas = 1;
      if (!copy.spec.strategy) {
        copy.spec.strategy = { type: 'RollingUpdate', rollingUpdate: { maxSurge: '25%', maxUnavailable: '25%' } };
      }
      store.set(key, copy);
    } else {
      store.set(key, copy);
    }

    this.reconcile();
    this.emitChange();
    var latest = store.get(key) || copy;
    return { action: action, kind: kind, name: name, namespace: ns, obj: latest };
  };

  K8sCluster.prototype.get = function (kindOrShort, name, ns) {
    var kind = this.normalizeKind(kindOrShort);
    var store = this.resources.get(kind);
    if (!store) return name ? null : [];
    var namespaced = this.isNamespaced(kind);

    if (!namespaced) {
      if (name) return store.get(name) || null;
      return Array.from(store.values());
    }

    var targetNs = ns || 'default';
    if (name && targetNs !== '*') {
      return store.get(targetNs + '/' + name) || null;
    }
    var arr = [];
    store.forEach(function (obj) {
      if (targetNs === '*' || obj.metadata.namespace === targetNs) {
        if (!name || obj.metadata.name === name) {
          arr.push(obj);
        }
      }
    });
    arr.sort(function (a, b) {
      var nc = (a.metadata.namespace || '').localeCompare(b.metadata.namespace || '');
      if (nc !== 0) return nc;
      return (a.metadata.name || '').localeCompare(b.metadata.name || '');
    });
    return name ? (arr[0] || null) : arr;
  };

  K8sCluster.prototype.delete = function (kindOrShort, name, ns) {
    var kind = this.normalizeKind(kindOrShort);
    var store = this.resources.get(kind);
    if (!store) return false;
    var namespaced = this.isNamespaced(kind);
    var targetNs = ns || 'default';
    var key = namespaced ? (targetNs + '/' + name) : name;
    var existing = store.get(key);
    if (!existing) return false;

    store.delete(key);

    // Cascading cleanup
    if (kind === 'Namespace') {
      var self = this;
      this.resources.forEach(function (kStore, kName) {
        if (!self.isNamespaced(kName)) return;
        var toDel = [];
        kStore.forEach(function (obj, kKey) {
          if (obj.metadata && obj.metadata.namespace === name) toDel.push(kKey);
        });
        for (var i = 0; i < toDel.length; i++) kStore.delete(toDel[i]);
      });
      this.events = this.events.filter(function (ev) { return ev.metadata.namespace !== name; });
    } else if (kind === 'Deployment') {
      this._deleteOwned('ReplicaSet', targetNs, existing.metadata.uid);
    } else if (kind === 'ReplicaSet') {
      this._deleteOwned('Pod', targetNs, existing.metadata.uid);
    } else if (kind === 'DaemonSet' || kind === 'StatefulSet' || kind === 'Job') {
      this._deleteOwned('Pod', targetNs, existing.metadata.uid);
    } else if (kind === 'CronJob') {
      this._deleteOwned('Job', targetNs, existing.metadata.uid);
    } else if (kind === 'Service') {
      this._deleteServiceEndpoints(targetNs, name);
    } else if (kind === 'Pod') {
      this._containerRuntime.delete(key);
    }

    this.reconcile();
    this.emitChange();
    return true;
  };

  K8sCluster.prototype._deleteOwned = function (childKind, ns, ownerUid) {
    var store = this.resources.get(childKind);
    if (!store) return;
    var toDel = [];
    var self = this;
    store.forEach(function (obj, key) {
      if (obj.metadata && obj.metadata.namespace === ns && Array.isArray(obj.metadata.ownerReferences)) {
        for (var i = 0; i < obj.metadata.ownerReferences.length; i++) {
          if (obj.metadata.ownerReferences[i].uid === ownerUid) {
            toDel.push(obj);
            break;
          }
        }
      }
    });
    for (var j = 0; j < toDel.length; j++) {
      var child = toDel[j];
      store.delete(ns + '/' + child.metadata.name);
      if (childKind === 'ReplicaSet') {
        self._deleteOwned('Pod', ns, child.metadata.uid);
      } else if (childKind === 'Job') {
        self._deleteOwned('Pod', ns, child.metadata.uid);
      }
    }
  };

  K8sCluster.prototype._deleteServiceEndpoints = function (ns, svcName) {
    var epStore = this.resources.get('Endpoints');
    if (epStore) epStore.delete(ns + '/' + svcName);
    var esStore = this.resources.get('EndpointSlice');
    if (esStore) {
      var toDel = [];
      esStore.forEach(function (es, k) {
        if (es.metadata.namespace === ns &&
            es.metadata.labels &&
            es.metadata.labels['kubernetes.io/service-name'] === svcName) {
          toDel.push(k);
        }
      });
      for (var i = 0; i < toDel.length; i++) esStore.delete(toDel[i]);
    }
  };

  K8sCluster.prototype.patch = function (kindOrShort, name, ns, patchObj, patchType) {
    var kind = this.normalizeKind(kindOrShort);
    var namespaced = this.isNamespaced(kind);
    var targetNs = namespaced ? (ns || 'default') : null;
    var existing = this.get(kind, name, targetNs);
    if (!existing) {
      throw new Error('Error from server (NotFound): ' + kind.toLowerCase() + ' "' + name + '" not found');
    }
    var p = patchObj;
    if (typeof patchObj === 'string') {
      p = JSON.parse(patchObj);
    }
    var type = patchType || (Array.isArray(p) ? 'json' : 'strategic');
    var updated;
    if (type === 'json') {
      updated = applyJsonPatch(existing, p);
    } else if (type === 'merge') {
      updated = applyMergePatch(existing, p);
    } else {
      updated = applyStrategicPatch(existing, p, '');
    }
    // Preserve identity & apply
    updated.kind = kind;
    updated.metadata = updated.metadata || {};
    updated.metadata.name = name;
    if (namespaced) updated.metadata.namespace = targetNs;
    var res = this.apply(updated, targetNs);
    return res.obj;
  };

  // =========================================================================
  // Deployment Rollout Helpers
  // =========================================================================

  K8sCluster.prototype._getOwnedReplicaSets = function (deploy) {
    var ns = deploy.metadata.namespace || 'default';
    var allRs = this.get('ReplicaSet', null, ns);
    var owned = [];
    for (var i = 0; i < allRs.length; i++) {
      var rs = allRs[i];
      if (Array.isArray(rs.metadata.ownerReferences) &&
          rs.metadata.ownerReferences.some(function (o) { return o.uid === deploy.metadata.uid; })) {
        owned.push(rs);
      }
    }
    owned.sort(function (a, b) {
      var ra = parseInt((a.metadata.annotations && a.metadata.annotations['deployment.kubernetes.io/revision']) || '0', 10);
      var rb = parseInt((b.metadata.annotations && b.metadata.annotations['deployment.kubernetes.io/revision']) || '0', 10);
      return ra - rb;
    });
    return owned;
  };

  K8sCluster.prototype.rolloutHistory = function (deployName, ns) {
    var targetNs = ns || 'default';
    var deploy = this.get('Deployment', deployName, targetNs);
    if (!deploy) throw new Error('deployments.apps "' + deployName + '" not found');
    var rss = this._getOwnedReplicaSets(deploy);
    return rss.map(function (rs) {
      var anns = rs.metadata.annotations || {};
      return {
        revision: parseInt(anns['deployment.kubernetes.io/revision'] || '1', 10),
        changeCause: anns['kubernetes.io/change-cause'] || '<none>',
        template: clone(rs.spec && rs.spec.template),
        replicaSet: rs
      };
    });
  };

  K8sCluster.prototype.rolloutUndo = function (deployName, ns, toRevision) {
    var targetNs = ns || 'default';
    var deploy = this.get('Deployment', deployName, targetNs);
    if (!deploy) throw new Error('deployments.apps "' + deployName + '" not found');
    var rss = this._getOwnedReplicaSets(deploy);
    if (rss.length < 1) throw new Error('no rollout history found for deployment "' + deployName + '"');

    var targetRs = null;
    if (toRevision) {
      for (var i = 0; i < rss.length; i++) {
        var r = parseInt((rss[i].metadata.annotations && rss[i].metadata.annotations['deployment.kubernetes.io/revision']) || '0', 10);
        if (r === Number(toRevision)) {
          targetRs = rss[i];
          break;
        }
      }
      if (!targetRs) throw new Error('unable to find specified revision ' + toRevision + ' in history');
    } else {
      if (rss.length < 2) throw new Error('no previous revision found for deployment "' + deployName + '"');
      targetRs = rss[rss.length - 2];
    }

    var tpl = clone(targetRs.spec.template);
    if (tpl.metadata && tpl.metadata.labels) {
      delete tpl.metadata.labels['pod-template-hash'];
    }
    deploy.spec.template = tpl;
    // Mark target RS for promotion to new revision in reconcile
    deploy._promoteRsUid = targetRs.metadata.uid;
    this.reconcile();
    this.emitChange();
    return this.get('Deployment', deployName, targetNs);
  };

  K8sCluster.prototype.rolloutRestart = function (deployName, ns) {
    var targetNs = ns || 'default';
    var deploy = this.get('Deployment', deployName, targetNs);
    if (!deploy) throw new Error('deployments.apps "' + deployName + '" not found');
    deploy.spec.template.metadata = deploy.spec.template.metadata || {};
    deploy.spec.template.metadata.annotations = deploy.spec.template.metadata.annotations || {};
    deploy.spec.template.metadata.annotations['kubectl.kubernetes.io/restartedAt'] = nowIso();
    this.reconcile();
    this.emitChange();
    return deploy;
  };

  K8sCluster.prototype.rolloutPause = function (deployName, ns) {
    var targetNs = ns || 'default';
    var deploy = this.get('Deployment', deployName, targetNs);
    if (!deploy) throw new Error('deployments.apps "' + deployName + '" not found');
    deploy.spec.paused = true;
    this.reconcile();
    this.emitChange();
    return deploy;
  };

  K8sCluster.prototype.rolloutResume = function (deployName, ns) {
    var targetNs = ns || 'default';
    var deploy = this.get('Deployment', deployName, targetNs);
    if (!deploy) throw new Error('deployments.apps "' + deployName + '" not found');
    delete deploy.spec.paused;
    this.reconcile();
    this.emitChange();
    return deploy;
  };

  // =========================================================================
  // Reconciliation Loop
  // =========================================================================

  function canonicalTemplate(tpl) {
    var c = clone(tpl || {});
    if (c.metadata && c.metadata.labels) {
      delete c.metadata.labels['pod-template-hash'];
    }
    return JSON.stringify(c);
  }

  K8sCluster.prototype.reconcile = function () {
    this._reconcilePVCs();
    this._reconcileDeployments();
    this._reconcileReplicaSets();
    this._reconcileDaemonSets();
    this._reconcileStatefulSets();
    this._reconcileJobs();
    this._reconcilePods();
    this._reconcileDeploymentStatuses();
    this._reconcileServices();
  };

  K8sCluster.prototype._reconcilePVCs = function () {
    var pvcs = this.get('PersistentVolumeClaim', null, '*');
    var pvs = this.get('PersistentVolume', null);
    var storageClasses = this.get('StorageClass', null);
    var defaultSc = storageClasses.find(function (sc) {
      return sc.metadata && sc.metadata.annotations && sc.metadata.annotations['storageclass.kubernetes.io/is-default-class'] === 'true';
    });

    for (var i = 0; i < pvcs.length; i++) {
      var pvc = pvcs[i];
      if (pvc.status && pvc.status.phase === 'Bound') continue;
      pvc.spec = pvc.spec || {};
      var reqBytes = parseBytes(pvc.spec.resources && pvc.spec.resources.requests && pvc.spec.resources.requests.storage);
      var reqModes = pvc.spec.accessModes || ['ReadWriteOnce'];
      var scName = pvc.spec.storageClassName;

      // Try matching an Available PV
      var matchedPv = null;
      for (var j = 0; j < pvs.length; j++) {
        var pv = pvs[j];
        if (pv.status && pv.status.phase === 'Bound') continue;
        var pvSc = (pv.spec && pv.spec.storageClassName) || '';
        if ((scName || '') !== pvSc) continue;
        var pvBytes = parseBytes(pv.spec && pv.spec.capacity && pv.spec.capacity.storage);
        if (pvBytes < reqBytes) continue;
        var pvModes = (pv.spec && pv.spec.accessModes) || [];
        var modesOk = reqModes.every(function (m) { return pvModes.indexOf(m) !== -1; });
        if (!modesOk) continue;
        matchedPv = pv;
        break;
      }

      if (matchedPv) {
        matchedPv.status = { phase: 'Bound' };
        matchedPv.spec.claimRef = { namespace: pvc.metadata.namespace, name: pvc.metadata.name };
        pvc.spec.volumeName = matchedPv.metadata.name;
        pvc.status = {
          phase: 'Bound',
          accessModes: clone(matchedPv.spec.accessModes),
          capacity: clone(matchedPv.spec.capacity)
        };
      } else if ((!scName && defaultSc) || (scName && storageClasses.some(function (s) { return s.metadata.name === scName; }))) {
        // Dynamic provisioning
        var chosenSc = scName || defaultSc.metadata.name;
        var pvName = 'pvc-' + pvc.metadata.uid;
        var cap = (pvc.spec.resources && pvc.spec.resources.requests && pvc.spec.resources.requests.storage) || '1Gi';
        var dynPv = this._seedObject({
          apiVersion: 'v1',
          kind: 'PersistentVolume',
          metadata: { name: pvName },
          spec: {
            capacity: { storage: cap },
            accessModes: clone(reqModes),
            persistentVolumeReclaimPolicy: 'Delete',
            storageClassName: chosenSc,
            claimRef: { namespace: pvc.metadata.namespace, name: pvc.metadata.name }
          },
          status: { phase: 'Bound' }
        });
        pvc.spec.storageClassName = chosenSc;
        pvc.spec.volumeName = dynPv.metadata.name;
        pvc.status = {
          phase: 'Bound',
          accessModes: clone(reqModes),
          capacity: { storage: cap }
        };
        pvs.push(dynPv);
      } else {
        pvc.status = { phase: 'Pending' };
      }
    }
  };

  K8sCluster.prototype._reconcileDeployments = function () {
    var deploys = this.get('Deployment', null, '*');
    for (var i = 0; i < deploys.length; i++) {
      var deploy = deploys[i];
      var ns = deploy.metadata.namespace || 'default';
      var rss = this._getOwnedReplicaSets(deploy);
      var desiredTplStr = canonicalTemplate(deploy.spec.template);

      // Compute highest revision seen so far
      var maxRev = parseInt((deploy.metadata.annotations && deploy.metadata.annotations['deployment.kubernetes.io/revision']) || '0', 10);
      for (var r = 0; r < rss.length; r++) {
        var rev = parseInt((rss[r].metadata.annotations && rss[r].metadata.annotations['deployment.kubernetes.io/revision']) || '0', 10);
        if (rev > maxRev) maxRev = rev;
      }

      var activeRs = rss.length > 0 ? rss[rss.length - 1] : null;
      var activeTplStr = activeRs ? canonicalTemplate(activeRs.spec && activeRs.spec.template) : null;
      var changeCause = deploy.metadata.annotations && deploy.metadata.annotations['kubernetes.io/change-cause'];

      if (deploy.spec.paused && activeRs) {
        // While paused, keep existing active RS and update change-cause if needed without creating new RS
        if (changeCause) {
          activeRs.metadata.annotations = activeRs.metadata.annotations || {};
          activeRs.metadata.annotations['kubernetes.io/change-cause'] = changeCause;
        }
      } else if (!activeRs || activeTplStr !== desiredTplStr) {
        // Check if promoting an existing RS (rollout undo)
        var promotedRs = null;
        if (deploy._promoteRsUid) {
          promotedRs = rss.find(function (rs) { return rs.metadata.uid === deploy._promoteRsUid; });
          delete deploy._promoteRsUid;
        }
        var nextRev = maxRev + 1;
        if (promotedRs) {
          promotedRs.metadata.annotations = promotedRs.metadata.annotations || {};
          promotedRs.metadata.annotations['deployment.kubernetes.io/revision'] = String(nextRev);
          if (changeCause) promotedRs.metadata.annotations['kubernetes.io/change-cause'] = changeCause;
          activeRs = promotedRs;
        } else {
          // Create new ReplicaSet
          var tplHash = shortHash(desiredTplStr + ':' + nextRev, 10);
          var rsName = deploy.metadata.name + '-' + tplHash;
          var rsLabels = clone((deploy.spec.selector && deploy.spec.selector.matchLabels) || {});
          rsLabels['pod-template-hash'] = tplHash;
          var rsTpl = clone(deploy.spec.template || {});
          rsTpl.metadata = rsTpl.metadata || {};
          rsTpl.metadata.labels = Object.assign({}, rsTpl.metadata.labels || {}, { 'pod-template-hash': tplHash });
          var rsAnns = { 'deployment.kubernetes.io/revision': String(nextRev) };
          if (changeCause) rsAnns['kubernetes.io/change-cause'] = changeCause;

          activeRs = this._seedObject({
            apiVersion: 'apps/v1',
            kind: 'ReplicaSet',
            metadata: {
              name: rsName,
              namespace: ns,
              labels: rsLabels,
              annotations: rsAnns,
              ownerReferences: [{
                apiVersion: 'apps/v1',
                kind: 'Deployment',
                name: deploy.metadata.name,
                uid: deploy.metadata.uid,
                controller: true
              }]
            },
            spec: {
              replicas: deploy.spec.replicas !== undefined ? deploy.spec.replicas : 1,
              selector: { matchLabels: clone(rsLabels) },
              template: rsTpl
            }
          });
          rss.push(activeRs);
        }
        deploy.metadata.annotations = deploy.metadata.annotations || {};
        deploy.metadata.annotations['deployment.kubernetes.io/revision'] = String(nextRev);
        this._addEvent(ns, { kind: 'Deployment', name: deploy.metadata.name }, 'Normal', 'ScalingReplicaSet', 'Scaled up replica set ' + activeRs.metadata.name + ' to ' + (deploy.spec.replicas !== undefined ? deploy.spec.replicas : 1));
      } else {
        // Template unchanged; propagate change-cause annotation if updated on deployment
        if (changeCause) {
          activeRs.metadata.annotations = activeRs.metadata.annotations || {};
          activeRs.metadata.annotations['kubernetes.io/change-cause'] = changeCause;
        }
      }

      // Set replicas on active & old ReplicaSets
      var desiredReps = deploy.spec.replicas !== undefined ? deploy.spec.replicas : 1;
      var strategy = deploy.spec.strategy || { type: 'RollingUpdate' };
      var maxUnavail = strategy.rollingUpdate && strategy.rollingUpdate.maxUnavailable;
      var keepOldIfNewBroken = (strategy.type !== 'Recreate') && (maxUnavail === 0 || maxUnavail === '0' || maxUnavail === '0%');

      // Check if active RS has broken image / unready pods
      var activeSpecContainers = (activeRs.spec && activeRs.spec.template && activeRs.spec.template.spec && activeRs.spec.template.spec.containers) || [];
      var activeWillFail = activeSpecContainers.some(function (c) {
        return this._willImageFail(c.image, activeRs.spec.template.spec, ns);
      }, this);

      activeRs.spec.replicas = desiredReps;
      for (var k = 0; k < rss.length; k++) {
        if (rss[k].metadata.uid !== activeRs.metadata.uid) {
          if (keepOldIfNewBroken && activeWillFail && rss[k].spec.replicas > 0) {
            // Keep old pods serving when maxUnavailable is 0 and new pods cannot become ready
          } else {
            rss[k].spec.replicas = 0;
          }
        }
      }
    }
  };

  K8sCluster.prototype._reconcileReplicaSets = function () {
    var rss = this.get('ReplicaSet', null, '*');
    var allPods = this.get('Pod', null, '*');

    for (var i = 0; i < rss.length; i++) {
      var rs = rss[i];
      var ns = rs.metadata.namespace || 'default';
      var desired = rs.spec && rs.spec.replicas !== undefined ? rs.spec.replicas : 1;
      var rsSelector = (rs.spec && rs.spec.selector) || {};

      // Find pods owned by this RS; orphan any whose labels no longer match selector (Drill 4.5!)
      var ownedPods = [];
      for (var p = 0; p < allPods.length; p++) {
        var pod = allPods[p];
        if (pod.metadata.namespace !== ns) continue;
        var isOwned = Array.isArray(pod.metadata.ownerReferences) &&
          pod.metadata.ownerReferences.some(function (o) { return o.uid === rs.metadata.uid; });
        if (isOwned) {
          if (!matchLabelSelector(pod.metadata.labels, rsSelector)) {
            // Pod was relabeled -> orphan it!
            pod.metadata.ownerReferences = pod.metadata.ownerReferences.filter(function (o) {
              return o.uid !== rs.metadata.uid;
            });
            if (pod.metadata.ownerReferences.length === 0) delete pod.metadata.ownerReferences;
          } else {
            ownedPods.push(pod);
          }
        }
      }

      // Scale down excess pods
      while (ownedPods.length > desired) {
        var victim = ownedPods.pop();
        var vKey = ns + '/' + victim.metadata.name;
        this._storeFor('Pod').delete(vKey);
        this._containerRuntime.delete(vKey);
      }

      // Scale up missing pods
      while (ownedPods.length < desired) {
        var suffix = shortHash(rs.metadata.name + ':' + uuid(), 5);
        var podName = rs.metadata.name + '-' + suffix;
        var tpl = clone((rs.spec && rs.spec.template) || {});
        tpl.metadata = tpl.metadata || {};
        var newPod = this._seedObject({
          apiVersion: 'v1',
          kind: 'Pod',
          metadata: {
            name: podName,
            namespace: ns,
            labels: clone(tpl.metadata.labels || rsSelector.matchLabels || {}),
            annotations: clone(tpl.metadata.annotations || {}),
            ownerReferences: [{
              apiVersion: 'apps/v1',
              kind: 'ReplicaSet',
              name: rs.metadata.name,
              uid: rs.metadata.uid,
              controller: true
            }]
          },
          spec: tpl.spec || { containers: [] }
        });
        try {
          this._applyLimitRangeAndQuota(newPod, true);
          ownedPods.push(newPod);
          allPods.push(newPod);
          this._addEvent(ns, { kind: 'ReplicaSet', name: rs.metadata.name }, 'Normal', 'SuccessfulCreate', 'Created pod: ' + podName);
        } catch (err) {
          this._storeFor('Pod').delete(ns + '/' + podName);
          this._addEvent(ns, { kind: 'ReplicaSet', name: rs.metadata.name }, 'Warning', 'FailedCreate', 'Error creating: ' + err.message);
          break;
        }
      }
    }
  };

  K8sCluster.prototype._reconcileDaemonSets = function () {
    var dss = this.get('DaemonSet', null, '*');
    var nodes = this.get('Node', null);
    var allPods = this.get('Pod', null, '*');

    for (var i = 0; i < dss.length; i++) {
      var ds = dss[i];
      var ns = ds.metadata.namespace || 'default';
      var dsNodeSel = ds.spec && ds.spec.template && ds.spec.template.spec && ds.spec.template.spec.nodeSelector;
      var targetNodes = nodes.filter(function (n) {
        return matchLabels(n.metadata.labels, dsNodeSel);
      });
      var ownedPods = allPods.filter(function (pod) {
        return pod.metadata.namespace === ns &&
          Array.isArray(pod.metadata.ownerReferences) &&
          pod.metadata.ownerReferences.some(function (o) { return o.uid === ds.metadata.uid; });
      });

      var byNode = Object.create(null);
      for (var p = 0; p < ownedPods.length; p++) {
        var pn = ownedPods[p].spec && ownedPods[p].spec.nodeName;
        if (pn) byNode[pn] = ownedPods[p];
      }

      for (var n = 0; n < targetNodes.length; n++) {
        var nodeName = targetNodes[n].metadata.name;
        if (!byNode[nodeName]) {
          var tpl = clone((ds.spec && ds.spec.template) || {});
          tpl.metadata = tpl.metadata || {};
          var podName = ds.metadata.name + '-' + shortHash(ds.metadata.name + ':' + nodeName, 5);
          var podSpec = clone(tpl.spec || { containers: [] });
          podSpec.nodeName = nodeName;
          var newPod = this._seedObject({
            apiVersion: 'v1',
            kind: 'Pod',
            metadata: {
              name: podName,
              namespace: ns,
              labels: clone(tpl.metadata.labels || (ds.spec.selector && ds.spec.selector.matchLabels) || {}),
              ownerReferences: [{
                apiVersion: 'apps/v1',
                kind: 'DaemonSet',
                name: ds.metadata.name,
                uid: ds.metadata.uid,
                controller: true
              }]
            },
            spec: podSpec
          });
          allPods.push(newPod);
        }
      }
      ds.status = {
        desiredNumberScheduled: targetNodes.length,
        currentNumberScheduled: targetNodes.length,
        numberReady: targetNodes.length,
        numberAvailable: targetNodes.length,
        numberMisscheduled: 0
      };
    }
  };

  K8sCluster.prototype._reconcileStatefulSets = function () {
    var stss = this.get('StatefulSet', null, '*');
    var allPods = this.get('Pod', null, '*');
    for (var i = 0; i < stss.length; i++) {
      var sts = stss[i];
      var ns = sts.metadata.namespace || 'default';
      var desired = sts.spec && sts.spec.replicas !== undefined ? sts.spec.replicas : 1;
      var owned = allPods.filter(function (pod) {
        return pod.metadata.namespace === ns &&
          Array.isArray(pod.metadata.ownerReferences) &&
          pod.metadata.ownerReferences.some(function (o) { return o.uid === sts.metadata.uid; });
      });
      for (var idx = 0; idx < desired; idx++) {
        var pName = sts.metadata.name + '-' + idx;
        if (!this.get('Pod', pName, ns)) {
          var tpl = clone((sts.spec && sts.spec.template) || {});
          var np = this._seedObject({
            apiVersion: 'v1',
            kind: 'Pod',
            metadata: {
              name: pName,
              namespace: ns,
              labels: clone((tpl.metadata && tpl.metadata.labels) || (sts.spec.selector && sts.spec.selector.matchLabels) || {}),
              ownerReferences: [{
                apiVersion: 'apps/v1',
                kind: 'StatefulSet',
                name: sts.metadata.name,
                uid: sts.metadata.uid,
                controller: true
              }]
            },
            spec: tpl.spec || { containers: [] }
          });
          owned.push(np);
          allPods.push(np);
        }
      }
      for (var j = 0; j < owned.length; j++) {
        var ordMatch = owned[j].metadata.name.match(/-(\d+)$/);
        if (ordMatch && parseInt(ordMatch[1], 10) >= desired) {
          this._storeFor('Pod').delete(ns + '/' + owned[j].metadata.name);
        }
      }
      sts.status = { replicas: desired, readyReplicas: desired, currentReplicas: desired };
    }
  };

  K8sCluster.prototype._reconcileJobs = function () {
    var jobs = this.get('Job', null, '*');
    var allPods = this.get('Pod', null, '*');

    for (var i = 0; i < jobs.length; i++) {
      var job = jobs[i];
      var ns = job.metadata.namespace || 'default';
      job.spec = job.spec || {};
      var completions = job.spec.completions !== undefined ? job.spec.completions : 1;
      var parallelism = job.spec.parallelism !== undefined ? job.spec.parallelism : 1;
      var backoffLimit = job.spec.backoffLimit !== undefined ? job.spec.backoffLimit : 6;
      var activeDeadline = job.spec.activeDeadlineSeconds;

      if (job.spec.suspend) {
        job.status = job.status || { active: 0, succeeded: 0, failed: 0 };
        continue;
      }

      var tpl = clone(job.spec.template || {});
      var c0 = (tpl.spec && tpl.spec.containers && tpl.spec.containers[0]) || {};
      var cmdStr = getCommandString(c0);

      // Estimate step duration for activeDeadlineSeconds simulation (Drills 4.2 & 4.4)
      var sleepMatch = cmdStr.match(/sleep\s+(\d+)/);
      var stepSecs = sleepMatch ? parseInt(sleepMatch[1], 10) : 1;
      var waves = Math.ceil(completions / Math.max(1, parallelism));
      var estTotalSecs = waves * stepSecs;

      var willFailCommand = /\bexit\s+[1-9]|\bfalse\b/.test(cmdStr);
      var exceedsDeadline = activeDeadline !== undefined && activeDeadline !== null && estTotalSecs > Number(activeDeadline);

      var ownedPods = allPods.filter(function (pod) {
        return pod.metadata.namespace === ns &&
          Array.isArray(pod.metadata.ownerReferences) &&
          pod.metadata.ownerReferences.some(function (o) { return o.uid === job.metadata.uid; });
      });

      var targetPodCount = exceedsDeadline
        ? Math.min(parallelism, completions)
        : (willFailCommand ? Math.min(backoffLimit + 1, parallelism) : Math.min(completions, Math.max(parallelism, 1)));

      while (ownedPods.length < targetPodCount) {
        var podName = job.metadata.name + '-' + shortHash(job.metadata.name + ':' + ownedPods.length + ':' + uuid(), 5);
        var podLabels = clone((tpl.metadata && tpl.metadata.labels) || {});
        podLabels['job-name'] = job.metadata.name;
        podLabels['batch.kubernetes.io/job-name'] = job.metadata.name;
        var podSpec = clone(tpl.spec || { containers: [] });
        if (!podSpec.restartPolicy) podSpec.restartPolicy = 'Never';
        var np = this._seedObject({
          apiVersion: 'v1',
          kind: 'Pod',
          metadata: {
            name: podName,
            namespace: ns,
            labels: podLabels,
            ownerReferences: [{
              apiVersion: 'batch/v1',
              kind: 'Job',
              name: job.metadata.name,
              uid: job.metadata.uid,
              controller: true
            }]
          },
          spec: podSpec
        });
        if (exceedsDeadline) np._jobFailedReason = 'DeadlineExceeded';
        ownedPods.push(np);
        allPods.push(np);
      }

      if (exceedsDeadline) {
        job.status = {
          active: 0,
          succeeded: Math.floor(Number(activeDeadline) / Math.max(1, stepSecs)) * parallelism,
          failed: targetPodCount,
          startTime: job.metadata.creationTimestamp,
          conditions: [{
            type: 'Failed',
            status: 'True',
            reason: 'DeadlineExceeded',
            message: 'Job was active longer than specified deadline',
            lastTransitionTime: nowIso()
          }]
        };
        this._addEvent(ns, { kind: 'Job', name: job.metadata.name }, 'Warning', 'DeadlineExceeded', 'Job was active longer than specified deadline');
      } else if (willFailCommand) {
        job.status = {
          active: 0,
          succeeded: 0,
          failed: backoffLimit + 1,
          startTime: job.metadata.creationTimestamp,
          conditions: [{
            type: 'Failed',
            status: 'True',
            reason: 'BackoffLimitExceeded',
            message: 'Job has reached the specified backoff limit',
            lastTransitionTime: nowIso()
          }]
        };
      } else {
        job.status = {
          active: 0,
          succeeded: completions,
          failed: 0,
          startTime: job.metadata.creationTimestamp,
          completionTime: nowIso(),
          conditions: [{
            type: 'Complete',
            status: 'True',
            lastTransitionTime: nowIso()
          }]
        };
      }
    }
  };

  K8sCluster.prototype._willImageFail = function (imageRef, podSpec, ns) {
    if (!imageRef) return 'InvalidImageName';
    var parsed = parseImageRef(imageRef);
    var lower = String(imageRef).toLowerCase();
    var badTokens = ['nonexistent', 'doesnotexist', '999', 'bad', 'broken', '1.99', 'missing', 'alpne', 'invalid', 'typo'];
    for (var i = 0; i < badTokens.length; i++) {
      if (lower.indexOf(badTokens[i]) !== -1) return 'ImagePullBackOff';
    }
    // Check localhost:5000 or custom registry
    var slash = parsed.repo.indexOf('/');
    if (slash !== -1) {
      var host = parsed.repo.slice(0, slash);
      var repoPath = parsed.repo.slice(slash + 1);
      if (host === 'localhost:5000' || /^10\.\d+\.\d+\.\d+:\d+$/.test(host) || /^127\.0\.0\.1:\d+$/.test(host)) {
        var inLocal = this.docker._findImage(imageRef);
        var tags = this.docker.registry.get(repoPath);
        if (tags && tags.has(parsed.tag)) return null;
        if (inLocal && podSpec && podSpec.containers && podSpec.containers.some(function (c) { return c.imagePullPolicy === 'IfNotPresent' || c.imagePullPolicy === 'Never'; })) {
          return null;
        }
        return 'ImagePullBackOff';
      }
      // Private registry check
      if (host.indexOf('.') !== -1 &&
          host !== 'docker.io' &&
          host !== 'registry.k8s.io' &&
          host !== 'ghcr.io' &&
          host !== 'quay.io' &&
          host !== 'gcr.io') {
        var pullSecrets = (podSpec && podSpec.imagePullSecrets) || [];
        var hasValidSecret = pullSecrets.some(function (ps) {
          return Boolean(this.get('Secret', ps.name, ns));
        }, this);
        if (!hasValidSecret) return 'ImagePullBackOff';
      }
    }
    return null;
  };

  K8sCluster.prototype._validateConfigRefs = function (pod, container) {
    var ns = pod.metadata.namespace || 'default';
    var missing = [];

    if (Array.isArray(container.envFrom)) {
      for (var i = 0; i < container.envFrom.length; i++) {
        var ef = container.envFrom[i];
        if (ef.configMapRef && !ef.configMapRef.optional) {
          if (!this.get('ConfigMap', ef.configMapRef.name, ns)) {
            missing.push('configmap "' + ef.configMapRef.name + '" not found');
          }
        }
        if (ef.secretRef && !ef.secretRef.optional) {
          if (!this.get('Secret', ef.secretRef.name, ns)) {
            missing.push('secret "' + ef.secretRef.name + '" not found');
          }
        }
      }
    }

    if (Array.isArray(container.env)) {
      for (var j = 0; j < container.env.length; j++) {
        var ev = container.env[j];
        var vf = ev.valueFrom;
        if (!vf) continue;
        if (vf.configMapKeyRef && !vf.configMapKeyRef.optional) {
          var cm = this.get('ConfigMap', vf.configMapKeyRef.name, ns);
          if (!cm) missing.push('configmap "' + vf.configMapKeyRef.name + '" not found');
          else if (!cm.data || cm.data[vf.configMapKeyRef.key] === undefined) {
            missing.push('couldn\'t find key ' + vf.configMapKeyRef.key + ' in ConfigMap ' + ns + '/' + vf.configMapKeyRef.name);
          }
        }
        if (vf.secretKeyRef && !vf.secretKeyRef.optional) {
          var sec = this.get('Secret', vf.secretKeyRef.name, ns);
          if (!sec) missing.push('secret "' + vf.secretKeyRef.name + '" not found');
          else if (!sec.data || sec.data[vf.secretKeyRef.key] === undefined) {
            missing.push('couldn\'t find key ' + vf.secretKeyRef.key + ' in Secret ' + ns + '/' + vf.secretKeyRef.name);
          }
        }
      }
    }

    var vols = (pod.spec && pod.spec.volumes) || [];
    var mounts = container.volumeMounts || [];
    for (var m = 0; m < mounts.length; m++) {
      var volName = mounts[m].name;
      var vol = vols.find(function (v) { return v.name === volName; });
      if (!vol) continue;
      if (vol.configMap && !vol.configMap.optional) {
        if (!this.get('ConfigMap', vol.configMap.name, ns)) {
          missing.push('configmap "' + vol.configMap.name + '" not found');
        }
      }
      if (vol.secret && !vol.secret.optional) {
        if (!this.get('Secret', vol.secret.secretName, ns)) {
          missing.push('secret "' + vol.secret.secretName + '" not found');
        }
      }
    }
    return missing.length > 0 ? missing[0] : null;
  };

  K8sCluster.prototype._evaluateContainerBehavior = function (pod, container) {
    var img = String(container.image || '');
    var cmdStr = getCommandString(container);
    var podSec = (pod.spec && pod.spec.securityContext) || {};
    var cSec = container.securityContext || {};
    var effectiveUid = cSec.runAsUser !== undefined ? cSec.runAsUser : podSec.runAsUser;
    var nonRoot = cSec.runAsNonRoot !== undefined ? cSec.runAsNonRoot : podSec.runAsNonRoot;
    var readOnlyRoot = cSec.readOnlyRootFilesystem === true;

    // 1. OOMKilled check
    var memLimit = container.resources && container.resources.limits && container.resources.limits.memory;
    if (memLimit) {
      var limBytes = parseBytes(memLimit);
      var allocMatch = cmdStr.match(/(\d+)\s*\*\s*1024\s*\*\s*1024/);
      var neededBytes = 0;
      if (allocMatch) {
        neededBytes = parseInt(allocMatch[1], 10) * 1024 * 1024;
      } else if (/stress|--vm-bytes|memory-hog|oom/i.test(cmdStr)) {
        var vmMatch = cmdStr.match(/--vm-bytes\s+(\S+)/);
        neededBytes = vmMatch ? parseBytes(vmMatch[1]) : 64 * 1024 * 1024;
      }
      if (neededBytes > 0 && limBytes > 0 && limBytes < neededBytes) {
        return { crash: true, reason: 'OOMKilled', exitCode: 137, log: 'Fatal: out of memory (limit ' + memLimit + ')\n' };
      }
    }

    // 2. Explicit command exit / failure
    var exitMatch = cmdStr.match(/\bexit\s+(\d+)/);
    if (exitMatch && parseInt(exitMatch[1], 10) !== 0) {
      var code = parseInt(exitMatch[1], 10);
      var logLines = [];
      var cleanedCmd = cmdStr.replace(/^\s*\/?(?:bin\/)?(?:sh|bash|ash)\s+-c\s+/, '').replace(/\s*\d*>&\d+/g, '').replace(/\s*\d*>>?\s*\S+/g, '');
      var echoParts = cleanedCmd.split(/\s*(?:;|&&|\|\|)\s*/);
      for (var ep = 0; ep < echoParts.length; ep++) {
        var mEcho = echoParts[ep].trim().match(/^echo\s+(.*)$/);
        if (mEcho) {
          var msg = mEcho[1].trim();
          if ((msg[0] === "'" && msg[msg.length - 1] === "'") || (msg[0] === '"' && msg[msg.length - 1] === '"')) {
            msg = msg.slice(1, -1);
          }
          if (msg) logLines.push(msg);
        }
      }
      return { crash: true, reason: 'Error', exitCode: code, log: logLines.join('\n') + (logLines.length ? '\n' : '') };
    }
    if (/^\s*false\s*$/.test(cmdStr)) {
      return { crash: true, reason: 'Error', exitCode: 1, log: '' };
    }

    // 3. nginx daemon on; (Drill 2.10)
    if (img.indexOf('nginx') !== -1 && /daemon\s+on\b/.test(cmdStr)) {
      return { crash: true, reason: 'Error', exitCode: 0, log: '' };
    }

    // 4. Stock nginx running as non-root without unprivileged image (Drill 6.4)
    if (img.indexOf('nginx') !== -1 && img.indexOf('unprivileged') === -1) {
      if (nonRoot === true || (effectiveUid !== undefined && effectiveUid !== 0)) {
        return {
          crash: true,
          reason: 'Error',
          exitCode: 1,
          log: 'nginx: [warn] the "user" directive makes sense only if the master process runs with super-user privileges\n' +
               'nginx: [emerg] mkdir() "/var/cache/nginx/client_temp" failed (13: Permission denied)\n'
        };
      }
    }

    // 5. readOnlyRootFilesystem on nginx-unprivileged without /tmp mount
    if (img.indexOf('nginx') !== -1 && readOnlyRoot) {
      var mounts = container.volumeMounts || [];
      var hasTmp = mounts.some(function (m) { return m.mountPath === '/tmp'; });
      if (!hasTmp && img.indexOf('unprivileged') !== -1) {
        return {
          crash: true,
          reason: 'Error',
          exitCode: 1,
          log: 'nginx: [emerg] open() "/tmp/nginx.pid" failed (30: Read-only file system)\n'
        };
      }
    }

    return { crash: false };
  };

  K8sCluster.prototype._getListeningPorts = function (pod) {
    var ports = new Set();
    var containers = (pod.spec && pod.spec.containers) || [];
    for (var i = 0; i < containers.length; i++) {
      var c = containers[i];
      var img = String(c.image || '').toLowerCase();
      var cmd = getCommandString(c);
      if (img.indexOf('nginx-unprivileged') !== -1) ports.add(8080);
      else if (img.indexOf('nginx') !== -1 || img.indexOf('httpd') !== -1) ports.add(80);
      if (img.indexOf('redis') !== -1) ports.add(6379);
      if (img.indexOf('podinfo') !== -1) ports.add(9898);
      if (img.indexOf('agnhost') !== -1) {
        var m = cmd.match(/--http-port[=\s]+(\d+)/);
        ports.add(m ? parseInt(m[1], 10) : 8080);
      }
      if (Array.isArray(c.ports)) {
        for (var p = 0; p < c.ports.length; p++) {
          if (c.ports[p].containerPort) ports.add(Number(c.ports[p].containerPort));
        }
      }
    }
    return ports;
  };

  K8sCluster.prototype._evalProbe = function (pod, container, probe, listeningPorts) {
    if (!probe) return { ok: true };
    var podKey = (pod.metadata.namespace || 'default') + '/' + pod.metadata.name;
    var rt = this._containerRuntime.get(podKey) || {};
    var cFiles = rt[container.name] || {};
    var cmdStr = getCommandString(container);

    if (probe.exec && Array.isArray(probe.exec.command)) {
      var pCmd = probe.exec.command.join(' ');
      var fileMatch = pCmd.match(/(?:cat|test\s+-[fe]|ls)\s+(\S+)/);
      if (fileMatch) {
        var filePath = fileMatch[1];
        // Check if container's startup command itself creates the file (e.g. Drill 3.7: sleep 20; touch /tmp/started)
        var touchesInCmd = cmdStr.indexOf('touch ' + filePath) !== -1;
        if (cFiles[filePath] !== undefined) return { ok: true };
        if (touchesInCmd) {
          var sleepMatch = cmdStr.match(/sleep\s+(\d+)/);
          var startupTime = sleepMatch ? parseInt(sleepMatch[1], 10) : 0;
          var budget = (probe.periodSeconds || 10) * (probe.failureThreshold || 3);
          if (startupTime <= budget) {
            cFiles[filePath] = '';
            rt[container.name] = cFiles;
            this._containerRuntime.set(podKey, rt);
            return { ok: true };
          }
        }
        return { ok: false, reason: 'cat: can\'t open \'' + filePath + '\': No such file or directory' };
      }
      return { ok: true };
    }

    if (probe.httpGet) {
      var port = Number(probe.httpGet.port || 80);
      var path = probe.httpGet.path || '/';
      if (!listeningPorts.has(port)) {
        return { ok: false, reason: 'HTTP probe failed: connection refused on port ' + port };
      }
      var img = String(container.image || '').toLowerCase();
      if ((img.indexOf('nginx') !== -1 || img.indexOf('httpd') !== -1) && path !== '/' && path !== '/index.html') {
        return { ok: false, reason: 'HTTP probe failed with statuscode: 404 (path ' + path + ')' };
      }
      return { ok: true };
    }

    if (probe.tcpSocket) {
      var tPort = Number(probe.tcpSocket.port);
      if (!listeningPorts.has(tPort)) {
        return { ok: false, reason: 'dial tcp :' + tPort + ': connect: connection refused' };
      }
      return { ok: true };
    }

    return { ok: true };
  };

  K8sCluster.prototype._reconcilePods = function () {
    var pods = this.get('Pod', null, '*');
    var nodes = this.get('Node', null);
    var nodeIdx = 0;

    for (var i = 0; i < pods.length; i++) {
      var pod = pods[i];
      var ns = pod.metadata.namespace || 'default';
      var name = pod.metadata.name;
      var podKey = ns + '/' + name;
      pod.spec = pod.spec || {};
      var containers = pod.spec.containers || [];
      var initContainers = pod.spec.initContainers || [];

      // QoS class
      var allGuaranteed = containers.length > 0 && containers.every(function (c) {
        var r = c.resources || {};
        return r.requests && r.limits && r.requests.cpu && r.limits.cpu && r.requests.memory && r.limits.memory &&
               parseCpu(r.requests.cpu) === parseCpu(r.limits.cpu) && parseBytes(r.requests.memory) === parseBytes(r.limits.memory);
      });
      var anyResources = containers.some(function (c) {
        var r = c.resources || {};
        return (r.requests && Object.keys(r.requests).length > 0) || (r.limits && Object.keys(r.limits).length > 0);
      });
      var qosClass = allGuaranteed ? 'Guaranteed' : (anyResources ? 'Burstable' : 'BestEffort');

      // 1. Scheduling checks (nodeName, nodeSelector, resources, PVC)
      var schedErr = null;
      var chosenNode = null;
      if (pod.spec.nodeName) {
        chosenNode = nodes.find(function (n) { return n.metadata.name === pod.spec.nodeName; });
        if (!chosenNode) schedErr = '0/' + nodes.length + ' nodes are available: node "' + pod.spec.nodeName + '" not found.';
      } else {
        var candidates = nodes.filter(function (n) {
          var readyCond = n.status && n.status.conditions && n.status.conditions.find(function (c) { return c.type === 'Ready'; });
          if (!readyCond || readyCond.status !== 'True') return false;
          return matchLabels(n.metadata.labels, pod.spec.nodeSelector);
        });
        if (candidates.length === 0) {
          schedErr = '0/' + nodes.length + ' nodes are available: ' + nodes.length + ' node(s) didn\'t match Pod\'s node affinity/selector.';
        } else {
          // Resource fit check against node capacity (2000m CPU, 3Gi mem)
          var totalCpu = 0, totalMem = 0;
          for (var ci = 0; ci < containers.length; ci++) {
            var req = (containers[ci].resources && containers[ci].resources.requests) || {};
            totalCpu += parseCpu(req.cpu);
            totalMem += parseBytes(req.memory);
          }
          var fitting = candidates.filter(function (n) {
            var capCpu = parseCpu(n.status && n.status.allocatable && n.status.allocatable.cpu);
            var capMem = parseBytes(n.status && n.status.allocatable && n.status.allocatable.memory);
            return totalCpu <= capCpu && totalMem <= capMem;
          });
          if (fitting.length === 0) {
            schedErr = totalCpu > parseCpu(candidates[0].status.allocatable.cpu)
              ? '0/' + nodes.length + ' nodes are available: ' + nodes.length + ' Insufficient cpu.'
              : '0/' + nodes.length + ' nodes are available: ' + nodes.length + ' Insufficient memory.';
          } else {
            chosenNode = fitting[nodeIdx % fitting.length];
            nodeIdx++;
          }
        }
      }

      // PVC bound check
      if (!schedErr && Array.isArray(pod.spec.volumes)) {
        for (var vi = 0; vi < pod.spec.volumes.length; vi++) {
          var v = pod.spec.volumes[vi];
          if (v.persistentVolumeClaim && v.persistentVolumeClaim.claimName) {
            var pvc = this.get('PersistentVolumeClaim', v.persistentVolumeClaim.claimName, ns);
            if (!pvc) {
              schedErr = 'persistentvolumeclaim "' + v.persistentVolumeClaim.claimName + '" not found';
              break;
            }
            if (!pvc.status || pvc.status.phase !== 'Bound') {
              schedErr = 'pod has unbound immediate PersistentVolumeClaims';
              break;
            }
          }
        }
      }

      if (schedErr) {
        this._addEvent(ns, { kind: 'Pod', name: name }, 'Warning', 'FailedScheduling', schedErr);
        pod.status = {
          phase: 'Pending',
          qosClass: qosClass,
          conditions: [{ type: 'PodScheduled', status: 'False', reason: 'Unschedulable', message: schedErr }],
          containerStatuses: containers.map(function (c) {
            return { name: c.name, image: c.image, ready: false, restartCount: 0, state: { waiting: { reason: 'Pending' } } };
          })
        };
        pod._statusText = 'Pending';
        continue;
      }

      pod.spec.nodeName = chosenNode.metadata.name;
      var hostIp = (chosenNode.status && chosenNode.status.addresses && chosenNode.status.addresses[0] && chosenNode.status.addresses[0].address) || '192.168.49.2';
      var podIp = (pod.status && pod.status.podIP) || this._nextIp(chosenNode.metadata.name === 'ckad' ? '10.244' : '10.245');

      // 2. Init containers (non-sidecar + native sidecar)
      var initStatuses = [];
      var initBlockingReason = null;
      var nativeSidecarTotal = 0;
      var nativeSidecarReady = 0;

      for (var ii = 0; ii < initContainers.length; ii++) {
        var ic = initContainers[ii];
        var isSidecar = ic.restartPolicy === 'Always';
        var icImgErr = this._willImageFail(ic.image, pod.spec, ns);
        if (icImgErr) {
          initBlockingReason = 'Init:' + icImgErr;
          initStatuses.push({ name: ic.name, image: ic.image, ready: false, started: false, restartCount: 0, state: { waiting: { reason: icImgErr } } });
          if (!isSidecar) break;
          continue;
        }
        if (isSidecar) {
          nativeSidecarTotal++;
          nativeSidecarReady++;
          initStatuses.push({
            name: ic.name,
            image: ic.image,
            ready: true,
            started: true,
            restartCount: 0,
            state: { running: { startedAt: pod.metadata.creationTimestamp } }
          });
        } else {
          // Check if init container is waiting on a Service DNS (e.g. Drill 4.11: nslookup backend.design-e.svc.cluster.local)
          var icCmd = getCommandString(ic);
          var waitSvcMatch = icCmd.match(/(?:nslookup|wget|nc|curl)[^a-zA-Z0-9.-]+([a-zA-Z0-9-]+)(?:\.([a-zA-Z0-9-]+))?(?:\.svc(?:\.cluster\.local)?)?/);
          var stillWaiting = false;
          if (waitSvcMatch && /until|while/.test(icCmd)) {
            var targetSvc = waitSvcMatch[1];
            var targetSvcNs = waitSvcMatch[2] || ns;
            if (!this.get('Service', targetSvc, targetSvcNs)) {
              stillWaiting = true;
            }
          }
          if (stillWaiting) {
            initBlockingReason = 'Init:' + ii + '/' + initContainers.filter(function (x) { return x.restartPolicy !== 'Always'; }).length;
            initStatuses.push({
              name: ic.name,
              image: ic.image,
              ready: false,
              started: true,
              restartCount: 0,
              state: { running: { startedAt: pod.metadata.creationTimestamp } }
            });
            break;
          } else {
            initStatuses.push({
              name: ic.name,
              image: ic.image,
              ready: false,
              restartCount: 0,
              state: { terminated: { exitCode: 0, reason: 'Completed', finishedAt: pod.metadata.creationTimestamp } }
            });
          }
        }
      }

      if (initBlockingReason) {
        pod.status = {
          phase: 'Pending',
          hostIP: hostIp,
          podIP: podIp,
          qosClass: qosClass,
          startTime: pod.metadata.creationTimestamp,
          initContainerStatuses: initStatuses,
          conditions: [
            { type: 'PodScheduled', status: 'True' },
            { type: 'Initialized', status: 'False', reason: 'ContainersNotInitialized' },
            { type: 'Ready', status: 'False', reason: 'ContainersNotReady' }
          ],
          containerStatuses: containers.map(function (c) {
            return { name: c.name, image: c.image, ready: false, restartCount: 0, state: { waiting: { reason: 'PodInitializing' } } };
          })
        };
        pod._statusText = initBlockingReason;
        continue;
      }

      // 3. Main containers
      var listeningPorts = this._getListeningPorts(pod);
      var cStatuses = [];
      var readyCount = nativeSidecarReady;
      var totalCount = containers.length + nativeSidecarTotal;
      var podPhase = 'Running';
      var podStatusText = 'Running';

      for (var j = 0; j < containers.length; j++) {
        var c = containers[j];
        var cKey = podKey + ':' + c.name;
        var pState = this._probeState.get(cKey) || { key: '', restarts: 0 };

        // A. ConfigMap / Secret ref check
        var cfgErr = this._validateConfigRefs(pod, c);
        if (cfgErr) {
          this._addEvent(ns, { kind: 'Pod', name: name }, 'Warning', 'Failed', 'Error: ' + cfgErr);
          cStatuses.push({
            name: c.name,
            image: c.image,
            ready: false,
            started: false,
            restartCount: pState.restarts,
            state: { waiting: { reason: 'CreateContainerConfigError', message: cfgErr } }
          });
          podPhase = 'Pending';
          podStatusText = 'CreateContainerConfigError';
          continue;
        }

        // B. Image pull check
        var imgErr = this._willImageFail(c.image, pod.spec, ns);
        if (imgErr) {
          this._addEvent(ns, { kind: 'Pod', name: name }, 'Warning', 'Failed', 'Failed to pull image "' + c.image + '": rpc error: code = NotFound desc = failed to pull and unpack image');
          this._addEvent(ns, { kind: 'Pod', name: name }, 'Warning', 'Failed', 'Error: ' + imgErr);
          cStatuses.push({
            name: c.name,
            image: c.image,
            ready: false,
            started: false,
            restartCount: pState.restarts,
            state: { waiting: { reason: imgErr, message: 'Back-off pulling image "' + c.image + '"' } }
          });
          podPhase = 'Pending';
          podStatusText = imgErr;
          continue;
        }

        // C. Job failure / completion
        if (pod._jobFailedReason) {
          cStatuses.push({
            name: c.name,
            image: c.image,
            ready: false,
            started: false,
            restartCount: 0,
            state: { terminated: { exitCode: 1, reason: pod._jobFailedReason } }
          });
          podPhase = 'Failed';
          podStatusText = pod._jobFailedReason;
          continue;
        }

        // D. Runtime behavior (OOMKilled, exit codes, nginx daemon on, non-root nginx)
        var behavior = this._evaluateContainerBehavior(pod, c);
        if (behavior.crash) {
          var crashKey = 'crash:' + behavior.reason + ':' + c.image + ':' + getCommandString(c);
          if (pState.key !== crashKey) {
            pState.key = crashKey;
            pState.restarts = Math.max(pState.restarts, 1);
            this._probeState.set(cKey, pState);
          }
          if (behavior.reason === 'OOMKilled') {
            this._addEvent(ns, { kind: 'Pod', name: name }, 'Warning', 'OOMKilling', 'Memory cgroup out of memory: Killed process in container ' + c.name);
          }
          this._addEvent(ns, { kind: 'Pod', name: name }, 'Warning', 'BackOff', 'Back-off restarting failed container ' + c.name + ' in pod ' + name + '_' + ns);
          cStatuses.push({
            name: c.name,
            image: c.image,
            ready: false,
            started: false,
            restartCount: pState.restarts,
            lastState: { terminated: { exitCode: behavior.exitCode, reason: behavior.reason, finishedAt: nowIso() } },
            state: { waiting: { reason: 'CrashLoopBackOff', message: 'back-off 10s restarting failed container=' + c.name } },
            _lastLog: behavior.log || ''
          });
          podPhase = 'Running';
          podStatusText = behavior.reason === 'OOMKilled' ? 'OOMKilled' : 'CrashLoopBackOff';
          continue;
        }

        // E. One-shot Pod completion (restartPolicy Never / OnFailure)
        if (pod.spec.restartPolicy && pod.spec.restartPolicy !== 'Always') {
          cStatuses.push({
            name: c.name,
            image: c.image,
            ready: false,
            started: false,
            restartCount: 0,
            state: { terminated: { exitCode: 0, reason: 'Completed', finishedAt: nowIso() } }
          });
          podPhase = 'Succeeded';
          podStatusText = 'Completed';
          continue;
        }

        // F. Probes (startup, liveness, readiness)
        var startupRes = this._evalProbe(pod, c, c.startupProbe, listeningPorts);
        if (!startupRes.ok) {
          this._addEvent(ns, { kind: 'Pod', name: name }, 'Warning', 'Unhealthy', 'Startup probe failed: ' + startupRes.reason);
          cStatuses.push({
            name: c.name,
            image: c.image,
            ready: false,
            started: false,
            restartCount: pState.restarts,
            state: { running: { startedAt: pod.metadata.creationTimestamp } }
          });
          continue;
        }

        var livenessRes = this._evalProbe(pod, c, c.livenessProbe, listeningPorts);
        if (!livenessRes.ok) {
          var liveKey = 'liveness:' + JSON.stringify(c.livenessProbe);
          if (pState.key !== liveKey) {
            pState.key = liveKey;
            pState.restarts += 1;
            this._probeState.set(cKey, pState);
          }
          this._addEvent(ns, { kind: 'Pod', name: name }, 'Warning', 'Unhealthy', 'Liveness probe failed: ' + livenessRes.reason);
          this._addEvent(ns, { kind: 'Pod', name: name }, 'Normal', 'Killing', 'Container ' + c.name + ' failed liveness probe, will be restarted');
          cStatuses.push({
            name: c.name,
            image: c.image,
            ready: false,
            started: true,
            restartCount: pState.restarts,
            lastState: { terminated: { exitCode: 137, reason: 'Error', finishedAt: nowIso() } },
            state: { running: { startedAt: pod.metadata.creationTimestamp } }
          });
          continue;
        }

        var readinessRes = this._evalProbe(pod, c, c.readinessProbe, listeningPorts);
        if (!readinessRes.ok) {
          this._addEvent(ns, { kind: 'Pod', name: name }, 'Warning', 'Unhealthy', 'Readiness probe failed: ' + readinessRes.reason);
          cStatuses.push({
            name: c.name,
            image: c.image,
            ready: false,
            started: true,
            restartCount: pState.restarts,
            state: { running: { startedAt: pod.metadata.creationTimestamp } }
          });
          continue;
        }

        // Healthy & Ready!
        readyCount++;
        cStatuses.push({
          name: c.name,
          image: c.image,
          ready: true,
          started: true,
          restartCount: pState.restarts,
          state: { running: { startedAt: pod.metadata.creationTimestamp } }
        });
      }

      // Ephemeral container statuses (Drill 8.6)
      var ephStatuses = [];
      if (Array.isArray(pod.spec.ephemeralContainers)) {
        for (var ei = 0; ei < pod.spec.ephemeralContainers.length; ei++) {
          var ec = pod.spec.ephemeralContainers[ei];
          ephStatuses.push({
            name: ec.name,
            image: ec.image,
            ready: false,
            restartCount: 0,
            state: { running: { startedAt: nowIso() } }
          });
        }
      }

      var allReady = (podPhase === 'Running' && readyCount === totalCount && totalCount > 0);
      pod.status = {
        phase: podPhase,
        hostIP: hostIp,
        podIP: podIp,
        qosClass: qosClass,
        startTime: pod.metadata.creationTimestamp,
        initContainerStatuses: initStatuses.length ? initStatuses : undefined,
        containerStatuses: cStatuses,
        ephemeralContainerStatuses: ephStatuses.length ? ephStatuses : undefined,
        conditions: [
          { type: 'PodScheduled', status: 'True' },
          { type: 'Initialized', status: 'True' },
          { type: 'ContainersReady', status: allReady ? 'True' : 'False' },
          { type: 'Ready', status: allReady ? 'True' : 'False' }
        ]
      };
      pod._statusText = podStatusText;
      pod._readyCount = readyCount;
      pod._totalCount = totalCount;
    }
  };

  K8sCluster.prototype._reconcileDeploymentStatuses = function () {
    var deploys = this.get('Deployment', null, '*');
    var allPods = this.get('Pod', null, '*');
    for (var i = 0; i < deploys.length; i++) {
      var deploy = deploys[i];
      var ns = deploy.metadata.namespace || 'default';
      var rss = this._getOwnedReplicaSets(deploy);
      var activeRs = rss.length > 0 ? rss[rss.length - 1] : null;
      var desired = deploy.spec.replicas !== undefined ? deploy.spec.replicas : 1;

      var totalReps = 0, readyReps = 0, updatedReps = 0;
      for (var r = 0; r < rss.length; r++) {
        var rs = rss[r];
        var rsPods = allPods.filter(function (pod) {
          return pod.metadata.namespace === ns &&
            Array.isArray(pod.metadata.ownerReferences) &&
            pod.metadata.ownerReferences.some(function (o) { return o.uid === rs.metadata.uid; });
        });
        var rsReady = rsPods.filter(function (pod) {
          return pod.status && pod.status.conditions && pod.status.conditions.some(function (c) {
            return c.type === 'Ready' && c.status === 'True';
          });
        }).length;
        rs.status = {
          replicas: rsPods.length,
          readyReplicas: rsReady,
          availableReplicas: rsReady,
          fullyLabeledReplicas: rsPods.length
        };
        totalReps += rsPods.length;
        readyReps += rsReady;
        if (activeRs && rs.metadata.uid === activeRs.metadata.uid) {
          updatedReps = rsPods.length;
        }
      }

      deploy.status = {
        observedGeneration: Number(deploy.metadata.resourceVersion || 1),
        replicas: totalReps,
        updatedReplicas: updatedReps,
        readyReplicas: readyReps,
        availableReplicas: readyReps,
        unavailableReplicas: Math.max(0, desired - readyReps),
        conditions: [
          {
            type: 'Available',
            status: readyReps >= desired && desired > 0 ? 'True' : (desired === 0 ? 'True' : 'False'),
            reason: readyReps >= desired ? 'MinimumReplicasAvailable' : 'MinimumReplicasUnavailable'
          },
          {
            type: 'Progressing',
            status: 'True',
            reason: readyReps === desired ? 'NewReplicaSetAvailable' : 'ReplicaSetUpdated'
          }
        ]
      };
    }
  };

  K8sCluster.prototype._reconcileServices = function () {
    var services = this.get('Service', null, '*');
    var allPods = this.get('Pod', null, '*');
    var epStore = this._storeFor('Endpoints');
    var esStore = this._storeFor('EndpointSlice');

    // Clear stale managed Endpoints / EndpointSlices
    epStore.clear();
    esStore.clear();

    for (var i = 0; i < services.length; i++) {
      var svc = services[i];
      var ns = svc.metadata.namespace || 'default';
      var svcName = svc.metadata.name;
      var selector = svc.spec && svc.spec.selector;
      var svcPorts = (svc.spec && svc.spec.ports) || [];

      var matchedPods = [];
      if (selector && Object.keys(selector).length > 0) {
        matchedPods = allPods.filter(function (pod) {
          return pod.metadata.namespace === ns &&
            pod.status && pod.status.phase !== 'Succeeded' && pod.status.phase !== 'Failed' &&
            matchLabels(pod.metadata.labels, selector);
        });
      }

      var readyAddrs = [];
      var notReadyAddrs = [];
      var sliceEndpoints = [];
      var slicePorts = [];

      // Resolve ports; if any targetPort is a named port, verify matching pods expose that port name (Drill 7.2!)
      var validForNamedPort = true;
      for (var pi = 0; pi < svcPorts.length; pi++) {
        var sp = svcPorts[pi];
        var tp = sp.targetPort !== undefined ? sp.targetPort : sp.port;
        var resolvedNum = typeof tp === 'number' ? tp : parseInt(tp, 10);
        if (typeof tp === 'string' && Number.isNaN(resolvedNum)) {
          // Named targetPort: look up on first matched pod's containers
          var foundPort = null;
          for (var mp = 0; mp < matchedPods.length && foundPort === null; mp++) {
            var cs = (matchedPods[mp].spec && matchedPods[mp].spec.containers) || [];
            for (var ci = 0; ci < cs.length && foundPort === null; ci++) {
              var cPorts = cs[ci].ports || [];
              for (var cpi = 0; cpi < cPorts.length; cpi++) {
                if (cPorts[cpi].name === tp) {
                  foundPort = Number(cPorts[cpi].containerPort);
                  break;
                }
              }
            }
          }
          if (foundPort === null) {
            validForNamedPort = false;
          } else {
            resolvedNum = foundPort;
          }
        }
        slicePorts.push({
          name: sp.name || '',
          port: Number.isNaN(resolvedNum) ? sp.port : resolvedNum,
          protocol: sp.protocol || 'TCP'
        });
      }

      if (validForNamedPort) {
        for (var m = 0; m < matchedPods.length; m++) {
          var pod = matchedPods[m];
          if (!pod.status || !pod.status.podIP) continue;
          var isReady = Array.isArray(pod.status.conditions) &&
            pod.status.conditions.some(function (c) { return c.type === 'Ready' && c.status === 'True'; });
          var targetRef = { kind: 'Pod', namespace: ns, name: pod.metadata.name, uid: pod.metadata.uid };
          var addrObj = { ip: pod.status.podIP, nodeName: pod.spec.nodeName, targetRef: targetRef };
          if (isReady) readyAddrs.push(addrObj);
          else notReadyAddrs.push(addrObj);

          sliceEndpoints.push({
            addresses: [pod.status.podIP],
            conditions: { ready: isReady, serving: isReady, terminating: false },
            nodeName: pod.spec.nodeName,
            targetRef: targetRef
          });
        }
      }

      // Endpoints resource
      var epSubsets = [];
      if (readyAddrs.length > 0 || notReadyAddrs.length > 0) {
        var subset = { ports: slicePorts.map(function (p) { return { name: p.name, port: p.port, protocol: p.protocol }; }) };
        if (readyAddrs.length > 0) subset.addresses = readyAddrs;
        if (notReadyAddrs.length > 0) subset.notReadyAddresses = notReadyAddrs;
        epSubsets.push(subset);
      }
      epStore.set(ns + '/' + svcName, {
        apiVersion: 'v1',
        kind: 'Endpoints',
        metadata: { name: svcName, namespace: ns, creationTimestamp: svc.metadata.creationTimestamp, uid: uuid() },
        subsets: epSubsets
      });

      // EndpointSlice resource
      var esName = svcName + '-' + shortHash(ns + '/' + svcName, 5);
      esStore.set(ns + '/' + esName, {
        apiVersion: 'discovery.k8s.io/v1',
        kind: 'EndpointSlice',
        metadata: {
          name: esName,
          namespace: ns,
          creationTimestamp: svc.metadata.creationTimestamp,
          uid: uuid(),
          labels: { 'kubernetes.io/service-name': svcName },
          ownerReferences: [{ apiVersion: 'v1', kind: 'Service', name: svcName, uid: svc.metadata.uid }]
        },
        addressType: 'IPv4',
        ports: slicePorts,
        endpoints: sliceEndpoints
      });
    }
  };

  // =========================================================================
  // NetworkPolicy Evaluation
  // =========================================================================

  K8sCluster.prototype._matchPeerItem = function (peer, pod, policyNs) {
    if (!peer) return false;
    // Empty peer object {} matches all
    if (!peer.podSelector && !peer.namespaceSelector && !peer.ipBlock) return true;

    if (peer.ipBlock) {
      var ip = (pod && pod.status && pod.status.podIP) || (pod && pod.ip);
      if (!ip) return false;
      if (!ipInCidr(ip, peer.ipBlock.cidr)) return false;
      if (Array.isArray(peer.ipBlock.except)) {
        for (var e = 0; e < peer.ipBlock.except.length; e++) {
          if (ipInCidr(ip, peer.ipBlock.except[e])) return false;
        }
      }
      return true;
    }

    if (!pod || !pod.metadata) return false;
    var podNs = pod.metadata.namespace || 'default';

    // If namespaceSelector is present, target pod's namespace labels must match
    if (peer.namespaceSelector !== undefined) {
      var nsObj = this.get('Namespace', podNs);
      var nsLabels = (nsObj && nsObj.metadata && nsObj.metadata.labels) || { 'kubernetes.io/metadata.name': podNs };
      if (!matchLabelSelector(nsLabels, peer.namespaceSelector)) return false;
    } else {
      // Without namespaceSelector, podSelector only matches pods in the same namespace as the NetworkPolicy
      if (podNs !== policyNs) return false;
    }

    if (peer.podSelector !== undefined) {
      if (!matchLabelSelector(pod.metadata.labels, peer.podSelector)) return false;
    }

    return true;
  };

  K8sCluster.prototype._matchPolicyPorts = function (rulePorts, port, protocol) {
    if (!Array.isArray(rulePorts) || rulePorts.length === 0) return true;
    var proto = String(protocol || 'TCP').toUpperCase();
    var targetPort = Number(port);
    for (var i = 0; i < rulePorts.length; i++) {
      var rp = rulePorts[i];
      var rpProto = String(rp.protocol || 'TCP').toUpperCase();
      if (rpProto !== proto) continue;
      if (rp.port === undefined || Number(rp.port) === targetPort) return true;
    }
    return false;
  };

  K8sCluster.prototype.canConnect = function (fromPodOrNs, toPodOrSvc, port, protocol) {
    var proto = String(protocol || 'TCP').toUpperCase();
    var targetPort = port !== undefined ? Number(port) : 80;

    // Normalize source
    var fromPod = null;
    if (typeof fromPodOrNs === 'string') {
      fromPod = { metadata: { name: '_probe', namespace: fromPodOrNs, labels: {} }, status: { podIP: '10.244.0.250' } };
    } else if (fromPodOrNs && fromPodOrNs.ip && !fromPodOrNs.metadata) {
      fromPod = { metadata: { name: '_external', namespace: '_external', labels: {} }, status: { podIP: fromPodOrNs.ip }, _isIpOnly: true };
    } else if (fromPodOrNs && !fromPodOrNs.metadata) {
      fromPod = { metadata: { name: '_probe', namespace: fromPodOrNs.namespace || 'default', labels: fromPodOrNs.labels || {} }, status: { podIP: fromPodOrNs.ip || '10.244.0.250' } };
    } else {
      fromPod = fromPodOrNs;
    }

    // Resolve target Service -> ready Pod(s) + targetPort
    var targetPods = [];
    var effectivePort = targetPort;
    if (toPodOrSvc && toPodOrSvc.kind === 'Service') {
      var svcNs = (toPodOrSvc.metadata && toPodOrSvc.metadata.namespace) || 'default';
      var ep = this.get('Endpoints', toPodOrSvc.metadata.name, svcNs);
      if (!ep || !ep.subsets || ep.subsets.length === 0 || !ep.subsets[0].addresses || ep.subsets[0].addresses.length === 0) {
        return { allowed: false, reason: 'Service "' + toPodOrSvc.metadata.name + '" has no ready endpoints' };
      }
      var svcPortObj = ((toPodOrSvc.spec && toPodOrSvc.spec.ports) || []).find(function (p) { return Number(p.port) === targetPort; });
      if (svcPortObj && svcPortObj.targetPort !== undefined) {
        if (typeof svcPortObj.targetPort === 'number' || /^\d+$/.test(String(svcPortObj.targetPort))) {
          effectivePort = Number(svcPortObj.targetPort);
        } else if (ep.subsets[0].ports && ep.subsets[0].ports.length > 0) {
          var epPort = ep.subsets[0].ports.find(function (p) { return p.name === svcPortObj.name || !svcPortObj.name; });
          if (epPort && epPort.port) effectivePort = Number(epPort.port);
        }
      }
      var addrs = ep.subsets[0].addresses;
      for (var a = 0; a < addrs.length; a++) {
        if (addrs[a].targetRef) {
          var pObj = this.get('Pod', addrs[a].targetRef.name, addrs[a].targetRef.namespace);
          if (pObj) targetPods.push(pObj);
        }
      }
      if (targetPods.length === 0) {
        return { allowed: false, reason: 'No ready backend pods for service' };
      }
    } else if (toPodOrSvc && toPodOrSvc.kind === 'Pod') {
      targetPods = [toPodOrSvc];
    } else if (toPodOrSvc && toPodOrSvc.namespace) {
      targetPods = [{ metadata: { name: '_target', namespace: toPodOrSvc.namespace, labels: toPodOrSvc.labels || {} }, status: { podIP: toPodOrSvc.ip || '10.244.0.251' } }];
    } else {
      return { allowed: false, reason: 'Target not found' };
    }

    // Check if target pod actually listens on effectivePort (when pod has known server image)
    var toPod = targetPods[0];
    if (toPod.spec && toPod.spec.containers) {
      var listening = this._getListeningPorts(toPod);
      if (listening.size > 0 && !listening.has(effectivePort)) {
        return { allowed: false, reason: 'Connection refused on port ' + effectivePort };
      }
    }

    // 1. Evaluate Egress policies on fromPod
    if (fromPod && !fromPod._isIpOnly && fromPod.metadata && fromPod.metadata.namespace) {
      var fromNs = fromPod.metadata.namespace;
      var fromPolicies = this.get('NetworkPolicy', null, fromNs).filter(function (np) {
        if (!matchLabelSelector(fromPod.metadata.labels, np.spec && np.spec.podSelector)) return false;
        var types = (np.spec && np.spec.policyTypes) || [];
        return types.indexOf('Egress') !== -1 || Boolean(np.spec && np.spec.egress);
      });

      if (fromPolicies.length > 0) {
        var egressAllowed = false;
        for (var fp = 0; fp < fromPolicies.length && !egressAllowed; fp++) {
          var np = fromPolicies[fp];
          var egressRules = (np.spec && np.spec.egress) || [];
          for (var er = 0; er < egressRules.length && !egressAllowed; er++) {
            var rule = egressRules[er];
            if (!this._matchPolicyPorts(rule.ports, effectivePort, proto)) continue;
            if (!Array.isArray(rule.to) || rule.to.length === 0) {
              egressAllowed = true;
              break;
            }
            for (var t = 0; t < rule.to.length; t++) {
              if (this._matchPeerItem(rule.to[t], toPod, fromNs)) {
                egressAllowed = true;
                break;
              }
            }
          }
        }
        if (!egressAllowed) {
          return { allowed: false, reason: 'Blocked by Egress NetworkPolicy in namespace "' + fromNs + '"' };
        }
      }
    }

    // 2. Evaluate Ingress policies on toPod
    if (toPod && toPod.metadata && toPod.metadata.namespace) {
      var toNs = toPod.metadata.namespace;
      var toPolicies = this.get('NetworkPolicy', null, toNs).filter(function (np) {
        if (!matchLabelSelector(toPod.metadata.labels, np.spec && np.spec.podSelector)) return false;
        var types = (np.spec && np.spec.policyTypes) || [];
        if (types.length > 0) return types.indexOf('Ingress') !== -1;
        return Boolean(np.spec && np.spec.ingress) || !(np.spec && np.spec.egress);
      });

      if (toPolicies.length > 0) {
        var ingressAllowed = false;
        for (var tp = 0; tp < toPolicies.length && !ingressAllowed; tp++) {
          var inp = toPolicies[tp];
          var ingressRules = (inp.spec && inp.spec.ingress) || [];
          for (var ir = 0; ir < ingressRules.length && !ingressAllowed; ir++) {
            var irule = ingressRules[ir];
            if (!this._matchPolicyPorts(irule.ports, effectivePort, proto)) continue;
            if (!Array.isArray(irule.from) || irule.from.length === 0) {
              ingressAllowed = true;
              break;
            }
            for (var f = 0; f < irule.from.length; f++) {
              if (this._matchPeerItem(irule.from[f], fromPod, toNs)) {
                ingressAllowed = true;
                break;
              }
            }
          }
        }
        if (!ingressAllowed) {
          return { allowed: false, reason: 'Blocked by Ingress NetworkPolicy in namespace "' + toNs + '"' };
        }
      }
    }

    return { allowed: true };
  };

  // =========================================================================
  // RBAC Evaluation (canI)
  // =========================================================================

  K8sCluster.prototype._parseSubject = function (subject) {
    if (!subject) return { kind: 'User', name: 'kubernetes-admin' };
    if (typeof subject === 'object') return subject;
    var s = String(subject).trim();
    if (s.indexOf('system:serviceaccount:') === 0) {
      var parts = s.split(':');
      return { kind: 'ServiceAccount', namespace: parts[2] || 'default', name: parts[3] || '' };
    }
    return { kind: 'User', name: s };
  };

  K8sCluster.prototype._subjectMatchesBinding = function (parsedSubj, bindingSubjects, bindingNs) {
    if (!Array.isArray(bindingSubjects)) return false;
    for (var i = 0; i < bindingSubjects.length; i++) {
      var bs = bindingSubjects[i];
      if (bs.kind === 'ServiceAccount' && parsedSubj.kind === 'ServiceAccount') {
        var bsNs = bs.namespace || bindingNs;
        if (bs.name === parsedSubj.name && bsNs === parsedSubj.namespace) return true;
      } else if (bs.kind === 'User' && parsedSubj.kind === 'User' && bs.name === parsedSubj.name) {
        return true;
      } else if (bs.kind === 'Group') {
        if (bs.name === 'system:authenticated') return true;
        if (parsedSubj.kind === 'ServiceAccount') {
          if (bs.name === 'system:serviceaccounts' || bs.name === 'system:serviceaccounts:' + parsedSubj.namespace) {
            return true;
          }
        }
      }
    }
    return false;
  };

  K8sCluster.prototype._rulesAllow = function (rules, verb, resName, apiGroup) {
    if (!Array.isArray(rules)) return false;
    var v = String(verb || '').toLowerCase();
    for (var i = 0; i < rules.length; i++) {
      var r = rules[i];
      var groups = r.apiGroups || [''];
      var resources = r.resources || [];
      var verbs = r.verbs || [];

      var groupMatch = groups.some(function (g) { return g === '*' || g === apiGroup; });
      var resMatch = resources.some(function (res) { return res === '*' || res.toLowerCase() === resName; });
      var verbMatch = verbs.some(function (vb) { return vb === '*' || vb.toLowerCase() === v; });
      if (groupMatch && resMatch && verbMatch) return true;
    }
    return false;
  };

  K8sCluster.prototype.canI = function (subject, verb, resource, ns) {
    var parsedSubj = this._parseSubject(subject);
    if (parsedSubj.kind === 'User' && (parsedSubj.name === 'kubernetes-admin' || parsedSubj.name === 'system:admin')) {
      return true;
    }
    var targetNs = ns || 'default';

    // Resolve resource plural name & apiGroup
    var rawRes = String(resource || '').toLowerCase();
    var explicitGroup = null;
    var dot = rawRes.indexOf('.');
    if (dot !== -1) {
      explicitGroup = rawRes.slice(dot + 1);
      rawRes = rawRes.slice(0, dot);
    }
    var meta = this.getResourceMeta(rawRes);
    var resPlural = meta ? meta.plural.toLowerCase() : rawRes;
    var apiGroup = explicitGroup !== null ? explicitGroup : (meta ? meta.group : '');

    // 1. Check ClusterRoleBindings
    var crbs = this.get('ClusterRoleBinding', null);
    for (var i = 0; i < crbs.length; i++) {
      var crb = crbs[i];
      if (!this._subjectMatchesBinding(parsedSubj, crb.subjects, null)) continue;
      if (crb.roleRef && crb.roleRef.kind === 'ClusterRole') {
        var cr = this.get('ClusterRole', crb.roleRef.name);
        if (cr && this._rulesAllow(cr.rules, verb, resPlural, apiGroup)) return true;
      }
    }

    // 2. Check RoleBindings in targetNs (can reference Role or ClusterRole)
    if (targetNs !== '*') {
      var rbs = this.get('RoleBinding', null, targetNs);
      for (var j = 0; j < rbs.length; j++) {
        var rb = rbs[j];
        if (!this._subjectMatchesBinding(parsedSubj, rb.subjects, targetNs)) continue;
        if (rb.roleRef) {
          var roleObj = rb.roleRef.kind === 'ClusterRole'
            ? this.get('ClusterRole', rb.roleRef.name)
            : this.get('Role', rb.roleRef.name, targetNs);
          if (roleObj && this._rulesAllow(roleObj.rules, verb, resPlural, apiGroup)) return true;
        }
      }
    }

    return false;
  };

  // =========================================================================
  // Container Runtime Helpers (for exec probes, env, mounted files)
  // =========================================================================

  K8sCluster.prototype.setContainerFile = function (podName, ns, containerName, filePath, content) {
    var targetNs = ns || 'default';
    var pod = this.get('Pod', podName, targetNs);
    if (!pod) return false;
    var cName = containerName || ((pod.spec && pod.spec.containers && pod.spec.containers[0] && pod.spec.containers[0].name) || 'app');
    var podKey = targetNs + '/' + podName;
    var rt = this._containerRuntime.get(podKey) || {};
    rt[cName] = rt[cName] || {};
    rt[cName][filePath] = content !== undefined ? String(content) : '';
    this._containerRuntime.set(podKey, rt);
    this.reconcile();
    this.emitChange();
    return true;
  };

  K8sCluster.prototype.getContainerEnv = function (pod, container) {
    var envMap = Object.create(null);
    if (!pod || !container) return envMap;
    var ns = (pod.metadata && pod.metadata.namespace) || 'default';
    if (Array.isArray(container.envFrom)) {
      for (var i = 0; i < container.envFrom.length; i++) {
        var ef = container.envFrom[i];
        var prefix = ef.prefix || '';
        if (ef.configMapRef) {
          var cm = this.get('ConfigMap', ef.configMapRef.name, ns);
          if (cm && cm.data) {
            Object.keys(cm.data).forEach(function (k) { envMap[prefix + k] = String(cm.data[k]); });
          }
        }
        if (ef.secretRef) {
          var sec = this.get('Secret', ef.secretRef.name, ns);
          if (sec && sec.data) {
            Object.keys(sec.data).forEach(function (k) { envMap[prefix + k] = decodeBase64(sec.data[k]); });
          }
        }
      }
    }
    if (Array.isArray(container.env)) {
      for (var j = 0; j < container.env.length; j++) {
        var ev = container.env[j];
        if (ev.value !== undefined) {
          envMap[ev.name] = String(ev.value);
        } else if (ev.valueFrom) {
          if (ev.valueFrom.configMapKeyRef) {
            var refCm = this.get('ConfigMap', ev.valueFrom.configMapKeyRef.name, ns);
            if (refCm && refCm.data && refCm.data[ev.valueFrom.configMapKeyRef.key] !== undefined) {
              envMap[ev.name] = String(refCm.data[ev.valueFrom.configMapKeyRef.key]);
            }
          } else if (ev.valueFrom.secretKeyRef) {
            var refSec = this.get('Secret', ev.valueFrom.secretKeyRef.name, ns);
            if (refSec && refSec.data && refSec.data[ev.valueFrom.secretKeyRef.key] !== undefined) {
              envMap[ev.name] = decodeBase64(refSec.data[ev.valueFrom.secretKeyRef.key]);
            }
          }
        }
      }
    }
    return envMap;
  };

  K8sCluster.prototype.getContainerMountFiles = function (pod, container) {
    var files = Object.create(null);
    if (!pod || !container) return files;
    var ns = (pod.metadata && pod.metadata.namespace) || 'default';
    var vols = (pod.spec && pod.spec.volumes) || [];
    var mounts = container.volumeMounts || [];
    for (var i = 0; i < mounts.length; i++) {
      var m = mounts[i];
      var base = String(m.mountPath || '').replace(/\/+$/, '');
      var vol = vols.find(function (v) { return v.name === m.name; });
      if (!vol) continue;
      if (vol.configMap) {
        var cm = this.get('ConfigMap', vol.configMap.name, ns);
        if (cm && cm.data) {
          if (Array.isArray(vol.configMap.items) && vol.configMap.items.length > 0) {
            for (var k = 0; k < vol.configMap.items.length; k++) {
              var item = vol.configMap.items[k];
              if (cm.data[item.key] !== undefined) {
                files[base + '/' + (item.path || item.key)] = String(cm.data[item.key]);
              }
            }
          } else {
            Object.keys(cm.data).forEach(function (dk) {
              files[base + '/' + dk] = String(cm.data[dk]);
            });
          }
        }
      } else if (vol.secret) {
        var sec = this.get('Secret', vol.secret.secretName, ns);
        if (sec && sec.data) {
          if (Array.isArray(vol.secret.items) && vol.secret.items.length > 0) {
            for (var sk = 0; sk < vol.secret.items.length; sk++) {
              var sItem = vol.secret.items[sk];
              if (sec.data[sItem.key] !== undefined) {
                files[base + '/' + (sItem.path || sItem.key)] = decodeBase64(sec.data[sItem.key]);
              }
            }
          } else {
            Object.keys(sec.data).forEach(function (sdk) {
              files[base + '/' + sdk] = decodeBase64(sec.data[sdk]);
            });
          }
        }
      }
    }
    var podKey = ns + '/' + pod.metadata.name;
    var rt = this._containerRuntime.get(podKey) || {};
    var cRt = rt[container.name] || {};
    Object.keys(cRt).forEach(function (p) { files[p] = cRt[p]; });
    return files;
  };

  // =========================================================================
  // Logs, Events, Explain, Metrics, Snapshot
  // =========================================================================

  K8sCluster.prototype.getLogs = function (podName, ns, opts) {
    var options = opts || {};
    var targetNs = ns || 'default';
    var pod = this.get('Pod', podName, targetNs);
    if (!pod) return null;

    var allContainers = []
      .concat((pod.spec && pod.spec.initContainers) || [])
      .concat((pod.spec && pod.spec.containers) || [])
      .concat((pod.spec && pod.spec.ephemeralContainers) || []);
    var cName = options.container || ((pod.spec && pod.spec.containers && pod.spec.containers[0] && pod.spec.containers[0].name) || '');
    var container = allContainers.find(function (c) { return c.name === cName; });
    if (!container) return null;

    var allStatuses = []
      .concat((pod.status && pod.status.initContainerStatuses) || [])
      .concat((pod.status && pod.status.containerStatuses) || [])
      .concat((pod.status && pod.status.ephemeralContainerStatuses) || []);
    var cStatus = allStatuses.find(function (s) { return s.name === cName; });

    if (options.previous) {
      if (!cStatus || (!cStatus.restartCount && !cStatus.lastState)) {
        return null;
      }
      if (cStatus._lastLog !== undefined) return cStatus._lastLog;
    }

    var text = '';
    var img = String(container.image || '').toLowerCase();
    var cmd = getCommandString(container);
    var podKey = targetNs + '/' + podName;
    var rt = this._containerRuntime.get(podKey) || {};
    var cFiles = rt[cName] || {};

    if (cFiles['__stdout__']) {
      text = cFiles['__stdout__'];
    } else if (cStatus && cStatus._lastLog) {
      text = cStatus._lastLog;
    } else if ((pod.spec && pod.spec.ephemeralContainers || []).some(function (e) { return e.name === cName; })) {
      // Ephemeral debug container output (Drill 8.6)
      var mainImg = ((pod.spec.containers && pod.spec.containers[0] && pod.spec.containers[0].image) || 'pause');
      var procName = mainImg.indexOf('pause') !== -1 ? '/pause' : (mainImg.split(':')[0] || 'app');
      text = 'PID   USER     TIME  COMMAND\n' +
             '    1 root      0:00 ' + procName + '\n' +
             '    7 root      0:00 ' + (cmd || 'sh') + '\n';
    } else if (/ERROR\s+code=/.test(cmd)) {
      // Drill mock-10 noisy pod
      var lines = [];
      for (var i = 1; i <= 55; i++) {
        lines.push('line ' + i);
        if (i % 5 === 0) lines.push('ERROR code=' + i);
      }
      text = lines.join('\n') + '\n';
    } else if (/bpi\(200\)/.test(cmd)) {
      // Drill mock-2 pi pod
      text = '3.14159265358979323846264338327950288419716939937510582097494459230781640628620899862803482534211706798214808651328230664709384460955058223172535940812848111745028410270193852110555964462294895493038196\n';
    } else if (/tail\s+-[fF].*access\.log/.test(cmd) || /tail\s+-[fF].*app\.log/.test(cmd)) {
      var ts = new Date().toUTCString();
      text = '127.0.0.1 - - [' + ts + '] "GET / HTTP/1.1" 200 615 "-" "Wget"\n' +
             '10.244.0.1 - - [' + ts + '] "GET / HTTP/1.1" 200 615 "-" "kube-probe/1.37"\n';
    } else if (/while true; do date/.test(cmd) || /\bdate\b/.test(cmd)) {
      text = new Date().toUTCString() + '\n';
    } else if (/nslookup/.test(cmd) && /waiting/.test(cmd)) {
      text = 'waiting\nwaiting\n';
    } else if (img.indexOf('nginx') !== -1 || img.indexOf('httpd') !== -1) {
      var dts = new Date().toUTCString();
      text = '/docker-entrypoint.sh: Configuration complete; ready for start up\n' +
             '10.244.0.1 - - [' + dts + '] "GET / HTTP/1.1" 200 615 "-" "kube-probe/1.37"\n' +
             '10.244.0.5 - - [' + dts + '] "GET / HTTP/1.1" 200 615 "-" "curl/8.5.0"\n';
    } else if (img.indexOf('coredns') !== -1) {
      text = '.:53\n[INFO] plugin/reload: Running configuration SHA512 = 591cf328\nCoreDNS-1.11.3\n';
    } else {
      text = '';
    }

    if (options.tail && text) {
      var arr = text.replace(/\n$/, '').split('\n');
      text = arr.slice(-Number(options.tail)).join('\n') + '\n';
    }
    return text;
  };

  K8sCluster.prototype.getEvents = function (ns, objName) {
    var targetNs = ns || 'default';
    return this.events.filter(function (ev) {
      if (targetNs !== '*' && ev.metadata.namespace !== targetNs) return false;
      if (objName && (!ev.involvedObject || ev.involvedObject.name !== objName)) return false;
      return true;
    }).slice();
  };

  K8sCluster.prototype.explain = function (dottedPath) {
    var raw = String(dottedPath || '').trim();
    if (!raw) return 'error: You must specify the type of resource to explain';
    var key = raw.toLowerCase();
    // Normalize aliases (po -> pod, deploy -> deployment, etc.)
    var parts = key.split('.');
    var firstKind = this.normalizeKind(parts[0]);
    if (firstKind) {
      parts[0] = firstKind.toLowerCase();
    }
    var normalizedKey = parts.join('.');
    var doc = EXPLAIN_DOCS[normalizedKey] || EXPLAIN_DOCS[key];
    if (doc) {
      return 'KIND:       ' + doc.kind + '\n' +
             'VERSION:    ' + doc.version + '\n\n' +
             'FIELD: ' + doc.field + '\n\n' +
             'DESCRIPTION:\n    ' + doc.desc + '\n';
    }
    var kindName = firstKind || parts[0];
    var meta = this.getResourceMeta(kindName);
    if (meta) {
      return 'KIND:       ' + meta.kind + '\n' +
             'VERSION:    ' + meta.apiVersion + '\n\n' +
             'FIELD: ' + (parts[parts.length - 1]) + ' <Object>\n\n' +
             'DESCRIPTION:\n    Field "' + raw + '" on ' + meta.kind + ' (' + meta.apiVersion + ').\n';
    }
    return 'error: couldn\'t find resource for "' + dottedPath + '"';
  };

  K8sCluster.prototype.getMetrics = function () {
    var pods = this.get('Pod', null, '*');
    var nodes = this.get('Node', null);
    var nodeUsage = Object.create(null);
    for (var n = 0; n < nodes.length; n++) {
      nodeUsage[nodes[n].metadata.name] = { cpuMillis: 120, memMi: 420 };
    }
    var podMetrics = [];
    for (var i = 0; i < pods.length; i++) {
      var p = pods[i];
      if (!p.status || p.status.phase !== 'Running') continue;
      var cpu = 2, mem = 8;
      var cs = (p.spec && p.spec.containers) || [];
      for (var c = 0; c < cs.length; c++) {
        var img = String(cs[c].image || '').toLowerCase();
        var req = (cs[c].resources && cs[c].resources.requests) || {};
        cpu += Math.max(1, Math.round(parseCpu(req.cpu) * 0.2));
        if (img.indexOf('coredns') !== -1) mem += 18;
        else if (img.indexOf('python') !== -1) mem += 42;
        else if (img.indexOf('nginx') !== -1 || img.indexOf('httpd') !== -1) mem += 12;
        else if (img.indexOf('redis') !== -1) mem += 24;
        else mem += 4;
      }
      podMetrics.push({
        namespace: p.metadata.namespace,
        name: p.metadata.name,
        cpuMillis: cpu,
        memMi: mem,
        nodeName: p.spec.nodeName || 'ckad'
      });
      if (p.spec.nodeName && nodeUsage[p.spec.nodeName]) {
        nodeUsage[p.spec.nodeName].cpuMillis += cpu;
        nodeUsage[p.spec.nodeName].memMi += mem;
      }
    }
    var nodeMetrics = nodes.map(function (nd) {
      var u = nodeUsage[nd.metadata.name] || { cpuMillis: 100, memMi: 400 };
      return {
        name: nd.metadata.name,
        cpuMillis: u.cpuMillis,
        cpuPct: Math.min(100, Math.round((u.cpuMillis / 2000) * 100)),
        memMi: u.memMi,
        memPct: Math.min(100, Math.round((u.memMi / 3072) * 100))
      };
    });
    return { pods: podMetrics, nodes: nodeMetrics };
  };

  K8sCluster.prototype.getSnapshot = function () {
    return {
      nodes: this.get('Node', null),
      namespaces: this.get('Namespace', null),
      pods: this.get('Pod', null, '*'),
      deployments: this.get('Deployment', null, '*'),
      replicasets: this.get('ReplicaSet', null, '*'),
      daemonsets: this.get('DaemonSet', null, '*'),
      statefulsets: this.get('StatefulSet', null, '*'),
      jobs: this.get('Job', null, '*'),
      cronjobs: this.get('CronJob', null, '*'),
      services: this.get('Service', null, '*'),
      endpoints: this.get('Endpoints', null, '*'),
      endpointslices: this.get('EndpointSlice', null, '*'),
      ingresses: this.get('Ingress', null, '*'),
      ingressclasses: this.get('IngressClass', null),
      gateways: this.get('Gateway', null, '*'),
      httproutes: this.get('HTTPRoute', null, '*'),
      networkpolicies: this.get('NetworkPolicy', null, '*'),
      configmaps: this.get('ConfigMap', null, '*'),
      secrets: this.get('Secret', null, '*'),
      pvs: this.get('PersistentVolume', null),
      pvcs: this.get('PersistentVolumeClaim', null, '*'),
      serviceaccounts: this.get('ServiceAccount', null, '*'),
      roles: this.get('Role', null, '*'),
      rolebindings: this.get('RoleBinding', null, '*'),
      clusterroles: this.get('ClusterRole', null),
      clusterrolebindings: this.get('ClusterRoleBinding', null),
      resourcequotas: this.get('ResourceQuota', null, '*'),
      limitranges: this.get('LimitRange', null, '*'),
      crds: this.get('CustomResourceDefinition', null),
      events: this.events.slice(),
      helmReleases: Array.from(this.helm.releases.values()),
      dockerImages: Array.from(this.docker.images.values()),
      vfsFiles: this.vfs.listAllFiles()
    };
  };

  var api = {
    API_RESOURCES: API_RESOURCES,
    normalizeKind: normalizeKind,
    K8sCluster: K8sCluster,
    parseCpu: parseCpu,
    parseBytes: parseBytes,
    matchLabels: matchLabels,
    matchLabelSelector: matchLabelSelector,
    encodeBase64: encodeBase64,
    decodeBase64: decodeBase64
  };

  CKAD.k8s = api;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
