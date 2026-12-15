(function (global) {
  'use strict';

  // Grades a drill against a real cluster. The bridge returns a read-only
  // kubectl snapshot; this file turns it into an object the scenario checks can
  // query exactly like the simulated cluster, so both modes run the same checks.

  var CKAD = (global.CKAD = global.CKAD || {});
  var MAX_FILE_ROUNDS = 3;

  function manual(reason) {
    return function () {
      throw new CKAD.scenarios.ManualCheck(reason);
    };
  }

  function readOnly() {
    throw new Error('The real-cluster grader is read-only');
  }

  // items: objects from `kubectl get ... -o json`
  // files: { path: content } for answer files already fetched
  // wanted: array that collects every file path a check asks for
  function buildCluster(items, files, wanted) {
    var cluster = Object.create(CKAD.k8s.K8sCluster.prototype);
    cluster.isRealCluster = true;
    cluster.listeners = [];
    cluster.crdIndex = Object.create(null);
    cluster.resources = new Map();
    cluster.events = [];

    (items || []).forEach(function (obj) {
      if (!obj || !obj.kind || !obj.metadata || !obj.metadata.name) return;
      if (obj.kind === 'Event') cluster.events.push(obj);
      var store = cluster.resources.get(obj.kind);
      if (!store) {
        store = new Map();
        cluster.resources.set(obj.kind, store);
      }
      var key = cluster.isNamespaced(obj.kind)
        ? (obj.metadata.namespace || 'default') + '/' + obj.metadata.name
        : obj.metadata.name;
      store.set(key, obj);
    });

    function readFile(path) {
      var p = String(path);
      if (wanted && wanted.indexOf(p) === -1) wanted.push(p);
      return files && typeof files[p] === 'string' ? files[p] : null;
    }
    cluster.vfs = {
      readFile: readFile,
      exists: function (path) { return readFile(path) !== null; }
    };

    // Nothing is simulated or changed: status comes from the cluster as it is.
    cluster.reconcile = function () {};
    cluster.emitChange = function () {};
    ['apply', 'delete', 'patch', 'reset', 'rolloutUndo', 'rolloutRestart', 'rolloutPause', 'rolloutResume', 'setContainerFile']
      .forEach(function (name) { cluster[name] = readOnly; });

    // What a snapshot can't answer is reported as "check by hand", not as a failure.
    cluster.getMetrics = manual('Live metrics change from one run to the next');
    cluster.getLogs = manual('Container logs are not read');
    cluster.getContainerEnv = manual('Container contents are not read');
    cluster.getContainerMountFiles = manual('Container contents are not read');
    Object.defineProperty(cluster, 'docker', { get: manual('Local images and registries are not read') });
    Object.defineProperty(cluster, 'helm', { get: manual('Helm releases are not read') });

    return cluster;
  }

  // bridge: object with fetchSnapshot() and fetchFiles(paths), both returning promises
  async function gradeDrill(id, bridge) {
    var snap = await bridge.fetchSnapshot();
    var files = {};
    var report = null;
    for (var round = 0; round < MAX_FILE_ROUNDS; round++) {
      var wanted = [];
      report = CKAD.scenarios.gradeDrill(id, buildCluster(snap.items, files, wanted));
      var missing = wanted.filter(function (p) { return !Object.prototype.hasOwnProperty.call(files, p); });
      if (!missing.length) break;
      var fetched = await bridge.fetchFiles(missing);
      missing.forEach(function (p) {
        files[p] = fetched && typeof fetched[p] === 'string' ? fetched[p] : null;
      });
    }
    report.context = snap.context || '';
    report.warnings = Array.isArray(snap.warnings) ? snap.warnings : [];
    return report;
  }

  CKAD.realGrader = {
    buildCluster: buildCluster,
    gradeDrill: gradeDrill
  };
})(typeof window !== 'undefined' ? window : globalThis);
