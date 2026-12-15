#!/usr/bin/env node
/**
 * End-to-end automated test suite for the CKAD Interactive Learning Workbench.
 * Runs in Node.js (zero external dependencies) using node:vm to simulate browser globals.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function loadScriptsIntoVm() {
  const ctx = {
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    URL,
    TextEncoder,
    TextDecoder,
    atob: (s) => Buffer.from(s, 'base64').toString('binary'),
    btoa: (s) => Buffer.from(s, 'binary').toString('base64'),
    localStorage: {
      _map: new Map(),
      getItem(k) { return this._map.has(k) ? this._map.get(k) : null; },
      setItem(k, v) { this._map.set(k, String(v)); },
      removeItem(k) { this._map.delete(k); }
    }
  };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  vm.createContext(ctx);

  const files = [
    'app/data.js',
    'app/js/yaml.js',
    'app/js/k8s-engine.js',
    'app/js/shell.js',
    'app/js/scenarios-index.js',
    'app/js/scenarios-ch02.js',
    'app/js/scenarios-ch03.js',
    'app/js/scenarios-ch04.js',
    'app/js/scenarios-ch05.js',
    'app/js/scenarios-ch06.js',
    'app/js/scenarios-ch07.js',
    'app/js/scenarios-ch08.js',
    'app/js/scenarios-mock.js',
    'app/js/vim-mode.js',
    'app/js/editor-ui.js',
    'app/js/bridge-client.js',
    'app/js/real-grader.js',
  ];

  for (const rel of files) {
    const abs = path.join(ROOT, rel);
    const code = fs.readFileSync(abs, 'utf8');
    vm.runInContext(code, ctx, { filename: rel });
  }
  return ctx;
}

const results = [];
function record(name, fn) {
  return Promise.resolve()
    .then(fn)
    .then(() => {
      results.push({ name, pass: true });
      console.log(`PASS  ${name}`);
    })
    .catch((err) => {
      results.push({ name, pass: false, err });
      console.error(`FAIL  ${name}\n      ${err && err.stack ? err.stack : err}`);
    });
}

async function main() {
  const ctx = loadScriptsIntoVm();
  const { CKAD, DRILL_DATA } = ctx;
  const { yaml, k8s, shell, scenarios } = CKAD;

  // 1. Registry & 97-drill baseline validation
  await record('1. All 97 drills from DRILL_DATA are registered', () => {
    const allIds = [];
    for (const ch of DRILL_DATA.chapters) {
      for (const d of ch.drills) allIds.push(d.id);
    }
    assert.equal(allIds.length, 97, `Expected 97 drills in DRILL_DATA, found ${allIds.length}`);
    const missing = allIds.filter((id) => !scenarios.has(id));
    assert.deepEqual(missing, [], `Missing scenario registrations: ${missing.join(', ')}`);
  });

  await record('2. All 97 drills initDrill cleanly and start as FAIL (zero false positives)', () => {
    const cluster = new k8s.K8sCluster();
    const preSolved = [];
    let mockMax = 0;
    for (const ch of DRILL_DATA.chapters) {
      for (const d of ch.drills) {
        scenarios.initDrill(d.id, cluster);
        const res = scenarios.gradeDrill(d.id, cluster);
        assert.ok(res.totalCount > 0, `Drill ${d.id} has 0 checks`);
        if (res.passed) preSolved.push(d.id);
        if (d.id.startsWith('mock-')) mockMax += res.pointsMax;
      }
    }
    assert.deepEqual(preSolved, [], `Drills already passing after initDrill: ${preSolved.join(', ')}`);
    assert.equal(mockMax, 100, `Mock exam max points must be 100, got ${mockMax}`);
  });

  // 2. YAML parser, serializer & linter
  await record('3. YAML parse, parseAll, dump, and lint checks', () => {
    const sample = [
      'apiVersion: v1',
      'kind: Pod',
      'metadata:',
      '  name: demo # inline comment',
      '  labels: {app: web, tier: front}',
      'spec:',
      '  args: ["a", "b"]',
      '  script: |',
      '    echo hello',
      '    echo world',
      '  active: true',
      '  count: 3',
      '  empty: null',
    ].join('\n');
    const obj = yaml.parse(sample);
    assert.equal(obj.metadata.name, 'demo');
    assert.deepEqual(JSON.parse(JSON.stringify(obj.metadata.labels)), { app: 'web', tier: 'front' });
    assert.deepEqual(JSON.parse(JSON.stringify(obj.spec.args)), ['a', 'b']);
    assert.ok(obj.spec.script.includes('echo hello\necho world'));
    assert.equal(obj.spec.active, true);
    assert.equal(obj.spec.count, 3);
    assert.equal(obj.spec.empty, null);

    const multi = yaml.parseAll('---\na: 1\n---\nb: 2\n');
    assert.equal(multi.length, 2);
    assert.equal(multi[0].a, 1);
    assert.equal(multi[1].b, 2);

    const dumped = yaml.dump(obj);
    const reparsed = yaml.parse(dumped);
    assert.equal(reparsed.metadata.name, 'demo');
    assert.deepEqual(JSON.parse(JSON.stringify(reparsed.spec.args)), ['a', 'b']);

    assert.throws(() => yaml.parse('a:\n\tb: 1\n'), (err) => typeof err.line === 'number');

    const diags = yaml.lint('apiVersion: extensions/v1beta1\nkind: Deployment\nmetadata:\n  name: old\n  name: dup\n');
    assert.ok(diags.some((d) => /deprecated|extensions\/v1beta1/i.test(d.message)), 'Expected deprecated API lint');
    assert.ok(diags.some((d) => /duplicate/i.test(d.message)), 'Expected duplicate key lint');
  });

  // 3. Shell completion, k explain, and k edit callback
  await record('4. Shell completion, k explain, and k edit callback hook', async () => {
    const cluster = new k8s.K8sCluster();
    cluster.apply({ apiVersion: 'v1', kind: 'Namespace', metadata: { name: 'alpha' } });
    cluster.apply({
      apiVersion: 'v1',
      kind: 'Pod',
      metadata: { name: 'my-test-pod', namespace: 'default', labels: { app: 'test' } },
      spec: { containers: [{ name: 'c', image: 'nginx:1.27' }] }
    });
    cluster.vfs.mkdir('/opt/course/demo');
    cluster.vfs.writeFile('/opt/course/demo/app.yaml', 'kind: Pod\n');

    let editedOpts = null;
    const sh = new shell.ShellSession(cluster, {
      onOpenEditor: async (opts) => {
        editedOpts = opts;
        const updated = opts.content.replace('nginx:1.27', 'nginx:1.28');
        await opts.onSave(updated);
      }
    });

    const cSub = sh.complete('k ', 2);
    assert.ok(cSub.candidates.some((c) => c.text === 'get'));
    assert.ok(cSub.candidates.some((c) => c.text === 'apply'));

    const cNsSub = sh.complete('k -n default ', 13);
    assert.ok(cNsSub.candidates.some((c) => c.text === 'get'));

    const cHelm = sh.complete('helm ', 5);
    assert.ok(cHelm.candidates.some((c) => c.text === 'install'));

    const cDocker = sh.complete('docker ', 7);
    assert.ok(cDocker.candidates.some((c) => c.text === 'build'));

    const cKind = sh.complete('k get ', 6);
    assert.ok(cKind.candidates.some((c) => c.text === 'pods'));

    const cPod = sh.complete('k get pod my-', 13);
    assert.ok(cPod.candidates.some((c) => c.text === 'my-test-pod'));

    const cNs = sh.complete('k -n al', 7);
    assert.ok(cNs.candidates.some((c) => c.text === 'alpha'));

    const cPath = sh.complete('cat /opt/course/demo/', 21);
    assert.ok(cPath.candidates.some((c) => c.text.includes('app.yaml')));

    const exp = await sh.exec('k explain pod.spec.containers');
    assert.equal(exp.exitCode, 0);
    assert.ok(exp.stdout.includes('containers') || exp.stdout.includes('image'));

    const ed = await sh.exec('k edit pod my-test-pod');
    assert.equal(ed.exitCode, 0, ed.stderr);
    assert.ok(editedOpts && editedOpts.content.includes('my-test-pod'));
    const updatedPod = cluster.get('Pod', 'my-test-pod', 'default');
    assert.equal(updatedPod.spec.containers[0].image, 'nginx:1.28');
  });

  // Real-cluster grading: feed the simulated cluster's objects and files to the
  // grader the way the bridge would (a kubectl-style item list plus answer files).
  function loopbackBridge(cluster) {
    return {
      fetchSnapshot: async () => {
        const items = [];
        cluster.resources.forEach((store) => store.forEach((obj) => items.push(JSON.parse(JSON.stringify(obj)))));
        cluster.events.forEach((ev) => items.push(Object.assign({}, JSON.parse(JSON.stringify(ev)), { kind: 'Event' })));
        return { ok: true, context: 'loopback', items, warnings: [] };
      },
      fetchFiles: async (paths) => {
        const out = {};
        for (const p of paths) out[p] = cluster.vfs.readFile(p);
        return out;
      }
    };
  }
  const CRASH = /is not a function|is not defined|Cannot read prop|read-only/;
  const crashed = (report) => report.results.filter((r) => !r.pass && !r.manual && CRASH.test(r.detail || ''));

  await record('Real-cluster grader: an empty cluster passes no drill and no check crashes', async () => {
    const empty = { fetchSnapshot: async () => ({ ok: true, context: 'empty', items: [] }), fetchFiles: async () => ({}) };
    for (const ch of DRILL_DATA.chapters) {
      for (const d of ch.drills) {
        const report = await CKAD.realGrader.gradeDrill(d.id, empty);
        assert.equal(report.passed, false, `Drill ${d.id} must not pass on an empty cluster`);
        assert.equal(crashed(report).map((r) => `${d.id}: ${r.label}: ${r.detail}`).join('; '), '');
      }
    }
  });

  await record('Real-cluster grader: checks that need the starting state are reported as manual', async () => {
    const cluster = new k8s.K8sCluster();
    scenarios.initDrill('2.8', cluster);
    const report = await CKAD.realGrader.gradeDrill('2.8', loopbackBridge(cluster));
    const inPlace = report.results.find((r) => /updated in place/.test(r.label));
    assert.ok(inPlace && inPlace.manual && !inPlace.pass, 'in-place check should be manual');
    assert.equal(report.manualCount, report.results.filter((r) => r.manual).length);
    assert.equal(report.passed, false);
    assert.equal(scenarios.gradeDrill('2.8', cluster).manualCount, 0, 'sandbox grading has no manual checks');
  });

  // Helper to run an end-to-end drill solution
  async function verifyDrillE2E(id, commands) {
    await record(`Drill ${id} FAIL -> PASS`, async () => {
      const cluster = new k8s.K8sCluster();
      scenarios.initDrill(id, cluster);

      const before = scenarios.gradeDrill(id, cluster);
      assert.equal(before.passed, false, `Drill ${id} should start failing`);

      const sh = new shell.ShellSession(cluster, {
        onOpenEditor: async (opts) => {
          if (opts.onSave) await opts.onSave(opts.content);
        }
      });

      for (const cmd of commands) {
        const allowFail = typeof cmd === 'object';
        const line = allowFail ? cmd.cmd : cmd;
        const res = await sh.exec(line);
        if (!allowFail) {
          assert.equal(
            res.exitCode,
            0,
            `Command failed in ${id}:\n  $ ${line}\n  stderr: ${res.stderr}\n  stdout: ${res.stdout}`
          );
        }
      }

      const after = scenarios.gradeDrill(id, cluster);
      if (!after.passed) {
        const failedChecks = after.results.filter((r) => !r.pass).map((r) => `${r.label} (${r.detail})`).join('; ');
        assert.fail(`Drill ${id} did not pass (${after.passedCount}/${after.totalCount}): ${failedChecks}`);
      }

      // The same solved state, graded through the real-cluster path, must not fail any check.
      const real = await CKAD.realGrader.gradeDrill(id, loopbackBridge(cluster));
      const realFailed = real.results.filter((r) => !r.pass && !r.manual).map((r) => `${r.label} (${r.detail})`);
      assert.equal(realFailed.join('; '), '', `Drill ${id} fails on the real-cluster path`);
      assert.equal(real.passedCount + real.manualCount, real.totalCount);
    });
  }

  // 4. End-to-end solutions across all chapters and mock exam
  await verifyDrillE2E('2.1', [
    'k create ns arch-a',
    'k -n arch-a run webpod --image=nginx:1.27 --port=80 --labels=type=webserver,tier=front $do > 2.1.yaml',
    "sed -i 's/^    name: webpod$/    name: webcont/' 2.1.yaml",
    'k apply -f 2.1.yaml'
  ]);

  await verifyDrillE2E('2.3', [
    'k -n arch-a patch svc basicsvc --type=merge -p \'{"spec":{"type":"NodePort","ports":[{"port":8080,"targetPort":80,"nodePort":30080}]}}\''
  ]);

  await verifyDrillE2E('3.1', [
    'cd /opt/course/3.1',
    `cat > Dockerfile <<'EOF'
FROM docker.io/library/python:3.12-slim
WORKDIR /app
COPY ticker.py /app/ticker.py
RUN mkdir -p /data
CMD ["python", "/app/ticker.py"]
EOF`,
    'docker build -t ticker:v1 .'
  ]);

  await verifyDrillE2E('3.2', [
    'mkdir -p /opt/course/3.2',
    'docker save -o /opt/course/3.2/ticker-v1.tar ticker:v1',
    'docker tag ticker:v1 ticker:v1.0.1'
  ]);

  await verifyDrillE2E('3.3', [
    'docker tag ticker:v1 $repo/ticker:v1',
    'docker push $repo/ticker:v1',
    'k create ns build-a',
    'k -n build-a create deploy ticker --image=$repo/ticker:v1 --replicas=3'
  ]);

  await verifyDrillE2E('3.4', [
    'k create ns build-b',
    `cat <<'EOF' | k apply -f -
apiVersion: apps/v1
kind: Deployment
metadata:
  name: try2
  namespace: build-b
spec:
  replicas: 2
  selector:
    matchLabels:
      app: try2
  template:
    metadata:
      labels:
        app: try2
    spec:
      containers:
      - name: app
        image: busybox:1.36
        command: ["sleep", "3600"]
        readinessProbe:
          exec:
            command: ["cat", "/tmp/healthy"]
          periodSeconds: 5
EOF`,
    'for p in $(k -n build-b get po -l app=try2 -o name); do k -n build-b exec $p -- touch /tmp/healthy; done'
  ]);

  await verifyDrillE2E('3.5', [
    'k create ns build-c',
    `cat <<'EOF' | k apply -f -
apiVersion: v1
kind: Pod
metadata:
  name: probed-web
  namespace: build-c
spec:
  containers:
  - name: web
    image: nginx:1.27
    readinessProbe:
      httpGet:
        path: /
        port: 80
      initialDelaySeconds: 3
      periodSeconds: 5
    livenessProbe:
      httpGet:
        path: /
        port: 80
      initialDelaySeconds: 10
      periodSeconds: 10
      failureThreshold: 3
EOF`
  ]);

  await verifyDrillE2E('4.1', [
    'k create ns design-a',
    `cat <<'EOF' | k apply -f -
apiVersion: batch/v1
kind: Job
metadata:
  name: sleepy
  namespace: design-a
spec:
  completions: 6
  parallelism: 3
  template:
    spec:
      restartPolicy: Never
      containers:
      - name: sleep
        image: busybox:1.36
        command: ["sleep", "3"]
EOF`
  ]);

  await verifyDrillE2E('4.3', [
    'k create ns design-b',
    `cat <<'EOF' | k apply -f -
apiVersion: batch/v1
kind: CronJob
metadata:
  name: resting
  namespace: design-b
spec:
  schedule: "*/2 * * * *"
  successfulJobsHistoryLimit: 2
  failedJobsHistoryLimit: 1
  jobTemplate:
    spec:
      template:
        spec:
          restartPolicy: OnFailure
          containers:
          - name: c
            image: busybox:1.36
            command: ["sleep", "3"]
EOF`
  ]);

  await verifyDrillE2E('4.9', [
    'k create ns design-q',
    'k -n design-q create quota team-quota --hard=pods=5,requests.cpu=1,requests.memory=1Gi,limits.cpu=2,limits.memory=2Gi'
  ]);

  await verifyDrillE2E('4.12', [
    'mkdir -p /opt/course/4.12',
    'k get crd ippools.crd.projectcalico.org -o jsonpath=\'{.spec.group}{"\\n"}{.spec.scope}{"\\n"}{range .spec.versions[?(@.served==true)]}{.name}{" "}{end}\' > /opt/course/4.12/crd.txt'
  ]);

  await verifyDrillE2E('5.1', [
    'k create ns cfg-a',
    'printf "teal" > favorite',
    'mkdir -p tones && printf "l" > tones/light && printf "d" > tones/dark',
    'k -n cfg-a create cm shades --from-literal=text=grey --from-file=favorite --from-file=tones/'
  ]);

  await verifyDrillE2E('5.3', [
    `cat <<'EOF' | k apply -f -
apiVersion: v1
kind: ConfigMap
metadata:
  name: fast-bike
  namespace: cfg-a
data:
  bike.make: Ducati
  bike.model: Panigale
  bike.trim: V4S
---
apiVersion: v1
kind: Pod
metadata:
  name: bikepod
  namespace: cfg-a
spec:
  containers:
  - name: app
    image: busybox:1.36
    command: ["sleep", "3600"]
    volumeMounts:
    - name: bike-vol
      mountPath: /etc/bike
      readOnly: true
  volumes:
  - name: bike-vol
    configMap:
      name: fast-bike
EOF`
  ]);

  await verifyDrillE2E('5.5', [
    'k -n cfg-b set image deploy/foodie nginx=nginx:1.28-alpine',
    'k -n cfg-b annotate deploy/foodie kubernetes.io/change-cause="bump to 1.28-alpine"',
    'k -n cfg-b rollout undo deploy/foodie'
  ]);

  await verifyDrillE2E('5.10', [
    `cat <<'EOF' | k apply -f -
apiVersion: v1
kind: Pod
metadata:
  name: basicpod
  namespace: cfg-d
spec:
  containers:
  - name: webcont
    image: nginx
    volumeMounts:
    - name: logs
      mountPath: /var/log/nginx
  - name: tailer
    image: busybox:1.36
    command: ["tail", "-F", "/var/log/nginx/access.log"]
    volumeMounts:
    - name: logs
      mountPath: /var/log/nginx
  volumes:
  - name: logs
    persistentVolumeClaim:
      claimName: weblog-pvc
EOF`
  ]);

  await verifyDrillE2E('5.12', [
    'mkdir -p /opt/course/5.12/prod',
    `cat > /opt/course/5.12/prod/kustomization.yaml <<'EOF'
apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization
namespace: cfg-prod
namePrefix: prod-
resources:
- ../base
images:
- name: nginx
  newTag: "1.28"
replicas:
- name: api
  count: 3
configMapGenerator:
- name: api-config
  literals:
  - LOG_LEVEL=warn
EOF`,
    'k create ns cfg-prod',
    'k apply -k /opt/course/5.12/prod'
  ]);

  await verifyDrillE2E('6.1', [
    'k create ns sec-a',
    `cat <<'EOF' | k apply -f -
apiVersion: v1
kind: Pod
metadata:
  name: secondapp
  namespace: sec-a
spec:
  securityContext:
    runAsUser: 1000
    runAsGroup: 3000
    fsGroup: 2000
  containers:
  - name: app
    image: busybox:1.36
    command: ["sleep", "3600"]
    securityContext:
      runAsUser: 2000
      allowPrivilegeEscalation: false
EOF`
  ]);

  await verifyDrillE2E('6.6', [
    'k create ns sec-e',
    'k -n sec-e create sa secret-reader',
    'k -n sec-e create role secret-access --verb=get,list --resource=secrets',
    'k -n sec-e create rolebinding secret-rb --role=secret-access --serviceaccount=sec-e:secret-reader',
    `cat <<'EOF' | k apply -f -
apiVersion: v1
kind: Pod
metadata:
  name: reader
  namespace: sec-e
spec:
  serviceAccountName: secret-reader
  containers:
  - name: reader
    image: busybox:1.36
    command: ["sleep", "3600"]
EOF`
  ]);

  await verifyDrillE2E('6.9', [
    'k create ns net-a',
    `cat <<'EOF' | k apply -f -
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: deny-default
  namespace: net-a
spec:
  podSelector: {}
  policyTypes:
  - Ingress
  - Egress
EOF`
  ]);

  await verifyDrillE2E('7.3', [
    'k -n expose-a expose deploy secondapp --name=secondapp-np --type=NodePort --port=80 --target-port=80',
    'k -n expose-a patch svc secondapp-np --type=json -p=\'[{"op":"replace","path":"/spec/ports/0/nodePort","value":32001}]\'',
    'k -n expose-a expose deploy secondapp --name=secondapp-lb --type=LoadBalancer --port=8080 --target-port=80'
  ]);

  await verifyDrillE2E('7.5', [
    'helm repo add ingress-nginx https://kubernetes.github.io/ingress-nginx',
    'helm repo update',
    'k create ns ingress-nginx',
    'helm install myingress ingress-nginx/ingress-nginx -n ingress-nginx --set controller.kind=DaemonSet'
  ]);

  await verifyDrillE2E('7.6', [
    'helm repo add podinfo https://stefanprodan.github.io/podinfo',
    'helm install web podinfo/podinfo -n helm-a --create-namespace --set replicaCount=2 --set service.type=ClusterIP',
    'helm upgrade web podinfo/podinfo -n helm-a --reuse-values --set replicaCount=3',
    'helm rollback web 1 -n helm-a'
  ]);

  await verifyDrillE2E('7.8', [
    'k -n expose-b create ingress paths --class=nginx --default-backend=webone-svc:80 --rule="shop.local/api*=webtwo-svc:80" --rule="shop.local/*=webone-svc:80"'
  ]);

  await verifyDrillE2E('7.9', [
    'k create ns gw-a',
    'k -n gw-a create deploy webserver --image=nginx',
    'k -n gw-a expose deploy webserver --port=80',
    `cat <<'EOF' | k apply -f -
apiVersion: gateway.networking.k8s.io/v1
kind: Gateway
metadata:
  name: my-gateway
  namespace: gw-a
spec:
  gatewayClassName: traefik
  listeners:
  - name: http
    port: 8000
    protocol: HTTP
    allowedRoutes:
      namespaces:
        from: Same
---
apiVersion: gateway.networking.k8s.io/v1
kind: HTTPRoute
metadata:
  name: webserver-route
  namespace: gw-a
spec:
  parentRefs:
  - name: my-gateway
  rules:
  - matches:
    - path:
        type: PathPrefix
        value: /
    backendRefs:
    - name: webserver
      port: 80
EOF`
  ]);

  await verifyDrillE2E('8.1', [
    'mkdir -p /opt/course/8.1',
    'k -n debug-a get events --field-selector involvedObject.name=hungry -o jsonpath=\'{.items[0].reason}\' > /opt/course/8.1/reason.txt',
    'k -n debug-a get pod hungry -o yaml > /opt/course/8.1/hungry.yaml',
    "sed -i 's/cpu: \"64\"/cpu: 100m/' /opt/course/8.1/hungry.yaml",
    'k replace --force -f /opt/course/8.1/hungry.yaml'
  ]);

  await verifyDrillE2E('8.2', [
    'k -n debug-b set image deploy/shop nginx=nginx:1.27-alpine'
  ]);

  await verifyDrillE2E('8.3', [
    'mkdir -p /opt/course/8.3',
    'k -n debug-a logs crasher --previous | tail -n 1 > /opt/course/8.3/error.txt',
    'k -n debug-a get pod crasher -o jsonpath=\'{.status.containerStatuses[0].lastState.terminated.exitCode}\' > /opt/course/8.3/exit.txt'
  ]);

  await verifyDrillE2E('8.5', [
    'k create ns debug-d',
    `cat <<'EOF' | k apply -f -
apiVersion: apps/v1
kind: Deployment
metadata:
  name: legacy
  namespace: debug-d
spec:
  replicas: 1
  selector:
    matchLabels:
      app: legacy
  template:
    metadata:
      labels:
        app: legacy
    spec:
      containers:
      - name: web
        image: nginx
EOF`
  ]);

  await verifyDrillE2E('8.7', [
    'k -n debug-e exec nginx-debug-pod -- touch /tmp/ready'
  ]);

  await verifyDrillE2E('mock-1', [
    `cat <<'EOF' | k apply -f -
apiVersion: v1
kind: Pod
metadata:
  name: web-logger
  namespace: mock-1
spec:
  containers:
  - name: web
    image: nginx:1.27
    ports:
    - containerPort: 80
    volumeMounts:
    - name: logs
      mountPath: /var/log/nginx
  - name: shipper
    image: busybox:1.36
    command: ["tail", "-F", "/logs/access.log"]
    volumeMounts:
    - name: logs
      mountPath: /logs
      readOnly: true
  volumes:
  - name: logs
    emptyDir:
      sizeLimit: 50Mi
EOF`
  ]);

  await verifyDrillE2E('mock-8', [
    `cat <<'EOF' | k apply -f -
apiVersion: apps/v1
kind: Deployment
metadata:
  name: api
  namespace: mock-8
spec:
  replicas: 2
  selector:
    matchLabels:
      app: api
  template:
    metadata:
      labels:
        app: api
    spec:
      containers:
      - name: nginx
        image: nginx:1.27
        ports:
        - containerPort: 80
        startupProbe:
          httpGet:
            path: /
            port: 80
          periodSeconds: 5
          failureThreshold: 12
        readinessProbe:
          httpGet:
            path: /
            port: 80
          periodSeconds: 5
        livenessProbe:
          tcpSocket:
            port: 80
          initialDelaySeconds: 10
          periodSeconds: 15
EOF`
  ]);

  await verifyDrillE2E('mock-13', [
    'k -n mock-13 create sa deployer',
    `cat <<'EOF' | k apply -f -
apiVersion: rbac.authorization.k8s.io/v1
kind: Role
metadata:
  name: deployer-role
  namespace: mock-13
rules:
- apiGroups: ["apps"]
  resources: ["deployments"]
  verbs: ["get", "list", "watch", "create", "update", "patch"]
- apiGroups: [""]
  resources: ["pods"]
  verbs: ["list"]
EOF`,
    'k -n mock-13 create rolebinding deployer-rb --role=deployer-role --serviceaccount=mock-13:deployer',
    `cat <<'EOF' | k apply -f -
apiVersion: apps/v1
kind: Deployment
metadata:
  name: toolbox
  namespace: mock-13
spec:
  replicas: 1
  selector:
    matchLabels:
      app: toolbox
  template:
    metadata:
      labels:
        app: toolbox
    spec:
      serviceAccountName: deployer
      containers:
      - name: toolbox
        image: bitnami/kubectl:latest
        command: ["sleep", "3600"]
EOF`,
    'mkdir -p /opt/course/exam/13',
    { cmd: 'k auth can-i delete deployments -n mock-13 --as=system:serviceaccount:mock-13:deployer > /opt/course/exam/13/can-delete.txt', allowFail: true }
  ]);

  await verifyDrillE2E('mock-16', [
    'k -n mock-16 expose deploy shop --name=shop-svc --port=80',
    'k -n mock-16 expose deploy shop-api --name=shop-api-svc --port=8080 --target-port=80',
    'k -n mock-16 expose deploy shop --name=shop-np --type=NodePort --port=80',
    'k -n mock-16 patch svc shop-np --type=json -p=\'[{"op":"replace","path":"/spec/ports/0/nodePort","value":30808}]\'',
    'k -n mock-16 create ingress shop-ingress --class=nginx --rule="shop.example.com/api*=shop-api-svc:8080" --rule="shop.example.com/*=shop-svc:80"',
    'mkdir -p /opt/course/exam/16',
    'echo \'curl -s http://shop.example.com/api\' > /opt/course/exam/16/test.sh'
  ]);

  // 7. VimEngine state machine tests
  await record('VimEngine: motions, deletes, Backspace safety, visual, undo/redo, repeat, Ex & search', () => {
    const VimEngine = CKAD.ui.VimEngine;
    assert.ok(VimEngine, 'VimEngine must be attached to CKAD.ui.VimEngine');

    function sendKeys(vim, keys) {
      let lastRes = null;
      for (const k of keys) {
        const ev = typeof k === 'string' ? { key: k } : k;
        lastRes = vim.handleKey(ev);
      }
      return lastRes;
    }

    // Motions & Backspace in Normal mode (moves left, never deletes)
    const v1 = new VimEngine({ text: 'alpha beta\ngamma (delta)\nomega' });
    sendKeys(v1, ['l', 'l', 'w']);
    assert.equal(v1.text.charAt(v1.cursor), 'b');
    sendKeys(v1, ['Backspace', 'Backspace']);
    assert.equal(v1.text, 'alpha beta\ngamma (delta)\nomega');
    assert.equal(v1.cursor, 4);
    sendKeys(v1, ['j', 'f', '(', '%']);
    assert.equal(v1.text.charAt(v1.cursor), ')');
    sendKeys(v1, ['G', '^']);
    assert.equal(v1.text.slice(v1.cursor), 'omega');
    sendKeys(v1, ['g', 'g', '$']);
    assert.equal(v1.text.charAt(v1.cursor), 'a');
    assert.equal(v1.getLineCol().line, 0);

    // Delete commands: x, Delete, X, dd, 2dd, D, dw, diw, di"
    const v2 = new VimEngine({ text: 'name: "nginx"\nline2\nline3\nline4' });
    sendKeys(v2, ['Delete', 'x']); // removes 'n', 'a'
    assert.equal(v2.text.split('\n')[0], 'me: "nginx"');
    sendKeys(v2, ['l', 'X']); // removes ':' before space? cursor at 'e' -> 'm' -> removes 'm'
    assert.equal(v2.text.split('\n')[0], 'e: "nginx"');
    sendKeys(v2, ['f', '"', 'l', 'd', 'i', '"']);
    assert.equal(v2.text.split('\n')[0], 'e: ""');
    sendKeys(v2, ['u']);
    assert.equal(v2.text.split('\n')[0], 'e: "nginx"');
    sendKeys(v2, [{ key: 'r', ctrlKey: true }]);
    assert.equal(v2.text.split('\n')[0], 'e: ""');

    const v3 = new VimEngine({ text: 'one two three\nfour\nfive\nsix' });
    sendKeys(v3, ['d', 'w']);
    assert.equal(v3.text.split('\n')[0], 'two three');
    sendKeys(v3, ['D']);
    assert.equal(v3.text.split('\n')[0], '');
    sendKeys(v3, ['j', '2', 'd', 'd']);
    assert.equal(v3.text, '\nsix');

    // diw, ci", yy, p, P, >>, <<, J, r, .
    const v4 = new VimEngine({ text: 'image: "busybox"\n  replicas: 1\nnext' });
    sendKeys(v4, ['f', 'b', 'c', 'i', '"']);
    assert.equal(v4.mode, 'insert');
    v4.syncText(v4.text.slice(0, v4.cursor) + 'alpine' + v4.text.slice(v4.cursor), v4.cursor + 6);
    sendKeys(v4, ['Escape']);
    assert.equal(v4.text.split('\n')[0], 'image: "alpine"');
    sendKeys(v4, ['j', 'y', 'y', 'p']);
    assert.equal(v4.text.split('\n')[1], '  replicas: 1');
    assert.equal(v4.text.split('\n')[2], '  replicas: 1');
    sendKeys(v4, ['>', '>']);
    assert.equal(v4.text.split('\n')[2], '    replicas: 1');
    sendKeys(v4, ['.']);
    assert.equal(v4.text.split('\n')[2], '      replicas: 1');
    sendKeys(v4, ['<', '<']);
    assert.equal(v4.text.split('\n')[2], '    replicas: 1');
    sendKeys(v4, ['0', 'r', 'X']);
    assert.equal(v4.text.split('\n')[2], 'X   replicas: 1');
    sendKeys(v4, ['J']);
    assert.equal(v4.text.split('\n')[2], 'X   replicas: 1 next');

    // Visual & Visual-Line
    const v5 = new VimEngine({ text: 'abc def\n111\n222\n333' });
    sendKeys(v5, ['v', 'l', 'l', 'd']);
    assert.equal(v5.text.split('\n')[0], ' def');
    sendKeys(v5, ['j', 'V', 'j', 'd']);
    assert.equal(v5.text, ' def\n333');

    // Ex commands & search
    const v6 = new VimEngine({ text: 'foo bar\nfoo baz\nend' });
    sendKeys(v6, [':', '%', 's', '/', 'f', 'o', 'o', '/', 'q', 'u', 'x', '/', 'g', 'Enter']);
    assert.equal(v6.text, 'qux bar\nqux baz\nend');
    sendKeys(v6, [':', '3', 'Enter']);
    assert.equal(v6.getLineCol().line, 2);
    sendKeys(v6, ['/', 'b', 'a', 'z', 'Enter']);
    assert.equal(v6.getLineCol().line, 1);
    const wqRes = sendKeys(v6, [':', 'w', 'q', 'Enter']);
    assert.equal(wqRes.action && wqRes.action.type, 'write-quit');

    const vDirty = new VimEngine({ text: 'hello' });
    sendKeys(vDirty, ['x']);
    const qBlocked = sendKeys(vDirty, [':', 'q', 'Enter']);
    assert.equal(qBlocked.action, undefined);
    assert.match(vDirty.statusMsg, /E37/);
    const qForce = sendKeys(vDirty, [':', 'q', '!', 'Enter']);
    assert.equal(qForce.action && qForce.action.type, 'force-quit');
  });

  // 8. Editor syntax highlighter 1:1 character parity tests
  await record('Editor.highlightCode: 1:1 character parity across YAML, Dockerfile, shell, JSON, Python', () => {
    const highlightCode = CKAD.ui.Editor && CKAD.ui.Editor.highlightCode;
    assert.equal(typeof highlightCode, 'function', 'Editor.highlightCode must be exposed');

    function stripHtmlToPlain(html) {
      return html
        .replace(/<[^>]+>/g, '')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&amp;/g, '&');
    }

    const samples = [
      {
        lang: 'yaml',
        text: [
          '---',
          '# Pod manifest',
          'apiVersion: v1',
          'kind: Pod',
          'metadata:',
          '  name: web-pod',
          '  labels:',
          '    app: web',
          'spec:',
          '  containers:',
          '  - name: web',
          '    image: "nginx:1.27"',
          '    args:',
          '    - "--port=80"',
          '    - item',
          '    resources:',
          '      requests:',
          '        cpu: 100m',
          '        memory: 64Mi',
          '  restartPolicy: Always'
        ].join('\n')
      },
      {
        lang: 'dockerfile',
        text: 'FROM python:3.12-alpine AS build\nWORKDIR /app\nCOPY . .\nRUN --mount=type=cache pip install -r req.txt\nCMD ["python3", "app.py"]'
      },
      {
        lang: 'shell',
        text: '#!/usr/bin/env bash\nexport do="--dry-run=client -o yaml"\nfor i in 1 2; do echo "$i"; done'
      },
      {
        lang: 'json',
        text: '{\n  "name": "ckad",\n  "replicas": 2,\n  "enabled": true\n}'
      },
      {
        lang: 'python',
        text: '# comment\ndef hello(x):\n    print("hi", 42)\n    return True'
      }
    ];

    for (const s of samples) {
      const rendered = stripHtmlToPlain(highlightCode(s.text, s.lang));
      assert.equal(rendered, s.text, `Character parity mismatch for ${s.lang}`);
    }
    // Trailing newline produces trailing space placeholder only (lines count preserved)
    const withNl = highlightCode('apiVersion: v1\nkind: Pod\n', 'yaml');
    assert.equal(stripHtmlToPlain(withNl), 'apiVersion: v1\nkind: Pod\n ');
  });

  // 9. Bridge client helper tests
  await record('Bridge client: httpUrlFromWs and getSiteBaseUrl helpers', () => {
    assert.equal(CKAD.bridge.httpUrlFromWs('ws://127.0.0.1:8766/ws'), 'http://127.0.0.1:8766');
    assert.equal(CKAD.bridge.httpUrlFromWs('wss://demo.app.github.dev/ws'), 'https://demo.app.github.dev');
    assert.equal(CKAD.bridge.getSiteBaseUrl(), 'https://dariuszparys.github.io/ckad-drills');
  });

  const passed = results.filter((r) => r.pass).length;
  const failed = results.filter((r) => !r.pass).length;
  console.log(`\nSummary: ${passed}/${results.length} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
