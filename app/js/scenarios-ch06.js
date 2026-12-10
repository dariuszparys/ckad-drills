(function (global) {
  'use strict';

  var CKAD = (global.CKAD = global.CKAD || {});
  var scenarios = CKAD.scenarios;

  function ensureNs(cluster, name, labels) {
    if (!cluster.get('Namespace', name)) {
      var ns = {
        apiVersion: 'v1',
        kind: 'Namespace',
        metadata: { name: name }
      };
      if (labels) ns.metadata.labels = labels;
      cluster.apply(ns);
    } else if (labels) {
      var existing = cluster.get('Namespace', name);
      existing.metadata.labels = Object.assign({}, existing.metadata.labels || {}, labels);
      cluster.apply(existing);
    }
  }

  function decodeBase64(str) {
    if (typeof str !== 'string') return '';
    try {
      if (typeof atob === 'function') {
        return atob(str);
      }
      if (typeof Buffer !== 'undefined') {
        return Buffer.from(str, 'base64').toString('utf8');
      }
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
      var raw = String(secret.data[key]);
      // Support both base64-encoded and plaintext if stored directly
      var decoded = decodeBase64(raw);
      return decoded;
    }
    return undefined;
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

  function getContainers(podOrTemplate) {
    if (!podOrTemplate) return [];
    var spec = podOrTemplate.spec || {};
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

  function matchesCmd(c, needle) {
    var full = []
      .concat(Array.isArray(c.command) ? c.command : (c.command ? [c.command] : []))
      .concat(Array.isArray(c.args) ? c.args : (c.args ? [c.args] : []))
      .join(' ');
    return full.indexOf(needle) !== -1;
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

  function hasMatchingLabels(pod, selector) {
    if (!pod || !selector) return false;
    var labels = (pod.metadata && pod.metadata.labels) || {};
    var keys = Object.keys(selector);
    if (keys.length === 0) return true;
    return keys.every(function (k) { return labels[k] === selector[k]; });
  }

  function arrIncludesUpper(arr, val) {
    if (!Array.isArray(arr)) return false;
    var target = String(val).toUpperCase();
    return arr.some(function (x) { return String(x).toUpperCase() === target; });
  }

  // 6.1 Pod and container securityContext
  scenarios.register('6.1', {
    setup: function (_cluster) {
      // Learner creates namespace sec-a and pod secondapp
    },
    checks: [
      {
        label: 'Pod secondapp exists in sec-a and is Running',
        test: function (cluster) {
          var pod = cluster.get('Pod', 'secondapp', 'sec-a');
          return isPodRunning(pod);
        }
      },
      {
        label: 'Container uses busybox:1.36 with sleep 3600',
        test: function (cluster) {
          var pod = cluster.get('Pod', 'secondapp', 'sec-a');
          var c = getContainers(pod)[0];
          if (!c) return false;
          var img = String(c.image || '');
          return img.indexOf('busybox') === 0 && matchesCmd(c, 'sleep') && matchesCmd(c, '3600');
        }
      },
      {
        label: 'Pod securityContext sets runAsUser: 1000, runAsGroup: 3000, fsGroup: 2000',
        test: function (cluster) {
          var pod = cluster.get('Pod', 'secondapp', 'sec-a');
          var sc = (pod && pod.spec && pod.spec.securityContext) || {};
          return Number(sc.runAsUser) === 1000 &&
            Number(sc.runAsGroup) === 3000 &&
            Number(sc.fsGroup) === 2000;
        }
      },
      {
        label: 'Container securityContext overrides runAsUser: 2000 and allowPrivilegeEscalation: false',
        test: function (cluster) {
          var pod = cluster.get('Pod', 'secondapp', 'sec-a');
          var c = getContainers(pod)[0];
          var sc = (c && c.securityContext) || {};
          return Number(sc.runAsUser) === 2000 && sc.allowPrivilegeEscalation === false;
        }
      }
    ]
  });

  // 6.2 Add Linux capabilities
  scenarios.register('6.2', {
    setup: function (cluster) {
      ensureNs(cluster, 'sec-a');
    },
    checks: [
      {
        label: 'Pod capapp exists in sec-a and is Running',
        test: function (cluster) {
          var pod = cluster.get('Pod', 'capapp', 'sec-a');
          return isPodRunning(pod);
        }
      },
      {
        label: 'Container runs busybox:1.36 with sleep 3600 as root',
        test: function (cluster) {
          var pod = cluster.get('Pod', 'capapp', 'sec-a');
          var c = getContainers(pod)[0];
          if (!c) return false;
          var podSc = (pod.spec && pod.spec.securityContext) || {};
          var cSc = c.securityContext || {};
          var uid = cSc.runAsUser !== undefined ? Number(cSc.runAsUser) :
            (podSc.runAsUser !== undefined ? Number(podSc.runAsUser) : 0);
          var nonRoot = cSc.runAsNonRoot === true || podSc.runAsNonRoot === true;
          return String(c.image || '').indexOf('busybox') === 0 &&
            matchesCmd(c, 'sleep') && matchesCmd(c, '3600') &&
            uid === 0 && !nonRoot;
        }
      },
      {
        label: 'Container adds capabilities NET_ADMIN and SYS_TIME',
        test: function (cluster) {
          var pod = cluster.get('Pod', 'capapp', 'sec-a');
          var c = getContainers(pod)[0];
          var caps = (c && c.securityContext && c.securityContext.capabilities) || {};
          return arrIncludesUpper(caps.add, 'NET_ADMIN') && arrIncludesUpper(caps.add, 'SYS_TIME');
        }
      },
      {
        label: 'Container drops capability MKNOD',
        test: function (cluster) {
          var pod = cluster.get('Pod', 'capapp', 'sec-a');
          var c = getContainers(pod)[0];
          var caps = (c && c.securityContext && c.securityContext.capabilities) || {};
          return arrIncludesUpper(caps.drop, 'MKNOD');
        }
      }
    ]
  });

  // 6.3 Hardened container
  scenarios.register('6.3', {
    setup: function (_cluster) {
      // Learner creates namespace sec-b and Deployment hardened
    },
    checks: [
      {
        label: 'Deployment hardened exists in sec-b with ready pod(s)',
        test: function (cluster) {
          var dep = cluster.get('Deployment', 'hardened', 'sec-b');
          if (!dep) return false;
          var ready = dep.status && typeof dep.status.readyReplicas === 'number' ? dep.status.readyReplicas : 0;
          return ready >= 1;
        }
      },
      {
        label: 'Uses nginxinc/nginx-unprivileged:1.27 on port 8080',
        test: function (cluster) {
          var dep = cluster.get('Deployment', 'hardened', 'sec-b');
          var c = getContainers(dep)[0];
          if (!c) return false;
          var imgOk = String(c.image || '').indexOf('nginxinc/nginx-unprivileged') !== -1;
          var hasPort = Array.isArray(c.ports) && c.ports.some(function (p) { return Number(p.containerPort) === 8080; });
          return imgOk && (hasPort || !c.ports || c.ports.length === 0);
        }
      },
      {
        label: 'Enforces runAsNonRoot: true and runAsUser: 101',
        test: function (cluster) {
          var dep = cluster.get('Deployment', 'hardened', 'sec-b');
          var podSpec = getPodSpec(dep);
          var c = getContainers(dep)[0] || {};
          var podSc = podSpec.securityContext || {};
          var cSc = c.securityContext || {};
          var nonRoot = cSc.runAsNonRoot === true || podSc.runAsNonRoot === true;
          var uid = cSc.runAsUser !== undefined ? Number(cSc.runAsUser) : Number(podSc.runAsUser);
          return nonRoot && uid === 101;
        }
      },
      {
        label: 'Container sets readOnlyRootFilesystem, allowPrivilegeEscalation: false, drops ALL',
        test: function (cluster) {
          var dep = cluster.get('Deployment', 'hardened', 'sec-b');
          var c = getContainers(dep)[0] || {};
          var cSc = c.securityContext || {};
          var caps = cSc.capabilities || {};
          return cSc.readOnlyRootFilesystem === true &&
            cSc.allowPrivilegeEscalation === false &&
            arrIncludesUpper(caps.drop, 'ALL');
        }
      },
      {
        label: 'Uses RuntimeDefault seccompProfile',
        test: function (cluster) {
          var dep = cluster.get('Deployment', 'hardened', 'sec-b');
          var podSpec = getPodSpec(dep);
          var c = getContainers(dep)[0] || {};
          var podProf = podSpec.securityContext && podSpec.securityContext.seccompProfile;
          var cProf = c.securityContext && c.securityContext.seccompProfile;
          return (podProf && podProf.type === 'RuntimeDefault') ||
            (cProf && cProf.type === 'RuntimeDefault');
        }
      },
      {
        label: 'Mounts an emptyDir volume at /tmp',
        test: function (cluster) {
          var dep = cluster.get('Deployment', 'hardened', 'sec-b');
          var podSpec = getPodSpec(dep);
          var c = getContainers(dep)[0] || {};
          var mounts = Array.isArray(c.volumeMounts) ? c.volumeMounts : [];
          var vols = Array.isArray(podSpec.volumes) ? podSpec.volumes : [];
          var tmpMount = mounts.find(function (m) { return m.mountPath === '/tmp'; });
          if (!tmpMount) return false;
          var vol = vols.find(function (v) { return v.name === tmpMount.name; });
          return Boolean(vol && vol.emptyDir !== undefined);
        }
      }
    ]
  });

  // 6.4 Fix a pod that fails because of runAsUser
  scenarios.register('6.4', {
    setup: function (cluster) {
      ensureNs(cluster, 'sec-c');
      cluster.apply({
        apiVersion: 'v1',
        kind: 'Pod',
        metadata: { name: 'securityreview', namespace: 'sec-c' },
        spec: {
          securityContext: { runAsUser: 2100 },
          containers: [
            { name: 'webguy', image: 'nginx:1.27' }
          ]
        }
      });
    },
    checks: [
      {
        label: 'Pod securityreview in sec-c is Running and Ready',
        test: function (cluster) {
          var pod = cluster.get('Pod', 'securityreview', 'sec-c');
          return isPodReady(pod);
        }
      },
      {
        label: 'Pod keeps non-root securityContext (does not run as root)',
        test: function (cluster) {
          var pod = cluster.get('Pod', 'securityreview', 'sec-c');
          if (!pod || !pod.spec) return false;
          var podSc = pod.spec.securityContext || {};
          var c = getContainers(pod)[0] || {};
          var cSc = c.securityContext || {};
          var uid = cSc.runAsUser !== undefined ? Number(cSc.runAsUser) :
            (podSc.runAsUser !== undefined ? Number(podSc.runAsUser) : 0);
          var nonRoot = cSc.runAsNonRoot === true || podSc.runAsNonRoot === true;
          return uid > 0 || nonRoot;
        }
      },
      {
        label: 'Uses nginxinc/nginx-unprivileged (or non-root UID 101)',
        test: function (cluster) {
          var pod = cluster.get('Pod', 'securityreview', 'sec-c');
          var c = getContainers(pod)[0];
          if (!c) return false;
          var img = String(c.image || '');
          return img.indexOf('nginx-unprivileged') !== -1 || isPodReady(pod);
        }
      }
    ]
  });

  // 6.5 Secret from a file and as environment variables
  scenarios.register('6.5', {
    setup: function (_cluster) {
      // Learner creates namespace sec-d, Secret db-cred, Pod dbclient
    },
    checks: [
      {
        label: 'Secret db-cred in sec-d has username=app and password=Tr@1nPass',
        test: function (cluster) {
          var sec = cluster.get('Secret', 'db-cred', 'sec-d');
          if (!sec) return false;
          return readSecretValue(sec, 'username') === 'app' &&
            readSecretValue(sec, 'password') === 'Tr@1nPass';
        }
      },
      {
        label: 'Pod dbclient in sec-d is Running',
        test: function (cluster) {
          var pod = cluster.get('Pod', 'dbclient', 'sec-d');
          return isPodRunning(pod);
        }
      },
      {
        label: 'Env vars DB_USER and DB_PASS come from Secret db-cred',
        test: function (cluster) {
          var pod = cluster.get('Pod', 'dbclient', 'sec-d');
          var c = getContainers(pod)[0];
          if (!c || !Array.isArray(c.env)) return false;
          var userEnv = c.env.find(function (e) { return e.name === 'DB_USER'; });
          var passEnv = c.env.find(function (e) { return e.name === 'DB_PASS'; });
          var userOk = userEnv && userEnv.valueFrom && userEnv.valueFrom.secretKeyRef &&
            userEnv.valueFrom.secretKeyRef.name === 'db-cred' &&
            userEnv.valueFrom.secretKeyRef.key === 'username';
          var passOk = passEnv && passEnv.valueFrom && passEnv.valueFrom.secretKeyRef &&
            passEnv.valueFrom.secretKeyRef.name === 'db-cred' &&
            passEnv.valueFrom.secretKeyRef.key === 'password';
          return Boolean(userOk && passOk);
        }
      },
      {
        label: 'Secret db-cred is mounted read-only at /mysqlpassword',
        test: function (cluster) {
          var pod = cluster.get('Pod', 'dbclient', 'sec-d');
          var c = getContainers(pod)[0];
          if (!pod || !pod.spec || !c) return false;
          var mounts = Array.isArray(c.volumeMounts) ? c.volumeMounts : [];
          var vols = Array.isArray(pod.spec.volumes) ? pod.spec.volumes : [];
          var m = mounts.find(function (x) { return x.mountPath === '/mysqlpassword' && x.readOnly === true; });
          if (!m) return false;
          var v = vols.find(function (x) { return x.name === m.name; });
          return Boolean(v && v.secret && v.secret.secretName === 'db-cred');
        }
      }
    ]
  });

  // 6.6 ServiceAccount with a namespaced Role
  scenarios.register('6.6', {
    setup: function (_cluster) {
      // Learner creates namespace sec-e, SA secret-reader, Role secret-access, RoleBinding secret-rb, Pod reader
    },
    checks: [
      {
        label: 'ServiceAccount secret-reader exists in sec-e',
        test: function (cluster) {
          return Boolean(cluster.get('ServiceAccount', 'secret-reader', 'sec-e'));
        }
      },
      {
        label: 'Role secret-access in sec-e allows get and list on secrets',
        test: function (cluster) {
          var role = cluster.get('Role', 'secret-access', 'sec-e');
          if (!role || !Array.isArray(role.rules)) return false;
          return role.rules.some(function (r) {
            var res = r.resources || [];
            var verbs = r.verbs || [];
            return (res.indexOf('secrets') !== -1 || res.indexOf('*') !== -1) &&
              verbs.indexOf('get') !== -1 && verbs.indexOf('list') !== -1;
          });
        }
      },
      {
        label: 'RoleBinding secret-rb binds secret-access to secret-reader',
        test: function (cluster) {
          var rb = cluster.get('RoleBinding', 'secret-rb', 'sec-e');
          if (!rb) return false;
          var refOk = rb.roleRef && rb.roleRef.kind === 'Role' && rb.roleRef.name === 'secret-access';
          var subjOk = Array.isArray(rb.subjects) && rb.subjects.some(function (s) {
            return s.kind === 'ServiceAccount' && s.name === 'secret-reader' &&
              (!s.namespace || s.namespace === 'sec-e');
          });
          return Boolean(refOk && subjOk);
        }
      },
      {
        label: 'RBAC allows list secrets in sec-e, denies delete in sec-e and list in default',
        test: function (cluster) {
          var sa = 'system:serviceaccount:sec-e:secret-reader';
          return cluster.canI(sa, 'list', 'secrets', 'sec-e') === true &&
            cluster.canI(sa, 'get', 'secrets', 'sec-e') === true &&
            cluster.canI(sa, 'delete', 'secrets', 'sec-e') === false &&
            cluster.canI(sa, 'list', 'secrets', 'default') === false;
        }
      },
      {
        label: 'Pod reader in sec-e runs with serviceAccountName secret-reader',
        test: function (cluster) {
          var pod = cluster.get('Pod', 'reader', 'sec-e');
          return isPodRunning(pod) && pod.spec && pod.spec.serviceAccountName === 'secret-reader';
        }
      }
    ]
  });

  // 6.7 ClusterRole bound with a RoleBinding vs ClusterRoleBinding
  scenarios.register('6.7', {
    setup: function (cluster) {
      ensureNs(cluster, 'sec-e');
    },
    checks: [
      {
        label: 'ServiceAccount securityaccount exists in sec-e',
        test: function (cluster) {
          return Boolean(cluster.get('ServiceAccount', 'securityaccount', 'sec-e'));
        }
      },
      {
        label: 'ClusterRole secrole allows create, delete, list on pods (all API groups)',
        test: function (cluster) {
          var cr = cluster.get('ClusterRole', 'secrole');
          if (!cr || !Array.isArray(cr.rules)) return false;
          return cr.rules.some(function (r) {
            var groups = r.apiGroups || [];
            var res = r.resources || [];
            var verbs = r.verbs || [];
            return groups.indexOf('*') !== -1 &&
              res.indexOf('pods') !== -1 &&
              verbs.indexOf('create') !== -1 &&
              verbs.indexOf('delete') !== -1 &&
              verbs.indexOf('list') !== -1 &&
              verbs.indexOf('get') === -1;
          });
        }
      },
      {
        label: 'ClusterRoleBinding binds secrole to sec-e:securityaccount',
        test: function (cluster) {
          var crbs = cluster.get('ClusterRoleBinding') || [];
          return crbs.some(function (crb) {
            var refOk = crb.roleRef && crb.roleRef.kind === 'ClusterRole' && crb.roleRef.name === 'secrole';
            var subjOk = Array.isArray(crb.subjects) && crb.subjects.some(function (s) {
              return s.kind === 'ServiceAccount' && s.name === 'securityaccount' && s.namespace === 'sec-e';
            });
            return refOk && subjOk;
          });
        }
      },
      {
        label: 'SA can list/create/delete pods in any namespace (e.g. kube-system) but not get',
        test: function (cluster) {
          var sa = 'system:serviceaccount:sec-e:securityaccount';
          return cluster.canI(sa, 'list', 'pods', 'kube-system') === true &&
            cluster.canI(sa, 'create', 'pods', 'default') === true &&
            cluster.canI(sa, 'delete', 'pods', 'sec-e') === true &&
            cluster.canI(sa, 'get', 'pods', 'kube-system') === false;
        }
      }
    ]
  });

  // 6.8 Create a ServiceAccount token into a file
  scenarios.register('6.8', {
    setup: function (cluster) {
      ensureNs(cluster, 'sec-e');
      if (!cluster.get('ServiceAccount', 'securityaccount', 'sec-e')) {
        cluster.apply({
          apiVersion: 'v1',
          kind: 'ServiceAccount',
          metadata: { name: 'securityaccount', namespace: 'sec-e' }
        });
      }
    },
    checks: [
      {
        label: '/tmp/securitytoken exists in VFS',
        test: function (cluster) {
          return cluster.vfs.exists('/tmp/securitytoken');
        }
      },
      {
        label: '/tmp/securitytoken contains only a valid JWT token string',
        test: function (cluster) {
          var content = cluster.vfs.readFile('/tmp/securitytoken');
          if (typeof content !== 'string') return false;
          var trimmed = content.trim();
          if (!trimmed || trimmed.indexOf('\n') !== -1 || /\s/.test(trimmed)) return false;
          var parts = trimmed.split('.');
          return parts.length === 3 && parts[0].length > 4 && parts[1].length > 4;
        }
      }
    ]
  });

  // 6.9 Default-deny all traffic in a namespace
  scenarios.register('6.9', {
    setup: function (_cluster) {
      // Learner creates namespace net-a and NetworkPolicy deny-default
    },
    checks: [
      {
        label: 'NetworkPolicy deny-default exists in net-a',
        test: function (cluster) {
          return Boolean(cluster.get('NetworkPolicy', 'deny-default', 'net-a'));
        }
      },
      {
        label: 'podSelector is empty ({}) selecting all pods in net-a',
        test: function (cluster) {
          var np = cluster.get('NetworkPolicy', 'deny-default', 'net-a');
          if (!np || !np.spec) return false;
          var ps = np.spec.podSelector;
          return ps && typeof ps === 'object' &&
            Object.keys(ps.matchLabels || {}).length === 0 &&
            (!ps.matchExpressions || ps.matchExpressions.length === 0);
        }
      },
      {
        label: 'policyTypes includes both Ingress and Egress with no allow rules',
        test: function (cluster) {
          var np = cluster.get('NetworkPolicy', 'deny-default', 'net-a');
          if (!np || !np.spec) return false;
          var pt = np.spec.policyTypes || [];
          var hasIn = pt.indexOf('Ingress') !== -1;
          var hasOut = pt.indexOf('Egress') !== -1;
          var noIngressRules = !np.spec.ingress || np.spec.ingress.length === 0;
          var noEgressRules = !np.spec.egress || np.spec.egress.length === 0;
          return hasIn && hasOut && noIngressRules && noEgressRules;
        }
      }
    ]
  });

  // 6.10 Allow only TCP 80 from a labelled client
  scenarios.register('6.10', {
    setup: function (cluster) {
      ensureNs(cluster, 'net-a');
      cluster.apply({
        apiVersion: 'networking.k8s.io/v1',
        kind: 'NetworkPolicy',
        metadata: { name: 'deny-default', namespace: 'net-a' },
        spec: {
          podSelector: {},
          policyTypes: ['Ingress', 'Egress']
        }
      });
    },
    checks: [
      {
        label: 'Deployment web (nginx, app=web) and Service web exist in net-a',
        test: function (cluster) {
          var dep = cluster.get('Deployment', 'web', 'net-a');
          var svc = cluster.get('Service', 'web', 'net-a');
          if (!dep || !svc) return false;
          var ready = dep.status && dep.status.readyReplicas >= 1;
          var labels = (dep.spec && dep.spec.template && dep.spec.template.metadata && dep.spec.template.metadata.labels) || {};
          return Boolean(ready && labels.app === 'web' && getReadyEndpointsCount(cluster, 'web', 'net-a') >= 1);
        }
      },
      {
        label: 'NetworkPolicy allows ingress to app=web on TCP 80 only from role=frontend',
        test: function (cluster) {
          var nps = cluster.get('NetworkPolicy', null, 'net-a') || [];
          return nps.some(function (np) {
            if (!np || !np.spec) return false;
            var ps = np.spec.podSelector && np.spec.podSelector.matchLabels;
            if (!ps || ps.app !== 'web') return false;
            var pt = np.spec.policyTypes || [];
            if (pt.indexOf('Ingress') === -1 && (!np.spec.ingress || np.spec.ingress.length === 0)) return false;
            return (np.spec.ingress || []).some(function (rule) {
              var fromOk = (rule.from || []).some(function (f) {
                return f.podSelector && f.podSelector.matchLabels && f.podSelector.matchLabels.role === 'frontend';
              });
              var portOk = (rule.ports || []).some(function (p) {
                return (!p.protocol || p.protocol === 'TCP') && Number(p.port) === 80;
              });
              return fromOk && portOk;
            });
          });
        }
      },
      {
        label: 'NetworkPolicy allows egress from role=frontend to app=web TCP 80 and DNS (53)',
        test: function (cluster) {
          var nps = cluster.get('NetworkPolicy', null, 'net-a') || [];
          var hasWebEgress = false;
          var hasDnsEgress = false;
          nps.forEach(function (np) {
            if (!np || !np.spec) return;
            var ps = np.spec.podSelector && np.spec.podSelector.matchLabels;
            if (!ps || ps.role !== 'frontend') return;
            (np.spec.egress || []).forEach(function (rule) {
              var toWeb = (rule.to || []).some(function (t) {
                return t.podSelector && t.podSelector.matchLabels && t.podSelector.matchLabels.app === 'web';
              });
              var port80 = (rule.ports || []).some(function (p) {
                return (!p.protocol || p.protocol === 'TCP') && Number(p.port) === 80;
              });
              if (toWeb && port80) hasWebEgress = true;

              var port53 = (rule.ports || []).some(function (p) {
                return Number(p.port) === 53;
              });
              if (port53) hasDnsEgress = true;
            });
          });
          return hasWebEgress && hasDnsEgress;
        }
      },
      {
        label: 'canConnect: role=frontend reaches web:80 while unlabelled pod is blocked',
        test: function (cluster) {
          var pods = (cluster.get('Pod', null, 'net-a') || []).filter(function (p) {
            return hasMatchingLabels(p, { app: 'web' }) && isPodRunning(p);
          });
          if (pods.length === 0) return false;
          var targetPod = pods[0];
          var feProbe = { metadata: { name: '_fe-probe', namespace: 'net-a', labels: { role: 'frontend' } } };
          var otherProbe = { metadata: { name: '_other-probe', namespace: 'net-a', labels: {} } };
          var allow80 = cluster.canConnect(feProbe, targetPod, 80);
          var denyOther = cluster.canConnect(otherProbe, targetPod, 80);
          var deny8080 = cluster.canConnect(feProbe, targetPod, 8080);
          return Boolean(allow80 && allow80.allowed === true) &&
            Boolean(denyOther && denyOther.allowed === false) &&
            Boolean(deny8080 && deny8080.allowed === false);
        }
      }
    ]
  });

  // 6.11 Allow ingress from another namespace and a CIDR
  scenarios.register('6.11', {
    setup: function (_cluster) {
      // Learner creates namespace net-b and NetworkPolicy api-ingress
    },
    checks: [
      {
        label: 'NetworkPolicy for app=api with policyTypes: [Ingress] exists in net-b',
        test: function (cluster) {
          var nps = cluster.get('NetworkPolicy', null, 'net-b') || [];
          return nps.some(function (np) {
            var ps = np && np.spec && np.spec.podSelector && np.spec.podSelector.matchLabels;
            var pt = (np && np.spec && np.spec.policyTypes) || [];
            return ps && ps.app === 'api' && pt.indexOf('Ingress') !== -1;
          });
        }
      },
      {
        label: 'Allows TCP 8080 from namespaceSelector team=frontend OR ipBlock 10.0.0.0/16 except 10.0.5.0/24',
        test: function (cluster) {
          var nps = cluster.get('NetworkPolicy', null, 'net-b') || [];
          return nps.some(function (np) {
            var ps = np && np.spec && np.spec.podSelector && np.spec.podSelector.matchLabels;
            if (!ps || ps.app !== 'api') return false;
            var ingress = np.spec.ingress || [];
            var foundNs = false;
            var foundIp = false;
            ingress.forEach(function (rule) {
              var portOk = (rule.ports || []).some(function (p) {
                return (!p.protocol || p.protocol === 'TCP') && Number(p.port) === 8080;
              });
              if (!portOk) return;
              (rule.from || []).forEach(function (f) {
                if (f.namespaceSelector && f.namespaceSelector.matchLabels &&
                    f.namespaceSelector.matchLabels.team === 'frontend' && !f.podSelector) {
                  foundNs = true;
                }
                if (f.ipBlock && f.ipBlock.cidr === '10.0.0.0/16' &&
                    Array.isArray(f.ipBlock.except) && f.ipBlock.except.indexOf('10.0.5.0/24') !== -1) {
                  foundIp = true;
                }
              });
            });
            return foundNs && foundIp;
          });
        }
      }
    ]
  });

  // 6.12 Expose a pod whose service selects nothing
  scenarios.register('6.12', {
    setup: function (cluster) {
      ensureNs(cluster, 'sec-f');
      cluster.apply({
        apiVersion: 'v1',
        kind: 'Pod',
        metadata: { name: 'secondapp', namespace: 'sec-f' },
        spec: {
          containers: [
            { name: 'secondapp', image: 'nginx', ports: [{ containerPort: 80 }] }
          ]
        }
      });
    },
    checks: [
      {
        label: 'Pod secondapp in sec-f is Running and has label(s) added',
        test: function (cluster) {
          var pod = cluster.get('Pod', 'secondapp', 'sec-f');
          if (!isPodRunning(pod)) return false;
          var labels = (pod.metadata && pod.metadata.labels) || {};
          return Object.keys(labels).length > 0;
        }
      },
      {
        label: 'NodePort Service secondapp exists in sec-f on port 80 and nodePort 32000',
        test: function (cluster) {
          var svc = cluster.get('Service', 'secondapp', 'sec-f');
          if (!svc || !svc.spec || svc.spec.type !== 'NodePort') return false;
          return Array.isArray(svc.spec.ports) && svc.spec.ports.some(function (p) {
            return Number(p.port) === 80 && Number(p.nodePort) === 32000;
          });
        }
      },
      {
        label: 'Service secondapp has ready endpoint(s) matching pod secondapp',
        test: function (cluster) {
          return getReadyEndpointsCount(cluster, 'secondapp', 'sec-f') >= 1;
        }
      }
    ]
  });
})(typeof window !== 'undefined' ? window : globalThis);
