(function (global) {
  'use strict';

  var CKAD = (global.CKAD = global.CKAD || {});
  var scenarios = CKAD.scenarios;

  function ensureNs(cluster, name) {
    if (!cluster.get('Namespace', name)) {
      cluster.apply({
        apiVersion: 'v1',
        kind: 'Namespace',
        metadata: { name: name }
      });
    }
  }

  function decodeBase64(str) {
    if (typeof str !== 'string') return '';
    try {
      if (typeof atob === 'function') return atob(str);
      if (typeof Buffer !== 'undefined') return Buffer.from(str, 'base64').toString('utf8');
    } catch (_e) {
      return str;
    }
    return str;
  }

  function readSecretValue(secret, key) {
    if (!secret) return undefined;
    if (secret.stringData && Object.prototype.hasOwnProperty.call(secret.stringData, key)) {
      return String(secret.stringData[key]);
    }
    if (secret.data && Object.prototype.hasOwnProperty.call(secret.data, key)) {
      return decodeBase64(String(secret.data[key]));
    }
    return undefined;
  }

  function getContainers(resource) {
    if (!resource) return [];
    var spec = resource.spec || {};
    if (spec.template && spec.template.spec) spec = spec.template.spec;
    return Array.isArray(spec.containers) ? spec.containers : [];
  }

  function getPodSpec(resource) {
    if (!resource) return {};
    if (resource.spec && resource.spec.template && resource.spec.template.spec) {
      return resource.spec.template.spec;
    }
    return resource.spec || {};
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

  function matchesCmd(c, needle) {
    var full = []
      .concat(Array.isArray(c.command) ? c.command : (c.command ? [c.command] : []))
      .concat(Array.isArray(c.args) ? c.args : (c.args ? [c.args] : []))
      .join(' ');
    return full.indexOf(needle) !== -1;
  }

  function arrIncludesUpper(arr, val) {
    if (!Array.isArray(arr)) return false;
    var target = String(val).toUpperCase();
    return arr.some(function (x) { return String(x).toUpperCase() === target; });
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
          if (!ep.conditions || ep.conditions.ready !== false) count += 1;
        });
      });
      return count;
    }
    var ep = cluster.get('Endpoints', svcName, ns);
    if (ep && Array.isArray(ep.subsets)) {
      var total = 0;
      ep.subsets.forEach(function (s) { total += (s.addresses || []).length; });
      return total;
    }
    return 0;
  }

  function getHelmRelease(cluster, ns, name) {
    if (!cluster.helm || !cluster.helm.releases) return null;
    var rels = cluster.helm.releases;
    if (typeof rels.get === 'function') {
      return rels.get(ns + ':' + name) || rels.get(ns + '/' + name) || rels.get(name) || null;
    }
    return rels[ns + ':' + name] || rels[ns + '/' + name] || rels[name] || null;
  }

  function getAllHelmReleases(cluster) {
    if (!cluster.helm || !cluster.helm.releases) return [];
    var rels = cluster.helm.releases;
    if (typeof rels.values === 'function') {
      return Array.from(rels.values());
    }
    return Object.keys(rels).map(function (k) { return rels[k]; });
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

  // Task 1 (5 points): multi-container pod with a shared volume
  scenarios.register('mock-1', {
    setup: function (cluster) {
      ensureNs(cluster, 'mock-1');
    },
    checks: [
      {
        label: 'Pod web-logger exists in mock-1 and is 2/2 Running',
        points: 1,
        test: function (cluster) {
          var pod = cluster.get('Pod', 'web-logger', 'mock-1');
          return isPodReady(pod) && getContainers(pod).length === 2;
        }
      },
      {
        label: 'Volume logs is an emptyDir with sizeLimit 50Mi',
        points: 1,
        test: function (cluster) {
          var pod = cluster.get('Pod', 'web-logger', 'mock-1');
          var vols = (pod && pod.spec && pod.spec.volumes) || [];
          return vols.some(function (v) {
            return v.name === 'logs' && v.emptyDir &&
              parseMemoryBytes(v.emptyDir.sizeLimit) === parseMemoryBytes('50Mi');
          });
        }
      },
      {
        label: 'Container web (nginx:1.27, port 80) mounts logs at /var/log/nginx',
        points: 1,
        test: function (cluster) {
          var pod = cluster.get('Pod', 'web-logger', 'mock-1');
          var c = getContainers(pod).find(function (x) { return x.name === 'web'; });
          if (!c || String(c.image || '').indexOf('nginx:1.27') !== 0) return false;
          var m = (c.volumeMounts || []).find(function (vm) {
            return vm.name === 'logs' && vm.mountPath === '/var/log/nginx';
          });
          return Boolean(m);
        }
      },
      {
        label: 'Container shipper (busybox:1.36) mounts logs at /logs readOnly',
        points: 1,
        test: function (cluster) {
          var pod = cluster.get('Pod', 'web-logger', 'mock-1');
          var c = getContainers(pod).find(function (x) { return x.name === 'shipper'; });
          if (!c || String(c.image || '').indexOf('busybox') !== 0) return false;
          return (c.volumeMounts || []).some(function (vm) {
            return vm.name === 'logs' && vm.mountPath === '/logs' && vm.readOnly === true;
          });
        }
      },
      {
        label: 'Container shipper runs tail -F /logs/access.log',
        points: 1,
        test: function (cluster) {
          var pod = cluster.get('Pod', 'web-logger', 'mock-1');
          var c = getContainers(pod).find(function (x) { return x.name === 'shipper'; });
          return Boolean(c && matchesCmd(c, 'tail') && matchesCmd(c, '/logs/access.log'));
        }
      }
    ]
  });

  // Task 2 (5 points): Job
  scenarios.register('mock-2', {
    setup: function (cluster) {
      ensureNs(cluster, 'mock-2');
      cluster.vfs.mkdir('/opt/course/exam/2');
    },
    checks: [
      {
        label: 'Job pi in mock-2 sets completions: 4 and parallelism: 2',
        points: 2,
        test: function (cluster) {
          var job = cluster.get('Job', 'pi', 'mock-2');
          if (!job || !job.spec) return false;
          var c = getContainers(job)[0];
          var imgOk = c && String(c.image || '').indexOf('perl:5.40') === 0;
          return imgOk && Number(job.spec.completions) === 4 && Number(job.spec.parallelism) === 2;
        }
      },
      {
        label: 'Job pi sets backoffLimit: 3',
        points: 1,
        test: function (cluster) {
          var job = cluster.get('Job', 'pi', 'mock-2');
          return Boolean(job && job.spec && Number(job.spec.backoffLimit) === 3);
        }
      },
      {
        label: 'Job pi sets ttlSecondsAfterFinished: 120',
        points: 1,
        test: function (cluster) {
          var job = cluster.get('Job', 'pi', 'mock-2');
          return Boolean(job && job.spec && Number(job.spec.ttlSecondsAfterFinished) === 120);
        }
      },
      {
        label: '/opt/course/exam/2/pi.txt contains pi digits output',
        points: 1,
        test: function (cluster) {
          var txt = cluster.vfs.readFile('/opt/course/exam/2/pi.txt');
          return typeof txt === 'string' && /3\.14159/.test(txt);
        }
      }
    ]
  });

  // Task 3 (4 points): CronJob
  scenarios.register('mock-3', {
    setup: function (cluster) {
      ensureNs(cluster, 'mock-3');
    },
    checks: [
      {
        label: 'CronJob report in mock-3 uses schedule "30 * * * *"',
        points: 1,
        test: function (cluster) {
          var cj = cluster.get('CronJob', 'report', 'mock-3');
          return Boolean(cj && cj.spec && cj.spec.schedule === '30 * * * *');
        }
      },
      {
        label: 'jobTemplate.spec sets activeDeadlineSeconds: 40',
        points: 1,
        test: function (cluster) {
          var cj = cluster.get('CronJob', 'report', 'mock-3');
          var jt = cj && cj.spec && cj.spec.jobTemplate && cj.spec.jobTemplate.spec;
          return Boolean(jt && Number(jt.activeDeadlineSeconds) === 40);
        }
      },
      {
        label: 'concurrencyPolicy is Replace and successfulJobsHistoryLimit is 1',
        points: 1,
        test: function (cluster) {
          var cj = cluster.get('CronJob', 'report', 'mock-3');
          return Boolean(cj && cj.spec &&
            cj.spec.concurrencyPolicy === 'Replace' &&
            Number(cj.spec.successfulJobsHistoryLimit) === 1);
        }
      },
      {
        label: 'Manual Job report-now exists in mock-3',
        points: 1,
        test: function (cluster) {
          return Boolean(cluster.get('Job', 'report-now', 'mock-3'));
        }
      }
    ]
  });

  // Task 4 (6 points): build and save an image
  scenarios.register('mock-4', {
    setup: function (cluster) {
      cluster.vfs.mkdir('/opt/course/exam/4');
    },
    checks: [
      {
        label: '/opt/course/exam/4/Dockerfile uses nginx:1.27-alpine and sets index.html to CKAD mock v2',
        points: 2,
        test: function (cluster) {
          var df = cluster.vfs.readFile('/opt/course/exam/4/Dockerfile');
          if (typeof df !== 'string') return false;
          var hasFrom = /FROM\s+(?:docker\.io\/library\/)?nginx:1\.27-alpine/i.test(df);
          var hasTarget = df.indexOf('/usr/share/nginx/html/index.html') !== -1;
          var idxFile = cluster.vfs.readFile('/opt/course/exam/4/index.html');
          var hasContent = df.indexOf('CKAD mock v2') !== -1 ||
            (typeof idxFile === 'string' && idxFile.indexOf('CKAD mock v2') !== -1);
          return hasFrom && hasTarget && hasContent;
        }
      },
      {
        label: 'Image mock-web:v2 is built in container runtime',
        points: 2,
        test: function (cluster) {
          var imgs = cluster.docker && cluster.docker.images;
          if (!imgs) return false;
          if (typeof imgs.has === 'function') {
            return imgs.has('mock-web:v2') || imgs.has('docker.io/library/mock-web:v2') ||
              Array.from(imgs.keys()).some(function (k) { return k === 'mock-web:v2' || k.endsWith('/mock-web:v2'); });
          }
          return Boolean(imgs['mock-web:v2']);
        }
      },
      {
        label: '/opt/course/exam/4/mock-web-v2.tar archive exists',
        points: 2,
        test: function (cluster) {
          return cluster.vfs.exists('/opt/course/exam/4/mock-web-v2.tar');
        }
      }
    ]
  });

  // Task 5 (7 points): rolling update and rollback
  scenarios.register('mock-5', {
    setup: function (cluster) {
      ensureNs(cluster, 'mock-5');
      cluster.vfs.mkdir('/opt/course/exam/5');
    },
    checks: [
      {
        label: 'Deployment frontend has 4 replicas with RollingUpdate maxUnavailable 0 / maxSurge 1',
        points: 2,
        test: function (cluster) {
          var dep = cluster.get('Deployment', 'frontend', 'mock-5');
          if (!dep || !dep.spec || Number(dep.spec.replicas) !== 4) return false;
          var st = dep.spec.strategy || {};
          var ru = st.rollingUpdate || {};
          return (!st.type || st.type === 'RollingUpdate') &&
            Number(ru.maxUnavailable) === 0 &&
            Number(ru.maxSurge) === 1;
        }
      },
      {
        label: 'kubernetes.io/change-cause annotation is recorded',
        points: 1,
        test: function (cluster) {
          var dep = cluster.get('Deployment', 'frontend', 'mock-5');
          if (!dep) return false;
          var depAnn = (dep.metadata && dep.metadata.annotations) || {};
          if (depAnn['kubernetes.io/change-cause']) return true;
          var rss = (cluster.get('ReplicaSet', null, 'mock-5') || []).filter(function (rs) {
            return rs.metadata && rs.metadata.name && rs.metadata.name.indexOf('frontend') === 0;
          });
          return rss.some(function (rs) {
            var ann = (rs.metadata && rs.metadata.annotations) || {};
            return Boolean(ann['kubernetes.io/change-cause']);
          });
        }
      },
      {
        label: 'Deployment frontend currently runs nginx:1.27 with 4/4 ready replicas',
        points: 2,
        test: function (cluster) {
          var dep = cluster.get('Deployment', 'frontend', 'mock-5');
          var c = getContainers(dep)[0];
          return Boolean(dep && dep.status && dep.status.readyReplicas === 4 &&
            c && String(c.image || '') === 'nginx:1.27');
        }
      },
      {
        label: '/opt/course/exam/5/revision.txt records the rolled-back-to revision number',
        points: 2,
        test: function (cluster) {
          var txt = cluster.vfs.readFile('/opt/course/exam/5/revision.txt');
          if (typeof txt !== 'string') return false;
          var rev = txt.trim();
          return /^\d+$/.test(rev) && Number(rev) >= 1;
        }
      }
    ]
  });

  // Task 6 (6 points): canary
  scenarios.register('mock-6', {
    setup: function (cluster) {
      ensureNs(cluster, 'mock-6');
      cluster.apply({
        apiVersion: 'apps/v1',
        kind: 'Deployment',
        metadata: { name: 'checkout-v1', namespace: 'mock-6' },
        spec: {
          replicas: 3,
          selector: { matchLabels: { app: 'checkout', version: 'v1' } },
          template: {
            metadata: { labels: { app: 'checkout', version: 'v1' } },
            spec: { containers: [{ name: 'nginx', image: 'nginx:1.27', ports: [{ containerPort: 80 }] }] }
          }
        }
      });
      cluster.apply({
        apiVersion: 'v1',
        kind: 'Service',
        metadata: { name: 'checkout', namespace: 'mock-6' },
        spec: {
          selector: { app: 'checkout' },
          ports: [{ port: 80, targetPort: 80 }]
        }
      });
    },
    checks: [
      {
        label: 'Deployment checkout-v2 (nginx:1.28) has labels app=checkout, version=v2',
        points: 2,
        test: function (cluster) {
          var dep = cluster.get('Deployment', 'checkout-v2', 'mock-6');
          if (!dep) return false;
          var c = getContainers(dep)[0];
          var lbls = (dep.spec && dep.spec.template && dep.spec.template.metadata && dep.spec.template.metadata.labels) || {};
          return c && String(c.image || '') === 'nginx:1.28' &&
            lbls.app === 'checkout' && lbls.version === 'v2';
        }
      },
      {
        label: 'checkout-v1 has 3 ready replicas and checkout-v2 has 1 ready replica',
        points: 2,
        test: function (cluster) {
          var d1 = cluster.get('Deployment', 'checkout-v1', 'mock-6');
          var d2 = cluster.get('Deployment', 'checkout-v2', 'mock-6');
          return Boolean(d1 && d1.status && d1.status.readyReplicas === 3 &&
            d2 && d2.status && d2.status.readyReplicas === 1);
        }
      },
      {
        label: 'Service checkout selector remains app=checkout with 4 ready endpoints',
        points: 2,
        test: function (cluster) {
          var svc = cluster.get('Service', 'checkout', 'mock-6');
          if (!svc || !svc.spec || !svc.spec.selector) return false;
          var keys = Object.keys(svc.spec.selector);
          return keys.length === 1 && svc.spec.selector.app === 'checkout' &&
            getReadyEndpointsCount(cluster, 'checkout', 'mock-6') === 4;
        }
      }
    ]
  });

  // Task 7 (7 points): Helm
  scenarios.register('mock-7', {
    setup: function (cluster) {
      ensureNs(cluster, 'mock-7');
      cluster.vfs.mkdir('/opt/course/exam/7');
    },
    checks: [
      {
        label: 'Helm release cache is deployed in mock-7 from podinfo/podinfo (6.17.0)',
        points: 2,
        test: function (cluster) {
          var rel = getHelmRelease(cluster, 'mock-7', 'cache');
          if (!rel) return false;
          var statusOk = String(rel.status || '').toLowerCase() === 'deployed';
          var chartOk = String(rel.chart || '').toLowerCase().indexOf('podinfo') !== -1;
          var verOk = !rel.version || String(rel.version).indexOf('6.17.0') !== -1;
          return statusOk && chartOk && verOk;
        }
      },
      {
        label: 'Values keep replicaCount=2, redis.enabled=true and set ui.message=mock-exam',
        points: 2,
        test: function (cluster) {
          var rel = getHelmRelease(cluster, 'mock-7', 'cache');
          if (!rel || !rel.values) return false;
          var v = rel.values;
          return Number(v.replicaCount) === 2 &&
            Boolean(v.redis && (v.redis.enabled === true || v.redis.enabled === 'true')) &&
            Boolean(v.ui && v.ui.message === 'mock-exam');
        }
      },
      {
        label: '/opt/course/exam/7/releases.txt contains helm list output for cache',
        points: 1,
        test: function (cluster) {
          var txt = cluster.vfs.readFile('/opt/course/exam/7/releases.txt');
          return typeof txt === 'string' && txt.indexOf('cache') !== -1;
        }
      },
      {
        label: '/opt/course/exam/7/broken.txt records failed/pending release name or none',
        points: 2,
        test: function (cluster) {
          var txt = cluster.vfs.readFile('/opt/course/exam/7/broken.txt');
          if (typeof txt !== 'string' || !txt.trim()) return false;
          var broken = getAllHelmReleases(cluster).filter(function (r) {
            var st = String(r.status || '').toLowerCase();
            return st === 'failed' || st === 'pending-install';
          });
          var val = txt.trim().toLowerCase();
          if (broken.length === 0) return val === 'none';
          return broken.some(function (r) { return val.indexOf(String(r.name).toLowerCase()) !== -1; });
        }
      }
    ]
  });

  // Task 8 (6 points): probes
  scenarios.register('mock-8', {
    setup: function (cluster) {
      ensureNs(cluster, 'mock-8');
    },
    checks: [
      {
        label: 'Deployment api (nginx:1.27, 2 replicas) has startupProbe HTTP / port 80, period 5, failureThreshold 12',
        points: 2,
        test: function (cluster) {
          var dep = cluster.get('Deployment', 'api', 'mock-8');
          if (!dep || !dep.status || dep.status.readyReplicas !== 2) return false;
          var c = getContainers(dep)[0];
          var sp = c && c.startupProbe;
          return Boolean(sp && sp.httpGet && sp.httpGet.path === '/' && Number(sp.httpGet.port) === 80 &&
            Number(sp.periodSeconds) === 5 && Number(sp.failureThreshold) === 12);
        }
      },
      {
        label: 'readinessProbe: HTTP GET / on port 80, periodSeconds 5',
        points: 2,
        test: function (cluster) {
          var dep = cluster.get('Deployment', 'api', 'mock-8');
          var c = getContainers(dep)[0];
          var rp = c && c.readinessProbe;
          return Boolean(rp && rp.httpGet && rp.httpGet.path === '/' && Number(rp.httpGet.port) === 80 &&
            Number(rp.periodSeconds) === 5);
        }
      },
      {
        label: 'livenessProbe: tcpSocket port 80, initialDelaySeconds 10, periodSeconds 15',
        points: 2,
        test: function (cluster) {
          var dep = cluster.get('Deployment', 'api', 'mock-8');
          var c = getContainers(dep)[0];
          var lp = c && c.livenessProbe;
          return Boolean(lp && lp.tcpSocket && Number(lp.tcpSocket.port) === 80 &&
            Number(lp.initialDelaySeconds) === 10 && Number(lp.periodSeconds) === 15);
        }
      }
    ]
  });

  // Task 9 (5 points): fix a deprecated manifest
  scenarios.register('mock-9', {
    setup: function (cluster) {
      ensureNs(cluster, 'mock-9');
      cluster.vfs.mkdir('/opt/course/exam/9');
      cluster.vfs.writeFile(
        '/opt/course/exam/9/broken.yaml',
        [
          'apiVersion: extensions/v1beta1',
          'kind: Deployment',
          'metadata:',
          '  name: legacy-api',
          '  namespace: mock-9',
          'spec:',
          '  replicas: 2',
          '  template:',
          '    metadata:',
          '      labels:',
          '        app: legacy-api',
          '    spec:',
          '      containers:',
          '      - name: api',
          '        image: nginx:1.27',
          '        ports:',
          '        - containerPort: 80',
          ''
        ].join('\n')
      );
    },
    checks: [
      {
        label: '/opt/course/exam/9/broken.yaml fixed in place (apps/v1 + selector)',
        points: 3,
        test: function (cluster) {
          var txt = cluster.vfs.readFile('/opt/course/exam/9/broken.yaml');
          if (typeof txt !== 'string') return false;
          if (CKAD.yaml && typeof CKAD.yaml.parse === 'function') {
            var doc = CKAD.yaml.parse(txt);
            return Boolean(doc && doc.apiVersion === 'apps/v1' &&
              doc.kind === 'Deployment' &&
              doc.spec && doc.spec.selector && doc.spec.selector.matchLabels &&
              doc.spec.selector.matchLabels.app === 'legacy-api');
          }
          return txt.indexOf('apps/v1') !== -1 && txt.indexOf('selector:') !== -1;
        }
      },
      {
        label: 'Deployment legacy-api in mock-9 has 2/2 ready replicas',
        points: 2,
        test: function (cluster) {
          var dep = cluster.get('Deployment', 'legacy-api', 'mock-9');
          return Boolean(dep && dep.status && dep.status.readyReplicas === 2);
        }
      }
    ]
  });

  // Task 10 (4 points): logs, events, endpoints
  scenarios.register('mock-10', {
    setup: function (cluster) {
      ensureNs(cluster, 'mock-10');
      cluster.vfs.mkdir('/opt/course/exam/10');
      cluster.apply({
        apiVersion: 'apps/v1',
        kind: 'Deployment',
        metadata: { name: 'orders', namespace: 'mock-10' },
        spec: {
          replicas: 1,
          selector: { matchLabels: { app: 'orders' } },
          template: {
            metadata: { labels: { app: 'orders' } },
            spec: { containers: [{ name: 'nginx', image: 'nginx:1.27', ports: [{ containerPort: 80 }] }] }
          }
        }
      });
      cluster.apply({
        apiVersion: 'v1',
        kind: 'Service',
        metadata: { name: 'orders', namespace: 'mock-10' },
        spec: {
          selector: { app: 'orders' },
          ports: [{ port: 80, targetPort: 8080 }]
        }
      });
      var logLines = [];
      for (var i = 1; i <= 60; i++) {
        logLines.push('line ' + i);
        if (i % 5 === 0) logLines.push('ERROR code=' + i);
      }
      cluster.apply({
        apiVersion: 'v1',
        kind: 'Pod',
        metadata: { name: 'noisy', namespace: 'mock-10', annotations: { 'ckad.sim/logs': logLines.join('\n') } },
        spec: {
          containers: [{
            name: 'noisy',
            image: 'busybox:1.36',
            command: ['sh', '-c', 'i=0; while true; do i=$((i+1)); echo "line $i"; [ $((i%5)) -eq 0 ] && echo "ERROR code=$i"; sleep 1; done']
          }]
        }
      });
    },
    checks: [
      {
        label: '/opt/course/exam/10/errors.txt contains the last 10 ERROR lines from noisy',
        points: 2,
        test: function (cluster) {
          var txt = cluster.vfs.readFile('/opt/course/exam/10/errors.txt');
          if (typeof txt !== 'string' || !txt.trim()) return false;
          var lines = txt.trim().split(/\r?\n/).filter(Boolean);
          return lines.length >= 1 && lines.length <= 10 &&
            lines.every(function (l) { return l.indexOf('ERROR') !== -1; });
        }
      },
      {
        label: 'Service orders fixed (targetPort 80) and endpoints written to /opt/course/exam/10/endpoints.txt',
        points: 2,
        test: function (cluster) {
          var svc = cluster.get('Service', 'orders', 'mock-10');
          if (!svc || !svc.spec || !Array.isArray(svc.spec.ports)) return false;
          var portOk = svc.spec.ports.some(function (p) { return Number(p.targetPort) === 80; });
          var epOk = getReadyEndpointsCount(cluster, 'orders', 'mock-10') >= 1;
          var txt = cluster.vfs.readFile('/opt/course/exam/10/endpoints.txt');
          var fileOk = typeof txt === 'string' && /\d+\.\d+\.\d+\.\d+:\d+/.test(txt);
          return portOk && epOk && fileOk;
        }
      }
    ]
  });

  // Task 11 (7 points): ConfigMap and Secret
  scenarios.register('mock-11', {
    setup: function (cluster) {
      ensureNs(cluster, 'mock-11');
    },
    checks: [
      {
        label: 'ConfigMap app-config has APP_MODE=production, APP_PORT=8080, and app.properties=cache.size=256',
        points: 2,
        test: function (cluster) {
          var cm = cluster.get('ConfigMap', 'app-config', 'mock-11');
          var d = (cm && cm.data) || {};
          return d.APP_MODE === 'production' &&
            String(d.APP_PORT) === '8080' &&
            typeof d['app.properties'] === 'string' &&
            d['app.properties'].trim() === 'cache.size=256';
        }
      },
      {
        label: 'Secret app-secret has DB_PASSWORD=s3cr3t!',
        points: 1,
        test: function (cluster) {
          var sec = cluster.get('Secret', 'app-secret', 'mock-11');
          return readSecretValue(sec, 'DB_PASSWORD') === 's3cr3t!';
        }
      },
      {
        label: 'Pod app uses envFrom app-config and env DB_PASSWORD from Secret app-secret',
        points: 2,
        test: function (cluster) {
          var pod = cluster.get('Pod', 'app', 'mock-11');
          var c = getContainers(pod)[0];
          if (!isPodRunning(pod) || !c) return false;
          var envFromOk = Array.isArray(c.envFrom) && c.envFrom.some(function (ef) {
            return ef.configMapRef && ef.configMapRef.name === 'app-config';
          });
          var dbEnvOk = Array.isArray(c.env) && c.env.some(function (e) {
            return e.name === 'DB_PASSWORD' && e.valueFrom && e.valueFrom.secretKeyRef &&
              e.valueFrom.secretKeyRef.name === 'app-secret' && e.valueFrom.secretKeyRef.key === 'DB_PASSWORD';
          });
          return envFromOk && dbEnvOk;
        }
      },
      {
        label: 'Only app.properties from app-config is mounted at /etc/app/app.properties',
        points: 2,
        test: function (cluster) {
          var pod = cluster.get('Pod', 'app', 'mock-11');
          var c = getContainers(pod)[0];
          var vols = (pod && pod.spec && pod.spec.volumes) || [];
          if (!c) return false;
          var mounts = Array.isArray(c.volumeMounts) ? c.volumeMounts : [];
          return mounts.some(function (m) {
            var v = vols.find(function (vol) { return vol.name === m.name; });
            if (!v || !v.configMap || v.configMap.name !== 'app-config') return false;
            if (m.mountPath === '/etc/app/app.properties' && m.subPath === 'app.properties') {
              return true;
            }
            if (m.mountPath === '/etc/app' && Array.isArray(v.configMap.items) && v.configMap.items.length === 1) {
              return v.configMap.items[0].key === 'app.properties' && v.configMap.items[0].path === 'app.properties';
            }
            return false;
          });
        }
      }
    ]
  });

  // Task 12 (6 points): SecurityContext
  scenarios.register('mock-12', {
    setup: function (cluster) {
      ensureNs(cluster, 'mock-12');
    },
    checks: [
      {
        label: 'Pod secure sets pod-level runAsUser: 1001, runAsGroup: 1001, fsGroup: 2001',
        points: 2,
        test: function (cluster) {
          var pod = cluster.get('Pod', 'secure', 'mock-12');
          var sc = (pod && pod.spec && pod.spec.securityContext) || {};
          return isPodRunning(pod) &&
            Number(sc.runAsUser) === 1001 &&
            Number(sc.runAsGroup) === 1001 &&
            Number(sc.fsGroup) === 2001;
        }
      },
      {
        label: 'Container enforces non-root, readOnlyRootFilesystem, no priv-esc, drops ALL, adds NET_BIND_SERVICE',
        points: 3,
        test: function (cluster) {
          var pod = cluster.get('Pod', 'secure', 'mock-12');
          var c = getContainers(pod)[0];
          var sc = (c && c.securityContext) || {};
          var caps = sc.capabilities || {};
          var addArr = Array.isArray(caps.add) ? caps.add : [];
          return sc.runAsNonRoot === true &&
            sc.readOnlyRootFilesystem === true &&
            sc.allowPrivilegeEscalation === false &&
            arrIncludesUpper(caps.drop, 'ALL') &&
            addArr.length === 1 &&
            arrIncludesUpper(addArr, 'NET_BIND_SERVICE');
        }
      },
      {
        label: 'Writable emptyDir volume mounted at /data',
        points: 1,
        test: function (cluster) {
          var pod = cluster.get('Pod', 'secure', 'mock-12');
          var c = getContainers(pod)[0];
          var vols = (pod && pod.spec && pod.spec.volumes) || [];
          if (!c) return false;
          var m = (c.volumeMounts || []).find(function (vm) {
            return vm.mountPath === '/data' && vm.readOnly !== true;
          });
          if (!m) return false;
          return vols.some(function (v) { return v.name === m.name && v.emptyDir !== undefined; });
        }
      }
    ]
  });

  // Task 13 (6 points): ServiceAccount and RBAC
  scenarios.register('mock-13', {
    setup: function (cluster) {
      ensureNs(cluster, 'mock-13');
      cluster.vfs.mkdir('/opt/course/exam/13');
    },
    checks: [
      {
        label: 'ServiceAccount deployer exists in mock-13',
        points: 1,
        test: function (cluster) {
          return Boolean(cluster.get('ServiceAccount', 'deployer', 'mock-13'));
        }
      },
      {
        label: 'RBAC allows get/list/watch/create/update/patch on deployments and list on pods in mock-13 only',
        points: 2,
        test: function (cluster) {
          var sa = 'system:serviceaccount:mock-13:deployer';
          var allowedVerbs = ['get', 'list', 'watch', 'create', 'update', 'patch'];
          var depsOk = allowedVerbs.every(function (v) {
            return cluster.canI(sa, v, 'deployments', 'mock-13') === true;
          });
          var noDel = cluster.canI(sa, 'delete', 'deployments', 'mock-13') === false;
          var podsOk = cluster.canI(sa, 'list', 'pods', 'mock-13') === true &&
            cluster.canI(sa, 'delete', 'pods', 'mock-13') === false;
          var nsScoped = cluster.canI(sa, 'list', 'deployments', 'default') === false &&
            cluster.canI(sa, 'list', 'pods', 'default') === false;
          return depsOk && noDel && podsOk && nsScoped;
        }
      },
      {
        label: 'RoleBinding(s) in mock-13 bind Role(s) to ServiceAccount deployer',
        points: 1,
        test: function (cluster) {
          var rbs = cluster.get('RoleBinding', null, 'mock-13') || [];
          return rbs.some(function (rb) {
            return rb.roleRef && rb.roleRef.kind === 'Role' &&
              Array.isArray(rb.subjects) && rb.subjects.some(function (s) {
                return s.kind === 'ServiceAccount' && s.name === 'deployer';
              });
          });
        }
      },
      {
        label: 'Deployment toolbox uses serviceAccountName deployer',
        points: 1,
        test: function (cluster) {
          var dep = cluster.get('Deployment', 'toolbox', 'mock-13');
          var ps = getPodSpec(dep);
          return Boolean(dep && ps.serviceAccountName === 'deployer');
        }
      },
      {
        label: '/opt/course/exam/13/can-delete.txt contains no',
        points: 1,
        test: function (cluster) {
          var txt = cluster.vfs.readFile('/opt/course/exam/13/can-delete.txt');
          return typeof txt === 'string' && txt.trim().toLowerCase() === 'no';
        }
      }
    ]
  });

  // Task 14 (6 points): resources, quota and limits
  scenarios.register('mock-14', {
    setup: function (cluster) {
      ensureNs(cluster, 'mock-14');
    },
    checks: [
      {
        label: 'ResourceQuota mem-cpu enforces CPU/memory requests/limits and pods=10',
        points: 2,
        test: function (cluster) {
          var rq = cluster.get('ResourceQuota', 'mem-cpu', 'mock-14');
          var h = (rq && rq.spec && rq.spec.hard) || {};
          return parseCpuMillicores(h['requests.cpu']) === 2000 &&
            parseMemoryBytes(h['requests.memory']) === parseMemoryBytes('2Gi') &&
            parseCpuMillicores(h['limits.cpu']) === 4000 &&
            parseMemoryBytes(h['limits.memory']) === parseMemoryBytes('4Gi') &&
            Number(h.pods) === 10;
        }
      },
      {
        label: 'LimitRange defaults sets 100m/128Mi request and 250m/256Mi limit',
        points: 2,
        test: function (cluster) {
          var lr = cluster.get('LimitRange', 'defaults', 'mock-14');
          var lims = (lr && lr.spec && lr.spec.limits) || [];
          return lims.some(function (l) {
            var dr = l.defaultRequest || {};
            var d = l.default || {};
            return parseCpuMillicores(dr.cpu) === 100 &&
              parseMemoryBytes(dr.memory) === parseMemoryBytes('128Mi') &&
              parseCpuMillicores(d.cpu) === 250 &&
              parseMemoryBytes(d.memory) === parseMemoryBytes('256Mi');
          });
        }
      },
      {
        label: 'Deployment worker (3 replicas) requests 200m/256Mi and limits 500m/512Mi',
        points: 2,
        test: function (cluster) {
          var dep = cluster.get('Deployment', 'worker', 'mock-14');
          if (!dep || !dep.status || dep.status.readyReplicas !== 3) return false;
          var c = getContainers(dep)[0];
          var res = (c && c.resources) || {};
          var req = res.requests || {};
          var lim = res.limits || {};
          return parseCpuMillicores(req.cpu) === 200 &&
            parseMemoryBytes(req.memory) === parseMemoryBytes('256Mi') &&
            parseCpuMillicores(lim.cpu) === 500 &&
            parseMemoryBytes(lim.memory) === parseMemoryBytes('512Mi');
        }
      }
    ]
  });

  // Task 15 (8 points): NetworkPolicy
  scenarios.register('mock-15', {
    setup: function (cluster) {
      ensureNs(cluster, 'mock-15');
    },
    checks: [
      {
        label: 'db, backend, frontend exist and NetworkPolicy db-policy allows ingress only from app=backend on TCP 6379',
        points: 4,
        test: function (cluster) {
          var db = cluster.get('Deployment', 'db', 'mock-15');
          var be = cluster.get('Deployment', 'backend', 'mock-15');
          var fe = cluster.get('Deployment', 'frontend', 'mock-15');
          var np = cluster.get('NetworkPolicy', 'db-policy', 'mock-15');
          if (!db || !be || !fe || !np || !np.spec) return false;
          var ps = np.spec.podSelector && np.spec.podSelector.matchLabels;
          if (!ps || ps.app !== 'db') return false;
          var ruleOk = (np.spec.ingress || []).some(function (rule) {
            var fromOk = (rule.from || []).some(function (f) {
              return f.podSelector && f.podSelector.matchLabels && f.podSelector.matchLabels.app === 'backend';
            });
            var portOk = (rule.ports || []).some(function (p) {
              return (!p.protocol || p.protocol === 'TCP') && Number(p.port) === 6379;
            });
            return fromOk && portOk;
          });
          if (!ruleOk) return false;
          var dbPod = (cluster.get('Pod', null, 'mock-15') || []).find(function (p) {
            return p.metadata && p.metadata.labels && p.metadata.labels.app === 'db';
          });
          if (!dbPod) return false;
          var beProbe = { metadata: { name: '_be', namespace: 'mock-15', labels: { app: 'backend' } } };
          var feProbe = { metadata: { name: '_fe', namespace: 'mock-15', labels: { app: 'frontend' } } };
          var allowBe = cluster.canConnect(beProbe, dbPod, 6379);
          var denyFe = cluster.canConnect(feProbe, dbPod, 6379);
          return Boolean(allowBe && allowBe.allowed === true) &&
            Boolean(denyFe && denyFe.allowed === false);
        }
      },
      {
        label: 'NetworkPolicy backend-egress allows egress from app=backend to app=db:6379 and DNS (53)',
        points: 4,
        test: function (cluster) {
          var np = cluster.get('NetworkPolicy', 'backend-egress', 'mock-15');
          if (!np || !np.spec) return false;
          var ps = np.spec.podSelector && np.spec.podSelector.matchLabels;
          if (!ps || ps.app !== 'backend') return false;
          var pt = np.spec.policyTypes || [];
          if (pt.indexOf('Egress') === -1 && (!np.spec.egress || np.spec.egress.length === 0)) return false;
          var hasDb = false;
          var hasDns = false;
          (np.spec.egress || []).forEach(function (rule) {
            var toDb = (rule.to || []).some(function (t) {
              return t.podSelector && t.podSelector.matchLabels && t.podSelector.matchLabels.app === 'db';
            });
            var port6379 = (rule.ports || []).some(function (p) {
              return (!p.protocol || p.protocol === 'TCP') && Number(p.port) === 6379;
            });
            if (toDb && port6379) hasDb = true;

            var anyNsOrAll = !rule.to || rule.to.length === 0 || rule.to.some(function (t) {
              return Boolean(t.namespaceSelector);
            });
            var port53 = (rule.ports || []).some(function (p) { return Number(p.port) === 53; });
            if (anyNsOrAll && port53) hasDns = true;
          });
          return hasDb && hasDns;
        }
      }
    ]
  });

  // Task 16 (12 points): Services and Ingress
  scenarios.register('mock-16', {
    setup: function (cluster) {
      ensureNs(cluster, 'mock-16');
      cluster.vfs.mkdir('/opt/course/exam/16');
      cluster.apply({
        apiVersion: 'apps/v1',
        kind: 'Deployment',
        metadata: { name: 'shop', namespace: 'mock-16' },
        spec: {
          replicas: 2,
          selector: { matchLabels: { app: 'shop' } },
          template: {
            metadata: { labels: { app: 'shop' } },
            spec: { containers: [{ name: 'nginx', image: 'nginx:1.27', ports: [{ containerPort: 80 }] }] }
          }
        }
      });
      cluster.apply({
        apiVersion: 'apps/v1',
        kind: 'Deployment',
        metadata: { name: 'shop-api', namespace: 'mock-16' },
        spec: {
          replicas: 1,
          selector: { matchLabels: { app: 'shop-api' } },
          template: {
            metadata: { labels: { app: 'shop-api' } },
            spec: { containers: [{ name: 'httpd', image: 'httpd:2.4', ports: [{ containerPort: 80 }] }] }
          }
        }
      });
    },
    checks: [
      {
        label: 'ClusterIP Service shop-svc exposes shop on port 80 with 2 endpoints',
        points: 2,
        test: function (cluster) {
          var svc = cluster.get('Service', 'shop-svc', 'mock-16');
          if (!svc || !svc.spec) return false;
          var typeOk = !svc.spec.type || svc.spec.type === 'ClusterIP';
          var portOk = Array.isArray(svc.spec.ports) && svc.spec.ports.some(function (p) {
            return Number(p.port) === 80;
          });
          return typeOk && portOk && getReadyEndpointsCount(cluster, 'shop-svc', 'mock-16') === 2;
        }
      },
      {
        label: 'ClusterIP Service shop-api-svc exposes shop-api on port 8080 -> 80',
        points: 2,
        test: function (cluster) {
          var svc = cluster.get('Service', 'shop-api-svc', 'mock-16');
          if (!svc || !svc.spec) return false;
          var typeOk = !svc.spec.type || svc.spec.type === 'ClusterIP';
          var portOk = Array.isArray(svc.spec.ports) && svc.spec.ports.some(function (p) {
            return Number(p.port) === 8080 && Number(p.targetPort || p.port) === 80;
          });
          return typeOk && portOk && getReadyEndpointsCount(cluster, 'shop-api-svc', 'mock-16') === 1;
        }
      },
      {
        label: 'NodePort Service shop-np exposes shop on nodePort 30808 with 2 endpoints',
        points: 2,
        test: function (cluster) {
          var svc = cluster.get('Service', 'shop-np', 'mock-16');
          if (!svc || !svc.spec || svc.spec.type !== 'NodePort') return false;
          var portOk = Array.isArray(svc.spec.ports) && svc.spec.ports.some(function (p) {
            return Number(p.nodePort) === 30808;
          });
          return portOk && getReadyEndpointsCount(cluster, 'shop-np', 'mock-16') === 2;
        }
      },
      {
        label: 'Ingress shop-ingress (class nginx) routes shop.example.com /api -> shop-api-svc:8080 and / -> shop-svc:80',
        points: 4,
        test: function (cluster) {
          var ing = cluster.get('Ingress', 'shop-ingress', 'mock-16');
          if (!ing || !ing.spec || ing.spec.ingressClassName !== 'nginx') return false;
          var rule = (ing.spec.rules || []).find(function (r) { return r.host === 'shop.example.com'; });
          if (!rule || !rule.http || !Array.isArray(rule.http.paths)) return false;
          var apiOk = rule.http.paths.some(function (p) {
            var s = p.backend && p.backend.service;
            return p.path === '/api' && p.pathType === 'Prefix' &&
              s && s.name === 'shop-api-svc' && s.port && Number(s.port.number) === 8080;
          });
          var rootOk = rule.http.paths.some(function (p) {
            var s = p.backend && p.backend.service;
            return p.path === '/' && p.pathType === 'Prefix' &&
              s && s.name === 'shop-svc' && s.port && Number(s.port.number) === 80;
          });
          return apiOk && rootOk;
        }
      },
      {
        label: '/opt/course/exam/16/test.sh tests /api with Host: shop.example.com',
        points: 2,
        test: function (cluster) {
          var txt = cluster.vfs.readFile('/opt/course/exam/16/test.sh');
          if (typeof txt !== 'string') return false;
          return txt.indexOf('curl') !== -1 &&
            txt.indexOf('shop.example.com') !== -1 &&
            txt.indexOf('/api') !== -1;
        }
      }
    ]
  });
})(typeof window !== 'undefined' ? window : globalThis);
