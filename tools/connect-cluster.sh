#!/usr/bin/env bash
# Zero-clone setup & bridge launcher for CKAD Drills.
# Connects your local Docker environment (as a Kubernetes cluster) or any
# existing kubeconfig cluster to the deployed CKAD Drills web workbench.
set -euo pipefail

MODE="docker"
FORCE_KIND="0"
CONTEXT=""
KUBECONFIG_PATH=""
PORT="8766"
BASE_URL="https://dariuszparys.github.io/ckad-drills"

usage() {
  cat <<'EOF'
Usage: connect-cluster.sh [options]

Options:
  --mode docker|existing   Connect local Docker as a K8s cluster (default) or an existing kubeconfig cluster
  --kind                   In docker mode, create/use a 2-node kind cluster ('ckad') with Calico CNI
  --context <name>         Use / switch to a specific kubectl context
  --kubeconfig <path>      Use a specific kubeconfig file
  --port <port>            WebSocket/HTTP bridge port (default: 8766)
  --base-url <url>         Deployed CKAD Drills base URL (for downloading bridge.py)
  -h, --help               Show this help
EOF
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --mode)
      MODE="${2:-}"
      shift 2
      ;;
    --kind)
      FORCE_KIND="1"
      shift
      ;;
    --context)
      CONTEXT="${2:-}"
      shift 2
      ;;
    --kubeconfig)
      KUBECONFIG_PATH="${2:-}"
      shift 2
      ;;
    --port)
      PORT="${2:-8766}"
      shift 2
      ;;
    --base-url)
      BASE_URL="${2:-$BASE_URL}"
      shift 2
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "[ckad] Unknown option: $1" >&2
      usage >&2
      exit 1
      ;;
  esac
done

if [ "$MODE" != "docker" ] && [ "$MODE" != "existing" ]; then
  echo "[ckad] Invalid --mode '$MODE'. Use 'docker' or 'existing'." >&2
  exit 1
fi

for req in python3 curl; do
  if ! command -v "$req" >/dev/null 2>&1; then
    echo "[ckad] Missing required tool: $req" >&2
    exit 1
  fi
done

OS_RAW="$(uname -s)"
ARCH_RAW="$(uname -m)"
case "$OS_RAW" in
  Darwin) OS_NAME="darwin" ;;
  Linux)  OS_NAME="linux" ;;
  *) echo "[ckad] Unsupported OS: $OS_RAW" >&2; exit 1 ;;
esac
case "$ARCH_RAW" in
  x86_64|amd64)  ARCH_NAME="amd64" ;;
  arm64|aarch64) ARCH_NAME="arm64" ;;
  *) echo "[ckad] Unsupported architecture: $ARCH_RAW" >&2; exit 1 ;;
esac

CKAD_HOME="${HOME}/.ckad-drills"
CKAD_BIN="${CKAD_HOME}/bin"
mkdir -p "$CKAD_BIN"
export PATH="${CKAD_BIN}:${PATH}"

# Resolve repo root when run locally, or download bridge.py + ckad-env.sh standalone.
SCRIPT_DIR=""
if [ -n "${BASH_SOURCE[0]:-}" ] && [ -f "${BASH_SOURCE[0]}" ]; then
  SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
fi

if [ -n "$SCRIPT_DIR" ] && [ -f "${SCRIPT_DIR}/bridge.py" ] && [ -f "${SCRIPT_DIR}/../ckad-env.sh" ]; then
  WORK_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
  BRIDGE_PY="${SCRIPT_DIR}/bridge.py"
else
  WORK_ROOT="${CKAD_HOME}"
  BRIDGE_PY="${CKAD_HOME}/bridge.py"
  ENV_SH="${CKAD_HOME}/ckad-env.sh"
  BASE_CLEAN="${BASE_URL%/}"
  echo "[ckad] Downloading bridge files from ${BASE_CLEAN}..."
  curl -fsSL "${BASE_CLEAN}/tools/bridge.py" -o "${BRIDGE_PY}.tmp" && mv "${BRIDGE_PY}.tmp" "${BRIDGE_PY}"
  curl -fsSL "${BASE_CLEAN}/ckad-env.sh" -o "${ENV_SH}.tmp" && mv "${ENV_SH}.tmp" "${ENV_SH}"
fi

ensure_kubectl() {
  if command -v kubectl >/dev/null 2>&1; then
    return 0
  fi
  echo "[ckad] Installing kubectl into ${CKAD_BIN}..."
  local ver
  ver="$(curl -fsSL https://dl.k8s.io/release/stable.txt)"
  curl -fsSL "https://dl.k8s.io/release/${ver}/bin/${OS_NAME}/${ARCH_NAME}/kubectl" -o "${CKAD_BIN}/kubectl"
  chmod +x "${CKAD_BIN}/kubectl"
}

ensure_kind() {
  if command -v kind >/dev/null 2>&1; then
    return 0
  fi
  echo "[ckad] Installing kind into ${CKAD_BIN}..."
  local kind_ver="v0.27.0"
  curl -fsSL "https://kind.sigs.k8s.io/dl/${kind_ver}/kind-${OS_NAME}-${ARCH_NAME}" -o "${CKAD_BIN}/kind"
  chmod +x "${CKAD_BIN}/kind"
}

if [ -n "$KUBECONFIG_PATH" ]; then
  if [ ! -f "$KUBECONFIG_PATH" ]; then
    echo "[ckad] Kubeconfig file not found: $KUBECONFIG_PATH" >&2
    exit 1
  fi
  export KUBECONFIG="$KUBECONFIG_PATH"
fi

ensure_kubectl

create_kind_ckad_cluster() {
  ensure_kind
  if kind get clusters 2>/dev/null | grep -qx 'ckad'; then
    echo "[ckad] Found existing kind cluster 'ckad'."
  else
    echo "[ckad] Creating 2-node kind cluster 'ckad' inside Docker (Calico CNI + Ingress ports)..."
    local cfg
    cfg="$(mktemp)"
    cat > "$cfg" <<'EOF'
kind: Cluster
apiVersion: kind.x-k8s.io/v1alpha4
name: ckad
networking:
  disableDefaultCNI: true
  podSubnet: 192.168.0.0/16
nodes:
  - role: control-plane
    kubeadmConfigPatches:
      - |
        kind: InitConfiguration
        nodeRegistration:
          kubeletExtraArgs:
            node-labels: "ingress-ready=true"
    extraPortMappings:
      - containerPort: 80
        hostPort: 80
        protocol: TCP
      - containerPort: 443
        hostPort: 443
        protocol: TCP
  - role: worker
EOF
    kind create cluster --config "$cfg"
    rm -f "$cfg"

    echo "[ckad] Installing Calico CNI for NetworkPolicy drills..."
    kubectl --context kind-ckad apply -f https://raw.githubusercontent.com/projectcalico/calico/v3.29.1/manifests/calico.yaml >/dev/null

    echo "[ckad] Installing metrics-server..."
    kubectl --context kind-ckad apply -f https://github.com/kubernetes-sigs/metrics-server/releases/latest/download/components.yaml >/dev/null
    kubectl --context kind-ckad -n kube-system patch deployment metrics-server --type='json' \
      -p='[{"op":"add","path":"/spec/template/spec/containers/0/args/-","value":"--kubelet-insecure-tls"}]' >/dev/null 2>&1 || true
  fi
  kubectl config use-context kind-ckad >/dev/null
  CONTEXT="kind-ckad"
}

if [ "$MODE" = "docker" ]; then
  if ! command -v docker >/dev/null 2>&1; then
    echo "[ckad] Docker CLI not found. Install Docker Desktop, OrbStack, or Docker Engine first." >&2
    exit 1
  fi
  if ! docker info >/dev/null 2>&1; then
    echo "[ckad] Docker daemon is not running. Start Docker Desktop / OrbStack / dockerd and re-run." >&2
    exit 1
  fi

  if [ "$FORCE_KIND" = "1" ]; then
    create_kind_ckad_cluster
  elif [ -n "$CONTEXT" ]; then
    if ! kubectl config use-context "$CONTEXT" >/dev/null 2>&1; then
      echo "[ckad] Context '$CONTEXT' not found in kubeconfig." >&2
      exit 1
    fi
  else
    FOUND_CTX=""
    for candidate in kind-ckad docker-desktop orbstack rancher-desktop ckad; do
      if kubectl config get-contexts -o name 2>/dev/null | grep -qx "$candidate"; then
        if kubectl --context "$candidate" cluster-info --request-timeout=3s >/dev/null 2>&1; then
          FOUND_CTX="$candidate"
          break
        fi
      fi
    done

    if [ -n "$FOUND_CTX" ]; then
      echo "[ckad] Using reachable Docker Kubernetes context: $FOUND_CTX"
      kubectl config use-context "$FOUND_CTX" >/dev/null
      CONTEXT="$FOUND_CTX"
    else
      echo "[ckad] No active Docker Kubernetes context found (Docker Desktop K8s disabled or not running)."
      create_kind_ckad_cluster
    fi
  fi
else
  if [ -n "$CONTEXT" ]; then
    if ! kubectl config use-context "$CONTEXT" >/dev/null 2>&1; then
      echo "[ckad] Context '$CONTEXT' not found in kubeconfig." >&2
      exit 1
    fi
  fi
fi

ACTIVE_CTX="$(kubectl config current-context 2>/dev/null || true)"
if [ -z "$ACTIVE_CTX" ]; then
  echo "[ckad] No active kubectl context found. Pass --context <name> or --mode docker." >&2
  exit 1
fi

echo "[ckad] Verifying cluster connectivity for context '$ACTIVE_CTX'..."
if ! kubectl cluster-info --request-timeout=5s >/dev/null 2>&1; then
  echo "[ckad] Warning: unable to reach cluster for context '$ACTIVE_CTX'. The bridge will still start so you can inspect or switch contexts." >&2
else
  kubectl get nodes -o wide || true
fi

# Ensure /opt/course exists for drills that write output files there.
if [ ! -d /opt/course ]; then
  if mkdir -p /opt/course 2>/dev/null; then
    echo "[ckad] Created /opt/course"
  elif [ -w /opt ]; then
    mkdir -p /opt/course
  else
    export CKAD_COURSE_DIR="${CKAD_HOME}/course"
    mkdir -p "$CKAD_COURSE_DIR"
    echo "[ckad] Note: /opt/course is not writable without sudo (using ${CKAD_COURSE_DIR}; run 'sudo mkdir -p /opt/course && sudo chown \$USER /opt/course' for exact exam paths)."
  fi
fi

echo ""
echo "======================================================================"
echo "  CKAD Bridge ready!"
echo "  Context : ${ACTIVE_CTX}"
echo "  WS URL  : ws://127.0.0.1:${PORT}/ws"
echo "  Return to your CKAD Drills browser tab and click 'Connect Now'."
echo "  Press Ctrl+C to stop the bridge."
echo "======================================================================"
echo ""

BRIDGE_ARGS=(--port "$PORT" --root "$WORK_ROOT" --context "$ACTIVE_CTX")
# The bridge only answers pages of the app: admit the site this script was set up for.
SITE_ORIGIN="$(printf '%s' "$BASE_URL" | sed -E 's#^(https?://[^/]+).*$#\1#')"
case "$SITE_ORIGIN" in
  http://*|https://*) BRIDGE_ARGS+=(--allow-origin "$SITE_ORIGIN") ;;
esac
if [ -n "$KUBECONFIG_PATH" ]; then
  BRIDGE_ARGS+=(--kubeconfig "$KUBECONFIG_PATH")
fi

exec python3 "$BRIDGE_PY" "${BRIDGE_ARGS[@]}"
