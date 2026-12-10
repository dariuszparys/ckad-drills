(function (global) {
  'use strict';

  var CKAD = (global.CKAD = global.CKAD || {});
  var S = CKAD.scenarios;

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

  function cmdString(container) {
    var parts = [];
    if (Array.isArray(container.command)) parts = parts.concat(container.command);
    if (Array.isArray(container.args)) parts = parts.concat(container.args);
    return parts.join(' ');
  }

  function parseCpuMilli(val) {
    if (val === undefined || val === null) return NaN;
    var s = String(val).trim();
    if (/^\d+(\.\d+)?m$/.test(s)) return parseFloat(s.slice(0, -1));
    if (/^\d+(\.\d+)?$/.test(s)) return parseFloat(s) * 1000;
    return NaN;
  }

  function parseMemMi(val) {
    if (val === undefined || val === null) return NaN;
    var s = String(val).trim();
    var m = /^(\d+(?:\.\d+)?)(Ki|Mi|Gi|Ti|K|M|G|T)?$/i.exec(s);
    if (!m) return NaN;
    var num = parseFloat(m[1]);
    var unit = m[2] || '';
    switch (unit) {
      case 'Ki': return num / 1024;
      case 'Mi': return num;
      case 'Gi': return num * 1024;
      case 'Ti': return num * 1024 * 1024;
      case 'K': case 'k': return (num * 1000) / (1024 * 1024);
      case 'M': return (num * 1e6) / (1024 * 1024);
      case 'G': return (num * 1e9) / (1024 * 1024);
      case 'T': return (num * 1e12) / (1024 * 1024);
      default: return num / (1024 * 1024);
    }
  }

  function seedTeamQuota(cluster) {
    ensureNs(cluster, 'design-q');
    cluster.apply({
      apiVersion: 'v1',
      kind: 'ResourceQuota',
      metadata: { name: 'team-quota', namespace: 'design-q' },
      spec: {
        hard: {
          pods: '5',
          'requests.cpu': '1',
          'requests.memory': '1Gi',
          'limits.cpu': '2',
          'limits.memory': '2Gi'
        }
      }
    }, 'design-q');
  }

  // 4.1 Job with completions and parallelism
  S.register('4.1', {
    setup: function () {
      // Clean cluster
    },
    checks: [
      {
        label: 'Job sleepy in design-a has completions=6, parallelism=3, restartPolicy=Never',
        test: function (cluster) {
          var job = cluster.get('Job', 'sleepy', 'design-a');
          if (!job || !job.spec) return { pass: false, detail: 'Job sleepy not found in design-a' };
          if (Number(job.spec.completions) !== 6) return { pass: false, detail: 'completions: ' + job.spec.completions };
          if (Number(job.spec.parallelism) !== 3) return { pass: false, detail: 'parallelism: ' + job.spec.parallelism };
          var rp = job.spec.template && job.spec.template.spec && job.spec.template.spec.restartPolicy;
          if (rp !== 'Never') return { pass: false, detail: 'restartPolicy is ' + rp + ', expected Never' };
          return true;
        }
      },
      {
        label: 'Job sleepy uses busybox:1.36 with sleep 3 and succeeded 6/6',
        test: function (cluster) {
          var job = cluster.get('Job', 'sleepy', 'design-a');
          if (!job || !job.spec) return false;
          var c = job.spec.template && job.spec.template.spec && job.spec.template.spec.containers && job.spec.template.spec.containers[0];
          if (!c || c.image !== 'busybox:1.36') return { pass: false, detail: 'Image: ' + (c && c.image) };
          if (!/sleep\s+3\b/.test(cmdString(c))) return { pass: false, detail: 'Expected sleep 3' };
          var succeeded = (job.status && job.status.succeeded) || 0;
          return succeeded === 6 ? true : { pass: false, detail: 'succeeded: ' + succeeded + '/6' };
        }
      }
    ]
  });

  // 4.2 Job with a deadline and backoff limit
  S.register('4.2', {
    setup: function (cluster) {
      ensureNs(cluster, 'design-a');
      cluster.vfs.mkdir('/opt/course/4.2');
    },
    checks: [
      {
        label: 'Job deadline in design-a has completions=10, parallelism=1, activeDeadlineSeconds=20, backoffLimit=2',
        test: function (cluster) {
          var job = cluster.get('Job', 'deadline', 'design-a');
          if (!job || !job.spec) return { pass: false, detail: 'Job deadline not found in design-a' };
          var ok = Number(job.spec.completions) === 10 &&
            Number(job.spec.parallelism) === 1 &&
            Number(job.spec.activeDeadlineSeconds) === 20 &&
            Number(job.spec.backoffLimit) === 2;
          if (!ok) {
            return {
              pass: false,
              detail: 'completions=' + job.spec.completions + ' parallelism=' + job.spec.parallelism +
                ' activeDeadlineSeconds=' + job.spec.activeDeadlineSeconds + ' backoffLimit=' + job.spec.backoffLimit
            };
          }
          var c = job.spec.template && job.spec.template.spec && job.spec.template.spec.containers && job.spec.template.spec.containers[0];
          if (!c || c.image !== 'busybox:1.36') return { pass: false, detail: 'Image: ' + (c && c.image) };
          return true;
        }
      },
      {
        label: 'Job deadline stopped with Failed condition reason DeadlineExceeded',
        test: function (cluster) {
          var job = cluster.get('Job', 'deadline', 'design-a');
          if (!job || !job.status) return false;
          var conds = job.status.conditions || [];
          var failed = conds.find(function (c) { return c.type === 'Failed' && c.reason === 'DeadlineExceeded'; });
          return failed ? true : { pass: false, detail: 'Job Failed/DeadlineExceeded condition not recorded' };
        }
      },
      {
        label: '/opt/course/4.2/reason.txt contains DeadlineExceeded',
        test: function (cluster) {
          if (!cluster.vfs.exists('/opt/course/4.2/reason.txt')) {
            return { pass: false, detail: '/opt/course/4.2/reason.txt not found' };
          }
          var txt = (cluster.vfs.readFile('/opt/course/4.2/reason.txt') || '').trim();
          return txt === 'DeadlineExceeded' ? true : { pass: false, detail: 'Found "' + txt + '"' };
        }
      }
    ]
  });

  // 4.3 CronJob every 2 minutes
  S.register('4.3', {
    setup: function () {
      // Clean cluster
    },
    checks: [
      {
        label: 'CronJob resting in design-b runs on schedule "*/2 * * * *"',
        test: function (cluster) {
          var cj = cluster.get('CronJob', 'resting', 'design-b');
          if (!cj || !cj.spec) return { pass: false, detail: 'CronJob resting not found in design-b' };
          return cj.spec.schedule === '*/2 * * * *'
            ? true
            : { pass: false, detail: 'Schedule: ' + cj.spec.schedule };
        }
      },
      {
        label: 'History limits set: successfulJobsHistoryLimit=2, failedJobsHistoryLimit=1',
        test: function (cluster) {
          var cj = cluster.get('CronJob', 'resting', 'design-b');
          if (!cj || !cj.spec) return false;
          var ok = Number(cj.spec.successfulJobsHistoryLimit) === 2 &&
            Number(cj.spec.failedJobsHistoryLimit) === 1;
          return ok
            ? true
            : { pass: false, detail: 'success=' + cj.spec.successfulJobsHistoryLimit + ', failed=' + cj.spec.failedJobsHistoryLimit };
        }
      },
      {
        label: 'Job template uses busybox:1.36 running sleep 3',
        test: function (cluster) {
          var cj = cluster.get('CronJob', 'resting', 'design-b');
          if (!cj || !cj.spec) return false;
          var ps = cj.spec.jobTemplate && cj.spec.jobTemplate.spec && cj.spec.jobTemplate.spec.template && cj.spec.jobTemplate.spec.template.spec;
          var c = ps && ps.containers && ps.containers[0];
          if (!c || c.image !== 'busybox:1.36') return { pass: false, detail: 'Image: ' + (c && c.image) };
          return /sleep\s+3\b/.test(cmdString(c)) ? true : { pass: false, detail: 'Expected sleep 3' };
        }
      }
    ]
  });

  // 4.4 CronJob that must not run longer than 10 s
  S.register('4.4', {
    setup: function (cluster) {
      ensureNs(cluster, 'design-b');
    },
    checks: [
      {
        label: 'CronJob limited in design-b runs every minute with concurrencyPolicy=Forbid',
        test: function (cluster) {
          var cj = cluster.get('CronJob', 'limited', 'design-b');
          if (!cj || !cj.spec) return { pass: false, detail: 'CronJob limited not found in design-b' };
          if (cj.spec.schedule !== '* * * * *') return { pass: false, detail: 'Schedule: ' + cj.spec.schedule };
          if (cj.spec.concurrencyPolicy !== 'Forbid') {
            return { pass: false, detail: 'concurrencyPolicy: ' + cj.spec.concurrencyPolicy + ', expected Forbid' };
          }
          return true;
        }
      },
      {
        label: 'Job template sets activeDeadlineSeconds=10 with busybox:1.36 sleep 30',
        test: function (cluster) {
          var cj = cluster.get('CronJob', 'limited', 'design-b');
          if (!cj || !cj.spec) return false;
          var js = cj.spec.jobTemplate && cj.spec.jobTemplate.spec;
          if (!js || Number(js.activeDeadlineSeconds) !== 10) {
            return { pass: false, detail: 'jobTemplate.spec.activeDeadlineSeconds is ' + (js && js.activeDeadlineSeconds) };
          }
          var c = js.template && js.template.spec && js.template.spec.containers && js.template.spec.containers[0];
          if (!c || c.image !== 'busybox:1.36') return { pass: false, detail: 'Image: ' + (c && c.image) };
          return /sleep\s+30\b/.test(cmdString(c)) ? true : { pass: false, detail: 'Expected sleep 30' };
        }
      }
    ]
  });

  // 4.5 Labels and selectors: orphan a pod
  S.register('4.5', {
    setup: function () {
      // Clean cluster; learner creates design-c, design2, relabels one pod, deletes orphan
    },
    checks: [
      {
        label: 'Deployment design2 in design-c uses nginx with 2/2 ready replicas',
        test: function (cluster) {
          var dep = cluster.get('Deployment', 'design2', 'design-c');
          if (!dep || !dep.spec) return { pass: false, detail: 'Deployment design2 not found in design-c' };
          if (Number(dep.spec.replicas) !== 2) return { pass: false, detail: 'Replicas: ' + dep.spec.replicas };
          var c = dep.spec.template && dep.spec.template.spec && dep.spec.template.spec.containers && dep.spec.template.spec.containers[0];
          if (!c || !/^nginx(:|$)/.test(c.image || '')) return { pass: false, detail: 'Image: ' + (c && c.image) };
          var ready = (dep.status && dep.status.readyReplicas) || 0;
          return ready === 2 ? true : { pass: false, detail: 'readyReplicas: ' + ready + '/2' };
        }
      },
      {
        label: 'No orphaned pod with app=orange remains in design-c',
        test: function (cluster) {
          var pods = cluster.get('Pod', undefined, 'design-c') || [];
          if (pods.length === 0) return false;
          var oranges = pods.filter(function (p) {
            return p.metadata && p.metadata.labels && p.metadata.labels.app === 'orange';
          });
          return oranges.length === 0
            ? true
            : { pass: false, detail: oranges.length + ' pod(s) still labeled app=orange' };
        }
      },
      {
        label: 'Exactly 2 pods with app=design2 are Running in design-c',
        test: function (cluster) {
          var pods = cluster.get('Pod', undefined, 'design-c') || [];
          var matching = pods.filter(function (p) {
            return p.metadata && p.metadata.labels && p.metadata.labels.app === 'design2' && isPodReady(p);
          });
          return matching.length === 2 ? true : { pass: false, detail: 'Found ' + matching.length + ' ready app=design2 pods' };
        }
      }
    ]
  });

  // 4.6 Delete by set-based selector
  S.register('4.6', {
    setup: function (cluster) {
      ensureNs(cluster, 'design-c');
    },
    checks: [
      {
        label: 'No pods with label system=tux remain in design-c',
        test: function (cluster) {
          var pods = cluster.get('Pod', undefined, 'design-c') || [];
          var tux = pods.filter(function (p) {
            return p.metadata && p.metadata.labels && p.metadata.labels.system === 'tux';
          });
          return tux.length === 0 ? true : { pass: false, detail: tux.length + ' pod(s) with system=tux still exist' };
        }
      },
      {
        label: 'Pod p3 (system=penguin) remains Running in design-c',
        test: function (cluster) {
          var p3 = cluster.get('Pod', 'p3', 'design-c');
          if (!p3) return { pass: false, detail: 'Pod p3 not found in design-c' };
          var lbl = (p3.metadata && p3.metadata.labels) || {};
          if (lbl.system !== 'penguin') return { pass: false, detail: 'p3 labels: ' + JSON.stringify(lbl) };
          return isPodReady(p3) ? true : { pass: false, detail: 'p3 not Running' };
        }
      },
      {
        label: 'Pod p4 (env=dev) remains Running in design-c',
        test: function (cluster) {
          var p4 = cluster.get('Pod', 'p4', 'design-c');
          if (!p4) return { pass: false, detail: 'Pod p4 not found in design-c' };
          var lbl = (p4.metadata && p4.metadata.labels) || {};
          if (lbl.env !== 'dev') return { pass: false, detail: 'p4 labels: ' + JSON.stringify(lbl) };
          return isPodReady(p4) ? true : { pass: false, detail: 'p4 not Running' };
        }
      }
    ]
  });

  // 4.7 Requests and limits, and an OOMKilled pod
  S.register('4.7', {
    setup: function () {
      // Clean cluster
    },
    checks: [
      {
        label: 'Deployment stressmeout in design-d uses python:3.12-alpine with 250 MiB workload',
        test: function (cluster) {
          var dep = cluster.get('Deployment', 'stressmeout', 'design-d');
          if (!dep || !dep.spec) return { pass: false, detail: 'Deployment stressmeout not found in design-d' };
          var c = dep.spec.template && dep.spec.template.spec && dep.spec.template.spec.containers && dep.spec.template.spec.containers[0];
          if (!c || c.image !== 'python:3.12-alpine') return { pass: false, detail: 'Image: ' + (c && c.image) };
          var cmd = cmdString(c);
          return /250/.test(cmd) && /python/.test(cmd + ' ' + c.image)
            ? true
            : { pass: false, detail: 'Expected Python 250 MiB allocation command' };
        }
      },
      {
        label: 'Requests (cpu 250m, memory 128Mi) and CPU limit (500m) are set',
        test: function (cluster) {
          var dep = cluster.get('Deployment', 'stressmeout', 'design-d');
          if (!dep || !dep.spec) return false;
          var c = dep.spec.template && dep.spec.template.spec && dep.spec.template.spec.containers && dep.spec.template.spec.containers[0];
          var res = (c && c.resources) || {};
          var reqCpu = parseCpuMilli(res.requests && res.requests.cpu);
          var reqMem = parseMemMi(res.requests && res.requests.memory);
          var limCpu = parseCpuMilli(res.limits && res.limits.cpu);
          if (reqCpu !== 250 || reqMem !== 128 || limCpu !== 500) {
            return { pass: false, detail: 'resources: ' + JSON.stringify(res) };
          }
          return true;
        }
      },
      {
        label: 'Memory limit raised above 250Mi and pod is Running (not OOMKilled)',
        test: function (cluster) {
          var dep = cluster.get('Deployment', 'stressmeout', 'design-d');
          if (!dep || !dep.spec) return false;
          var c = dep.spec.template && dep.spec.template.spec && dep.spec.template.spec.containers && dep.spec.template.spec.containers[0];
          var limMem = parseMemMi(c && c.resources && c.resources.limits && c.resources.limits.memory);
          if (!(limMem > 250)) {
            return { pass: false, detail: 'Memory limit is ' + (c && c.resources && c.resources.limits && c.resources.limits.memory) + ' (<= 250Mi causes OOMKilled)' };
          }
          var ready = (dep.status && dep.status.readyReplicas) || 0;
          return ready >= 1 ? true : { pass: false, detail: 'readyReplicas: ' + ready };
        }
      }
    ]
  });

  // 4.8 CPU limit exactly twice the request
  S.register('4.8', {
    setup: function (cluster) {
      ensureNs(cluster, 'design-d');
      var yaml = [
        'apiVersion: v1',
        'kind: Pod',
        'metadata:',
        '  name: design-pod1',
        '  namespace: design-d',
        'spec:',
        '  containers:',
        '  - name: design-pod1',
        '    image: nginx',
        '    resources:',
        '      requests:',
        '        cpu: 200m',
        ''
      ].join('\n');
      cluster.vfs.mkdir('/opt/course/4.8');
      cluster.vfs.writeFile('/opt/course/4.8/4.8-setup.yaml', yaml);
      cluster.apply({
        apiVersion: 'v1',
        kind: 'Pod',
        metadata: { name: 'design-pod1', namespace: 'design-d' },
        spec: {
          containers: [
            {
              name: 'design-pod1',
              image: 'nginx',
              resources: { requests: { cpu: '200m' } }
            }
          ]
        }
      }, 'design-d');
    },
    checks: [
      {
        label: 'Pod design-pod1 in design-d is Running',
        test: function (cluster) {
          var pod = cluster.get('Pod', 'design-pod1', 'design-d');
          if (!pod) return { pass: false, detail: 'Pod design-pod1 not found' };
          return isPodReady(pod) ? true : { pass: false, detail: 'Pod not Running/Ready' };
        }
      },
      {
        label: 'CPU limit is 400m (twice the 200m request)',
        test: function (cluster) {
          var pod = cluster.get('Pod', 'design-pod1', 'design-d');
          if (!pod || !pod.spec) return false;
          var res = (pod.spec.containers[0] && pod.spec.containers[0].resources) || {};
          var reqCpu = parseCpuMilli(res.requests && res.requests.cpu);
          var limCpu = parseCpuMilli(res.limits && res.limits.cpu);
          return reqCpu === 200 && limCpu === 400
            ? true
            : { pass: false, detail: 'requests.cpu=' + (res.requests && res.requests.cpu) + ', limits.cpu=' + (res.limits && res.limits.cpu) };
        }
      },
      {
        label: 'Memory request is 64Mi and memory limit is 128Mi',
        test: function (cluster) {
          var pod = cluster.get('Pod', 'design-pod1', 'design-d');
          if (!pod || !pod.spec) return false;
          var res = (pod.spec.containers[0] && pod.spec.containers[0].resources) || {};
          var reqMem = parseMemMi(res.requests && res.requests.memory);
          var limMem = parseMemMi(res.limits && res.limits.memory);
          return reqMem === 64 && limMem === 128
            ? true
            : { pass: false, detail: 'requests.memory=' + (res.requests && res.requests.memory) + ', limits.memory=' + (res.limits && res.limits.memory) };
        }
      }
    ]
  });

  // 4.9 ResourceQuota for a namespace
  S.register('4.9', {
    setup: function () {
      // Clean cluster
    },
    checks: [
      {
        label: 'ResourceQuota team-quota exists in namespace design-q',
        test: function (cluster) {
          var rq = cluster.get('ResourceQuota', 'team-quota', 'design-q');
          return rq ? true : { pass: false, detail: 'ResourceQuota team-quota not found in design-q' };
        }
      },
      {
        label: 'Quota hard limits match pods=5, requests.cpu=1, requests.memory=1Gi, limits.cpu=2, limits.memory=2Gi',
        test: function (cluster) {
          var rq = cluster.get('ResourceQuota', 'team-quota', 'design-q');
          if (!rq || !rq.spec || !rq.spec.hard) return false;
          var h = rq.spec.hard;
          var podsOk = Number(h.pods) === 5;
          var rCpu = parseCpuMilli(h['requests.cpu']) === 1000;
          var rMem = parseMemMi(h['requests.memory']) === 1024;
          var lCpu = parseCpuMilli(h['limits.cpu']) === 2000;
          var lMem = parseMemMi(h['limits.memory']) === 2048;
          return podsOk && rCpu && rMem && lCpu && lMem
            ? true
            : { pass: false, detail: 'hard: ' + JSON.stringify(h) };
        }
      }
    ]
  });

  // 4.10 LimitRange defaults
  S.register('4.10', {
    setup: function (cluster) {
      seedTeamQuota(cluster);
    },
    checks: [
      {
        label: 'LimitRange container-defaults exists in design-q with expected defaults and max CPU',
        test: function (cluster) {
          var lr = cluster.get('LimitRange', 'container-defaults', 'design-q');
          if (!lr || !lr.spec || !Array.isArray(lr.spec.limits)) {
            return { pass: false, detail: 'LimitRange container-defaults not found in design-q' };
          }
          var item = lr.spec.limits.find(function (l) { return !l.type || l.type === 'Container'; });
          if (!item) return { pass: false, detail: 'Missing Container limit item' };
          var dr = item.defaultRequest || {};
          var df = item.default || {};
          var mx = item.max || {};
          var ok = parseCpuMilli(dr.cpu) === 100 &&
            parseMemMi(dr.memory) === 64 &&
            parseCpuMilli(df.cpu) === 200 &&
            parseMemMi(df.memory) === 128 &&
            parseCpuMilli(mx.cpu) === 500;
          return ok ? true : { pass: false, detail: 'Limit item: ' + JSON.stringify(item) };
        }
      },
      {
        label: 'Pod nores exists in design-q and is Running (1/1)',
        test: function (cluster) {
          var pod = cluster.get('Pod', 'nores', 'design-q');
          if (!pod) return { pass: false, detail: 'Pod nores not found in design-q' };
          return isPodReady(pod) ? true : { pass: false, detail: 'Pod nores not Running/Ready' };
        }
      }
    ]
  });

  // 4.11 Init container that must succeed
  S.register('4.11', {
    setup: function () {
      // Clean cluster
    },
    checks: [
      {
        label: 'Pod init-tester exists in design-e with nginx container and wait-for-svc initContainer',
        test: function (cluster) {
          var pod = cluster.get('Pod', 'init-tester', 'design-e');
          if (!pod || !pod.spec) return { pass: false, detail: 'Pod init-tester not found in design-e' };
          var mc = pod.spec.containers && pod.spec.containers[0];
          if (!mc || !/^nginx(:|$)/.test(mc.image || '')) {
            return { pass: false, detail: 'Main container image: ' + (mc && mc.image) };
          }
          var ic = (pod.spec.initContainers || []).find(function (c) { return c.name === 'wait-for-svc'; });
          if (!ic) return { pass: false, detail: 'initContainer wait-for-svc not found' };
          if (ic.image !== 'busybox:1.36') return { pass: false, detail: 'Init image: ' + ic.image };
          var cmd = cmdString(ic);
          if (!/backend/.test(cmd)) return { pass: false, detail: 'Init command should resolve backend service' };
          return true;
        }
      },
      {
        label: 'Service backend exists in design-e',
        test: function (cluster) {
          var svc = cluster.get('Service', 'backend', 'design-e');
          return svc ? true : { pass: false, detail: 'Service backend not found in design-e' };
        }
      },
      {
        label: 'Pod init-tester is Running and 1/1 ready',
        test: function (cluster) {
          var pod = cluster.get('Pod', 'init-tester', 'design-e');
          if (!pod) return false;
          return isPodReady(pod) ? true : { pass: false, detail: 'Pod status: ' + ((pod.status && pod.status.phase) || 'Unknown') };
        }
      }
    ]
  });

  // 4.12 Explore a CRD
  S.register('4.12', {
    setup: function (cluster) {
      cluster.vfs.mkdir('/opt/course/4.12');
    },
    checks: [
      {
        label: '/opt/course/4.12/crd.txt exists',
        test: function (cluster) {
          return cluster.vfs.exists('/opt/course/4.12/crd.txt')
            ? true
            : { pass: false, detail: '/opt/course/4.12/crd.txt not found' };
        }
      },
      {
        label: '/opt/course/4.12/crd.txt records group, scope, and served version(s) of a cluster CRD',
        test: function (cluster) {
          if (!cluster.vfs.exists('/opt/course/4.12/crd.txt')) return false;
          var txt = (cluster.vfs.readFile('/opt/course/4.12/crd.txt') || '').trim();
          var crds = cluster.get('CustomResourceDefinition') || [];
          if (crds.length === 0) return false;
          var matched = crds.some(function (crd) {
            var sp = crd.spec || {};
            var group = sp.group || '';
            var scope = sp.scope || '';
            var versions = (sp.versions || []).filter(function (v) { return v.served !== false; }).map(function (v) { return v.name; });
            return txt.indexOf(group) >= 0 &&
              txt.indexOf(scope) >= 0 &&
              versions.some(function (v) { return txt.indexOf(v) >= 0; });
          });
          return matched ? true : { pass: false, detail: 'Content does not match any cluster CRD group/scope/version' };
        }
      }
    ]
  });
})(typeof window !== 'undefined' ? window : globalThis);
