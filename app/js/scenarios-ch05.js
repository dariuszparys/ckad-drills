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

  function decodeBase64(str) {
    if (typeof atob === 'function') {
      try {
        return atob(str);
      } catch (_e) {
        return str;
      }
    }
    if (typeof Buffer !== 'undefined') {
      return Buffer.from(str, 'base64').toString('utf8');
    }
    return str;
  }

  function getRevision(dep) {
    if (!dep || !dep.metadata || !dep.metadata.annotations) return 0;
    return parseInt(dep.metadata.annotations['deployment.kubernetes.io/revision'] || '0', 10) || 0;
  }

  function seedShadesCm(cluster) {
    ensureNs(cluster, 'cfg-a');
    cluster.apply({
      apiVersion: 'v1',
      kind: 'ConfigMap',
      metadata: { name: 'shades', namespace: 'cfg-a' },
      data: {
        text: 'grey',
        favorite: 'teal',
        light: 'l',
        dark: 'd'
      }
    }, 'cfg-a');
  }

  function seedFoodie(cluster) {
    ensureNs(cluster, 'cfg-b');
    cluster.apply({
      apiVersion: 'v1',
      kind: 'Secret',
      metadata: { name: 'specialofday', namespace: 'cfg-b' },
      type: 'Opaque',
      stringData: { entree: 'schnitzel' }
    }, 'cfg-b');
    cluster.apply({
      apiVersion: 'apps/v1',
      kind: 'Deployment',
      metadata: { name: 'foodie', namespace: 'cfg-b', labels: { app: 'foodie' } },
      spec: {
        replicas: 1,
        selector: { matchLabels: { app: 'foodie' } },
        template: {
          metadata: { labels: { app: 'foodie' } },
          spec: {
            containers: [
              {
                name: 'nginx',
                image: 'nginx',
                volumeMounts: [
                  { name: 'special', mountPath: '/food', readOnly: true }
                ]
              }
            ],
            volumes: [
              {
                name: 'special',
                secret: { secretName: 'specialofday' }
              }
            ]
          }
        }
      }
    }, 'cfg-b');
  }

  function seedRoller(cluster, image, extraEnv) {
    ensureNs(cluster, 'cfg-c');
    var container = {
      name: 'nginx',
      image: image || 'nginx:1.28'
    };
    if (extraEnv) {
      container.env = extraEnv;
    }
    cluster.apply({
      apiVersion: 'apps/v1',
      kind: 'Deployment',
      metadata: { name: 'roller', namespace: 'cfg-c', labels: { app: 'roller' } },
      spec: {
        replicas: 6,
        minReadySeconds: 5,
        strategy: {
          type: 'RollingUpdate',
          rollingUpdate: { maxUnavailable: 0, maxSurge: 2 }
        },
        selector: { matchLabels: { app: 'roller' } },
        template: {
          metadata: { labels: { app: 'roller' } },
          spec: {
            containers: [container]
          }
        }
      }
    }, 'cfg-c');
  }

  // 5.1 ConfigMap from literal, file and directory
  S.register('5.1', {
    setup: function (cluster) {
      cluster.vfs.mkdir('tones');
      cluster.vfs.writeFile('tones/light', 'l\n');
      cluster.vfs.writeFile('tones/dark', 'd\n');
      cluster.vfs.writeFile('favorite', 'teal\n');
    },
    checks: [
      {
        label: 'ConfigMap shades exists in namespace cfg-a',
        test: function (cluster) {
          var cm = cluster.get('ConfigMap', 'shades', 'cfg-a');
          return cm ? true : { pass: false, detail: 'ConfigMap shades not found in cfg-a' };
        }
      },
      {
        label: 'ConfigMap shades contains text=grey, favorite=teal, light=l, dark=d',
        test: function (cluster) {
          var cm = cluster.get('ConfigMap', 'shades', 'cfg-a');
          if (!cm || !cm.data) return false;
          var d = cm.data;
          var ok = (d.text || '').trim() === 'grey' &&
            (d.favorite || '').trim() === 'teal' &&
            (d.light || '').trim() === 'l' &&
            (d.dark || '').trim() === 'd';
          return ok ? true : { pass: false, detail: 'data: ' + JSON.stringify(d) };
        }
      }
    ]
  });

  // 5.2 Single key as env var, all keys via envFrom
  S.register('5.2', {
    setup: function (cluster) {
      seedShadesCm(cluster);
    },
    checks: [
      {
        label: 'Deployment colorapp in cfg-a runs busybox:1.36 with 1/1 ready replica',
        test: function (cluster) {
          var dep = cluster.get('Deployment', 'colorapp', 'cfg-a');
          if (!dep || !dep.spec) return { pass: false, detail: 'Deployment colorapp not found in cfg-a' };
          var c = dep.spec.template && dep.spec.template.spec && dep.spec.template.spec.containers && dep.spec.template.spec.containers[0];
          if (!c || c.image !== 'busybox:1.36') return { pass: false, detail: 'Image: ' + (c && c.image) };
          var ready = (dep.status && dep.status.readyReplicas) || 0;
          return ready >= 1 ? true : { pass: false, detail: 'readyReplicas: ' + ready };
        }
      },
      {
        label: 'Env var ILIKE references key favorite of ConfigMap shades',
        test: function (cluster) {
          var dep = cluster.get('Deployment', 'colorapp', 'cfg-a');
          if (!dep || !dep.spec) return false;
          var c = dep.spec.template.spec.containers[0];
          var env = (c && c.env) || [];
          var ilike = env.find(function (e) { return e.name === 'ILIKE'; });
          var ref = ilike && ilike.valueFrom && ilike.valueFrom.configMapKeyRef;
          var ok = ref && ref.name === 'shades' && ref.key === 'favorite';
          return ok ? true : { pass: false, detail: 'Missing env ILIKE from configMapKeyRef shades/favorite' };
        }
      },
      {
        label: 'envFrom injects all keys from ConfigMap shades',
        test: function (cluster) {
          var dep = cluster.get('Deployment', 'colorapp', 'cfg-a');
          if (!dep || !dep.spec) return false;
          var c = dep.spec.template.spec.containers[0];
          var envFrom = (c && c.envFrom) || [];
          var ok = envFrom.some(function (ef) {
            return ef.configMapRef && ef.configMapRef.name === 'shades';
          });
          return ok ? true : { pass: false, detail: 'Missing envFrom configMapRef shades' };
        }
      }
    ]
  });

  // 5.3 ConfigMap from a manifest, mounted as a volume
  S.register('5.3', {
    setup: function (cluster) {
      ensureNs(cluster, 'cfg-a');
    },
    checks: [
      {
        label: 'ConfigMap fast-bike in cfg-a has bike.make=Ducati, bike.model=Panigale, bike.trim=V4S',
        test: function (cluster) {
          var cm = cluster.get('ConfigMap', 'fast-bike', 'cfg-a');
          if (!cm || !cm.data) return { pass: false, detail: 'ConfigMap fast-bike not found in cfg-a' };
          var d = cm.data;
          var ok = d['bike.make'] === 'Ducati' && d['bike.model'] === 'Panigale' && d['bike.trim'] === 'V4S';
          return ok ? true : { pass: false, detail: 'data: ' + JSON.stringify(d) };
        }
      },
      {
        label: 'Pod bikepod in cfg-a runs busybox:1.36 and mounts fast-bike at /etc/bike (readOnly)',
        test: function (cluster) {
          var pod = cluster.get('Pod', 'bikepod', 'cfg-a');
          if (!pod || !pod.spec) return { pass: false, detail: 'Pod bikepod not found in cfg-a' };
          if (!isPodReady(pod)) return { pass: false, detail: 'Pod bikepod not Running/Ready' };
          var c = pod.spec.containers && pod.spec.containers[0];
          if (!c || c.image !== 'busybox:1.36') return { pass: false, detail: 'Image: ' + (c && c.image) };
          var vols = pod.spec.volumes || [];
          var bikeVols = vols.filter(function (v) { return v.configMap && v.configMap.name === 'fast-bike'; }).map(function (v) { return v.name; });
          if (bikeVols.length === 0) return { pass: false, detail: 'No volume referencing ConfigMap fast-bike' };
          var mount = (c.volumeMounts || []).find(function (m) {
            return bikeVols.indexOf(m.name) >= 0 && m.mountPath === '/etc/bike';
          });
          if (!mount) return { pass: false, detail: 'Volume not mounted at /etc/bike' };
          return mount.readOnly === true ? true : { pass: false, detail: 'Volume mount must be readOnly: true' };
        }
      }
    ]
  });

  // 5.4 Secret mounted as a volume
  S.register('5.4', {
    setup: function () {
      // Clean cluster
    },
    checks: [
      {
        label: 'Secret specialofday in cfg-b has entree=schnitzel',
        test: function (cluster) {
          var sec = cluster.get('Secret', 'specialofday', 'cfg-b');
          if (!sec) return { pass: false, detail: 'Secret specialofday not found in cfg-b' };
          var val = '';
          if (sec.stringData && sec.stringData.entree !== undefined) {
            val = String(sec.stringData.entree);
          } else if (sec.data && sec.data.entree !== undefined) {
            val = decodeBase64(String(sec.data.entree));
          }
          return val === 'schnitzel' ? true : { pass: false, detail: 'entree="' + val + '"' };
        }
      },
      {
        label: 'Deployment foodie in cfg-b runs nginx and mounts specialofday at /food',
        test: function (cluster) {
          var dep = cluster.get('Deployment', 'foodie', 'cfg-b');
          if (!dep || !dep.spec) return { pass: false, detail: 'Deployment foodie not found in cfg-b' };
          var ready = (dep.status && dep.status.readyReplicas) || 0;
          if (ready < 1) return { pass: false, detail: 'readyReplicas: ' + ready };
          var ps = dep.spec.template && dep.spec.template.spec;
          var c = ps && ps.containers && ps.containers[0];
          if (!c || !/^nginx(:|$)/.test(c.image || '')) return { pass: false, detail: 'Image: ' + (c && c.image) };
          var secVols = (ps.volumes || []).filter(function (v) {
            return v.secret && v.secret.secretName === 'specialofday';
          }).map(function (v) { return v.name; });
          if (secVols.length === 0) return { pass: false, detail: 'No volume referencing secret specialofday' };
          var mount = (c.volumeMounts || []).find(function (m) {
            var mp = (m.mountPath || '').replace(/\/+$/, '');
            return secVols.indexOf(m.name) >= 0 && mp === '/food';
          });
          return mount ? true : { pass: false, detail: 'Secret not mounted at /food' };
        }
      }
    ]
  });

  // 5.5 Update an image, check history, roll back
  S.register('5.5', {
    setup: function (cluster) {
      seedFoodie(cluster);
      cluster.reconcile();
      var dep = cluster.get('Deployment', 'foodie', 'cfg-b');
      setState(cluster, '5.5', { origRev: getRevision(dep) });
    },
    checks: [
      {
        label: 'Deployment foodie was updated to nginx:1.28-alpine (recorded in history) and rolled back',
        test: function (cluster) {
          var dep = cluster.get('Deployment', 'foodie', 'cfg-b');
          if (!dep || !dep.spec) return { pass: false, detail: 'Deployment foodie not found' };
          var st = getState(cluster, '5.5') || { origRev: 1 };
          var curRev = getRevision(dep);
          if (curRev <= st.origRev) {
            return { pass: false, detail: 'Rollout revision has not advanced (still rev ' + curRev + ')' };
          }
          var rss = cluster.get('ReplicaSet', undefined, 'cfg-b') || [];
          var hadBump = rss.some(function (rs) {
            var cs = rs.spec && rs.spec.template && rs.spec.template.spec && rs.spec.template.spec.containers;
            var imgMatch = Array.isArray(cs) && cs.some(function (c) { return c.image === 'nginx:1.28-alpine'; });
            return imgMatch;
          });
          if (!hadBump) {
            return { pass: false, detail: 'No ReplicaSet revision found for nginx:1.28-alpine' };
          }
          return true;
        }
      },
      {
        label: 'Deployment foodie image is rolled back to nginx with 1/1 ready replica',
        test: function (cluster) {
          var dep = cluster.get('Deployment', 'foodie', 'cfg-b');
          if (!dep || !dep.spec) return false;
          var c = dep.spec.template.spec.containers[0];
          if (!c || (c.image !== 'nginx' && c.image !== 'nginx:latest')) {
            return { pass: false, detail: 'Current image is ' + (c && c.image) + ', expected nginx' };
          }
          var ready = (dep.status && dep.status.readyReplicas) || 0;
          return ready >= 1 ? true : { pass: false, detail: 'readyReplicas: ' + ready };
        }
      }
    ]
  });

  // 5.6 Rolling update strategy
  S.register('5.6', {
    setup: function () {
      // Clean cluster
    },
    checks: [
      {
        label: 'Deployment roller in cfg-c has 6 replicas and minReadySeconds=5',
        test: function (cluster) {
          var dep = cluster.get('Deployment', 'roller', 'cfg-c');
          if (!dep || !dep.spec) return { pass: false, detail: 'Deployment roller not found in cfg-c' };
          if (Number(dep.spec.replicas) !== 6) return { pass: false, detail: 'replicas: ' + dep.spec.replicas };
          if (Number(dep.spec.minReadySeconds) !== 5) return { pass: false, detail: 'minReadySeconds: ' + dep.spec.minReadySeconds };
          return true;
        }
      },
      {
        label: 'RollingUpdate strategy has maxUnavailable=0 and maxSurge=2',
        test: function (cluster) {
          var dep = cluster.get('Deployment', 'roller', 'cfg-c');
          if (!dep || !dep.spec) return false;
          var st = dep.spec.strategy || {};
          if (st.type && st.type !== 'RollingUpdate') return { pass: false, detail: 'strategy.type: ' + st.type };
          var ru = st.rollingUpdate || {};
          var ok = Number(ru.maxUnavailable) === 0 && Number(ru.maxSurge) === 2;
          return ok ? true : { pass: false, detail: 'rollingUpdate: ' + JSON.stringify(ru) };
        }
      },
      {
        label: 'Deployment roller updated to nginx:1.28 with 6/6 ready replicas',
        test: function (cluster) {
          var dep = cluster.get('Deployment', 'roller', 'cfg-c');
          if (!dep || !dep.spec) return false;
          var c = dep.spec.template.spec.containers[0];
          if (!c || c.image !== 'nginx:1.28') return { pass: false, detail: 'Image: ' + (c && c.image) + ', expected nginx:1.28' };
          var ready = (dep.status && dep.status.readyReplicas) || 0;
          return ready === 6 ? true : { pass: false, detail: 'readyReplicas: ' + ready + '/6' };
        }
      }
    ]
  });

  // 5.7 Pause, batch changes, resume
  S.register('5.7', {
    setup: function (cluster) {
      seedRoller(cluster, 'nginx:1.28');
      cluster.reconcile();
      var dep = cluster.get('Deployment', 'roller', 'cfg-c');
      setState(cluster, '5.7', { origRev: getRevision(dep) });
    },
    checks: [
      {
        label: 'Deployment roller is resumed, uses nginx:1.28-alpine and MODE=prod',
        test: function (cluster) {
          var dep = cluster.get('Deployment', 'roller', 'cfg-c');
          if (!dep || !dep.spec) return { pass: false, detail: 'Deployment roller not found in cfg-c' };
          if (dep.spec.paused) return { pass: false, detail: 'Deployment is still paused' };
          var c = dep.spec.template.spec.containers[0];
          if (!c || c.image !== 'nginx:1.28-alpine') return { pass: false, detail: 'Image: ' + (c && c.image) };
          var env = (c.env || []).find(function (e) { return e.name === 'MODE'; });
          if (!env || env.value !== 'prod') return { pass: false, detail: 'Missing env MODE=prod' };
          return true;
        }
      },
      {
        label: 'Changes produced only 1 new revision and 6/6 replicas are ready',
        test: function (cluster) {
          var dep = cluster.get('Deployment', 'roller', 'cfg-c');
          if (!dep) return false;
          var st = getState(cluster, '5.7') || { origRev: 1 };
          var curRev = getRevision(dep);
          if (curRev !== st.origRev + 1) {
            return { pass: false, detail: 'Expected revision ' + (st.origRev + 1) + ' (1 new revision), got ' + curRev };
          }
          var ready = (dep.status && dep.status.readyReplicas) || 0;
          return ready === 6 ? true : { pass: false, detail: 'readyReplicas: ' + ready + '/6' };
        }
      }
    ]
  });

  // 5.8 Recreate strategy
  S.register('5.8', {
    setup: function (cluster) {
      seedRoller(cluster, 'nginx:1.28-alpine', [{ name: 'MODE', value: 'prod' }]);
    },
    checks: [
      {
        label: 'Deployment roller in cfg-c uses strategy.type=Recreate without rollingUpdate',
        test: function (cluster) {
          var dep = cluster.get('Deployment', 'roller', 'cfg-c');
          if (!dep || !dep.spec) return { pass: false, detail: 'Deployment roller not found in cfg-c' };
          var st = dep.spec.strategy || {};
          if (st.type !== 'Recreate') return { pass: false, detail: 'strategy.type is ' + st.type + ', expected Recreate' };
          if (st.rollingUpdate) return { pass: false, detail: 'rollingUpdate field must be removed for Recreate' };
          return true;
        }
      }
    ]
  });

  // 5.9 hostPath PV + PVC with a storage class name
  S.register('5.9', {
    setup: function () {
      // Clean cluster
    },
    checks: [
      {
        label: 'PV weblog-pv exists (100Mi, RWO, manual, hostPath /tmp/weblog, Retain)',
        test: function (cluster) {
          var pv = cluster.get('PersistentVolume', 'weblog-pv');
          if (!pv || !pv.spec) return { pass: false, detail: 'PersistentVolume weblog-pv not found' };
          var sp = pv.spec;
          var cap = sp.capacity && sp.capacity.storage;
          var rwo = Array.isArray(sp.accessModes) && sp.accessModes.indexOf('ReadWriteOnce') >= 0;
          var hp = sp.hostPath && sp.hostPath.path === '/tmp/weblog';
          var ok = cap === '100Mi' && rwo && sp.storageClassName === 'manual' &&
            sp.persistentVolumeReclaimPolicy === 'Retain' && hp;
          return ok ? true : { pass: false, detail: 'PV spec mismatch: ' + JSON.stringify(sp) };
        }
      },
      {
        label: 'PVC weblog-pvc exists in cfg-d (50Mi, RWO, manual) and both are Bound',
        test: function (cluster) {
          var pv = cluster.get('PersistentVolume', 'weblog-pv');
          var pvc = cluster.get('PersistentVolumeClaim', 'weblog-pvc', 'cfg-d');
          if (!pvc || !pvc.spec) return { pass: false, detail: 'PVC weblog-pvc not found in cfg-d' };
          var sp = pvc.spec;
          var req = sp.resources && sp.resources.requests && sp.resources.requests.storage;
          var rwo = Array.isArray(sp.accessModes) && sp.accessModes.indexOf('ReadWriteOnce') >= 0;
          if (req !== '50Mi' || !rwo || sp.storageClassName !== 'manual') {
            return { pass: false, detail: 'PVC spec mismatch: ' + JSON.stringify(sp) };
          }
          var pvcPhase = pvc.status && pvc.status.phase;
          var pvPhase = pv && pv.status && pv.status.phase;
          return pvcPhase === 'Bound' && pvPhase === 'Bound'
            ? true
            : { pass: false, detail: 'PV phase=' + pvPhase + ', PVC phase=' + pvcPhase };
        }
      }
    ]
  });

  // 5.10 Shared PVC between two containers
  S.register('5.10', {
    setup: function (cluster) {
      ensureNs(cluster, 'cfg-d');
      cluster.apply({
        apiVersion: 'v1',
        kind: 'PersistentVolume',
        metadata: { name: 'weblog-pv' },
        spec: {
          storageClassName: 'manual',
          capacity: { storage: '100Mi' },
          accessModes: ['ReadWriteOnce'],
          persistentVolumeReclaimPolicy: 'Retain',
          hostPath: { path: '/tmp/weblog' }
        }
      });
      cluster.apply({
        apiVersion: 'v1',
        kind: 'PersistentVolumeClaim',
        metadata: { name: 'weblog-pvc', namespace: 'cfg-d' },
        spec: {
          storageClassName: 'manual',
          accessModes: ['ReadWriteOnce'],
          resources: { requests: { storage: '50Mi' } }
        }
      }, 'cfg-d');
    },
    checks: [
      {
        label: 'Pod basicpod in cfg-d is Running (2/2) and uses PVC weblog-pvc',
        test: function (cluster) {
          var pod = cluster.get('Pod', 'basicpod', 'cfg-d');
          if (!pod || !pod.spec) return { pass: false, detail: 'Pod basicpod not found in cfg-d' };
          if (!isPodReady(pod)) return { pass: false, detail: 'Pod not Running/Ready' };
          var pvcVol = (pod.spec.volumes || []).find(function (v) {
            return v.persistentVolumeClaim && v.persistentVolumeClaim.claimName === 'weblog-pvc';
          });
          return pvcVol ? true : { pass: false, detail: 'No volume referencing PVC weblog-pvc' };
        }
      },
      {
        label: 'Containers webcont (nginx) and tailer (busybox:1.36) both mount weblog-pvc at /var/log/nginx',
        test: function (cluster) {
          var pod = cluster.get('Pod', 'basicpod', 'cfg-d');
          if (!pod || !pod.spec) return false;
          var pvcVol = (pod.spec.volumes || []).find(function (v) {
            return v.persistentVolumeClaim && v.persistentVolumeClaim.claimName === 'weblog-pvc';
          });
          if (!pvcVol) return false;
          var web = findContainer(pod.spec.containers, 'webcont');
          var tailer = findContainer(pod.spec.containers, 'tailer');
          if (!web || !/^nginx(:|$)/.test(web.image || '')) {
            return { pass: false, detail: 'Container webcont (nginx) missing' };
          }
          if (!tailer || tailer.image !== 'busybox:1.36') {
            return { pass: false, detail: 'Container tailer (busybox:1.36) missing' };
          }
          if (!/tail\s+-F\s+\/var\/log\/nginx\/access\.log/.test(cmdString(tailer))) {
            return { pass: false, detail: 'tailer should run tail -F /var/log/nginx/access.log' };
          }
          var webMount = (web.volumeMounts || []).find(function (m) {
            return m.name === pvcVol.name && m.mountPath === '/var/log/nginx';
          });
          var tailMount = (tailer.volumeMounts || []).find(function (m) {
            return m.name === pvcVol.name && m.mountPath === '/var/log/nginx';
          });
          return webMount && tailMount
            ? true
            : { pass: false, detail: 'Both containers must mount the PVC volume at /var/log/nginx' };
        }
      }
    ]
  });

  // 5.11 PVC mounted into an existing Deployment
  S.register('5.11', {
    setup: function (cluster) {
      seedFoodie(cluster);
    },
    checks: [
      {
        label: 'PVC reviewpvc exists in cfg-b (ReadWriteOnce, 200Mi) and is Bound',
        test: function (cluster) {
          var pvc = cluster.get('PersistentVolumeClaim', 'reviewpvc', 'cfg-b');
          if (!pvc || !pvc.spec) return { pass: false, detail: 'PVC reviewpvc not found in cfg-b' };
          var rwo = Array.isArray(pvc.spec.accessModes) && pvc.spec.accessModes.indexOf('ReadWriteOnce') >= 0;
          var req = pvc.spec.resources && pvc.spec.resources.requests && pvc.spec.resources.requests.storage;
          if (!rwo || req !== '200Mi') return { pass: false, detail: 'PVC spec mismatch: ' + JSON.stringify(pvc.spec) };
          var phase = pvc.status && pvc.status.phase;
          return phase === 'Bound' ? true : { pass: false, detail: 'PVC phase: ' + phase };
        }
      },
      {
        label: 'Deployment foodie mounts reviewpvc at /newvol while keeping specialofday at /food',
        test: function (cluster) {
          var dep = cluster.get('Deployment', 'foodie', 'cfg-b');
          if (!dep || !dep.spec) return { pass: false, detail: 'Deployment foodie not found' };
          var ps = dep.spec.template && dep.spec.template.spec;
          var c = findContainer(ps && ps.containers, 'nginx') || (ps && ps.containers && ps.containers[0]);
          if (!c) return false;
          var vols = ps.volumes || [];
          var secVol = vols.find(function (v) { return v.secret && v.secret.secretName === 'specialofday'; });
          var pvcVol = vols.find(function (v) { return v.persistentVolumeClaim && v.persistentVolumeClaim.claimName === 'reviewpvc'; });
          if (!secVol) return { pass: false, detail: 'Existing secret volume specialofday was removed' };
          if (!pvcVol) return { pass: false, detail: 'Missing volume for PVC reviewpvc' };
          var mounts = c.volumeMounts || [];
          var hasFood = mounts.some(function (m) {
            return m.name === secVol.name && (m.mountPath || '').replace(/\/+$/, '') === '/food';
          });
          var hasNewvol = mounts.some(function (m) {
            return m.name === pvcVol.name && (m.mountPath || '').replace(/\/+$/, '') === '/newvol';
          });
          if (!hasFood) return { pass: false, detail: 'Existing /food secret mount missing' };
          if (!hasNewvol) return { pass: false, detail: 'Missing /newvol mount for reviewpvc' };
          var ready = (dep.status && dep.status.readyReplicas) || 0;
          return ready >= 1 ? true : { pass: false, detail: 'readyReplicas: ' + ready };
        }
      }
    ]
  });

  // 5.12 Kustomize: overlay with namespace, prefix and image tag
  S.register('5.12', {
    setup: function (cluster) {
      cluster.vfs.mkdir('/opt/course/5.12/base');
      cluster.vfs.mkdir('/opt/course/5.12/prod');
      cluster.vfs.writeFile('/opt/course/5.12/base/deployment.yaml', [
        'apiVersion: apps/v1',
        'kind: Deployment',
        'metadata:',
        '  name: api',
        'spec:',
        '  replicas: 1',
        '  selector:',
        '    matchLabels:',
        '      app: api',
        '  template:',
        '    metadata:',
        '      labels:',
        '        app: api',
        '    spec:',
        '      containers:',
        '      - name: nginx',
        '        image: nginx:1.27',
        ''
      ].join('\n'));
      cluster.vfs.writeFile('/opt/course/5.12/base/kustomization.yaml', [
        'apiVersion: kustomize.config.k8s.io/v1beta1',
        'kind: Kustomization',
        'resources:',
        '- deployment.yaml',
        ''
      ].join('\n'));
    },
    checks: [
      {
        label: '/opt/course/5.12/prod/kustomization.yaml exists',
        test: function (cluster) {
          return cluster.vfs.exists('/opt/course/5.12/prod/kustomization.yaml')
            ? true
            : { pass: false, detail: '/opt/course/5.12/prod/kustomization.yaml not found' };
        }
      },
      {
        label: 'Deployment prod-api in cfg-prod uses nginx:1.28 with 3/3 ready replicas',
        test: function (cluster) {
          var dep = cluster.get('Deployment', 'prod-api', 'cfg-prod');
          if (!dep || !dep.spec) return { pass: false, detail: 'Deployment prod-api not found in cfg-prod' };
          if (Number(dep.spec.replicas) !== 3) return { pass: false, detail: 'replicas: ' + dep.spec.replicas };
          var c = dep.spec.template && dep.spec.template.spec && dep.spec.template.spec.containers && dep.spec.template.spec.containers[0];
          if (!c || c.image !== 'nginx:1.28') return { pass: false, detail: 'Image: ' + (c && c.image) + ', expected nginx:1.28' };
          var ready = (dep.status && dep.status.readyReplicas) || 0;
          return ready === 3 ? true : { pass: false, detail: 'readyReplicas: ' + ready + '/3' };
        }
      },
      {
        label: 'Generated ConfigMap prod-api-config-* in cfg-prod has LOG_LEVEL=warn',
        test: function (cluster) {
          var cms = cluster.get('ConfigMap', undefined, 'cfg-prod') || [];
          var match = cms.find(function (cm) {
            return cm.metadata && cm.metadata.name &&
              cm.metadata.name.indexOf('prod-api-config') === 0 &&
              cm.data && cm.data.LOG_LEVEL === 'warn';
          });
          return match ? true : { pass: false, detail: 'ConfigMap prod-api-config-* with LOG_LEVEL=warn not found in cfg-prod' };
        }
      }
    ]
  });
})(typeof window !== 'undefined' ? window : globalThis);
