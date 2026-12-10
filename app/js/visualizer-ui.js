/* CKAD Interactive Workbench — Cluster Visualizer UI (window.CKAD.ui.Visualizer)
 * Zero external dependencies; works on GitHub Pages, localhost, and file://.
 *
 * Semantic CSS classes used (styled by app/style.css):
 *   .viz-root, .viz-strict-lock, .viz-strict-icon, .viz-strict-title, .viz-strict-desc,
 *   .viz-toolbar, .viz-ns-wrap, .viz-ns-label, .viz-ns-select,
 *   .viz-views, .viz-view-btn (.is-active), .viz-stats, .viz-stat-pill,
 *   .viz-body, .viz-main, .viz-section, .viz-section-title, .viz-empty,
 *   .viz-nodes-grid, .viz-node-card, .viz-node-head, .viz-node-name, .viz-node-role, .viz-node-meta,
 *   .viz-topo-list, .viz-group-card, .viz-group-head, .viz-group-kind, .viz-group-name,
 *   .viz-group-badge, .viz-group-children, .viz-rs-block, .viz-rs-head, .viz-pod-grid,
 *   .viz-pod-card (.is-selected), .viz-pod-head, .viz-pod-name, .viz-pod-ns, .viz-pod-meta,
 *   .viz-status-pill (.is-running | .is-pending | .is-error | .is-succeeded),
 *   .viz-table, .viz-badge, .viz-chip,
 *   .viz-flow-grid, .viz-flow-card, .viz-flow-col, .viz-flow-arrow, .viz-flow-box (.is-missing),
 *   .viz-flow-pod (.is-ready | .is-not-ready),
 *   .viz-routes-grid, .viz-route-card, .viz-netpol-grid, .viz-netpol-card, .viz-lock-pill (.is-deny),
 *   .viz-rbac-grid, .viz-rbac-card,
 *   .viz-events-list, .viz-event-row (.is-warning),
 *   .viz-inspector, .viz-insp-head, .viz-insp-title, .viz-insp-close, .viz-insp-meta,
 *   .viz-insp-tabs, .viz-insp-tab (.is-active), .viz-insp-body,
 *   .viz-container-card, .viz-kv-grid, .viz-probe-box, .viz-sec-box,
 *   .viz-logs-controls, .viz-logs-pre, .viz-yaml-pre
 */
(function (global) {
  "use strict";

  var CKAD = (global.CKAD = global.CKAD || {});
  CKAD.ui = CKAD.ui || {};

  var VIEWS = [
    { id: "topology", label: "Topology" },
    { id: "workloads", label: "Workloads" },
    { id: "network", label: "Network & RBAC" },
    { id: "events", label: "Events" }
  ];

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function safeGetList(cluster, kind, ns) {
    if (!cluster || typeof cluster.get !== "function") return [];
    try {
      var res = cluster.get(kind, undefined, ns || "*");
      if (Array.isArray(res)) return res;
      return res ? [res] : [];
    } catch (e) {
      return [];
    }
  }

  function safeGetOne(cluster, kind, name, ns) {
    if (!cluster || typeof cluster.get !== "function" || !name) return null;
    try {
      return cluster.get(kind, name, ns || "default") || null;
    } catch (e) {
      return null;
    }
  }

  function getMeta(obj) {
    return (obj && obj.metadata) || {};
  }

  function formatLabels(labels) {
    if (!labels || typeof labels !== "object") return "";
    return Object.keys(labels)
      .map(function (k) { return k + "=" + labels[k]; })
      .join(", ");
  }

  function matchesSelector(selector, labels) {
    if (!selector || typeof selector !== "object") return false;
    var keys = Object.keys(selector);
    if (!keys.length) return false;
    labels = labels || {};
    for (var i = 0; i < keys.length; i++) {
      if (labels[keys[i]] !== selector[keys[i]]) return false;
    }
    return true;
  }

  function getPodStatusInfo(pod) {
    var meta = getMeta(pod);
    var spec = (pod && pod.spec) || {};
    var status = (pod && pod.status) || {};
    var containers = Array.isArray(spec.containers) ? spec.containers : [];
    var cStatuses = Array.isArray(status.containerStatuses) ? status.containerStatuses : [];
    var initStatuses = Array.isArray(status.initContainerStatuses) ? status.initContainerStatuses : [];

    var total = containers.length || cStatuses.length || 0;
    var readyCount = 0;
    var restarts = 0;
    var derivedLabel = "";
    var tone = "pending";

    for (var i = 0; i < cStatuses.length; i++) {
      var cs = cStatuses[i];
      if (cs.ready) readyCount++;
      restarts += cs.restartCount || 0;
    }

    if (meta.deletionTimestamp) {
      derivedLabel = "Terminating";
      tone = "pending";
    } else {
      // Check init containers first
      for (var j = 0; j < initStatuses.length; j++) {
        var is = initStatuses[j];
        if (is.state && is.state.waiting && is.state.waiting.reason) {
          derivedLabel = is.state.waiting.reason;
          tone = /Err|BackOff|Invalid|Config/i.test(derivedLabel) ? "error" : "pending";
          break;
        }
        if (is.state && is.state.terminated && is.state.terminated.exitCode !== 0) {
          derivedLabel = "Init:" + (is.state.terminated.reason || "Error");
          tone = "error";
          break;
        }
      }

      if (!derivedLabel) {
        for (var k = 0; k < cStatuses.length; k++) {
          var st = cStatuses[k].state || {};
          if (st.waiting && st.waiting.reason) {
            derivedLabel = st.waiting.reason;
            tone = /CrashLoop|ImagePull|Err|Config|OOM|Invalid/i.test(derivedLabel) ? "error" : "pending";
            break;
          }
          if (st.terminated && st.terminated.reason === "OOMKilled") {
            derivedLabel = "OOMKilled";
            tone = "error";
            break;
          }
          if (st.terminated && st.terminated.exitCode && st.terminated.exitCode !== 0) {
            derivedLabel = st.terminated.reason || "Error";
            tone = "error";
            break;
          }
        }
      }

      if (!derivedLabel) {
        var phase = status.reason || status.phase || "Pending";
        derivedLabel = phase;
        if (phase === "Succeeded" || phase === "Completed") {
          tone = "succeeded";
        } else if (phase === "Running") {
          tone = total > 0 && readyCount < total ? "pending" : "running";
        } else if (phase === "Failed" || phase === "Error" || phase === "OOMKilled") {
          tone = "error";
        } else {
          tone = "pending";
        }
      }
    }

    return {
      label: derivedLabel,
      tone: tone,
      readyText: readyCount + "/" + total,
      readyCount: readyCount,
      totalCount: total,
      restarts: restarts,
      nodeName: spec.nodeName || "unassigned"
    };
  }

  function hasOwner(obj, owner) {
    var refs = getMeta(obj).ownerReferences;
    if (!Array.isArray(refs) || !refs.length) return false;
    var ownerMeta = getMeta(owner);
    for (var i = 0; i < refs.length; i++) {
      var r = refs[i];
      if (ownerMeta.uid && r.uid && r.uid === ownerMeta.uid) return true;
      if (r.kind === owner.kind && r.name === ownerMeta.name) return true;
    }
    return false;
  }

  function formatProbe(label, probe) {
    if (!probe) return null;
    var detail = [];
    if (probe.httpGet) {
      detail.push("HTTP GET " + (probe.httpGet.path || "/") + ":" + (probe.httpGet.port || ""));
    } else if (probe.tcpSocket) {
      detail.push("TCP :" + (probe.tcpSocket.port || ""));
    } else if (probe.exec && Array.isArray(probe.exec.command)) {
      detail.push("Exec: " + probe.exec.command.join(" "));
    } else if (probe.grpc) {
      detail.push("gRPC :" + (probe.grpc.port || ""));
    }
    if (probe.initialDelaySeconds !== undefined) detail.push("delay=" + probe.initialDelaySeconds + "s");
    if (probe.periodSeconds !== undefined) detail.push("period=" + probe.periodSeconds + "s");
    if (probe.failureThreshold !== undefined) detail.push("fail=" + probe.failureThreshold);
    return label + ": " + (detail.join(" · ") || "configured");
  }

  function Visualizer(container, opts) {
    if (!(this instanceof Visualizer)) return new Visualizer(container, opts);
    if (!container) throw new Error("Visualizer requires a container element");

    opts = opts || {};
    this.container = container;
    this.cluster = opts.cluster || null;
    this.onSelectResource = opts.onSelectResource || null;

    this.selectedNs = "*";
    this.activeView = "topology";
    this.strictMode = false;
    this.selectedPod = null; // { name, namespace }
    this.inspectorTab = "containers"; // containers | logs | events | yaml
    this.logContainer = "";
    this.logPrevious = false;
    this.destroyed = false;

    this._renderPending = false;
    this._unsubCluster = null;

    this._buildShellDOM();
    this._subscribeCluster();
    this.render();
  }

  Visualizer.prototype._buildShellDOM = function () {
    this.container.innerHTML = "";
    this.rootEl = el("div", "viz-root");
    this.rootEl.setAttribute("data-workbench-visualizer", "true");
    this.container.appendChild(this.rootEl);
  };

  Visualizer.prototype._subscribeCluster = function () {
    var self = this;
    if (!this.cluster || typeof this.cluster.onChange !== "function") return;
    this._unsubCluster = this.cluster.onChange(function () {
      if (self.destroyed) return;
      self._scheduleRender();
    });
  };

  Visualizer.prototype._scheduleRender = function () {
    var self = this;
    if (this._renderPending) return;
    this._renderPending = true;
    var raf = global.requestAnimationFrame || function (fn) { return setTimeout(fn, 16); };
    raf(function () {
      self._renderPending = false;
      if (!self.destroyed) self.render();
    });
  };

  Visualizer.prototype.setStrictMode = function (enabled) {
    this.strictMode = !!enabled;
    if (this.strictMode) {
      this.selectedPod = null;
    }
    this.render();
  };

  Visualizer.prototype.setNamespace = function (ns) {
    this.selectedNs = ns || "*";
    this.render();
  };

  Visualizer.prototype.setView = function (view) {
    this.activeView = view || "topology";
    this.render();
  };

  Visualizer.prototype.selectPod = function (name, ns) {
    if (!name) {
      this.selectedPod = null;
    } else {
      this.selectedPod = { name: name, namespace: ns || "default" };
      this.logContainer = "";
      this.logPrevious = false;
    }
    this.render();
  };

  Visualizer.prototype._collectNamespaces = function () {
    var nsSet = { default: true, "kube-system": true };
    var nsObjs = safeGetList(this.cluster, "Namespace", "*");
    for (var i = 0; i < nsObjs.length; i++) {
      var name = getMeta(nsObjs[i]).name;
      if (name) nsSet[name] = true;
    }
    var pods = safeGetList(this.cluster, "Pod", "*");
    for (var j = 0; j < pods.length; j++) {
      var pns = getMeta(pods[j]).namespace;
      if (pns) nsSet[pns] = true;
    }
    var svcs = safeGetList(this.cluster, "Service", "*");
    for (var k = 0; k < svcs.length; k++) {
      var sns = getMeta(svcs[k]).namespace;
      if (sns) nsSet[sns] = true;
    }
    return Object.keys(nsSet).sort();
  };

  Visualizer.prototype.render = function () {
    if (this.destroyed) return;
    this.rootEl.innerHTML = "";

    // Strict Exam Mode lock screen
    if (this.strictMode) {
      var lock = el("div", "viz-strict-lock");
      lock.appendChild(el("div", "viz-strict-icon", "🔒"));
      lock.appendChild(el("h3", "viz-strict-title", "Visualizer disabled in Exam Mode — use `kubectl` in the terminal"));
      lock.appendChild(
        el(
          "p",
          "viz-strict-desc",
          "Mock Exam Strict Mode hides live cluster topology and resource inspectors so you practice with only the tools available in the real CKAD exam."
        )
      );
      this.rootEl.appendChild(lock);
      return;
    }

    if (!this.cluster) {
      this.rootEl.appendChild(el("div", "viz-empty", "Cluster engine not initialized."));
      return;
    }

    this.rootEl.appendChild(this._renderToolbar());

    var body = el("div", "viz-content viz-body");
    var main = el("div", "viz-main");

    if (this.activeView === "topology") {
      this._renderTopologyView(main);
    } else if (this.activeView === "workloads") {
      this._renderWorkloadsView(main);
    } else if (this.activeView === "network") {
      this._renderNetworkView(main);
    } else if (this.activeView === "events") {
      this._renderEventsView(main);
    }

    body.appendChild(main);

    if (this.selectedPod) {
      var podObj = safeGetOne(this.cluster, "Pod", this.selectedPod.name, this.selectedPod.namespace);
      if (podObj) {
        body.appendChild(this._renderInspector(podObj));
      } else {
        this.selectedPod = null;
      }
    }

    this.rootEl.appendChild(body);
  };

  Visualizer.prototype._renderToolbar = function () {
    var self = this;
    var toolbar = el("div", "viz-toolbar");

    // Namespace filter
    var nsWrap = el("label", "viz-ns-wrap");
    nsWrap.appendChild(el("span", "viz-ns-label", "Namespace"));
    var select = document.createElement("select");
    select.className = "viz-ns-select";
    select.setAttribute("aria-label", "Filter by namespace");

    var allOpt = document.createElement("option");
    allOpt.value = "*";
    allOpt.textContent = "All namespaces";
    select.appendChild(allOpt);

    var namespaces = this._collectNamespaces();
    namespaces.forEach(function (ns) {
      var opt = document.createElement("option");
      opt.value = ns;
      opt.textContent = ns;
      select.appendChild(opt);
    });
    if (this.selectedNs !== "*" && namespaces.indexOf(this.selectedNs) === -1) {
      this.selectedNs = "*";
    }
    select.value = this.selectedNs;
    select.addEventListener("change", function () {
      self.setNamespace(select.value);
    });
    nsWrap.appendChild(select);

    // View switcher
    var viewsWrap = el("div", "viz-views");
    viewsWrap.setAttribute("role", "tablist");
    VIEWS.forEach(function (v) {
      var btn = el("button", "viz-view-btn" + (self.activeView === v.id ? " is-active" : ""), v.label);
      btn.type = "button";
      btn.setAttribute("role", "tab");
      btn.setAttribute("aria-selected", self.activeView === v.id ? "true" : "false");
      btn.addEventListener("click", function () {
        self.setView(v.id);
      });
      viewsWrap.appendChild(btn);
    });

    // Quick summary pills
    var nodes = safeGetList(this.cluster, "Node", "*");
    var pods = safeGetList(this.cluster, "Pod", this.selectedNs);
    var readyPods = 0;
    for (var i = 0; i < pods.length; i++) {
      var st = getPodStatusInfo(pods[i]);
      if (st.tone === "running" || st.tone === "succeeded") readyPods++;
    }
    var stats = el("div", "viz-stats");
    stats.appendChild(el("span", "viz-stat-pill", nodes.length + " Nodes"));
    stats.appendChild(el("span", "viz-stat-pill", readyPods + "/" + pods.length + " Pods Healthy"));

    toolbar.appendChild(nsWrap);
    toolbar.appendChild(viewsWrap);
    toolbar.appendChild(stats);
    return toolbar;
  };

  Visualizer.prototype._createPodCard = function (pod) {
    var self = this;
    var meta = getMeta(pod);
    var info = getPodStatusInfo(pod);
    var isSelected =
      this.selectedPod &&
      this.selectedPod.name === meta.name &&
      this.selectedPod.namespace === (meta.namespace || "default");

    var card = el("div", "viz-pod-card" + (isSelected ? " is-selected" : ""));
    card.setAttribute("role", "button");
    card.setAttribute("tabindex", "0");
    card.title = "Click to inspect containers, probes, securityContext, logs & events";

    var head = el("div", "viz-pod-head");
    head.appendChild(el("span", "viz-pod-name", meta.name || "unnamed"));
    if (this.selectedNs === "*") {
      head.appendChild(el("span", "viz-pod-ns", meta.namespace || "default"));
    }
    card.appendChild(head);

    var pill = el("span", "viz-status-pill is-" + info.tone, info.label);
    var metaRow = el("div", "viz-pod-meta");
    metaRow.appendChild(pill);
    metaRow.appendChild(el("span", "viz-chip", "READY " + info.readyText));
    metaRow.appendChild(el("span", "viz-chip", "Restarts " + info.restarts));
    metaRow.appendChild(el("span", "viz-chip", info.nodeName));
    card.appendChild(metaRow);

    function open() {
      self.selectPod(meta.name, meta.namespace || "default");
      if (typeof self.onSelectResource === "function") {
        self.onSelectResource(pod);
      }
    }
    card.addEventListener("click", open);
    card.addEventListener("keydown", function (e) {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        open();
      }
    });
    return card;
  };

  Visualizer.prototype._renderNodesStrip = function (parent) {
    var nodes = safeGetList(this.cluster, "Node", "*");
    var allPods = safeGetList(this.cluster, "Pod", "*");
    if (!nodes.length) return;

    var sec = el("div", "viz-section");
    sec.appendChild(el("h4", "viz-section-title", "Cluster Nodes"));
    var grid = el("div", "viz-nodes-grid");

    nodes.forEach(function (node) {
      var meta = getMeta(node);
      var labels = meta.labels || {};
      var isCp = Object.keys(labels).some(function (k) { return k.indexOf("control-plane") !== -1 || k.indexOf("master") !== -1; });
      var conds = (node.status && node.status.conditions) || [];
      var readyCond = conds.filter(function (c) { return c.type === "Ready"; })[0];
      var isReady = !readyCond || readyCond.status === "True";
      var cap = (node.status && node.status.capacity) || {};
      var scheduledPods = allPods.filter(function (p) { return p.spec && p.spec.nodeName === meta.name; });

      var card = el("div", "viz-node-card");
      var head = el("div", "viz-node-head");
      head.appendChild(el("span", "viz-node-name", meta.name));
      head.appendChild(el("span", "viz-status-pill " + (isReady ? "is-running" : "is-error"), isReady ? "Ready" : "NotReady"));
      card.appendChild(head);

      var role = isCp ? "control-plane" : "worker";
      var metaEl = el("div", "viz-node-meta");
      metaEl.appendChild(el("span", "viz-node-role", role));
      metaEl.appendChild(el("span", "viz-chip", scheduledPods.length + " pods"));
      if (cap.cpu) metaEl.appendChild(el("span", "viz-chip", "CPU " + cap.cpu));
      if (cap.memory) metaEl.appendChild(el("span", "viz-chip", "Mem " + cap.memory));
      card.appendChild(metaEl);

      grid.appendChild(card);
    });

    sec.appendChild(grid);
    parent.appendChild(sec);
  };

  Visualizer.prototype._renderTopologyView = function (parent) {
    var self = this;
    var ns = this.selectedNs;

    this._renderNodesStrip(parent);

    var deployments = safeGetList(this.cluster, "Deployment", ns);
    var replicaSets = safeGetList(this.cluster, "ReplicaSet", ns);
    var statefulSets = safeGetList(this.cluster, "StatefulSet", ns);
    var daemonSets = safeGetList(this.cluster, "DaemonSet", ns);
    var cronJobs = safeGetList(this.cluster, "CronJob", ns);
    var jobs = safeGetList(this.cluster, "Job", ns);
    var pods = safeGetList(this.cluster, "Pod", ns);

    var ownedPodKeys = {};
    var ownedRsKeys = {};
    var ownedJobKeys = {};

    function podKey(p) {
      var m = getMeta(p);
      return (m.namespace || "default") + "/" + m.name;
    }

    var topoSec = el("div", "viz-section");
    topoSec.appendChild(el("h4", "viz-section-title", "Workloads → Pods (Click any Pod to inspect)"));
    var list = el("div", "viz-topo-list");

    // 1. Deployments -> ReplicaSets -> Pods
    deployments.forEach(function (dep) {
      var dm = getMeta(dep);
      var depNs = dm.namespace || "default";
      var ds = dep.status || {};
      var desired = (dep.spec && dep.spec.replicas !== undefined) ? dep.spec.replicas : 1;
      var ready = ds.readyReplicas || 0;

      var card = el("div", "viz-group-card");
      var head = el("div", "viz-group-head");
      head.appendChild(el("span", "viz-group-kind", "Deployment"));
      head.appendChild(el("span", "viz-group-name", (ns === "*" ? depNs + "/" : "") + dm.name));
      head.appendChild(el("span", "viz-group-badge", ready + "/" + desired + " ready"));
      card.appendChild(head);

      var children = el("div", "viz-group-children");
      var childRS = replicaSets.filter(function (rs) {
        return (getMeta(rs).namespace || "default") === depNs && hasOwner(rs, dep);
      });

      if (!childRS.length) {
        children.appendChild(el("div", "viz-empty", "No ReplicaSets yet"));
      } else {
        childRS.forEach(function (rs) {
          var rm = getMeta(rs);
          ownedRsKeys[(rm.namespace || "default") + "/" + rm.name] = true;
          var rsPods = pods.filter(function (p) {
            return (getMeta(p).namespace || "default") === depNs && hasOwner(p, rs);
          });
          var rsReplicas = rs.spec && rs.spec.replicas !== undefined ? rs.spec.replicas : 0;
          if (rsReplicas === 0 && rsPods.length === 0) return; // hide old scaled-down revisions

          var rsBlock = el("div", "viz-rs-block");
          var rsHead = el("div", "viz-rs-head");
          rsHead.appendChild(el("span", "viz-group-kind", "ReplicaSet"));
          rsHead.appendChild(el("span", "viz-group-name", rm.name));
          rsHead.appendChild(el("span", "viz-group-badge", (rs.status && rs.status.readyReplicas ? rs.status.readyReplicas : 0) + "/" + rsReplicas));
          rsBlock.appendChild(rsHead);

          var podGrid = el("div", "viz-pod-grid");
          rsPods.forEach(function (p) {
            ownedPodKeys[podKey(p)] = true;
            podGrid.appendChild(self._createPodCard(p));
          });
          rsBlock.appendChild(podGrid);
          children.appendChild(rsBlock);
        });
      }

      card.appendChild(children);
      list.appendChild(card);
    });

    // 2. Standalone ReplicaSets
    replicaSets.forEach(function (rs) {
      var rm = getMeta(rs);
      var rNs = rm.namespace || "default";
      if (ownedRsKeys[rNs + "/" + rm.name]) return;
      var rsPods = pods.filter(function (p) { return (getMeta(p).namespace || "default") === rNs && hasOwner(p, rs); });
      var card = el("div", "viz-group-card");
      var head = el("div", "viz-group-head");
      head.appendChild(el("span", "viz-group-kind", "ReplicaSet"));
      head.appendChild(el("span", "viz-group-name", (ns === "*" ? rNs + "/" : "") + rm.name));
      card.appendChild(head);
      var podGrid = el("div", "viz-pod-grid");
      rsPods.forEach(function (p) {
        ownedPodKeys[podKey(p)] = true;
        podGrid.appendChild(self._createPodCard(p));
      });
      card.appendChild(podGrid);
      list.appendChild(card);
    });

    // 3. StatefulSets & DaemonSets
    statefulSets.concat(daemonSets).forEach(function (wl) {
      var wm = getMeta(wl);
      var wNs = wm.namespace || "default";
      var wlPods = pods.filter(function (p) { return (getMeta(p).namespace || "default") === wNs && hasOwner(p, wl); });
      var card = el("div", "viz-group-card");
      var head = el("div", "viz-group-head");
      head.appendChild(el("span", "viz-group-kind", wl.kind));
      head.appendChild(el("span", "viz-group-name", (ns === "*" ? wNs + "/" : "") + wm.name));
      card.appendChild(head);
      var podGrid = el("div", "viz-pod-grid");
      wlPods.forEach(function (p) {
        ownedPodKeys[podKey(p)] = true;
        podGrid.appendChild(self._createPodCard(p));
      });
      card.appendChild(podGrid);
      list.appendChild(card);
    });

    // 4. CronJobs -> Jobs -> Pods
    cronJobs.forEach(function (cj) {
      var cm = getMeta(cj);
      var cNs = cm.namespace || "default";
      var card = el("div", "viz-group-card");
      var head = el("div", "viz-group-head");
      head.appendChild(el("span", "viz-group-kind", "CronJob"));
      head.appendChild(el("span", "viz-group-name", (ns === "*" ? cNs + "/" : "") + cm.name));
      if (cj.spec && cj.spec.schedule) head.appendChild(el("span", "viz-group-badge", cj.spec.schedule));
      if (cj.spec && cj.spec.suspend) head.appendChild(el("span", "viz-status-pill is-pending", "Suspended"));
      card.appendChild(head);

      var cjJobs = jobs.filter(function (j) { return (getMeta(j).namespace || "default") === cNs && hasOwner(j, cj); });
      var children = el("div", "viz-group-children");
      cjJobs.forEach(function (j) {
        var jm = getMeta(j);
        ownedJobKeys[cNs + "/" + jm.name] = true;
        var jPods = pods.filter(function (p) { return (getMeta(p).namespace || "default") === cNs && hasOwner(p, j); });
        var rsBlock = el("div", "viz-rs-block");
        var jHead = el("div", "viz-rs-head");
        jHead.appendChild(el("span", "viz-group-kind", "Job"));
        jHead.appendChild(el("span", "viz-group-name", jm.name));
        rsBlock.appendChild(jHead);
        var podGrid = el("div", "viz-pod-grid");
        jPods.forEach(function (p) {
          ownedPodKeys[podKey(p)] = true;
          podGrid.appendChild(self._createPodCard(p));
        });
        rsBlock.appendChild(podGrid);
        children.appendChild(rsBlock);
      });
      if (!cjJobs.length) children.appendChild(el("div", "viz-empty", "No Jobs triggered yet"));
      card.appendChild(children);
      list.appendChild(card);
    });

    // 5. Standalone Jobs -> Pods
    jobs.forEach(function (j) {
      var jm = getMeta(j);
      var jNs = jm.namespace || "default";
      if (ownedJobKeys[jNs + "/" + jm.name]) return;
      var jPods = pods.filter(function (p) { return (getMeta(p).namespace || "default") === jNs && hasOwner(p, j); });
      var card = el("div", "viz-group-card");
      var head = el("div", "viz-group-head");
      head.appendChild(el("span", "viz-group-kind", "Job"));
      head.appendChild(el("span", "viz-group-name", (ns === "*" ? jNs + "/" : "") + jm.name));
      var comp = (j.spec && j.spec.completions) || 1;
      var succ = (j.status && j.status.succeeded) || 0;
      head.appendChild(el("span", "viz-group-badge", succ + "/" + comp + " completions"));
      card.appendChild(head);
      var podGrid = el("div", "viz-pod-grid");
      jPods.forEach(function (p) {
        ownedPodKeys[podKey(p)] = true;
        podGrid.appendChild(self._createPodCard(p));
      });
      card.appendChild(podGrid);
      list.appendChild(card);
    });

    // 6. Standalone Pods
    var orphanPods = pods.filter(function (p) { return !ownedPodKeys[podKey(p)]; });
    if (orphanPods.length) {
      var soloCard = el("div", "viz-group-card");
      var soloHead = el("div", "viz-group-head");
      soloHead.appendChild(el("span", "viz-group-kind", "Pods"));
      soloHead.appendChild(el("span", "viz-group-name", "Standalone Pods"));
      soloHead.appendChild(el("span", "viz-group-badge", String(orphanPods.length)));
      soloCard.appendChild(soloHead);
      var soloGrid = el("div", "viz-pod-grid");
      orphanPods.forEach(function (p) {
        soloGrid.appendChild(self._createPodCard(p));
      });
      soloCard.appendChild(soloGrid);
      list.appendChild(soloCard);
    }

    if (!list.children.length) {
      list.appendChild(el("div", "viz-empty", "No workloads or pods in this namespace."));
    }

    topoSec.appendChild(list);
    parent.appendChild(topoSec);

    // Compact Service -> EndpointSlice -> Pod flow right below workloads in Topology
    var svcs = safeGetList(this.cluster, "Service", ns);
    if (svcs.length) {
      this._renderServiceFlows(parent, "Services & Endpoints");
    }
  };

  Visualizer.prototype._renderWorkloadsView = function (parent) {
    var self = this;
    var ns = this.selectedNs;

    var pods = safeGetList(this.cluster, "Pod", ns);
    var deps = safeGetList(this.cluster, "Deployment", ns);
    var jobs = safeGetList(this.cluster, "Job", ns);
    var cjs = safeGetList(this.cluster, "CronJob", ns);
    var cms = safeGetList(this.cluster, "ConfigMap", ns);
    var secs = safeGetList(this.cluster, "Secret", ns);
    var pvcs = safeGetList(this.cluster, "PersistentVolumeClaim", ns);

    if (deps.length) {
      var dSec = el("div", "viz-section");
      dSec.appendChild(el("h4", "viz-section-title", "Deployments (" + deps.length + ")"));
      var dTable = el("table", "viz-table");
      dTable.innerHTML = "<thead><tr><th>Name</th><th>Namespace</th><th>Ready</th><th>Strategy</th><th>Images</th></tr></thead>";
      var tb = document.createElement("tbody");
      deps.forEach(function (d) {
        var m = getMeta(d);
        var spec = d.spec || {};
        var st = d.status || {};
        var imgs = ((spec.template && spec.template.spec && spec.template.spec.containers) || [])
          .map(function (c) { return c.image; })
          .join(", ");
        var tr = document.createElement("tr");
        tr.appendChild(el("td", "", m.name));
        tr.appendChild(el("td", "", m.namespace || "default"));
        tr.appendChild(el("td", "", (st.readyReplicas || 0) + "/" + (spec.replicas !== undefined ? spec.replicas : 1)));
        tr.appendChild(el("td", "", (spec.strategy && spec.strategy.type) || "RollingUpdate"));
        tr.appendChild(el("td", "", imgs));
        tb.appendChild(tr);
      });
      dTable.appendChild(tb);
      dSec.appendChild(dTable);
      parent.appendChild(dSec);
    }

    if (jobs.length || cjs.length) {
      var jSec = el("div", "viz-section");
      jSec.appendChild(el("h4", "viz-section-title", "Jobs & CronJobs"));
      var jTable = el("table", "viz-table");
      jTable.innerHTML = "<thead><tr><th>Kind</th><th>Name</th><th>Namespace</th><th>Details</th></tr></thead>";
      var jtb = document.createElement("tbody");
      cjs.forEach(function (cj) {
        var m = getMeta(cj);
        var tr = document.createElement("tr");
        tr.appendChild(el("td", "", "CronJob"));
        tr.appendChild(el("td", "", m.name));
        tr.appendChild(el("td", "", m.namespace || "default"));
        tr.appendChild(el("td", "", "schedule=" + ((cj.spec && cj.spec.schedule) || "-") + (cj.spec && cj.spec.suspend ? " (suspended)" : "")));
        jtb.appendChild(tr);
      });
      jobs.forEach(function (j) {
        var m = getMeta(j);
        var st = j.status || {};
        var sp = j.spec || {};
        var tr = document.createElement("tr");
        tr.appendChild(el("td", "", "Job"));
        tr.appendChild(el("td", "", m.name));
        tr.appendChild(el("td", "", m.namespace || "default"));
        tr.appendChild(el("td", "", "succeeded=" + (st.succeeded || 0) + "/" + (sp.completions || 1) + ", parallelism=" + (sp.parallelism || 1)));
        jtb.appendChild(tr);
      });
      jTable.appendChild(jtb);
      jSec.appendChild(jTable);
      parent.appendChild(jSec);
    }

    var pSec = el("div", "viz-section");
    pSec.appendChild(el("h4", "viz-section-title", "All Pods (" + pods.length + ")"));
    if (!pods.length) {
      pSec.appendChild(el("div", "viz-empty", "No pods found."));
    } else {
      var pGrid = el("div", "viz-pod-grid");
      pods.forEach(function (p) { pGrid.appendChild(self._createPodCard(p)); });
      pSec.appendChild(pGrid);
    }
    parent.appendChild(pSec);

    var cfgSec = el("div", "viz-section");
    cfgSec.appendChild(el("h4", "viz-section-title", "Configuration & Storage"));
    var chips = el("div", "viz-stats");
    chips.appendChild(el("span", "viz-stat-pill", cms.length + " ConfigMaps"));
    chips.appendChild(el("span", "viz-stat-pill", secs.length + " Secrets"));
    chips.appendChild(el("span", "viz-stat-pill", pvcs.length + " PVCs"));
    cfgSec.appendChild(chips);
    parent.appendChild(cfgSec);
  };

  Visualizer.prototype._renderServiceFlows = function (parent, title) {
    var self = this;
    var ns = this.selectedNs;
    var svcs = safeGetList(this.cluster, "Service", ns);
    var epSlices = safeGetList(this.cluster, "EndpointSlice", ns);
    var allPods = safeGetList(this.cluster, "Pod", ns);

    var sec = el("div", "viz-section");
    sec.appendChild(el("h4", "viz-section-title", title || "Service → EndpointSlice → Pod Flow"));

    if (!svcs.length) {
      sec.appendChild(el("div", "viz-empty", "No Services in selected namespace."));
      parent.appendChild(sec);
      return;
    }

    var grid = el("div", "viz-flow-grid");
    svcs.forEach(function (svc) {
      var sm = getMeta(svc);
      var sNs = sm.namespace || "default";
      var spec = svc.spec || {};
      var selector = spec.selector || null;

      // Find EndpointSlices belonging to this service
      var matchingSlices = epSlices.filter(function (es) {
        var em = getMeta(es);
        var eNs = em.namespace || "default";
        if (eNs !== sNs) return false;
        var lbls = em.labels || {};
        return lbls["kubernetes.io/service-name"] === sm.name || hasOwner(es, svc) || em.name.indexOf(sm.name) === 0;
      });

      var readyEndpoints = [];
      var notReadyEndpoints = [];
      matchingSlices.forEach(function (es) {
        var eps = Array.isArray(es.endpoints) ? es.endpoints : [];
        eps.forEach(function (ep) {
          var ready = !ep.conditions || ep.conditions.ready !== false;
          if (ready) readyEndpoints.push(ep);
          else notReadyEndpoints.push(ep);
        });
      });

      var targetPods = selector
        ? allPods.filter(function (p) {
            return (getMeta(p).namespace || "default") === sNs && matchesSelector(selector, getMeta(p).labels);
          })
        : [];

      var hasMissingEndpoints =
        (selector && Object.keys(selector).length > 0 && readyEndpoints.length === 0) ||
        (targetPods.length === 0 && readyEndpoints.length === 0 && sm.name !== "kubernetes");

      var card = el("div", "viz-flow-card");

      // Column 1: Service
      var svcBox = el("div", "viz-flow-box");
      svcBox.appendChild(el("div", "viz-group-kind", "Service · " + (spec.type || "ClusterIP")));
      svcBox.appendChild(el("div", "viz-group-name", (ns === "*" ? sNs + "/" : "") + sm.name));
      var portsText = (spec.ports || [])
        .map(function (p) { return (p.port || "?") + "→" + (p.targetPort || p.port || "?") + (p.nodePort ? " (NP:" + p.nodePort + ")" : ""); })
        .join(", ");
      if (portsText) svcBox.appendChild(el("div", "viz-chip", portsText));
      if (selector) svcBox.appendChild(el("div", "viz-chip", "sel: " + formatLabels(selector)));

      // Column 2: EndpointSlice
      var epBox = el("div", "viz-flow-box" + (hasMissingEndpoints ? " is-missing" : ""));
      epBox.appendChild(el("div", "viz-group-kind", "EndpointSlice"));
      if (hasMissingEndpoints) {
        epBox.appendChild(el("span", "viz-status-pill is-error", "0 ready endpoints"));
      } else {
        epBox.appendChild(el("span", "viz-status-pill is-running", readyEndpoints.length + " ready"));
        if (notReadyEndpoints.length) {
          epBox.appendChild(el("span", "viz-status-pill is-pending", notReadyEndpoints.length + " not-ready"));
        }
      }

      // Column 3: Target Pods
      var podBox = el("div", "viz-flow-box" + (hasMissingEndpoints && !targetPods.length ? " is-missing" : ""));
      podBox.appendChild(el("div", "viz-group-kind", "Backend Pods"));
      if (!targetPods.length) {
        podBox.appendChild(el("div", "viz-empty", selector ? "No pods match selector" : "Manual / external endpoints"));
      } else {
        targetPods.forEach(function (tp) {
          var tInfo = getPodStatusInfo(tp);
          var isPodReady = tInfo.tone === "running" && tInfo.readyCount === tInfo.totalCount;
          var btn = el("button", "viz-flow-pod " + (isPodReady ? "is-ready" : "is-not-ready"), getMeta(tp).name + " (" + tInfo.label + ")");
          btn.type = "button";
          btn.addEventListener("click", function () {
            self.selectPod(getMeta(tp).name, getMeta(tp).namespace || "default");
          });
          podBox.appendChild(btn);
        });
      }

      card.appendChild(svcBox);
      card.appendChild(el("div", "viz-flow-arrow", "→"));
      card.appendChild(epBox);
      card.appendChild(el("div", "viz-flow-arrow", "→"));
      card.appendChild(podBox);
      grid.appendChild(card);
    });

    sec.appendChild(grid);
    parent.appendChild(sec);
  };

  Visualizer.prototype._renderNetworkView = function (parent) {
    var ns = this.selectedNs;

    // 1. Service -> EndpointSlice -> Pod
    this._renderServiceFlows(parent, "Services → EndpointSlices → Pods");

    // 2. Ingress & Gateway API Routes
    var ingresses = safeGetList(this.cluster, "Ingress", ns);
    var gateways = safeGetList(this.cluster, "Gateway", ns);
    var httpRoutes = safeGetList(this.cluster, "HTTPRoute", ns);

    var routeSec = el("div", "viz-section");
    routeSec.appendChild(el("h4", "viz-section-title", "Ingress & Gateway Routes"));
    if (!ingresses.length && !gateways.length && !httpRoutes.length) {
      routeSec.appendChild(el("div", "viz-empty", "No Ingresses, Gateways, or HTTPRoutes configured."));
    } else {
      var rGrid = el("div", "viz-routes-grid");
      ingresses.forEach(function (ing) {
        var m = getMeta(ing);
        var spec = ing.spec || {};
        var card = el("div", "viz-route-card");
        card.appendChild(el("div", "viz-group-kind", "Ingress · class=" + (spec.ingressClassName || "default")));
        card.appendChild(el("div", "viz-group-name", (ns === "*" ? (m.namespace || "default") + "/" : "") + m.name));
        (spec.rules || []).forEach(function (rule) {
          var paths = (rule.http && rule.http.paths) || [];
          paths.forEach(function (p) {
            var svcName = p.backend && p.backend.service ? p.backend.service.name : (p.backend && p.backend.serviceName) || "?";
            var svcPort = p.backend && p.backend.service && p.backend.service.port ? (p.backend.service.port.number || p.backend.service.port.name) : "";
            card.appendChild(el("div", "viz-chip", (rule.host || "*") + (p.path || "/") + " → " + svcName + (svcPort ? ":" + svcPort : "")));
          });
        });
        rGrid.appendChild(card);
      });

      gateways.forEach(function (gw) {
        var m = getMeta(gw);
        var spec = gw.spec || {};
        var card = el("div", "viz-route-card");
        card.appendChild(el("div", "viz-group-kind", "Gateway · " + (spec.gatewayClassName || "")));
        card.appendChild(el("div", "viz-group-name", (ns === "*" ? (m.namespace || "default") + "/" : "") + m.name));
        (spec.listeners || []).forEach(function (l) {
          card.appendChild(el("div", "viz-chip", (l.name || "listener") + ": " + (l.protocol || "HTTP") + ":" + (l.port || 80)));
        });
        rGrid.appendChild(card);
      });

      httpRoutes.forEach(function (hr) {
        var m = getMeta(hr);
        var spec = hr.spec || {};
        var card = el("div", "viz-route-card");
        card.appendChild(el("div", "viz-group-kind", "HTTPRoute"));
        card.appendChild(el("div", "viz-group-name", (ns === "*" ? (m.namespace || "default") + "/" : "") + m.name));
        var parents = (spec.parentRefs || []).map(function (pr) { return pr.name; }).join(", ");
        if (parents) card.appendChild(el("div", "viz-chip", "Gateway: " + parents));
        (spec.rules || []).forEach(function (r) {
          var backends = (r.backendRefs || []).map(function (b) { return b.name + ":" + (b.port || "") + (b.weight !== undefined ? " (w=" + b.weight + ")" : ""); }).join(", ");
          card.appendChild(el("div", "viz-chip", "→ " + (backends || "backend")));
        });
        rGrid.appendChild(card);
      });

      routeSec.appendChild(rGrid);
    }
    parent.appendChild(routeSec);

    // 3. NetworkPolicy Lock Indicators
    var netpols = safeGetList(this.cluster, "NetworkPolicy", ns);
    var npSec = el("div", "viz-section");
    npSec.appendChild(el("h4", "viz-section-title", "NetworkPolicies (" + netpols.length + ")"));
    if (!netpols.length) {
      npSec.appendChild(el("div", "viz-empty", "No NetworkPolicies (all Pod traffic allowed by default)."));
    } else {
      var npGrid = el("div", "viz-netpol-grid");
      netpols.forEach(function (np) {
        var m = getMeta(np);
        var spec = np.spec || {};
        var types = Array.isArray(spec.policyTypes) && spec.policyTypes.length ? spec.policyTypes : ["Ingress"];
        var isDefaultDeny =
          (types.indexOf("Ingress") !== -1 && (!spec.ingress || spec.ingress.length === 0)) ||
          (types.indexOf("Egress") !== -1 && (!spec.egress || spec.egress.length === 0));

        var card = el("div", "viz-netpol-card");
        var lockPill = el("span", "viz-lock-pill" + (isDefaultDeny ? " is-deny" : ""), "🔒 " + types.join(" + ") + (isDefaultDeny ? " (Default Deny)" : ""));
        card.appendChild(lockPill);
        card.appendChild(el("div", "viz-group-name", (ns === "*" ? (m.namespace || "default") + "/" : "") + m.name));

        var ps = spec.podSelector && spec.podSelector.matchLabels ? formatLabels(spec.podSelector.matchLabels) : "All Pods (*)";
        card.appendChild(el("div", "viz-chip", "podSelector: " + (ps || "All Pods (*)")));
        if (Array.isArray(spec.ingress)) {
          card.appendChild(el("div", "viz-chip", "Ingress rules: " + spec.ingress.length));
        }
        if (Array.isArray(spec.egress)) {
          card.appendChild(el("div", "viz-chip", "Egress rules: " + spec.egress.length));
        }
        npGrid.appendChild(card);
      });
      npSec.appendChild(npGrid);
    }
    parent.appendChild(npSec);

    // 4. RBAC Summary
    var sas = safeGetList(this.cluster, "ServiceAccount", ns);
    var roles = safeGetList(this.cluster, "Role", ns);
    var rbs = safeGetList(this.cluster, "RoleBinding", ns);
    var croles = safeGetList(this.cluster, "ClusterRole", "*");
    var crbs = safeGetList(this.cluster, "ClusterRoleBinding", "*");

    var rbacSec = el("div", "viz-section");
    rbacSec.appendChild(el("h4", "viz-section-title", "RBAC & ServiceAccounts"));
    var rbacGrid = el("div", "viz-rbac-grid");

    rbs.concat(crbs).forEach(function (b) {
      var m = getMeta(b);
      var ref = b.roleRef || {};
      var subjects = (b.subjects || []).map(function (s) { return s.kind + ":" + s.name; }).join(", ");
      var card = el("div", "viz-rbac-card");
      card.appendChild(el("div", "viz-group-kind", b.kind));
      card.appendChild(el("div", "viz-group-name", (m.namespace ? m.namespace + "/" : "") + m.name));
      card.appendChild(el("div", "viz-chip", (subjects || "no subjects") + " → " + (ref.kind || "") + "/" + (ref.name || "")));
      rbacGrid.appendChild(card);
    });

    roles.forEach(function (r) {
      var m = getMeta(r);
      var card = el("div", "viz-rbac-card");
      card.appendChild(el("div", "viz-group-kind", "Role"));
      card.appendChild(el("div", "viz-group-name", (m.namespace || "default") + "/" + m.name));
      card.appendChild(el("div", "viz-chip", (r.rules ? r.rules.length : 0) + " rule(s)"));
      rbacGrid.appendChild(card);
    });

    var customSAs = sas.filter(function (sa) { return getMeta(sa).name !== "default"; });
    if (customSAs.length) {
      var saCard = el("div", "viz-rbac-card");
      saCard.appendChild(el("div", "viz-group-kind", "Custom ServiceAccounts (" + customSAs.length + ")"));
      customSAs.forEach(function (sa) {
        var m = getMeta(sa);
        saCard.appendChild(el("div", "viz-chip", (m.namespace || "default") + "/" + m.name));
      });
      rbacGrid.appendChild(saCard);
    }

    if (!rbacGrid.children.length) {
      rbacSec.appendChild(el("div", "viz-empty", "Only default RBAC (" + croles.length + " ClusterRoles) present."));
    } else {
      rbacSec.appendChild(rbacGrid);
    }
    parent.appendChild(rbacSec);
  };

  Visualizer.prototype._renderEventsView = function (parent) {
    var events = typeof this.cluster.getEvents === "function" ? this.cluster.getEvents(this.selectedNs) || [] : [];
    var sec = el("div", "viz-section");
    sec.appendChild(el("h4", "viz-section-title", "Cluster Events (" + events.length + ")"));

    if (!events.length) {
      sec.appendChild(el("div", "viz-empty", "No events recorded for this filter."));
      parent.appendChild(sec);
      return;
    }

    var list = el("div", "viz-events-list");
    events.slice().reverse().forEach(function (ev) {
      var isWarn = ev.type === "Warning";
      var row = el("div", "viz-event-row" + (isWarn ? " is-warning" : ""));
      row.appendChild(el("span", "viz-status-pill " + (isWarn ? "is-error" : "is-running"), ev.type || "Normal"));
      row.appendChild(el("span", "viz-chip", ev.reason || "Event"));
      var objText = ev.involvedObject ? (ev.involvedObject.kind || "") + "/" + (ev.involvedObject.name || "") : (ev.object || "");
      if (objText) row.appendChild(el("span", "viz-chip", objText));
      row.appendChild(el("span", "viz-event-msg", ev.message || ""));
      list.appendChild(row);
    });
    sec.appendChild(list);
    parent.appendChild(sec);
  };

  Visualizer.prototype._renderInspector = function (pod) {
    var self = this;
    var meta = getMeta(pod);
    var spec = pod.spec || {};
    var status = pod.status || {};
    var info = getPodStatusInfo(pod);

    var insp = el("aside", "viz-inspector");
    insp.setAttribute("aria-label", "Pod Inspector");

    // Header
    var head = el("div", "viz-insp-head");
    var titleWrap = el("div", "viz-insp-title-wrap");
    titleWrap.appendChild(el("div", "viz-insp-title", "Pod: " + meta.name));
    titleWrap.appendChild(el("div", "viz-insp-sub", "ns: " + (meta.namespace || "default") + " · node: " + info.nodeName + (status.podIP ? " · IP: " + status.podIP : "")));

    var closeBtn = el("button", "viz-insp-close", "×");
    closeBtn.type = "button";
    closeBtn.title = "Close Inspector";
    closeBtn.addEventListener("click", function () {
      self.selectPod(null);
    });

    head.appendChild(titleWrap);
    head.appendChild(closeBtn);
    insp.appendChild(head);

    var metaBar = el("div", "viz-insp-meta");
    metaBar.appendChild(el("span", "viz-status-pill is-" + info.tone, info.label));
    metaBar.appendChild(el("span", "viz-chip", "READY " + info.readyText));
    if (meta.labels && Object.keys(meta.labels).length) {
      metaBar.appendChild(el("span", "viz-chip", "labels: " + formatLabels(meta.labels)));
    }
    if (spec.serviceAccountName) {
      metaBar.appendChild(el("span", "viz-chip", "SA: " + spec.serviceAccountName));
    }
    insp.appendChild(metaBar);

    // Inspector sub-tabs
    var tabs = el("div", "viz-insp-tabs");
    [
      { id: "containers", label: "Containers & Probes" },
      { id: "logs", label: "Logs" },
      { id: "events", label: "Events" },
      { id: "yaml", label: "YAML" }
    ].forEach(function (t) {
      var btn = el("button", "viz-insp-tab" + (self.inspectorTab === t.id ? " is-active" : ""), t.label);
      btn.type = "button";
      btn.addEventListener("click", function () {
        self.inspectorTab = t.id;
        self.render();
      });
      tabs.appendChild(btn);
    });
    insp.appendChild(tabs);

    var body = el("div", "viz-insp-body");
    if (this.inspectorTab === "containers") {
      this._renderInspectorContainers(body, pod);
    } else if (this.inspectorTab === "logs") {
      this._renderInspectorLogs(body, pod);
    } else if (this.inspectorTab === "events") {
      this._renderInspectorEvents(body, pod);
    } else if (this.inspectorTab === "yaml") {
      this._renderInspectorYaml(body, pod);
    }
    insp.appendChild(body);
    return insp;
  };

  Visualizer.prototype._renderInspectorContainers = function (body, pod) {
    var spec = pod.spec || {};
    var status = pod.status || {};

    // Pod-level SecurityContext
    if (spec.securityContext && Object.keys(spec.securityContext).length) {
      var podSecBox = el("div", "viz-sec-box");
      podSecBox.appendChild(el("strong", "", "Pod SecurityContext: "));
      podSecBox.appendChild(document.createTextNode(JSON.stringify(spec.securityContext)));
      body.appendChild(podSecBox);
    }

    var allContainers = [];
    (spec.initContainers || []).forEach(function (c, i) {
      allContainers.push({ spec: c, isInit: true, status: (status.initContainerStatuses || [])[i] });
    });
    (spec.containers || []).forEach(function (c, i) {
      var cs = (status.containerStatuses || []).filter(function (s) { return s.name === c.name; })[0] || (status.containerStatuses || [])[i];
      allContainers.push({ spec: c, isInit: false, status: cs });
    });

    allContainers.forEach(function (entry) {
      var c = entry.spec;
      var cs = entry.status || {};
      var card = el("div", "viz-container-card");

      var title = (entry.isInit ? (c.restartPolicy === "Always" ? "Sidecar Init: " : "Init Container: ") : "Container: ") + c.name;
      var cHead = el("div", "viz-pod-head");
      cHead.appendChild(el("strong", "", title));
      cHead.appendChild(el("span", "viz-status-pill " + (cs.ready ? "is-running" : "is-pending"), cs.ready ? "Ready" : "NotReady"));
      card.appendChild(cHead);

      var kv = el("div", "viz-kv-grid");
      kv.appendChild(el("div", "", "Image: " + (c.image || "-")));
      kv.appendChild(el("div", "", "Restarts: " + (cs.restartCount || 0)));
      if (cs.state) {
        if (cs.state.waiting) {
          kv.appendChild(el("div", "viz-hl-err", "State: Waiting (" + (cs.state.waiting.reason || "") + ") " + (cs.state.waiting.message || "")));
        } else if (cs.state.terminated) {
          kv.appendChild(el("div", "", "State: Terminated (" + (cs.state.terminated.reason || "") + ", exit=" + cs.state.terminated.exitCode + ")"));
        } else if (cs.state.running) {
          kv.appendChild(el("div", "", "State: Running"));
        }
      }
      if (c.ports && c.ports.length) {
        kv.appendChild(el("div", "", "Ports: " + c.ports.map(function (p) { return (p.name ? p.name + ":" : "") + p.containerPort; }).join(", ")));
      }
      if (c.resources && (c.resources.requests || c.resources.limits)) {
        kv.appendChild(el("div", "", "Resources: " + JSON.stringify(c.resources)));
      }
      card.appendChild(kv);

      // Probes
      var probes = [
        formatProbe("Liveness", c.livenessProbe),
        formatProbe("Readiness", c.readinessProbe),
        formatProbe("Startup", c.startupProbe)
      ].filter(Boolean);
      if (probes.length) {
        var pBox = el("div", "viz-probe-box");
        probes.forEach(function (txt) { pBox.appendChild(el("div", "", txt)); });
        card.appendChild(pBox);
      }

      // Container SecurityContext
      if (c.securityContext && Object.keys(c.securityContext).length) {
        var scBox = el("div", "viz-sec-box");
        scBox.appendChild(el("strong", "", "SecurityContext: "));
        scBox.appendChild(document.createTextNode(JSON.stringify(c.securityContext)));
        card.appendChild(scBox);
      }

      body.appendChild(card);
    });
  };

  Visualizer.prototype._renderInspectorLogs = function (body, pod) {
    var self = this;
    var meta = getMeta(pod);
    var containers = ((pod.spec && pod.spec.containers) || []).concat((pod.spec && pod.spec.initContainers) || []);
    if (!this.logContainer && containers.length) {
      this.logContainer = containers[0].name;
    }

    var controls = el("div", "viz-logs-controls");
    if (containers.length > 1) {
      var sel = document.createElement("select");
      sel.className = "viz-ns-select";
      containers.forEach(function (c) {
        var opt = document.createElement("option");
        opt.value = c.name;
        opt.textContent = c.name;
        sel.appendChild(opt);
      });
      sel.value = this.logContainer;
      sel.addEventListener("change", function () {
        self.logContainer = sel.value;
        self.render();
      });
      controls.appendChild(sel);
    }

    var prevLbl = el("label", "viz-chip");
    var prevCb = document.createElement("input");
    prevCb.type = "checkbox";
    prevCb.checked = this.logPrevious;
    prevCb.addEventListener("change", function () {
      self.logPrevious = prevCb.checked;
      self.render();
    });
    prevLbl.appendChild(prevCb);
    prevLbl.appendChild(document.createTextNode(" Previous (-p)"));
    controls.appendChild(prevLbl);
    body.appendChild(controls);

    var logsText = "";
    if (typeof this.cluster.getLogs === "function") {
      try {
        var res = this.cluster.getLogs(meta.name, meta.namespace || "default", {
          container: this.logContainer || undefined,
          previous: this.logPrevious,
          tail: 100
        });
        logsText = Array.isArray(res) ? res.join("\n") : (res || "");
      } catch (e) {
        logsText = e && e.message ? e.message : String(e);
      }
    }
    var pre = el("pre", "viz-logs-pre", logsText || "(no logs available)");
    body.appendChild(pre);
  };

  Visualizer.prototype._renderInspectorEvents = function (body, pod) {
    var meta = getMeta(pod);
    var events = typeof this.cluster.getEvents === "function"
      ? this.cluster.getEvents(meta.namespace || "default", meta.name) || []
      : [];
    if (!events.length) {
      body.appendChild(el("div", "viz-empty", "No events for pod " + meta.name + "."));
      return;
    }
    var list = el("div", "viz-events-list");
    events.forEach(function (ev) {
      var isWarn = ev.type === "Warning";
      var row = el("div", "viz-event-row" + (isWarn ? " is-warning" : ""));
      row.appendChild(el("span", "viz-status-pill " + (isWarn ? "is-error" : "is-running"), ev.type || "Normal"));
      row.appendChild(el("span", "viz-chip", ev.reason || "Event"));
      row.appendChild(el("span", "viz-event-msg", ev.message || ""));
      list.appendChild(row);
    });
    body.appendChild(list);
  };

  Visualizer.prototype._renderInspectorYaml = function (body, pod) {
    var yamlMod = global.CKAD && global.CKAD.yaml;
    var text = "";
    if (yamlMod && typeof yamlMod.dump === "function") {
      try {
        text = yamlMod.dump(pod);
      } catch (e) {
        text = JSON.stringify(pod, null, 2);
      }
    } else {
      text = JSON.stringify(pod, null, 2);
    }
    body.appendChild(el("pre", "viz-yaml-pre", text));
  };

  Visualizer.prototype.destroy = function () {
    this.destroyed = true;
    if (typeof this._unsubCluster === "function") this._unsubCluster();
    this.container.innerHTML = "";
  };

  CKAD.ui.Visualizer = Visualizer;
})(typeof window !== "undefined" ? window : globalThis);
