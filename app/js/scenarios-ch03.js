(function (global) {
  'use strict';

  var CKAD = (global.CKAD = global.CKAD || {});
  var S = CKAD.scenarios;

  var TICKER_PY = [
    '#!/usr/bin/env python3',
    'import socket, time',
    'while True:',
    '    with open("/data/ticks.out", "a") as f:',
    '        f.write(time.strftime("%Y-%m-%d %H:%M:%S") + " " + socket.gethostname() + "\\n")',
    '    time.sleep(5)',
    ''
  ].join('\n');

  var TICKER_DOCKERFILE = [
    'FROM docker.io/library/python:3.12-slim',
    'RUN mkdir -p /data',
    'COPY ticker.py /app/ticker.py',
    'CMD ["python", "/app/ticker.py"]',
    ''
  ].join('\n');

  function ensureNs(cluster, name) {
    if (!cluster.get('Namespace', name)) {
      cluster.apply({
        apiVersion: 'v1',
        kind: 'Namespace',
        metadata: { name: name }
      });
    }
  }

  function findContainer(list, name) {
    if (!Array.isArray(list)) return null;
    for (var i = 0; i < list.length; i++) {
      if (list[i].name === name) return list[i];
    }
    return null;
  }

  function cmdString(container) {
    var parts = [];
    if (Array.isArray(container.command)) parts = parts.concat(container.command);
    if (Array.isArray(container.args)) parts = parts.concat(container.args);
    return parts.join(' ');
  }

  function isPodReady(pod) {
    if (!pod || !pod.status || pod.status.phase !== 'Running') return false;
    var cs = pod.status.containerStatuses || [];
    if (cs.length === 0) return false;
    return cs.every(function (c) {
      return c.ready === true;
    });
  }

  function getDockerImage(cluster, ref) {
    if (!cluster.docker || !cluster.docker.images) return null;
    if (cluster.docker.images instanceof Map) {
      return cluster.docker.images.get(ref) || null;
    }
    return cluster.docker.images[ref] || null;
  }

  function seedTickerImage(cluster) {
    cluster.vfs.mkdir('/opt/course/3.1');
    cluster.vfs.writeFile('/opt/course/3.1/ticker.py', TICKER_PY);
    cluster.vfs.writeFile('/opt/course/3.1/Dockerfile', TICKER_DOCKERFILE);
    if (cluster.docker && typeof cluster.docker.build === 'function') {
      cluster.docker.build('/opt/course/3.1', 'ticker:v1');
    }
  }

  function seedProbedWeb(cluster) {
    ensureNs(cluster, 'build-c');
    cluster.apply({
      apiVersion: 'v1',
      kind: 'Pod',
      metadata: { name: 'probed-web', namespace: 'build-c' },
      spec: {
        containers: [
          {
            name: 'probed-web',
            image: 'nginx:1.27',
            ports: [{ containerPort: 80 }],
            readinessProbe: {
              httpGet: { path: '/', port: 80 },
              initialDelaySeconds: 3,
              periodSeconds: 5
            },
            livenessProbe: {
              httpGet: { path: '/', port: 80 },
              initialDelaySeconds: 10,
              periodSeconds: 10,
              failureThreshold: 3
            }
          }
        ]
      }
    }, 'build-c');
  }

  // 3.1 Write a Dockerfile and build an image
  S.register('3.1', {
    setup: function (cluster) {
      cluster.vfs.mkdir('/opt/course/3.1');
      cluster.vfs.writeFile('/opt/course/3.1/ticker.py', TICKER_PY);
    },
    checks: [
      {
        label: '/opt/course/3.1/Dockerfile exists',
        test: function (cluster) {
          return cluster.vfs.exists('/opt/course/3.1/Dockerfile')
            ? true
            : { pass: false, detail: '/opt/course/3.1/Dockerfile not found' };
        }
      },
      {
        label: 'Dockerfile uses python:3.12-slim, creates /data, copies ticker.py to /app/ticker.py, runs python /app/ticker.py',
        test: function (cluster) {
          if (!cluster.vfs.exists('/opt/course/3.1/Dockerfile')) return false;
          var df = cluster.vfs.readFile('/opt/course/3.1/Dockerfile') || '';
          var hasFrom = /^\s*FROM\s+(?:docker\.io\/library\/)?python:3\.12-slim\b/im.test(df);
          var hasData = /\/data\b/.test(df);
          var hasCopy = /^\s*COPY\s+.*ticker\.py\s+\/app\/ticker\.py/im.test(df);
          var hasCmd = /(CMD|ENTRYPOINT).*python.*\/app\/ticker\.py/i.test(df);
          if (!hasFrom) return { pass: false, detail: 'Missing FROM python:3.12-slim' };
          if (!hasData) return { pass: false, detail: 'Dockerfile should create /data' };
          if (!hasCopy) return { pass: false, detail: 'Dockerfile should COPY ticker.py /app/ticker.py' };
          if (!hasCmd) return { pass: false, detail: 'Dockerfile should run python /app/ticker.py' };
          return true;
        }
      },
      {
        label: 'Docker image ticker:v1 is built',
        test: function (cluster) {
          var img = getDockerImage(cluster, 'ticker:v1');
          return img ? true : { pass: false, detail: 'Image ticker:v1 not found in docker images' };
        }
      }
    ]
  });

  // 3.2 Save an image as an OCI/tar archive
  S.register('3.2', {
    setup: function (cluster) {
      seedTickerImage(cluster);
      cluster.vfs.mkdir('/opt/course/3.2');
    },
    checks: [
      {
        label: '/opt/course/3.2/ticker-v1.tar exists and is non-empty',
        test: function (cluster) {
          if (!cluster.vfs.exists('/opt/course/3.2/ticker-v1.tar')) {
            return { pass: false, detail: '/opt/course/3.2/ticker-v1.tar not found' };
          }
          var content = cluster.vfs.readFile('/opt/course/3.2/ticker-v1.tar') || '';
          return content.length > 0 ? true : { pass: false, detail: 'Archive file is empty' };
        }
      },
      {
        label: 'Image ticker:v1.0.1 is tagged with the same ID as ticker:v1',
        test: function (cluster) {
          var v1 = getDockerImage(cluster, 'ticker:v1');
          var v101 = getDockerImage(cluster, 'ticker:v1.0.1');
          if (!v101) return { pass: false, detail: 'Image ticker:v1.0.1 not found' };
          if (v1 && v1.id && v101.id && v1.id !== v101.id) {
            return { pass: false, detail: 'Image IDs differ (' + v1.id + ' vs ' + v101.id + ')' };
          }
          return true;
        }
      }
    ]
  });

  // 3.3 Push to a local registry and deploy from it
  S.register('3.3', {
    setup: function (cluster) {
      seedTickerImage(cluster);
    },
    checks: [
      {
        label: 'Image tagged as localhost:5000/ticker:v1 and pushed to registry',
        test: function (cluster) {
          var img = getDockerImage(cluster, 'localhost:5000/ticker:v1');
          if (!img) return { pass: false, detail: 'Image localhost:5000/ticker:v1 not tagged' };
          var reg = cluster.docker && cluster.docker.registry;
          var pushed = false;
          if (reg instanceof Map) {
            var t1 = reg.get('ticker');
            var t2 = reg.get('localhost:5000/ticker');
            if ((t1 && t1.has('v1')) || (t2 && t2.has('v1'))) pushed = true;
          }
          return pushed ? true : { pass: false, detail: 'Image not pushed to registry catalog' };
        }
      },
      {
        label: 'Deployment ticker in build-a uses localhost:5000/ticker:v1 with 3/3 ready replicas',
        test: function (cluster) {
          var dep = cluster.get('Deployment', 'ticker', 'build-a');
          if (!dep || !dep.spec) return { pass: false, detail: 'Deployment ticker not found in build-a' };
          if (Number(dep.spec.replicas) !== 3) return { pass: false, detail: 'Replicas: ' + dep.spec.replicas };
          var c = dep.spec.template && dep.spec.template.spec && dep.spec.template.spec.containers && dep.spec.template.spec.containers[0];
          if (!c || c.image !== 'localhost:5000/ticker:v1') {
            return { pass: false, detail: 'Image is ' + (c && c.image) + ', expected localhost:5000/ticker:v1' };
          }
          var ready = (dep.status && dep.status.readyReplicas) || 0;
          return ready === 3 ? true : { pass: false, detail: 'readyReplicas: ' + ready + '/3' };
        }
      }
    ]
  });

  // 3.4 Readiness probe with exec
  S.register('3.4', {
    setup: function () {
      // Clean cluster
    },
    checks: [
      {
        label: 'Deployment try2 in build-b runs busybox:1.36 (sleep 3600) with 2 replicas',
        test: function (cluster) {
          var dep = cluster.get('Deployment', 'try2', 'build-b');
          if (!dep || !dep.spec) return { pass: false, detail: 'Deployment try2 not found in build-b' };
          if (Number(dep.spec.replicas) !== 2) return { pass: false, detail: 'Replicas: ' + dep.spec.replicas };
          var c = dep.spec.template && dep.spec.template.spec && dep.spec.template.spec.containers && dep.spec.template.spec.containers[0];
          if (!c) return false;
          if (c.image !== 'busybox:1.36') return { pass: false, detail: 'Image: ' + c.image };
          var cmd = cmdString(c);
          return /sleep\s+3600/.test(cmd) ? true : { pass: false, detail: 'Expected sleep 3600 command' };
        }
      },
      {
        label: 'Readiness probe executes cat /tmp/healthy every 5s',
        test: function (cluster) {
          var dep = cluster.get('Deployment', 'try2', 'build-b');
          if (!dep || !dep.spec) return false;
          var c = dep.spec.template && dep.spec.template.spec && dep.spec.template.spec.containers && dep.spec.template.spec.containers[0];
          var rp = c && c.readinessProbe;
          if (!rp || !rp.exec || !Array.isArray(rp.exec.command)) {
            return { pass: false, detail: 'Missing readinessProbe.exec.command' };
          }
          var probeCmd = rp.exec.command.join(' ');
          if (!/cat\s+\/tmp\/healthy/.test(probeCmd)) {
            return { pass: false, detail: 'Probe command: ' + probeCmd };
          }
          var period = rp.periodSeconds === undefined ? 10 : Number(rp.periodSeconds);
          return period === 5 ? true : { pass: false, detail: 'periodSeconds is ' + period + ', expected 5' };
        }
      },
      {
        label: 'All 2 pods of try2 are READY (2/2)',
        test: function (cluster) {
          var dep = cluster.get('Deployment', 'try2', 'build-b');
          if (!dep) return false;
          var ready = (dep.status && dep.status.readyReplicas) || 0;
          return ready === 2 ? true : { pass: false, detail: 'readyReplicas: ' + ready + '/2 (create /tmp/healthy in each pod)' };
        }
      }
    ]
  });

  // 3.5 HTTP liveness + readiness probes on nginx
  S.register('3.5', {
    setup: function () {
      // Clean cluster
    },
    checks: [
      {
        label: 'Pod probed-web in build-c uses nginx:1.27 and is Running (1/1)',
        test: function (cluster) {
          var pod = cluster.get('Pod', 'probed-web', 'build-c');
          if (!pod || !pod.spec) return { pass: false, detail: 'Pod probed-web not found in build-c' };
          var c = pod.spec.containers && pod.spec.containers[0];
          if (!c || c.image !== 'nginx:1.27') return { pass: false, detail: 'Image: ' + (c && c.image) };
          return isPodReady(pod) ? true : { pass: false, detail: 'Pod is not Running/Ready' };
        }
      },
      {
        label: 'readinessProbe: HTTP GET / on port 80, initialDelaySeconds 3, periodSeconds 5',
        test: function (cluster) {
          var pod = cluster.get('Pod', 'probed-web', 'build-c');
          if (!pod || !pod.spec) return false;
          var c = pod.spec.containers && pod.spec.containers[0];
          var rp = c && c.readinessProbe;
          if (!rp || !rp.httpGet) return { pass: false, detail: 'Missing readinessProbe.httpGet' };
          var ok = (rp.httpGet.path || '/') === '/' &&
            Number(rp.httpGet.port) === 80 &&
            Number(rp.initialDelaySeconds) === 3 &&
            Number(rp.periodSeconds) === 5;
          return ok ? true : { pass: false, detail: 'readinessProbe: ' + JSON.stringify(rp) };
        }
      },
      {
        label: 'livenessProbe: HTTP GET / on port 80, initialDelaySeconds 10, periodSeconds 10, failureThreshold 3',
        test: function (cluster) {
          var pod = cluster.get('Pod', 'probed-web', 'build-c');
          if (!pod || !pod.spec) return false;
          var c = pod.spec.containers && pod.spec.containers[0];
          var lp = c && c.livenessProbe;
          if (!lp || !lp.httpGet) return { pass: false, detail: 'Missing livenessProbe.httpGet' };
          var ft = lp.failureThreshold === undefined ? 3 : Number(lp.failureThreshold);
          var ok = (lp.httpGet.path || '/') === '/' &&
            Number(lp.httpGet.port) === 80 &&
            Number(lp.initialDelaySeconds) === 10 &&
            Number(lp.periodSeconds) === 10 &&
            ft === 3;
          return ok ? true : { pass: false, detail: 'livenessProbe: ' + JSON.stringify(lp) };
        }
      }
    ]
  });

  // 3.6 Sidecar proxy with TCP probes
  S.register('3.6', {
    setup: function () {
      // Clean cluster
    },
    checks: [
      {
        label: 'Deployment proxied in build-d has 2/2 ready replicas',
        test: function (cluster) {
          var dep = cluster.get('Deployment', 'proxied', 'build-d');
          if (!dep || !dep.spec) return { pass: false, detail: 'Deployment proxied not found in build-d' };
          if (Number(dep.spec.replicas) !== 2) return { pass: false, detail: 'Replicas: ' + dep.spec.replicas };
          var ready = (dep.status && dep.status.readyReplicas) || 0;
          return ready === 2 ? true : { pass: false, detail: 'readyReplicas: ' + ready + '/2' };
        }
      },
      {
        label: 'Container app runs nginx:1.27 on port 80',
        test: function (cluster) {
          var dep = cluster.get('Deployment', 'proxied', 'build-d');
          if (!dep || !dep.spec) return false;
          var containers = dep.spec.template && dep.spec.template.spec && dep.spec.template.spec.containers;
          var c = findContainer(containers, 'app');
          if (!c) return { pass: false, detail: 'Container app not found' };
          if (c.image !== 'nginx:1.27') return { pass: false, detail: 'Image: ' + c.image };
          var has80 = Array.isArray(c.ports) && c.ports.some(function (p) { return Number(p.containerPort) === 80; });
          return has80 ? true : { pass: false, detail: 'containerPort 80 missing on app' };
        }
      },
      {
        label: 'Container proxy runs agnhost:2.53 netexec on 8080 with TCP readiness and liveness probes',
        test: function (cluster) {
          var dep = cluster.get('Deployment', 'proxied', 'build-d');
          if (!dep || !dep.spec) return false;
          var containers = dep.spec.template && dep.spec.template.spec && dep.spec.template.spec.containers;
          var c = findContainer(containers, 'proxy');
          if (!c) return { pass: false, detail: 'Container proxy not found' };
          if (!/agnhost:2\.53$/.test(c.image || '')) return { pass: false, detail: 'Image: ' + c.image };
          var cmd = cmdString(c);
          if (!/netexec/.test(cmd) || !/8080/.test(cmd)) return { pass: false, detail: 'Expected netexec --http-port=8080' };
          var rp = c.readinessProbe;
          var lp = c.livenessProbe;
          var rpOk = rp && rp.tcpSocket && Number(rp.tcpSocket.port) === 8080 &&
            Number(rp.initialDelaySeconds) === 5 && Number(rp.periodSeconds) === 10;
          var lpOk = lp && lp.tcpSocket && Number(lp.tcpSocket.port) === 8080 &&
            Number(lp.initialDelaySeconds) === 15 && Number(lp.periodSeconds) === 20;
          if (!rpOk) return { pass: false, detail: 'readinessProbe tcpSocket 8080 (5s/10s) mismatch' };
          if (!lpOk) return { pass: false, detail: 'livenessProbe tcpSocket 8080 (15s/20s) mismatch' };
          return true;
        }
      }
    ]
  });

  // 3.7 Startup probe for a slow app
  S.register('3.7', {
    setup: function () {
      // Clean cluster
    },
    checks: [
      {
        label: 'Pod slowstart in build-e uses busybox:1.36 and is Running (1/1, 0 restarts)',
        test: function (cluster) {
          var pod = cluster.get('Pod', 'slowstart', 'build-e');
          if (!pod || !pod.spec) return { pass: false, detail: 'Pod slowstart not found in build-e' };
          var c = pod.spec.containers && pod.spec.containers[0];
          if (!c || c.image !== 'busybox:1.36') return { pass: false, detail: 'Image: ' + (c && c.image) };
          if (!isPodReady(pod)) return { pass: false, detail: 'Pod not Running/Ready' };
          var cs = (pod.status && pod.status.containerStatuses && pod.status.containerStatuses[0]) || {};
          return (cs.restartCount || 0) === 0 ? true : { pass: false, detail: 'restartCount is ' + cs.restartCount };
        }
      },
      {
        label: 'startupProbe runs cat /tmp/started (periodSeconds 5, failureThreshold 12)',
        test: function (cluster) {
          var pod = cluster.get('Pod', 'slowstart', 'build-e');
          if (!pod || !pod.spec) return false;
          var c = pod.spec.containers && pod.spec.containers[0];
          var sp = c && c.startupProbe;
          if (!sp || !sp.exec || !Array.isArray(sp.exec.command)) return { pass: false, detail: 'Missing startupProbe' };
          var ok = /cat\s+\/tmp\/started/.test(sp.exec.command.join(' ')) &&
            Number(sp.periodSeconds) === 5 && Number(sp.failureThreshold) === 12;
          return ok ? true : { pass: false, detail: 'startupProbe: ' + JSON.stringify(sp) };
        }
      },
      {
        label: 'livenessProbe runs cat /tmp/started (periodSeconds 10)',
        test: function (cluster) {
          var pod = cluster.get('Pod', 'slowstart', 'build-e');
          if (!pod || !pod.spec) return false;
          var c = pod.spec.containers && pod.spec.containers[0];
          var lp = c && c.livenessProbe;
          if (!lp || !lp.exec || !Array.isArray(lp.exec.command)) return { pass: false, detail: 'Missing livenessProbe' };
          var ok = /cat\s+\/tmp\/started/.test(lp.exec.command.join(' ')) && Number(lp.periodSeconds) === 10;
          return ok ? true : { pass: false, detail: 'livenessProbe: ' + JSON.stringify(lp) };
        }
      }
    ]
  });

  // 3.8 Container logs
  S.register('3.8', {
    setup: function (cluster) {
      seedProbedWeb(cluster);
      cluster.vfs.mkdir('/opt/course/3.8');
    },
    checks: [
      {
        label: '/opt/course/3.8/access.log exists and is non-empty',
        test: function (cluster) {
          if (!cluster.vfs.exists('/opt/course/3.8/access.log')) {
            return { pass: false, detail: '/opt/course/3.8/access.log not found' };
          }
          var txt = (cluster.vfs.readFile('/opt/course/3.8/access.log') || '').trim();
          return txt.length > 0 ? true : { pass: false, detail: 'access.log is empty' };
        }
      },
      {
        label: 'Every line in /opt/course/3.8/access.log contains GET /',
        test: function (cluster) {
          if (!cluster.vfs.exists('/opt/course/3.8/access.log')) return false;
          var lines = (cluster.vfs.readFile('/opt/course/3.8/access.log') || '')
            .split(/\r?\n/)
            .map(function (l) { return l.trim(); })
            .filter(Boolean);
          if (lines.length === 0) return false;
          var allMatch = lines.every(function (l) { return l.indexOf('GET /') >= 0; });
          return allMatch ? true : { pass: false, detail: 'Found lines without "GET /"' };
        }
      }
    ]
  });

  // 3.9 Fix a two-container deployment
  S.register('3.9', {
    setup: function (cluster) {
      ensureNs(cluster, 'build-f');
      var brokenYaml = [
        'apiVersion: apps/v1',
        'kind: Deployment',
        'metadata:',
        '  name: review3',
        '  namespace: build-f',
        'spec:',
        '  replicas: 1',
        '  selector:',
        '    matchLabels:',
        '      app: review3',
        '  template:',
        '    metadata:',
        '      labels:',
        '        app: review3',
        '    spec:',
        '      containers:',
        '      - name: web',
        '        image: nginx:1.27',
        '        readinessProbe:',
        '          httpGet:',
        '            path: /healthz',
        '            port: 80',
        '      - name: proxy',
        '        image: registry.k8s.io/e2e-test-images/agnhost:2.53',
        '        args: ["netexec", "--http-port=8080"]',
        '        livenessProbe:',
        '          tcpSocket:',
        '            port: 9090',
        ''
      ].join('\n');
      cluster.vfs.mkdir('/opt/course/3.9');
      cluster.vfs.writeFile('/opt/course/3.9/review3.yaml', brokenYaml);
      cluster.vfs.writeFile('review3.yaml', brokenYaml);
      cluster.apply({
        apiVersion: 'apps/v1',
        kind: 'Deployment',
        metadata: { name: 'review3', namespace: 'build-f' },
        spec: {
          replicas: 1,
          selector: { matchLabels: { app: 'review3' } },
          template: {
            metadata: { labels: { app: 'review3' } },
            spec: {
              containers: [
                {
                  name: 'web',
                  image: 'nginx:1.27',
                  readinessProbe: { httpGet: { path: '/healthz', port: 80 } }
                },
                {
                  name: 'proxy',
                  image: 'registry.k8s.io/e2e-test-images/agnhost:2.53',
                  args: ['netexec', '--http-port=8080'],
                  livenessProbe: { tcpSocket: { port: 9090 } }
                }
              ]
            }
          }
        }
      }, 'build-f');
    },
    checks: [
      {
        label: 'Container web readinessProbe points to / on port 80',
        test: function (cluster) {
          var dep = cluster.get('Deployment', 'review3', 'build-f');
          if (!dep || !dep.spec) return { pass: false, detail: 'Deployment review3 not found' };
          var c = findContainer(dep.spec.template.spec.containers, 'web');
          var rp = c && c.readinessProbe;
          if (!rp || !rp.httpGet) return { pass: false, detail: 'Missing readinessProbe on web' };
          var ok = rp.httpGet.path === '/' && Number(rp.httpGet.port) === 80;
          return ok ? true : { pass: false, detail: 'web readinessProbe path=' + rp.httpGet.path + ' port=' + rp.httpGet.port };
        }
      },
      {
        label: 'Container proxy livenessProbe probes port 8080',
        test: function (cluster) {
          var dep = cluster.get('Deployment', 'review3', 'build-f');
          if (!dep || !dep.spec) return false;
          var c = findContainer(dep.spec.template.spec.containers, 'proxy');
          var lp = c && c.livenessProbe;
          if (!lp) return { pass: false, detail: 'Missing livenessProbe on proxy' };
          var port = (lp.tcpSocket && lp.tcpSocket.port) || (lp.httpGet && lp.httpGet.port);
          return Number(port) === 8080 ? true : { pass: false, detail: 'proxy livenessProbe port is ' + port + ', expected 8080' };
        }
      },
      {
        label: 'Deployment review3 has 1/1 ready replica (2/2 containers ready)',
        test: function (cluster) {
          var dep = cluster.get('Deployment', 'review3', 'build-f');
          if (!dep) return false;
          var ready = (dep.status && dep.status.readyReplicas) || 0;
          return ready === 1 ? true : { pass: false, detail: 'readyReplicas: ' + ready + '/1' };
        }
      }
    ]
  });

  // 3.10 Scale to zero and back
  S.register('3.10', {
    setup: function (cluster) {
      seedTickerImage(cluster);
      if (cluster.docker && typeof cluster.docker.tag === 'function' && typeof cluster.docker.push === 'function') {
        cluster.docker.tag('ticker:v1', 'localhost:5000/ticker:v1');
        cluster.docker.push('localhost:5000/ticker:v1');
      }
      ensureNs(cluster, 'build-a');
      cluster.apply({
        apiVersion: 'apps/v1',
        kind: 'Deployment',
        metadata: { name: 'ticker', namespace: 'build-a', labels: { app: 'ticker' } },
        spec: {
          replicas: 3,
          selector: { matchLabels: { app: 'ticker' } },
          template: {
            metadata: { labels: { app: 'ticker' } },
            spec: {
              containers: [{ name: 'ticker', image: 'localhost:5000/ticker:v1' }]
            }
          }
        }
      }, 'build-a');
    },
    checks: [
      {
        label: 'Deployment ticker in build-a is scaled to 4 replicas',
        test: function (cluster) {
          var dep = cluster.get('Deployment', 'ticker', 'build-a');
          if (!dep || !dep.spec) return { pass: false, detail: 'Deployment ticker not found in build-a' };
          return Number(dep.spec.replicas) === 4
            ? true
            : { pass: false, detail: 'replicas is ' + dep.spec.replicas + ', expected 4' };
        }
      },
      {
        label: 'Deployment ticker has 4/4 ready replicas',
        test: function (cluster) {
          var dep = cluster.get('Deployment', 'ticker', 'build-a');
          if (!dep) return false;
          var ready = (dep.status && dep.status.readyReplicas) || 0;
          return ready === 4 ? true : { pass: false, detail: 'readyReplicas: ' + ready + '/4' };
        }
      }
    ]
  });
})(typeof window !== 'undefined' ? window : globalThis);
