(function (global) {
  'use strict';

  var CKAD = (global.CKAD = global.CKAD || {});
  var S = CKAD.scenarios;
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
      throw new S.ManualCheck('Compares with the starting state, which only the sandbox records');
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

  function isPodReady(pod) {
    if (!pod || !pod.status || pod.status.phase !== 'Running') return false;
    var cs = pod.status.containerStatuses || [];
    if (cs.length === 0) return false;
    return cs.every(function (c) {
      return c.ready === true;
    });
  }

  function getReadyCount(pod) {
    var cs = (pod && pod.status && pod.status.containerStatuses) || [];
    var ready = 0;
    for (var i = 0; i < cs.length; i++) {
      if (cs[i].ready) ready++;
    }
    return ready;
  }

  function cmdString(container) {
    var parts = [];
    if (Array.isArray(container.command)) parts = parts.concat(container.command);
    if (Array.isArray(container.args)) parts = parts.concat(container.args);
    return parts.join(' ');
  }

  function findContainer(list, name) {
    if (!Array.isArray(list)) return null;
    for (var i = 0; i < list.length; i++) {
      if (list[i].name === name) return list[i];
    }
    return null;
  }

  function seedWebpod(cluster) {
    ensureNs(cluster, 'arch-a');
    cluster.apply({
      apiVersion: 'v1',
      kind: 'Pod',
      metadata: {
        name: 'webpod',
        namespace: 'arch-a',
        labels: {
          type: 'webserver',
          tier: 'front'
        }
      },
      spec: {
        containers: [
          {
            name: 'webcont',
            image: 'nginx:1.27',
            ports: [{ containerPort: 80 }]
          }
        ]
      }
    }, 'arch-a');
  }

  function getObjKey(obj) {
    if (!obj || !obj.metadata) return '';
    return obj.metadata.uid || (obj.metadata.name + '@' + (obj.metadata.creationTimestamp || ''));
  }

  // 2.1 Single-container pod with a port and labels
  S.register('2.1', {
    setup: function () {
      // Clean cluster; learner creates arch-a and webpod
    },
    checks: [
      {
        label: 'Namespace arch-a exists',
        test: function (cluster) {
          var ns = cluster.get('Namespace', 'arch-a');
          return ns ? true : { pass: false, detail: 'Namespace arch-a not found' };
        }
      },
      {
        label: 'Pod webpod exists in arch-a and is Running (1/1)',
        test: function (cluster) {
          var pod = cluster.get('Pod', 'webpod', 'arch-a');
          if (!pod) return { pass: false, detail: 'Pod webpod not found in arch-a' };
          if (!isPodReady(pod)) {
            return { pass: false, detail: 'Pod phase is ' + ((pod.status && pod.status.phase) || 'Unknown') };
          }
          return true;
        }
      },
      {
        label: 'Pod webpod has labels type=webserver and tier=front',
        test: function (cluster) {
          var pod = cluster.get('Pod', 'webpod', 'arch-a');
          if (!pod) return false;
          var labels = (pod.metadata && pod.metadata.labels) || {};
          var ok = labels.type === 'webserver' && labels.tier === 'front';
          return ok ? true : { pass: false, detail: 'Labels: ' + JSON.stringify(labels) };
        }
      },
      {
        label: 'Container webcont uses nginx:1.27 with containerPort 80',
        test: function (cluster) {
          var pod = cluster.get('Pod', 'webpod', 'arch-a');
          if (!pod || !pod.spec) return false;
          var c = findContainer(pod.spec.containers, 'webcont');
          if (!c) return { pass: false, detail: 'Container named webcont not found' };
          if (c.image !== 'nginx:1.27') return { pass: false, detail: 'Image is ' + c.image + ', expected nginx:1.27' };
          var hasPort = Array.isArray(c.ports) && c.ports.some(function (p) { return Number(p.containerPort) === 80; });
          return hasPort ? true : { pass: false, detail: 'containerPort 80 not declared' };
        }
      }
    ]
  });

  // 2.2 Expose a pod with a ClusterIP service from YAML
  S.register('2.2', {
    setup: function (cluster) {
      seedWebpod(cluster);
    },
    checks: [
      {
        label: 'Service basicsvc exists in arch-a with type ClusterIP',
        test: function (cluster) {
          var svc = cluster.get('Service', 'basicsvc', 'arch-a');
          if (!svc) return { pass: false, detail: 'Service basicsvc not found in arch-a' };
          var type = (svc.spec && svc.spec.type) || 'ClusterIP';
          return type === 'ClusterIP' ? true : { pass: false, detail: 'Service type is ' + type };
        }
      },
      {
        label: 'Service selector targets type=webserver',
        test: function (cluster) {
          var svc = cluster.get('Service', 'basicsvc', 'arch-a');
          if (!svc || !svc.spec) return false;
          var sel = svc.spec.selector || {};
          var keys = Object.keys(sel);
          if (sel.type !== 'webserver') {
            return { pass: false, detail: 'Selector is ' + JSON.stringify(sel) };
          }
          if (keys.length !== 1) {
            return { pass: false, detail: 'Selector should be only type=webserver, got ' + JSON.stringify(sel) };
          }
          return true;
        }
      },
      {
        label: 'Service exposes TCP port 8080 -> targetPort 80',
        test: function (cluster) {
          var svc = cluster.get('Service', 'basicsvc', 'arch-a');
          if (!svc || !svc.spec || !Array.isArray(svc.spec.ports)) return false;
          var match = svc.spec.ports.some(function (p) {
            var proto = (p.protocol || 'TCP').toUpperCase();
            return proto === 'TCP' && Number(p.port) === 8080 && Number(p.targetPort) === 80;
          });
          return match ? true : { pass: false, detail: 'Expected TCP port 8080 -> targetPort 80' };
        }
      },
      {
        label: 'Service basicsvc has ready endpoints pointing to webpod',
        test: function (cluster) {
          var slices = cluster.get('EndpointSlice', undefined, 'arch-a') || [];
          var hasEp = slices.some(function (es) {
            var svcName = es.metadata && es.metadata.labels && es.metadata.labels['kubernetes.io/service-name'];
            if (svcName !== 'basicsvc') return false;
            return Array.isArray(es.endpoints) && es.endpoints.some(function (ep) {
              return !ep.conditions || ep.conditions.ready !== false;
            });
          });
          if (hasEp) return true;
          if (typeof cluster.canConnect === 'function') {
            var conn = cluster.canConnect('arch-a', 'basicsvc', 8080);
            if (conn === true || (conn && conn.allowed === true)) {
              return true;
            }
          }
          return { pass: false, detail: 'No ready endpoints found for basicsvc' };
        }
      }
    ]
  });

  // 2.3 Change the service to NodePort with a fixed port
  S.register('2.3', {
    setup: function (cluster) {
      seedWebpod(cluster);
      cluster.apply({
        apiVersion: 'v1',
        kind: 'Service',
        metadata: {
          name: 'basicsvc',
          namespace: 'arch-a'
        },
        spec: {
          type: 'ClusterIP',
          selector: { type: 'webserver' },
          ports: [{ protocol: 'TCP', port: 8080, targetPort: 80 }]
        }
      }, 'arch-a');
    },
    checks: [
      {
        label: 'Service basicsvc in arch-a has type NodePort',
        test: function (cluster) {
          var svc = cluster.get('Service', 'basicsvc', 'arch-a');
          if (!svc) return { pass: false, detail: 'Service basicsvc not found' };
          var type = (svc.spec && svc.spec.type) || 'ClusterIP';
          return type === 'NodePort' ? true : { pass: false, detail: 'Type is ' + type + ', expected NodePort' };
        }
      },
      {
        label: 'Port 8080 -> targetPort 80 has nodePort 30080',
        test: function (cluster) {
          var svc = cluster.get('Service', 'basicsvc', 'arch-a');
          if (!svc || !svc.spec || !Array.isArray(svc.spec.ports)) return false;
          var ok = svc.spec.ports.some(function (p) {
            return Number(p.port) === 8080 &&
              (p.targetPort === undefined || Number(p.targetPort) === 80) &&
              Number(p.nodePort) === 30080;
          });
          return ok ? true : { pass: false, detail: 'Ports: ' + JSON.stringify(svc.spec.ports) };
        }
      },
      {
        label: 'Service selector still targets type=webserver',
        test: function (cluster) {
          var svc = cluster.get('Service', 'basicsvc', 'arch-a');
          var sel = (svc && svc.spec && svc.spec.selector) || {};
          return sel.type === 'webserver';
        }
      }
    ]
  });

  // 2.4 Two-container pod (sidecar logger)
  S.register('2.4', {
    setup: function () {
      // Clean cluster; learner creates arch-b and logpod
    },
    checks: [
      {
        label: 'Pod logpod exists in arch-b and is Running (2/2)',
        test: function (cluster) {
          var pod = cluster.get('Pod', 'logpod', 'arch-b');
          if (!pod) return { pass: false, detail: 'Pod logpod not found in arch-b' };
          var cs = (pod.status && pod.status.containerStatuses) || [];
          if (!isPodReady(pod) || getReadyCount(pod) < 2) {
            return { pass: false, detail: 'READY ' + getReadyCount(pod) + '/' + cs.length };
          }
          return true;
        }
      },
      {
        label: 'Container web runs nginx on containerPort 80',
        test: function (cluster) {
          var pod = cluster.get('Pod', 'logpod', 'arch-b');
          if (!pod || !pod.spec) return false;
          var c = findContainer(pod.spec.containers, 'web');
          if (!c) return { pass: false, detail: 'Container web not found' };
          var imgOk = /^nginx(:|$)/.test(String(c.image || ''));
          var portOk = Array.isArray(c.ports) && c.ports.some(function (p) { return Number(p.containerPort) === 80; });
          if (!imgOk) return { pass: false, detail: 'Container web image is ' + c.image };
          if (!portOk) return { pass: false, detail: 'Container web missing containerPort 80' };
          return true;
        }
      },
      {
        label: 'Container logger runs busybox:1.36 with date/sleep loop',
        test: function (cluster) {
          var pod = cluster.get('Pod', 'logpod', 'arch-b');
          if (!pod || !pod.spec) return false;
          var c = findContainer(pod.spec.containers, 'logger');
          if (!c) return { pass: false, detail: 'Container logger not found' };
          if (c.image !== 'busybox:1.36') return { pass: false, detail: 'Image is ' + c.image };
          var cmd = cmdString(c);
          var ok = /while\s+true/.test(cmd) && /date/.test(cmd) && /sleep\s+10/.test(cmd);
          return ok ? true : { pass: false, detail: 'Expected loop printing date every 10s' };
        }
      }
    ]
  });

  // 2.5 Native sidecar container
  S.register('2.5', {
    setup: function (cluster) {
      ensureNs(cluster, 'arch-b');
    },
    checks: [
      {
        label: 'Pod native-sidecar exists in arch-b and is Running',
        test: function (cluster) {
          var pod = cluster.get('Pod', 'native-sidecar', 'arch-b');
          if (!pod) return { pass: false, detail: 'Pod native-sidecar not found in arch-b' };
          if (!isPodReady(pod)) {
            return { pass: false, detail: 'Pod phase is ' + ((pod.status && pod.status.phase) || 'Unknown') };
          }
          var initStatuses = (pod.status && pod.status.initContainerStatuses) || [];
          if (initStatuses.length > 0 && initStatuses.some(function (s) { return s.ready === false; })) {
            return { pass: false, detail: 'Init sidecar container not ready' };
          }
          return true;
        }
      },
      {
        label: 'Init container log-shipper uses busybox:1.36 with restartPolicy: Always',
        test: function (cluster) {
          var pod = cluster.get('Pod', 'native-sidecar', 'arch-b');
          if (!pod || !pod.spec) return false;
          var ic = findContainer(pod.spec.initContainers, 'log-shipper');
          if (!ic) return { pass: false, detail: 'initContainer log-shipper not found' };
          if (ic.image !== 'busybox:1.36') return { pass: false, detail: 'Image is ' + ic.image };
          if (ic.restartPolicy !== 'Always') {
            return { pass: false, detail: 'restartPolicy is ' + (ic.restartPolicy || 'unset') + ', expected Always' };
          }
          var cmd = cmdString(ic);
          if (!/tail\s+-F\s+\/var\/log\/app\/app\.log/.test(cmd)) {
            return { pass: false, detail: 'Expected tail -F /var/log/app/app.log' };
          }
          return true;
        }
      },
      {
        label: 'Main container app writes hello logs to /var/log/app/app.log',
        test: function (cluster) {
          var pod = cluster.get('Pod', 'native-sidecar', 'arch-b');
          if (!pod || !pod.spec) return false;
          var c = findContainer(pod.spec.containers, 'app');
          if (!c) return { pass: false, detail: 'Container app not found' };
          if (c.image !== 'busybox:1.36') return { pass: false, detail: 'Image is ' + c.image };
          var cmd = cmdString(c);
          var ok = /\/var\/log\/app\/app\.log/.test(cmd) && /hello/.test(cmd);
          return ok ? true : { pass: false, detail: 'Expected command writing to /var/log/app/app.log' };
        }
      },
      {
        label: 'Both containers share an emptyDir volume mounted at /var/log/app',
        test: function (cluster) {
          var pod = cluster.get('Pod', 'native-sidecar', 'arch-b');
          if (!pod || !pod.spec) return false;
          var vols = pod.spec.volumes || [];
          var emptyVols = vols.filter(function (v) { return Boolean(v.emptyDir); }).map(function (v) { return v.name; });
          if (emptyVols.length === 0) return { pass: false, detail: 'No emptyDir volume found' };
          var ic = findContainer(pod.spec.initContainers, 'log-shipper');
          var mc = findContainer(pod.spec.containers, 'app');
          if (!ic || !mc) return false;
          var icVol = (ic.volumeMounts || []).find(function (m) { return m.mountPath === '/var/log/app' && emptyVols.indexOf(m.name) >= 0; });
          var mcVol = (mc.volumeMounts || []).find(function (m) { return m.mountPath === '/var/log/app' && emptyVols.indexOf(m.name) >= 0; });
          if (!icVol || !mcVol || icVol.name !== mcVol.name) {
            return { pass: false, detail: 'Both containers must mount the same emptyDir volume at /var/log/app' };
          }
          return true;
        }
      }
    ]
  });

  // 2.6 Deployment from the command line
  S.register('2.6', {
    setup: function () {
      // Clean cluster; learner creates arch-c, firstdeploy, and /tmp/firstdeploy-rs.txt
    },
    checks: [
      {
        label: 'Deployment firstdeploy in arch-c uses nginx:1.27, port 80, 3 replicas',
        test: function (cluster) {
          var dep = cluster.get('Deployment', 'firstdeploy', 'arch-c');
          if (!dep || !dep.spec) return { pass: false, detail: 'Deployment firstdeploy not found in arch-c' };
          if (Number(dep.spec.replicas) !== 3) return { pass: false, detail: 'Replicas: ' + dep.spec.replicas };
          var c = dep.spec.template && dep.spec.template.spec && dep.spec.template.spec.containers && dep.spec.template.spec.containers[0];
          if (!c) return false;
          if (c.image !== 'nginx:1.27') return { pass: false, detail: 'Image: ' + c.image };
          var has80 = Array.isArray(c.ports) && c.ports.some(function (p) { return Number(p.containerPort) === 80; });
          return has80 ? true : { pass: false, detail: 'containerPort 80 not set' };
        }
      },
      {
        label: 'Deployment firstdeploy has 3/3 ready replicas',
        test: function (cluster) {
          var dep = cluster.get('Deployment', 'firstdeploy', 'arch-c');
          if (!dep) return false;
          var ready = (dep.status && dep.status.readyReplicas) || 0;
          return ready === 3 ? true : { pass: false, detail: 'readyReplicas: ' + ready + '/3' };
        }
      },
      {
        label: '/tmp/firstdeploy-rs.txt contains the ReplicaSet name',
        test: function (cluster) {
          if (!cluster.vfs || !cluster.vfs.exists('/tmp/firstdeploy-rs.txt')) {
            return { pass: false, detail: '/tmp/firstdeploy-rs.txt not found' };
          }
          var txt = (cluster.vfs.readFile('/tmp/firstdeploy-rs.txt') || '').trim();
          if (!txt) return { pass: false, detail: '/tmp/firstdeploy-rs.txt is empty' };
          var rss = cluster.get('ReplicaSet', undefined, 'arch-c') || [];
          var matched = rss.some(function (rs) {
            return rs.metadata && rs.metadata.name === txt;
          });
          return matched ? true : { pass: false, detail: 'Recorded "' + txt + '" does not match active ReplicaSet in arch-c' };
        }
      }
    ]
  });

  // 2.7 Self-healing: delete the ReplicaSet
  S.register('2.7', {
    setup: function (cluster) {
      ensureNs(cluster, 'arch-c');
      cluster.apply({
        apiVersion: 'apps/v1',
        kind: 'Deployment',
        metadata: {
          name: 'firstdeploy',
          namespace: 'arch-c',
          labels: { app: 'firstdeploy' }
        },
        spec: {
          replicas: 3,
          selector: { matchLabels: { app: 'firstdeploy' } },
          template: {
            metadata: { labels: { app: 'firstdeploy' } },
            spec: {
              containers: [
                {
                  name: 'nginx',
                  image: 'nginx:1.27',
                  ports: [{ containerPort: 80 }]
                }
              ]
            }
          }
        }
      }, 'arch-c');
      cluster.reconcile();
      var rss = cluster.get('ReplicaSet', undefined, 'arch-c') || [];
      var pods = cluster.get('Pod', undefined, 'arch-c') || [];
      setState(cluster, '2.7', {
        origRsKeys: rss.map(getObjKey),
        origPodKeys: pods.map(getObjKey)
      });
    },
    checks: [
      {
        label: 'Original ReplicaSet of firstdeploy was deleted and recreated',
        test: function (cluster) {
          var st = getState(cluster, '2.7') || { origRsKeys: [] };
          var rss = cluster.get('ReplicaSet', undefined, 'arch-c') || [];
          if (rss.length === 0) return { pass: false, detail: 'No ReplicaSet exists in arch-c' };
          var currentKeys = rss.map(getObjKey);
          var stillOriginal = st.origRsKeys.some(function (k) { return currentKeys.indexOf(k) >= 0; });
          if (stillOriginal) {
            return { pass: false, detail: 'Original ReplicaSet has not been deleted yet' };
          }
          return true;
        }
      },
      {
        label: 'Deployment firstdeploy recovered to 3/3 ready replicas',
        test: function (cluster) {
          var dep = cluster.get('Deployment', 'firstdeploy', 'arch-c');
          if (!dep) return { pass: false, detail: 'Deployment firstdeploy not found' };
          var ready = (dep.status && dep.status.readyReplicas) || 0;
          return ready === 3 ? true : { pass: false, detail: 'readyReplicas: ' + ready + '/3' };
        }
      }
    ]
  });

  // 2.8 Update a pod's image in place
  S.register('2.8', {
    setup: function (cluster) {
      seedWebpod(cluster);
      cluster.reconcile();
      var pod = cluster.get('Pod', 'webpod', 'arch-a');
      setState(cluster, '2.8', { origUid: getObjKey(pod) });
    },
    checks: [
      {
        label: 'Pod webpod was updated in place without deletion',
        test: function (cluster) {
          var pod = cluster.get('Pod', 'webpod', 'arch-a');
          if (!pod) return { pass: false, detail: 'Pod webpod not found in arch-a' };
          var st = getState(cluster, '2.8') || {};
          if (st.origUid && getObjKey(pod) !== st.origUid) {
            return { pass: false, detail: 'Pod UID changed (pod was deleted/recreated instead of updated in place)' };
          }
          return true;
        }
      },
      {
        label: 'Container webcont image is nginx:1.28-alpine',
        test: function (cluster) {
          var pod = cluster.get('Pod', 'webpod', 'arch-a');
          if (!pod || !pod.spec) return false;
          var c = findContainer(pod.spec.containers, 'webcont');
          if (!c) return { pass: false, detail: 'Container webcont not found' };
          return c.image === 'nginx:1.28-alpine'
            ? true
            : { pass: false, detail: 'Image is ' + c.image + ', expected nginx:1.28-alpine' };
        }
      },
      {
        label: 'Pod webpod restarted with new image and is Running (1/1)',
        test: function (cluster) {
          var pod = cluster.get('Pod', 'webpod', 'arch-a');
          if (!pod) return false;
          if (!isPodReady(pod)) return { pass: false, detail: 'Pod not ready/Running' };
          var cs = (pod.status && pod.status.containerStatuses) || [];
          var webStatus = cs.find(function (s) { return s.name === 'webcont'; }) || cs[0];
          var restarts = webStatus ? (webStatus.restartCount || 0) : 0;
          return restarts >= 1 ? true : { pass: false, detail: 'restartCount is ' + restarts + ', expected >= 1' };
        }
      }
    ]
  });

  // 2.9 Find things fast with kubectl explain and api-resources
  S.register('2.9', {
    setup: function () {
      // Clean cluster; /tmp/arch-answers.txt does not exist
    },
    checks: [
      {
        label: '/tmp/arch-answers.txt exists in VFS',
        test: function (cluster) {
          return cluster.vfs && cluster.vfs.exists('/tmp/arch-answers.txt')
            ? true
            : { pass: false, detail: '/tmp/arch-answers.txt not found' };
        }
      },
      {
        label: 'Line 1: short name of persistentvolumeclaims (pvc)',
        test: function (cluster) {
          if (!cluster.vfs || !cluster.vfs.exists('/tmp/arch-answers.txt')) return false;
          var lines = (cluster.vfs.readFile('/tmp/arch-answers.txt') || '').trim().split(/\r?\n/);
          var val = (lines[0] || '').trim().toLowerCase();
          return val === 'pvc' ? true : { pass: false, detail: 'Got "' + val + '"' };
        }
      },
      {
        label: 'Line 2: API group/version of CronJob (batch/v1)',
        test: function (cluster) {
          if (!cluster.vfs || !cluster.vfs.exists('/tmp/arch-answers.txt')) return false;
          var lines = (cluster.vfs.readFile('/tmp/arch-answers.txt') || '').trim().split(/\r?\n/);
          var val = (lines[1] || '').trim();
          return val === 'batch/v1' ? true : { pass: false, detail: 'Got "' + val + '"' };
        }
      },
      {
        label: 'Line 3: NetworkPolicy is namespaced (true)',
        test: function (cluster) {
          if (!cluster.vfs || !cluster.vfs.exists('/tmp/arch-answers.txt')) return false;
          var lines = (cluster.vfs.readFile('/tmp/arch-answers.txt') || '').trim().split(/\r?\n/);
          var val = (lines[2] || '').trim().toLowerCase();
          return val === 'true' ? true : { pass: false, detail: 'Got "' + val + '"' };
        }
      },
      {
        label: 'Line 4: field type of runAsUser (integer)',
        test: function (cluster) {
          if (!cluster.vfs || !cluster.vfs.exists('/tmp/arch-answers.txt')) return false;
          var lines = (cluster.vfs.readFile('/tmp/arch-answers.txt') || '').trim().split(/\r?\n/);
          var val = (lines[3] || '').trim().toLowerCase();
          return (val === 'integer' || val === 'int64' || val === 'int32')
            ? true
            : { pass: false, detail: 'Got "' + val + '"' };
        }
      }
    ]
  });

  // 2.10 Fix a broken pod
  S.register('2.10', {
    setup: function (cluster) {
      ensureNs(cluster, 'arch-d');
      var brokenYaml = [
        'apiVersion: v1',
        'kind: Pod',
        'metadata:',
        '  name: brokenweb',
        '  namespace: arch-d',
        'spec:',
        '  containers:',
        '  - name: web',
        '    image: nginx:1.27-alpne',
        '    ports:',
        '    - containerPort: 80',
        '    command: ["nginx", "-g", "daemon on;"]',
        ''
      ].join('\n');
      cluster.vfs.mkdir('/opt/course/2.10');
      cluster.vfs.writeFile('/opt/course/2.10/brokenweb.yaml', brokenYaml);
      cluster.vfs.writeFile('brokenweb.yaml', brokenYaml);
      cluster.apply({
        apiVersion: 'v1',
        kind: 'Pod',
        metadata: { name: 'brokenweb', namespace: 'arch-d' },
        spec: {
          containers: [
            {
              name: 'web',
              image: 'nginx:1.27-alpne',
              ports: [{ containerPort: 80 }],
              command: ['nginx', '-g', 'daemon on;']
            }
          ]
        }
      }, 'arch-d');
    },
    checks: [
      {
        label: 'Pod brokenweb exists in arch-d',
        test: function (cluster) {
          var pod = cluster.get('Pod', 'brokenweb', 'arch-d');
          return pod ? true : { pass: false, detail: 'Pod brokenweb not found in arch-d' };
        }
      },
      {
        label: 'Container web uses a valid nginx image (not 1.27-alpne)',
        test: function (cluster) {
          var pod = cluster.get('Pod', 'brokenweb', 'arch-d');
          if (!pod || !pod.spec) return false;
          var c = findContainer(pod.spec.containers, 'web') || pod.spec.containers[0];
          if (!c) return false;
          if (/alpne/.test(c.image || '')) {
            return { pass: false, detail: 'Image still has typo: ' + c.image };
          }
          return /^nginx/.test(c.image || '') ? true : { pass: false, detail: 'Unexpected image: ' + c.image };
        }
      },
      {
        label: 'Container web does not run with daemon on;',
        test: function (cluster) {
          var pod = cluster.get('Pod', 'brokenweb', 'arch-d');
          if (!pod || !pod.spec) return false;
          var c = findContainer(pod.spec.containers, 'web') || pod.spec.containers[0];
          if (!c) return false;
          var cmd = cmdString(c);
          return /daemon\s+on/.test(cmd)
            ? { pass: false, detail: 'Container still has "daemon on;" causing PID 1 to exit' }
            : true;
        }
      },
      {
        label: 'Pod brokenweb is Running and 1/1 ready',
        test: function (cluster) {
          var pod = cluster.get('Pod', 'brokenweb', 'arch-d');
          if (!pod) return false;
          return isPodReady(pod)
            ? true
            : { pass: false, detail: 'Pod status: ' + ((pod.status && pod.status.phase) || 'Unknown') };
        }
      }
    ]
  });

  // 2.11 Namespaces and cross-namespace listing
  S.register('2.11', {
    setup: function () {
      // kube-system coredns pods are seeded by cluster.reset()
    },
    checks: [
      {
        label: '/tmp/coredns-pods.txt exists in VFS',
        test: function (cluster) {
          return cluster.vfs && cluster.vfs.exists('/tmp/coredns-pods.txt')
            ? true
            : { pass: false, detail: '/tmp/coredns-pods.txt not found' };
        }
      },
      {
        label: '/tmp/coredns-pods.txt lists all coredns pod names across all namespaces',
        test: function (cluster) {
          if (!cluster.vfs || !cluster.vfs.exists('/tmp/coredns-pods.txt')) return false;
          var content = (cluster.vfs.readFile('/tmp/coredns-pods.txt') || '').trim();
          var lines = content ? content.split(/\r?\n/).map(function (s) { return s.trim(); }).filter(Boolean) : [];
          var allPods = cluster.get('Pod', undefined, '*') || [];
          var expected = allPods
            .map(function (p) { return p.metadata && p.metadata.name; })
            .filter(function (n) { return n && n.indexOf('coredns') === 0; })
            .sort();
          var actual = lines.slice().sort();
          if (expected.length === 0) return false;
          var ok = actual.length === expected.length && actual.every(function (v, idx) { return v === expected[idx]; });
          return ok ? true : { pass: false, detail: 'Expected [' + expected.join(', ') + '], got [' + actual.join(', ') + ']' };
        }
      }
    ]
  });
})(typeof window !== 'undefined' ? window : globalThis);
