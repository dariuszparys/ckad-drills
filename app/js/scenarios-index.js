(function (global) {
  'use strict';

  var CKAD = (global.CKAD = global.CKAD || {});
  var registry = Object.create(null);

  // Thrown by a check that can't be decided from what the grader can see (used
  // when grading a real cluster). Reported as "check by hand": not a pass, not a fail.
  function ManualCheck(reason) {
    this.name = 'ManualCheck';
    this.message = reason || 'Cannot be checked automatically';
  }
  ManualCheck.prototype = Object.create(Error.prototype);
  ManualCheck.prototype.constructor = ManualCheck;

  function register(id, scenario) {
    if (!id || typeof id !== 'string') {
      throw new Error('Scenario id must be a non-empty string');
    }
    if (!scenario || typeof scenario !== 'object') {
      throw new Error('Scenario definition must be an object for ' + id);
    }
    registry[id] = {
      id: id,
      setup: typeof scenario.setup === 'function' ? scenario.setup : null,
      checks: Array.isArray(scenario.checks) ? scenario.checks : []
    };
  }

  function has(id) {
    return Object.prototype.hasOwnProperty.call(registry, id);
  }

  function get(id) {
    return has(id) ? registry[id] : null;
  }

  function list() {
    return Object.keys(registry);
  }

  function initDrill(id, cluster) {
    if (!cluster) return;
    if (typeof cluster.reset === 'function') {
      cluster.reset();
    }
    var scenario = get(id);
    if (scenario && scenario.setup) {
      scenario.setup(cluster);
    }
    if (typeof cluster.reconcile === 'function') {
      cluster.reconcile();
    }
    if (typeof cluster.emitChange === 'function') {
      cluster.emitChange();
    }
  }

  function gradeDrill(id, cluster) {
    var scenario = get(id);
    if (!scenario) {
      return {
        passed: false,
        passedCount: 0,
        manualCount: 0,
        totalCount: 0,
        pointsEarned: 0,
        pointsMax: 0,
        results: []
      };
    }

    if (cluster && typeof cluster.reconcile === 'function') {
      try {
        cluster.reconcile();
      } catch (_err) {
        // Keep grading resilient even if reconcile throws
      }
    }

    var results = [];
    var passedCount = 0;
    var manualCount = 0;
    var pointsEarned = 0;
    var pointsMax = 0;

    for (var i = 0; i < scenario.checks.length; i++) {
      var chk = scenario.checks[i];
      var pts = typeof chk.points === 'number' ? chk.points : 1;
      pointsMax += pts;
      var pass = false;
      var isManual = false;
      var detail = '';

      try {
        var out = chk.test(cluster);
        if (out && typeof out === 'object') {
          pass = Boolean(out.pass);
          detail = out.detail ? String(out.detail) : '';
        } else {
          pass = Boolean(out);
        }
      } catch (err) {
        pass = false;
        isManual = err instanceof ManualCheck;
        detail = err && err.message ? err.message : String(err);
      }

      if (pass) {
        passedCount += 1;
        pointsEarned += pts;
      } else if (isManual) {
        manualCount += 1;
      }

      results.push({
        label: chk.label,
        points: pts,
        pass: pass,
        manual: isManual,
        detail: detail
      });
    }

    var totalCount = scenario.checks.length;
    return {
      passed: totalCount > 0 && passedCount === totalCount,
      passedCount: passedCount,
      manualCount: manualCount,
      totalCount: totalCount,
      pointsEarned: pointsEarned,
      pointsMax: pointsMax,
      results: results
    };
  }

  CKAD.scenarios = {
    ManualCheck: ManualCheck,
    register: register,
    initDrill: initDrill,
    gradeDrill: gradeDrill,
    has: has,
    get: get,
    list: list
  };
})(typeof window !== 'undefined' ? window : globalThis);
