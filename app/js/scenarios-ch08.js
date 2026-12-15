(function (global) {
  'use strict';

  var CKAD = (global.CKAD = global.CKAD || {});
  var scenarios = CKAD.scenarios;
  var stateMap = new WeakMap();

  function setState(cluster, key, val) {
    var st = stateMap.get(cluster);
    if (!st) {
      st = {};
      stateMap.set(cluster, st);
    }
    st[key] = val;
  }

  function getState(cluster, key) {
    if (cluster && cluster.isRealCluster) {
      throw new scenarios.ManualCheck('Compares with the starting state, which only the sandbox records');
    }
    var st = stateMap.get(cluster);
    return st ? st[key] : undefined;
  }

  function ensureNs(cluster, name) {
    if (!cluster.get('Namespace', name)) {
      cluster.apply({
        apiVersion: 'v1',
        kind: 'Namespace',
        metadata: { name: name }
      });
    }
  }

  function getContainers(resource) {
    if (!resource) return [];
    var spec = resource.spec || {};
    if (spec.template && spec.template.spec) spec = spec.template.spec;
    return Array.isArray(spec.containers) ? spec.containers : [];
  }

  function isPodRunning(pod) {
    return Boolean(pod && pod.status && pod.status.phase === 'Running');
  }

  function isPodReady(pod) {
    if (!isPodRunning(pod)) return false;
    var cs = pod.status && pod.status.containerStatuses;
    if (Array.isArray(cs) && cs.length > 0) {
      return cs.every(function (c) { return c && c.ready === true; });
    }
    return true;
  }

  function getReadyEndpointsCount(cluster, svcName, ns) {
    var slices = cluster.get('EndpointSlice', null, ns) || [];
    var matching = slices.filter(function (es) {
      var labels = (es.metadata && es.metadata.labels) || {};
      return labels['kubernetes.io/service-name'] === svcName;
    });
    if (matching.length > 0) {
      var count = 0;
      matching.forEach(function (es) {
        (es.endpoints || []).forEach(function (ep) {
          if (!ep.conditions || ep.conditions.ready !== false) {
            count += 1;
          }
        });
      });
      return count;
    }
    var ep = cluster.get('Endpoints', svcName, ns);
    if (ep && Array.isArray(ep.subsets)) {
      var total = 0;
      ep.subsets.forEach(function (s) {
        total += (s.addresses || []).length;
      });
      return total;
    }
    return 0;
  }

  function parseCpuMillicores(val) {
    if (val === undefined || val === null) return 0;
    var s = String(val).trim();
    if (/m$/.test(s)) return parseFloat(s.slice(0, -1));
    return parseFloat(s) * 1000;
  }

  function parseMemoryBytes(val) {
    if (val === undefined || val === null) return 0;
    var s = String(val).trim();
    var m = s.match(/^(\d+(?:\.\d+)?)(Ki|Mi|Gi|Ti|K|M|G|T)?$/i);
    if (!m) return parseFloat(s) || 0;
    var n = parseFloat(m[1]);
    var unit = m[2] || '';
    var mult = {
      Ki: 1024,
      Mi: 1024 * 1024,
      Gi: 1024 * 1024 * 1024,
      Ti: 1024 * 1024 * 1024 * 1024,
      K: 1000,
      M: 1000 * 1000,
      G: 1000 * 1000 * 1000,
      T: 1000 * 1000 * 1000 * 1000
    };
    return n * (mult[unit] || 1);
  }

  function seedHungryPod(cluster) {
    ensureNs(cluster, 'debug-a');
    cluster.apply({
      apiVersion: 'v1',
      kind: 'Pod',
      metadata: { name: 'hungry', namespace: 'debug-a' },
      spec: {
        containers: [
          {
            name: 'app',
            image: 'nginx',
            resources: {
              requests: { cpu: '64', memory: '1Gi' }
            }
          }
        ]
      }
    });
  }

  function seedCrasherPod(cluster) {
    ensureNs(cluster, 'debug-a');
    cluster.apply({
      apiVersion: 'v1',
      kind: 'Pod',
      metadata: { name: 'crasher', namespace: 'debug-a' },
      spec: {
        containers: [
          {
            name: 'app',
            image: 'busybox:1.36',
            command: ['sh', '-c', "echo starting; echo 'FATAL: missing env DB_HOST' >&2; exit 3"]
          }
        ]
      }
    });
  }

  // 8.1 Pod stuck in Pending
  scenarios.register('8.1', {
    setup: function (cluster) {
      seedHungryPod(cluster);
    },
    checks: [
      {
        label: '/opt/course/8.1/reason.txt contains FailedScheduling',
        test: function (cluster) {
          var txt = cluster.vfs.readFile('/opt/course/8.1/reason.txt');
          return typeof txt === 'string' && txt.indexOf('FailedScheduling') !== -1;
        }
      },
      {
        label: 'Pod hungry in debug-a is Running and Ready',
        test: function (cluster) {
          var pod = cluster.get('Pod', 'hungry', 'debug-a');
          return isPodReady(pod);
        }
      },
      {
        label: 'Pod hungry requests 100m CPU',
        test: function (cluster) {
          var pod = cluster.get('Pod', 'hungry', 'debug-a');
          var c = getContainers(pod)[0];
          var cpuReq = c && c.resources && c.resources.requests && c.resources.requests.cpu;
          return parseCpuMillicores(cpuReq) === 100;
        }
      }
    ]
  });

  // 8.2 ImagePullBackOff
  scenarios.register('8.2', {
    setup: function (cluster) {
      ensureNs(cluster, 'debug-b');
      cluster.apply({
        apiVersion: 'apps/v1',
        kind: 'Deployment',
        metadata: { name: 'shop', namespace: 'debug-b' },
        spec: {
          replicas: 2,
          selector: { matchLabels: { app: 'shop' } },
          template: {
            metadata: { labels: { app: 'shop' } },
            spec: {
              containers: [{ name: 'nginx', image: 'nginx:1.27-alpne' }]
            }
          }
        }
      });
    },
    checks: [
      {
        label: 'Deployment shop in debug-b uses valid nginx:1.27-alpine image',
        test: function (cluster) {
          var dep = cluster.get('Deployment', 'shop', 'debug-b');
          var c = getContainers(dep)[0];
          if (!c) return false;
          var img = String(c.image || '');
          return img.indexOf('alpne') === -1 && img.indexOf('nginx') === 0;
        }
      },
      {
        label: 'Deployment shop in debug-b has 2/2 ready replicas',
        test: function (cluster) {
          var dep = cluster.get('Deployment', 'shop', 'debug-b');
          return Boolean(dep && dep.status && dep.status.readyReplicas === 2);
        }
      }
    ]
  });

  // 8.3 CrashLoopBackOff: read the previous container's logs
  scenarios.register('8.3', {
    setup: function (cluster) {
      seedCrasherPod(cluster);
    },
    checks: [
      {
        label: '/opt/course/8.3/error.txt contains the FATAL error line from crasher',
        test: function (cluster) {
          var txt = cluster.vfs.readFile('/opt/course/8.3/error.txt');
          return typeof txt === 'string' && txt.indexOf('FATAL: missing env DB_HOST') !== -1;
        }
      },
      {
        label: '/opt/course/8.3/exit.txt contains exit code 3',
        test: function (cluster) {
          var txt = cluster.vfs.readFile('/opt/course/8.3/exit.txt');
          return typeof txt === 'string' && txt.trim() === '3';
        }
      }
    ]
  });

  // 8.4 Service with no endpoints
  scenarios.register('8.4', {
    setup: function (cluster) {
      ensureNs(cluster, 'debug-c');
      cluster.apply({
        apiVersion: 'apps/v1',
        kind: 'Deployment',
        metadata: { name: 'api', namespace: 'debug-c' },
        spec: {
          replicas: 2,
          selector: { matchLabels: { app: 'api' } },
          template: {
            metadata: { labels: { app: 'api', tier: 'backend' } },
            spec: {
              containers: [
                { name: 'app', image: 'nginx', ports: [{ containerPort: 80 }] }
              ]
            }
          }
        }
      });
      cluster.apply({
        apiVersion: 'v1',
        kind: 'Service',
        metadata: { name: 'api', namespace: 'debug-c' },
        spec: {
          selector: { app: 'api-server' },
          ports: [{ port: 8080, targetPort: 8080 }]
        }
      });
    },
    checks: [
      {
        label: 'Deployment api in debug-c remains untouched with 2 ready replicas',
        test: function (cluster) {
          var dep = cluster.get('Deployment', 'api', 'debug-c');
          if (!dep || !dep.status || dep.status.readyReplicas !== 2) return false;
          var lbls = (dep.spec && dep.spec.template && dep.spec.template.metadata && dep.spec.template.metadata.labels) || {};
          return lbls.app === 'api' && lbls.tier === 'backend';
        }
      },
      {
        label: 'Service api selector fixed to app=api and targetPort fixed to 80',
        test: function (cluster) {
          var svc = cluster.get('Service', 'api', 'debug-c');
          if (!svc || !svc.spec || !svc.spec.selector) return false;
          var selOk = svc.spec.selector.app === 'api';
          var portOk = Array.isArray(svc.spec.ports) && svc.spec.ports.some(function (p) {
            return Number(p.port) === 8080 && Number(p.targetPort) === 80;
          });
          return selOk && portOk;
        }
      },
      {
        label: 'Service api has 2 ready endpoints',
        test: function (cluster) {
          return getReadyEndpointsCount(cluster, 'api', 'debug-c') === 2;
        }
      }
    ]
  });

  // 8.5 Fix a manifest that uses removed APIs
  scenarios.register('8.5', {
    setup: function (cluster) {
      cluster.vfs.mkdir('/opt/course/8.5');
      cluster.vfs.writeFile(
        '/opt/course/8.5/legacy.yaml',
        [
          'apiVersion: extensions/v1beta1',
          'kind: Deployment',
          'metadata:',
          '  name: legacy',
          '  namespace: debug-d',
          'spec:',
          '  replicas: 1',
          '  template:',
          '    metadata:',
          '      labels:',
          '        app: legacy',
          '    spec:',
          '      containers:',
          '      - name: web',
          '        image: nginx',
          ''
        ].join('\n')
      );
    },
    checks: [
      {
        label: 'Namespace debug-d exists',
        test: function (cluster) {
          return Boolean(cluster.get('Namespace', 'debug-d'));
        }
      },
      {
        label: 'Deployment legacy uses apps/v1 with spec.selector and 1/1 ready pod',
        test: function (cluster) {
          var dep = cluster.get('Deployment', 'legacy', 'debug-d');
          if (!dep) return false;
          var apiOk = dep.apiVersion === 'apps/v1';
          var selOk = dep.spec && dep.spec.selector && dep.spec.selector.matchLabels &&
            dep.spec.selector.matchLabels.app === 'legacy';
          var readyOk = dep.status && dep.status.readyReplicas >= 1;
          return Boolean(apiOk && selOk && readyOk);
        }
      }
    ]
  });

  // 8.6 Debug a distroless pod with an ephemeral container
  scenarios.register('8.6', {
    setup: function (cluster) {
      ensureNs(cluster, 'debug-e');
      cluster.apply({
        apiVersion: 'v1',
        kind: 'Pod',
        metadata: { name: 'distroless', namespace: 'debug-e' },
        spec: {
          containers: [{ name: 'distroless', image: 'registry.k8s.io/pause:3.10' }]
        }
      });
    },
    checks: [
      {
        label: 'Pod distroless has an ephemeral busybox container targeting distroless',
        test: function (cluster) {
          var pod = cluster.get('Pod', 'distroless', 'debug-e');
          var eph = (pod && pod.spec && pod.spec.ephemeralContainers) || [];
          return eph.some(function (ec) {
            return String(ec.image || '').indexOf('busybox') !== -1 &&
              (!ec.targetContainerName || ec.targetContainerName === 'distroless');
          });
        }
      },
      {
        label: '/opt/course/8.6/ps.txt exists and includes the /pause process',
        test: function (cluster) {
          var txt = cluster.vfs.readFile('/opt/course/8.6/ps.txt');
          return typeof txt === 'string' && txt.indexOf('pause') !== -1;
        }
      }
    ]
  });

  // 8.7 Readiness probe keeps a pod out of the Service
  scenarios.register('8.7', {
    setup: function (cluster) {
      ensureNs(cluster, 'debug-e');
      cluster.apply({
        apiVersion: 'v1',
        kind: 'Pod',
        metadata: {
          name: 'nginx-debug-pod',
          namespace: 'debug-e',
          labels: { app: 'nginx-debug' }
        },
        spec: {
          containers: [
            {
              name: 'nginx',
              image: 'nginx',
              ports: [{ containerPort: 80 }],
              readinessProbe: {
                exec: { command: ['cat', '/tmp/ready'] },
                periodSeconds: 5
              }
            }
          ]
        }
      });
      cluster.apply({
        apiVersion: 'v1',
        kind: 'Service',
        metadata: { name: 'nginx-debug-svc', namespace: 'debug-e' },
        spec: {
          selector: { app: 'nginx-debug' },
          ports: [{ port: 80, targetPort: 80 }]
        }
      });
      var pod = cluster.get('Pod', 'nginx-debug-pod', 'debug-e');
      setState(cluster, '8.7-uid', pod && pod.metadata && pod.metadata.uid);
    },
    checks: [
      {
        label: 'Pod nginx-debug-pod was not recreated and preserves its readinessProbe',
        test: function (cluster) {
          var pod = cluster.get('Pod', 'nginx-debug-pod', 'debug-e');
          if (!pod) return false;
          var initialUid = getState(cluster, '8.7-uid');
          if (initialUid && pod.metadata && pod.metadata.uid && pod.metadata.uid !== initialUid) {
            return false;
          }
          var c = getContainers(pod)[0];
          var cmd = c && c.readinessProbe && c.readinessProbe.exec && c.readinessProbe.exec.command;
          return Array.isArray(cmd) && cmd.join(' ').indexOf('/tmp/ready') !== -1;
        }
      },
      {
        label: 'Pod nginx-debug-pod is Ready (1/1)',
        test: function (cluster) {
          var pod = cluster.get('Pod', 'nginx-debug-pod', 'debug-e');
          return isPodReady(pod);
        }
      },
      {
        label: 'Service nginx-debug-svc has 1 ready endpoint',
        test: function (cluster) {
          return getReadyEndpointsCount(cluster, 'nginx-debug-svc', 'debug-e') >= 1;
        }
      }
    ]
  });

  // 8.8 Find the pod using the most memory
  scenarios.register('8.8', {
    setup: function (cluster) {
      ensureNs(cluster, 'debug-a');
      cluster.apply({
        apiVersion: 'v1',
        kind: 'Pod',
        metadata: { name: 'mem-heavy', namespace: 'debug-a' },
        spec: {
          containers: [
            {
              name: 'worker',
              image: 'python:3.12-slim',
              resources: {
                requests: { cpu: '100m', memory: '512Mi' },
                limits: { cpu: '200m', memory: '768Mi' }
              }
            }
          ]
        }
      });
    },
    checks: [
      {
        label: '/opt/course/8.8/top.txt exists with <namespace>/<pod> format',
        test: function (cluster) {
          var txt = cluster.vfs.readFile('/opt/course/8.8/top.txt');
          if (typeof txt !== 'string') return false;
          return /^[^\s/]+\/[^\s/]+$/.test(txt.trim());
        }
      },
      {
        label: '/opt/course/8.8/top.txt identifies the highest-memory pod across all namespaces',
        test: function (cluster) {
          var txt = cluster.vfs.readFile('/opt/course/8.8/top.txt');
          if (typeof txt !== 'string') return false;
          var answer = txt.trim();
          var candidates = [];
          if (typeof cluster.getMetrics === 'function') {
            var m = cluster.getMetrics();
            if (m && Array.isArray(m.pods) && m.pods.length > 0) {
              var sortedM = m.pods.slice().sort(function (a, b) { return (b.memMi || 0) - (a.memMi || 0); });
              candidates.push(sortedM[0].namespace + '/' + sortedM[0].name);
            }
          }
          var pods = cluster.get('Pod', null, '*') || [];
          var best = null;
          var bestBytes = -1;
          pods.forEach(function (p) {
            if (!isPodRunning(p)) return;
            var memBytes = 0;
            getContainers(p).forEach(function (c) {
              var lim = c.resources && c.resources.limits && c.resources.limits.memory;
              var req = c.resources && c.resources.requests && c.resources.requests.memory;
              memBytes += parseMemoryBytes(lim || req || '32Mi');
            });
            if (memBytes > bestBytes) {
              bestBytes = memBytes;
              best = p.metadata.namespace + '/' + p.metadata.name;
            }
          });
          if (best) candidates.push(best);
          return candidates.indexOf(answer) !== -1;
        }
      }
    ]
  });

  // 8.9 Events, sorted
  scenarios.register('8.9', {
    setup: function (cluster) {
      seedHungryPod(cluster);
      seedCrasherPod(cluster);
    },
    checks: [
      {
        label: '/opt/course/8.9/warnings.txt exists and contains debug-a Warning events',
        test: function (cluster) {
          var txt = cluster.vfs.readFile('/opt/course/8.9/warnings.txt');
          if (typeof txt !== 'string' || !txt.trim()) return false;
          var hasWarning = txt.indexOf('FailedScheduling') !== -1 ||
            txt.indexOf('BackOff') !== -1 ||
            txt.indexOf('Warning') !== -1;
          var hasNormal = /\bNormal\b/.test(txt);
          return hasWarning && !hasNormal;
        }
      }
    ]
  });

  // 8.10 DNS and connectivity tests from inside a pod
  scenarios.register('8.10', {
    setup: function (cluster) {
      ensureNs(cluster, 'debug-c');
      cluster.apply({
        apiVersion: 'apps/v1',
        kind: 'Deployment',
        metadata: { name: 'api', namespace: 'debug-c' },
        spec: {
          replicas: 2,
          selector: { matchLabels: { app: 'api' } },
          template: {
            metadata: { labels: { app: 'api', tier: 'backend' } },
            spec: {
              containers: [
                { name: 'app', image: 'nginx', ports: [{ containerPort: 80 }] }
              ]
            }
          }
        }
      });
      cluster.apply({
        apiVersion: 'v1',
        kind: 'Service',
        metadata: { name: 'api', namespace: 'debug-c' },
        spec: {
          selector: { app: 'api' },
          ports: [{ port: 8080, targetPort: 80 }]
        }
      });
      cluster.reconcile();
      var evs = typeof cluster.getEvents === 'function' ? (cluster.getEvents('debug-c') || []) : [];
      setState(cluster, '8.10-events', evs.length);
      setState(cluster, '8.10-rv', cluster._rvCounter || 0);
    },
    checks: [
      {
        label: 'Service api in debug-c has 2 ready endpoints on port 8080 -> 80',
        test: function (cluster) {
          var svc = cluster.get('Service', 'api', 'debug-c');
          return Boolean(svc && getReadyEndpointsCount(cluster, 'api', 'debug-c') === 2);
        }
      },
      {
        label: 'DNS & TCP connectivity test pod ran inside namespace debug-c',
        test: function (cluster) {
          var pods = (cluster.get('Pod', null, 'debug-c') || []).filter(function (p) {
            return p.metadata && p.metadata.name.indexOf('api-') !== 0;
          });
          var evs = typeof cluster.getEvents === 'function' ? (cluster.getEvents('debug-c') || []) : [];
          var initialCount = getState(cluster, '8.10-events') || 0;
          var initialRv = getState(cluster, '8.10-rv') || 0;
          return pods.length > 0 || evs.length > initialCount || (cluster._rvCounter || 0) > initialRv;
        }
      }
    ]
  });

  // 8.11 Liveness probe kills a healthy app
  scenarios.register('8.11', {
    setup: function (cluster) {
      ensureNs(cluster, 'debug-f');
      cluster.apply({
        apiVersion: 'apps/v1',
        kind: 'Deployment',
        metadata: { name: 'igottrouble', namespace: 'debug-f' },
        spec: {
          replicas: 1,
          selector: { matchLabels: { app: 'igottrouble' } },
          template: {
            metadata: { labels: { app: 'igottrouble' } },
            spec: {
              containers: [
                {
                  name: 'web',
                  image: 'nginx',
                  livenessProbe: {
                    httpGet: { path: '/healthz', port: 80 },
                    initialDelaySeconds: 2,
                    periodSeconds: 3,
                    failureThreshold: 1
                  }
                }
              ]
            }
          }
        }
      });
    },
    checks: [
      {
        label: 'Deployment igottrouble in debug-f retains HTTP livenessProbe on port 80',
        test: function (cluster) {
          var dep = cluster.get('Deployment', 'igottrouble', 'debug-f');
          var c = getContainers(dep)[0];
          var lp = c && c.livenessProbe;
          return Boolean(lp && lp.httpGet && Number(lp.httpGet.port) === 80);
        }
      },
      {
        label: 'livenessProbe httpGet path is fixed (e.g. / instead of /healthz)',
        test: function (cluster) {
          var dep = cluster.get('Deployment', 'igottrouble', 'debug-f');
          var c = getContainers(dep)[0];
          var lp = c && c.livenessProbe;
          return Boolean(lp && lp.httpGet && lp.httpGet.path && lp.httpGet.path !== '/healthz');
        }
      },
      {
        label: 'Pod for igottrouble is Running and Ready without probe restarts',
        test: function (cluster) {
          var dep = cluster.get('Deployment', 'igottrouble', 'debug-f');
          return Boolean(dep && dep.status && dep.status.readyReplicas >= 1);
        }
      }
    ]
  });
})(typeof window !== 'undefined' ? window : globalThis);
