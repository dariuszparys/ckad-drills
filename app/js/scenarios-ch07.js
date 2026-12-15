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

  function ensureGatewayClass(cluster, name, controllerName) {
    if (!cluster.get('GatewayClass', name)) {
      cluster.apply({
        apiVersion: 'gateway.networking.k8s.io/v1',
        kind: 'GatewayClass',
        metadata: { name: name },
        spec: { controllerName: controllerName || 'traefik.io/gateway-controller' }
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

  function getHelmRelease(cluster, ns, name) {
    if (!cluster.helm || !cluster.helm.releases) return null;
    var rels = cluster.helm.releases;
    if (typeof rels.get === 'function') {
      return rels.get(ns + ':' + name) || rels.get(ns + '/' + name) || rels.get(name) || null;
    }
    return rels[ns + ':' + name] || rels[ns + '/' + name] || rels[name] || null;
  }

  function hasHelmRepo(cluster, name) {
    if (!cluster.helm || !cluster.helm.repos) return false;
    var repos = cluster.helm.repos;
    if (typeof repos.has === 'function') return repos.has(name);
    return Boolean(repos[name]);
  }

  function seedExposeA(cluster) {
    ensureNs(cluster, 'expose-a');
    cluster.apply({
      apiVersion: 'apps/v1',
      kind: 'Deployment',
      metadata: { name: 'secondapp', namespace: 'expose-a' },
      spec: {
        replicas: 2,
        selector: { matchLabels: { app: 'secondapp' } },
        template: {
          metadata: { labels: { app: 'secondapp' } },
          spec: {
            containers: [
              {
                name: 'nginx',
                image: 'nginx',
                ports: [{ name: 'http', containerPort: 80 }]
              }
            ]
          }
        }
      }
    });
    cluster.apply({
      apiVersion: 'v1',
      kind: 'Service',
      metadata: { name: 'secondapp', namespace: 'expose-a' },
      spec: {
        selector: { app: 'secondapp' },
        ports: [{ port: 80, targetPort: 'http' }]
      }
    });
  }

  function seedExposeB(cluster) {
    ensureNs(cluster, 'expose-b');
    cluster.apply({
      apiVersion: 'v1',
      kind: 'Pod',
      metadata: { name: 'webone', namespace: 'expose-b', labels: { run: 'webone' } },
      spec: {
        containers: [{ name: 'webone', image: 'nginx', ports: [{ containerPort: 80 }] }]
      }
    });
    cluster.apply({
      apiVersion: 'v1',
      kind: 'Service',
      metadata: { name: 'webone-svc', namespace: 'expose-b' },
      spec: {
        selector: { run: 'webone' },
        ports: [{ port: 80, targetPort: 80 }]
      }
    });
    cluster.apply({
      apiVersion: 'v1',
      kind: 'Pod',
      metadata: { name: 'webtwo', namespace: 'expose-b', labels: { run: 'webtwo' } },
      spec: {
        containers: [{ name: 'webtwo', image: 'httpd', ports: [{ containerPort: 80 }] }]
      }
    });
    cluster.apply({
      apiVersion: 'v1',
      kind: 'Service',
      metadata: { name: 'webtwo-svc', namespace: 'expose-b' },
      spec: {
        selector: { run: 'webtwo' },
        ports: [{ port: 80, targetPort: 80 }]
      }
    });
  }

  // 7.1 ClusterIP service from YAML with named target port
  scenarios.register('7.1', {
    setup: function (_cluster) {
      // Learner creates namespace expose-a, Deployment secondapp, Service secondapp
    },
    checks: [
      {
        label: 'Deployment secondapp in expose-a has 2 ready replicas with port 80 named http',
        test: function (cluster) {
          var dep = cluster.get('Deployment', 'secondapp', 'expose-a');
          if (!dep || !dep.status || dep.status.readyReplicas < 2) return false;
          var c = getContainers(dep)[0];
          if (!c || !Array.isArray(c.ports)) return false;
          return c.ports.some(function (p) {
            return p.name === 'http' && Number(p.containerPort) === 80;
          });
        }
      },
      {
        label: 'ClusterIP Service secondapp targets named port http on port 80',
        test: function (cluster) {
          var svc = cluster.get('Service', 'secondapp', 'expose-a');
          if (!svc || !svc.spec) return false;
          var typeOk = !svc.spec.type || svc.spec.type === 'ClusterIP';
          var portOk = Array.isArray(svc.spec.ports) && svc.spec.ports.some(function (p) {
            return Number(p.port) === 80 && p.targetPort === 'http';
          });
          return typeOk && portOk;
        }
      },
      {
        label: 'Service secondapp has 2 ready endpoints',
        test: function (cluster) {
          return getReadyEndpointsCount(cluster, 'secondapp', 'expose-a') === 2;
        }
      }
    ]
  });

  // 7.2 Point a service at a different backend
  scenarios.register('7.2', {
    setup: function (cluster) {
      seedExposeA(cluster);
      cluster.reconcile();
      var svc = cluster.get('Service', 'secondapp', 'expose-a');
      setState(cluster, '7.2-rv', svc && svc.metadata ? String(svc.metadata.resourceVersion || '1') : '1');
    },
    checks: [
      {
        label: 'Service secondapp in expose-a points back to app=secondapp with targetPort http',
        test: function (cluster) {
          var svc = cluster.get('Service', 'secondapp', 'expose-a');
          if (!svc || !svc.spec || !svc.spec.selector) return false;
          var selOk = svc.spec.selector.app === 'secondapp';
          var portOk = Array.isArray(svc.spec.ports) && svc.spec.ports.some(function (p) {
            return Number(p.port) === 80 && p.targetPort === 'http';
          });
          return selOk && portOk && getReadyEndpointsCount(cluster, 'secondapp', 'expose-a') === 2;
        }
      },
      {
        label: 'Service secondapp was switched and restored (newserver deployed/tested)',
        test: function (cluster) {
          var svc = cluster.get('Service', 'secondapp', 'expose-a');
          var initialRv = getState(cluster, '7.2-rv') || '1';
          var rvChanged = Boolean(svc && svc.metadata && String(svc.metadata.resourceVersion || '1') !== initialRv);
          var events = typeof cluster.getEvents === 'function' ? (cluster.getEvents('expose-a') || []) : [];
          var sawNewserver = events.some(function (ev) {
            var name = (ev.involvedObject && ev.involvedObject.name) || '';
            var msg = ev.message || '';
            return name.indexOf('newserver') !== -1 || msg.indexOf('newserver') !== -1;
          });
          var newserverExists = Boolean(cluster.get('Deployment', 'newserver', 'expose-a'));
          return rvChanged || sawNewserver || newserverExists;
        }
      },
      {
        label: 'Temporary Deployment newserver has been cleaned up',
        test: function (cluster) {
          return !cluster.get('Deployment', 'newserver', 'expose-a');
        }
      }
    ]
  });

  // 7.3 NodePort and LoadBalancer
  scenarios.register('7.3', {
    setup: function (cluster) {
      seedExposeA(cluster);
    },
    checks: [
      {
        label: 'NodePort Service secondapp-np in expose-a listens on port 80 with nodePort 32001',
        test: function (cluster) {
          var svc = cluster.get('Service', 'secondapp-np', 'expose-a');
          if (!svc || !svc.spec || svc.spec.type !== 'NodePort') return false;
          var portOk = Array.isArray(svc.spec.ports) && svc.spec.ports.some(function (p) {
            return Number(p.port) === 80 && Number(p.nodePort) === 32001;
          });
          return portOk && getReadyEndpointsCount(cluster, 'secondapp-np', 'expose-a') === 2;
        }
      },
      {
        label: 'LoadBalancer Service secondapp-lb in expose-a exposes port 8080 -> 80',
        test: function (cluster) {
          var svc = cluster.get('Service', 'secondapp-lb', 'expose-a');
          if (!svc || !svc.spec || svc.spec.type !== 'LoadBalancer') return false;
          var portOk = Array.isArray(svc.spec.ports) && svc.spec.ports.some(function (p) {
            return Number(p.port) === 8080 && (Number(p.targetPort) === 80 || p.targetPort === 'http');
          });
          return portOk && getReadyEndpointsCount(cluster, 'secondapp-lb', 'expose-a') === 2;
        }
      }
    ]
  });

  // 7.4 Cross-namespace DNS
  scenarios.register('7.4', {
    setup: function (cluster) {
      ensureNs(cluster, 'expose-a');
    },
    checks: [
      {
        label: 'Deployment mainapp (nginx) is ready in namespace multitenant',
        test: function (cluster) {
          var dep = cluster.get('Deployment', 'mainapp', 'multitenant');
          if (!dep || !dep.status || dep.status.readyReplicas < 1) return false;
          var c = getContainers(dep)[0];
          return Boolean(c && String(c.image || '').indexOf('nginx') !== -1);
        }
      },
      {
        label: 'Service shopping on port 80 in multitenant has ready endpoints',
        test: function (cluster) {
          var svc = cluster.get('Service', 'shopping', 'multitenant');
          if (!svc || !svc.spec) return false;
          var portOk = Array.isArray(svc.spec.ports) && svc.spec.ports.some(function (p) {
            return Number(p.port) === 80;
          });
          return portOk && getReadyEndpointsCount(cluster, 'shopping', 'multitenant') >= 1;
        }
      },
      {
        label: '/opt/course/7.4/fqdn.txt contains shopping.multitenant.svc.cluster.local',
        test: function (cluster) {
          var content = cluster.vfs.readFile('/opt/course/7.4/fqdn.txt');
          if (typeof content !== 'string') return false;
          var cleaned = content.trim().replace(/\.$/, '');
          return cleaned === 'shopping.multitenant.svc.cluster.local';
        }
      }
    ]
  });

  // 7.5 Install an ingress controller with Helm
  scenarios.register('7.5', {
    setup: function (_cluster) {
      // Learner adds ingress-nginx repo and installs release myingress
    },
    checks: [
      {
        label: 'Helm repo ingress-nginx has been added',
        test: function (cluster) {
          return hasHelmRepo(cluster, 'ingress-nginx');
        }
      },
      {
        label: 'Helm release myingress is deployed in namespace ingress-nginx',
        test: function (cluster) {
          var rel = getHelmRelease(cluster, 'ingress-nginx', 'myingress');
          if (!rel) return false;
          var status = String(rel.status || '').toLowerCase();
          var chart = String(rel.chart || '').toLowerCase();
          return status === 'deployed' && chart.indexOf('ingress-nginx') !== -1;
        }
      },
      {
        label: 'Release configures controller.kind=DaemonSet and creates a DaemonSet',
        test: function (cluster) {
          var rel = getHelmRelease(cluster, 'ingress-nginx', 'myingress');
          if (!rel) return false;
          var vals = rel.values || {};
          var kindVal = vals.controller && vals.controller.kind;
          var valOk = String(kindVal || '').toLowerCase() === 'daemonset';
          var dss = cluster.get('DaemonSet', null, 'ingress-nginx') || [];
          return valOk && dss.length >= 1;
        }
      }
    ]
  });

  // 7.6 Helm: upgrade, history, rollback, uninstall
  scenarios.register('7.6', {
    setup: function (_cluster) {
      // Learner adds podinfo repo, installs web in helm-a, upgrades, rolls back
    },
    checks: [
      {
        label: 'Helm repo podinfo has been added',
        test: function (cluster) {
          return hasHelmRepo(cluster, 'podinfo');
        }
      },
      {
        label: 'Helm release web is deployed in namespace helm-a',
        test: function (cluster) {
          var rel = getHelmRelease(cluster, 'helm-a', 'web');
          if (!rel) return false;
          return String(rel.status || '').toLowerCase() === 'deployed' &&
            String(rel.chart || '').toLowerCase().indexOf('podinfo') !== -1;
        }
      },
      {
        label: 'Release web was upgraded and rolled back to revision 1 (>= 3 revisions)',
        test: function (cluster) {
          var rel = getHelmRelease(cluster, 'helm-a', 'web');
          if (!rel) return false;
          var hist = Array.isArray(rel.history) ? rel.history : [];
          var rev = Number(rel.revision || hist.length);
          if (rev < 3 && hist.length < 3) return false;
          var rev2 = hist.find(function (h) { return Number(h.revision) === 2; });
          var rev2Replicas = rev2 && rev2.values && Number(rev2.values.replicaCount);
          return rev2 ? rev2Replicas === 3 : true;
        }
      },
      {
        label: 'Current values after rollback have replicaCount=2 and service.type=ClusterIP',
        test: function (cluster) {
          var rel = getHelmRelease(cluster, 'helm-a', 'web');
          if (!rel || !rel.values) return false;
          var repOk = Number(rel.values.replicaCount) === 2;
          var svcType = rel.values.service && rel.values.service.type;
          var typeOk = !svcType || svcType === 'ClusterIP';
          return repOk && typeOk;
        }
      }
    ]
  });

  // 7.7 Host-based Ingress for two services
  scenarios.register('7.7', {
    setup: function (_cluster) {
      // Learner creates namespace expose-b, pods, services, and Ingress ingress-test
    },
    checks: [
      {
        label: 'Pods webone (nginx) and webtwo (httpd) are Running in expose-b',
        test: function (cluster) {
          var p1 = cluster.get('Pod', 'webone', 'expose-b');
          var p2 = cluster.get('Pod', 'webtwo', 'expose-b');
          var c1 = getContainers(p1)[0];
          var c2 = getContainers(p2)[0];
          return isPodRunning(p1) && isPodRunning(p2) &&
            c1 && String(c1.image || '').indexOf('nginx') !== -1 &&
            c2 && String(c2.image || '').indexOf('httpd') !== -1;
        }
      },
      {
        label: 'Services webone-svc and webtwo-svc on port 80 have ready endpoints',
        test: function (cluster) {
          return getReadyEndpointsCount(cluster, 'webone-svc', 'expose-b') >= 1 &&
            getReadyEndpointsCount(cluster, 'webtwo-svc', 'expose-b') >= 1;
        }
      },
      {
        label: 'Ingress ingress-test (class nginx) routes webone.com and webtwo.org / (Prefix)',
        test: function (cluster) {
          var ing = cluster.get('Ingress', 'ingress-test', 'expose-b');
          if (!ing || !ing.spec || ing.spec.ingressClassName !== 'nginx') return false;
          var rules = Array.isArray(ing.spec.rules) ? ing.spec.rules : [];
          function matchesHost(host, svcName) {
            return rules.some(function (r) {
              if (r.host !== host || !r.http || !Array.isArray(r.http.paths)) return false;
              return r.http.paths.some(function (p) {
                var svc = p.backend && p.backend.service;
                return p.path === '/' && p.pathType === 'Prefix' &&
                  svc && svc.name === svcName &&
                  svc.port && Number(svc.port.number) === 80;
              });
            });
          }
          return matchesHost('webone.com', 'webone-svc') && matchesHost('webtwo.org', 'webtwo-svc');
        }
      }
    ]
  });

  // 7.8 Path-based Ingress with a default backend
  scenarios.register('7.8', {
    setup: function (cluster) {
      seedExposeB(cluster);
    },
    checks: [
      {
        label: 'Ingress paths (class nginx) exists in expose-b',
        test: function (cluster) {
          var ing = cluster.get('Ingress', 'paths', 'expose-b');
          return Boolean(ing && ing.spec && ing.spec.ingressClassName === 'nginx');
        }
      },
      {
        label: 'Routes shop.local /api (Prefix) -> webtwo-svc:80 and / (Prefix) -> webone-svc:80',
        test: function (cluster) {
          var ing = cluster.get('Ingress', 'paths', 'expose-b');
          if (!ing || !ing.spec || !Array.isArray(ing.spec.rules)) return false;
          var rule = ing.spec.rules.find(function (r) { return r.host === 'shop.local'; });
          if (!rule || !rule.http || !Array.isArray(rule.http.paths)) return false;
          var hasApi = rule.http.paths.some(function (p) {
            var svc = p.backend && p.backend.service;
            return p.path === '/api' && p.pathType === 'Prefix' &&
              svc && svc.name === 'webtwo-svc' && svc.port && Number(svc.port.number) === 80;
          });
          var hasRoot = rule.http.paths.some(function (p) {
            var svc = p.backend && p.backend.service;
            return p.path === '/' && p.pathType === 'Prefix' &&
              svc && svc.name === 'webone-svc' && svc.port && Number(svc.port.number) === 80;
          });
          return hasApi && hasRoot;
        }
      },
      {
        label: 'Configures defaultBackend pointing to webone-svc:80',
        test: function (cluster) {
          var ing = cluster.get('Ingress', 'paths', 'expose-b');
          var catchall = cluster.get('Ingress', 'catchall', 'expose-b');
          function hasDef(obj) {
            var db = obj && obj.spec && obj.spec.defaultBackend && obj.spec.defaultBackend.service;
            return Boolean(db && db.name === 'webone-svc' && db.port && Number(db.port.number) === 80);
          }
          return hasDef(ing) || hasDef(catchall);
        }
      }
    ]
  });

  // 7.9 Gateway API: Gateway + HTTPRoute
  scenarios.register('7.9', {
    setup: function (cluster) {
      ensureGatewayClass(cluster, 'traefik', 'traefik.io/gateway-controller');
    },
    checks: [
      {
        label: 'Deployment webserver and Service webserver (port 80) are ready in gw-a',
        test: function (cluster) {
          var dep = cluster.get('Deployment', 'webserver', 'gw-a');
          var svc = cluster.get('Service', 'webserver', 'gw-a');
          return Boolean(dep && dep.status && dep.status.readyReplicas >= 1 &&
            svc && getReadyEndpointsCount(cluster, 'webserver', 'gw-a') >= 1);
        }
      },
      {
        label: 'Gateway my-gateway uses class traefik, listener http:8000 HTTP, allowedRoutes Same',
        test: function (cluster) {
          var gw = cluster.get('Gateway', 'my-gateway', 'gw-a');
          if (!gw || !gw.spec || gw.spec.gatewayClassName !== 'traefik') return false;
          var listeners = Array.isArray(gw.spec.listeners) ? gw.spec.listeners : [];
          return listeners.some(function (l) {
            var nsFrom = l.allowedRoutes && l.allowedRoutes.namespaces && l.allowedRoutes.namespaces.from;
            return l.name === 'http' && Number(l.port) === 8000 &&
              String(l.protocol || '').toUpperCase() === 'HTTP' &&
              (!nsFrom || nsFrom === 'Same');
          });
        }
      },
      {
        label: 'HTTPRoute webserver-route attaches to my-gateway and routes PathPrefix / to webserver:80',
        test: function (cluster) {
          var hr = cluster.get('HTTPRoute', 'webserver-route', 'gw-a');
          if (!hr || !hr.spec) return false;
          var parentOk = Array.isArray(hr.spec.parentRefs) && hr.spec.parentRefs.some(function (p) {
            return p.name === 'my-gateway';
          });
          var ruleOk = Array.isArray(hr.spec.rules) && hr.spec.rules.some(function (r) {
            var matchOk = !r.matches || r.matches.length === 0 || r.matches.some(function (m) {
              return m.path && m.path.type === 'PathPrefix' && m.path.value === '/';
            });
            var backendOk = Array.isArray(r.backendRefs) && r.backendRefs.some(function (b) {
              return b.name === 'webserver' && Number(b.port) === 80;
            });
            return matchOk && backendOk;
          });
          return parentOk && ruleOk;
        }
      }
    ]
  });

  // 7.10 Gateway API: weighted canary split
  scenarios.register('7.10', {
    setup: function (cluster) {
      ensureGatewayClass(cluster, 'traefik', 'traefik.io/gateway-controller');
      ensureNs(cluster, 'gw-a');
      cluster.apply({
        apiVersion: 'apps/v1',
        kind: 'Deployment',
        metadata: { name: 'webserver', namespace: 'gw-a' },
        spec: {
          replicas: 1,
          selector: { matchLabels: { app: 'webserver' } },
          template: {
            metadata: { labels: { app: 'webserver' } },
            spec: { containers: [{ name: 'nginx', image: 'nginx', ports: [{ containerPort: 80 }] }] }
          }
        }
      });
      cluster.apply({
        apiVersion: 'v1',
        kind: 'Service',
        metadata: { name: 'webserver', namespace: 'gw-a' },
        spec: {
          selector: { app: 'webserver' },
          ports: [{ port: 80, targetPort: 80 }]
        }
      });
      cluster.apply({
        apiVersion: 'gateway.networking.k8s.io/v1',
        kind: 'Gateway',
        metadata: { name: 'my-gateway', namespace: 'gw-a' },
        spec: {
          gatewayClassName: 'traefik',
          listeners: [{
            name: 'http',
            port: 8000,
            protocol: 'HTTP',
            allowedRoutes: { namespaces: { from: 'Same' } }
          }]
        }
      });
      cluster.apply({
        apiVersion: 'gateway.networking.k8s.io/v1',
        kind: 'HTTPRoute',
        metadata: { name: 'webserver-route', namespace: 'gw-a' },
        spec: {
          parentRefs: [{ name: 'my-gateway' }],
          rules: [{
            matches: [{ path: { type: 'PathPrefix', value: '/' } }],
            backendRefs: [{ name: 'webserver', port: 80 }]
          }]
        }
      });
    },
    checks: [
      {
        label: 'Deployment webserver-v2 (httpd) and Service webserver-v2:80 exist in gw-a',
        test: function (cluster) {
          var dep = cluster.get('Deployment', 'webserver-v2', 'gw-a');
          var svc = cluster.get('Service', 'webserver-v2', 'gw-a');
          if (!dep || !svc || !dep.status || dep.status.readyReplicas < 1) return false;
          var c = getContainers(dep)[0];
          return Boolean(c && String(c.image || '').indexOf('httpd') !== -1 &&
            getReadyEndpointsCount(cluster, 'webserver-v2', 'gw-a') >= 1);
        }
      },
      {
        label: 'HTTPRoute webserver-route splits traffic 90% webserver / 10% webserver-v2',
        test: function (cluster) {
          var hr = cluster.get('HTTPRoute', 'webserver-route', 'gw-a');
          if (!hr || !hr.spec || !Array.isArray(hr.spec.rules)) return false;
          return hr.spec.rules.some(function (r) {
            var refs = Array.isArray(r.backendRefs) ? r.backendRefs : [];
            var v1 = refs.find(function (b) { return b.name === 'webserver'; });
            var v2 = refs.find(function (b) { return b.name === 'webserver-v2'; });
            return v1 && Number(v1.weight) === 90 && Number(v1.port) === 80 &&
              v2 && Number(v2.weight) === 10 && Number(v2.port) === 80;
          });
        }
      }
    ]
  });

  // 7.11 Canary with plain Deployments and one Service
  scenarios.register('7.11', {
    setup: function (_cluster) {
      // Learner creates namespace strat-a, app-v1, app-v2, and Service myapp
    },
    checks: [
      {
        label: 'Deployment app-v1 (nginx:1.27, 4 replicas) has labels app=myapp, version=v1',
        test: function (cluster) {
          var dep = cluster.get('Deployment', 'app-v1', 'strat-a');
          if (!dep || !dep.status || dep.status.readyReplicas !== 4) return false;
          var lbls = (dep.spec && dep.spec.template && dep.spec.template.metadata && dep.spec.template.metadata.labels) || {};
          var c = getContainers(dep)[0];
          return lbls.app === 'myapp' && lbls.version === 'v1' &&
            c && String(c.image || '') === 'nginx:1.27';
        }
      },
      {
        label: 'Deployment app-v2 (nginx:1.28, 1 replica) has labels app=myapp, version=v2',
        test: function (cluster) {
          var dep = cluster.get('Deployment', 'app-v2', 'strat-a');
          if (!dep || !dep.status || dep.status.readyReplicas !== 1) return false;
          var lbls = (dep.spec && dep.spec.template && dep.spec.template.metadata && dep.spec.template.metadata.labels) || {};
          var c = getContainers(dep)[0];
          return lbls.app === 'myapp' && lbls.version === 'v2' &&
            c && String(c.image || '') === 'nginx:1.28';
        }
      },
      {
        label: 'Service myapp (port 80) selects only app=myapp and has 5 endpoints',
        test: function (cluster) {
          var svc = cluster.get('Service', 'myapp', 'strat-a');
          if (!svc || !svc.spec || !svc.spec.selector) return false;
          var keys = Object.keys(svc.spec.selector);
          var selOk = keys.length === 1 && svc.spec.selector.app === 'myapp';
          return selOk && getReadyEndpointsCount(cluster, 'myapp', 'strat-a') === 5;
        }
      }
    ]
  });

  // 7.12 Blue/green switch
  scenarios.register('7.12', {
    setup: function (cluster) {
      ensureNs(cluster, 'strat-a');
      cluster.apply({
        apiVersion: 'apps/v1',
        kind: 'Deployment',
        metadata: { name: 'blue', namespace: 'strat-a' },
        spec: {
          replicas: 2,
          selector: { matchLabels: { color: 'blue' } },
          template: {
            metadata: { labels: { color: 'blue' } },
            spec: { containers: [{ name: 'nginx', image: 'nginx:1.27', ports: [{ containerPort: 80 }] }] }
          }
        }
      });
      cluster.apply({
        apiVersion: 'apps/v1',
        kind: 'Deployment',
        metadata: { name: 'green', namespace: 'strat-a' },
        spec: {
          replicas: 2,
          selector: { matchLabels: { color: 'green' } },
          template: {
            metadata: { labels: { color: 'green' } },
            spec: { containers: [{ name: 'nginx', image: 'nginx:1.28', ports: [{ containerPort: 80 }] }] }
          }
        }
      });
      cluster.apply({
        apiVersion: 'v1',
        kind: 'Service',
        metadata: { name: 'bg', namespace: 'strat-a' },
        spec: {
          selector: { color: 'blue' },
          ports: [{ port: 80, targetPort: 80 }]
        }
      });
    },
    checks: [
      {
        label: 'Service bg in strat-a selects color=green and has 2 ready endpoints',
        test: function (cluster) {
          var svc = cluster.get('Service', 'bg', 'strat-a');
          if (!svc || !svc.spec || !svc.spec.selector) return false;
          return svc.spec.selector.color === 'green' &&
            getReadyEndpointsCount(cluster, 'bg', 'strat-a') === 2;
        }
      },
      {
        label: 'Deployment green has 2 ready replicas',
        test: function (cluster) {
          var dep = cluster.get('Deployment', 'green', 'strat-a');
          return Boolean(dep && dep.status && dep.status.readyReplicas === 2);
        }
      },
      {
        label: 'Deployment blue has been deleted',
        test: function (cluster) {
          return !cluster.get('Deployment', 'blue', 'strat-a');
        }
      }
    ]
  });

  // 7.13 Port-forward for a quick test
  scenarios.register('7.13', {
    setup: function (cluster) {
      ensureNs(cluster, 'expose-b');
      cluster.apply({
        apiVersion: 'v1',
        kind: 'Pod',
        metadata: { name: 'webone', namespace: 'expose-b', labels: { run: 'webone' } },
        spec: {
          containers: [{ name: 'webone', image: 'nginx', ports: [{ containerPort: 80 }] }]
        }
      });
      cluster.vfs.mkdir('/opt/course/7.13');
    },
    checks: [
      {
        label: 'Pod webone in expose-b is Running and no Service was created for it',
        test: function (cluster) {
          var pod = cluster.get('Pod', 'webone', 'expose-b');
          var svcs = cluster.get('Service', null, 'expose-b') || [];
          return isPodRunning(pod) && svcs.length === 0;
        }
      },
      {
        label: '/opt/course/7.13/code.txt contains HTTP status 200',
        test: function (cluster) {
          var content = cluster.vfs.readFile('/opt/course/7.13/code.txt');
          return typeof content === 'string' && content.trim() === '200';
        }
      }
    ]
  });
})(typeof window !== 'undefined' ? window : globalThis);
