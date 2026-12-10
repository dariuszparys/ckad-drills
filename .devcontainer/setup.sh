#!/usr/bin/env bash
set -euo pipefail

ARCH="$(uname -m)"
case "$ARCH" in
  x86_64|amd64) BIN_ARCH="amd64" ;;
  aarch64|arm64) BIN_ARCH="arm64" ;;
  *) echo "Unsupported arch: $ARCH" >&2; exit 1 ;;
esac

echo "[setup] Preparing /opt/course..."
sudo mkdir -p /opt/course
sudo chown -R "$(id -u):$(id -g)" /opt/course

echo "[setup] Ensuring kubectl, helm, and kind are installed..."
if ! command -v kubectl >/dev/null 2>&1; then
  KUBECTL_VER="$(curl -fsSL https://dl.k8s.io/release/stable.txt)"
  curl -fsSL -o /tmp/kubectl "https://dl.k8s.io/release/${KUBECTL_VER}/bin/linux/${BIN_ARCH}/kubectl"
  sudo install -m 0755 /tmp/kubectl /usr/local/bin/kubectl
  rm -f /tmp/kubectl
fi

if ! command -v helm >/dev/null 2>&1; then
  curl -fsSL https://raw.githubusercontent.com/helm/helm/main/scripts/get-helm-3 | bash
fi

if ! command -v kind >/dev/null 2>&1; then
  KIND_VER="v0.27.0"
  curl -fsSL -o /tmp/kind "https://kind.sigs.k8s.io/dl/${KIND_VER}/kind-linux-${BIN_ARCH}"
  sudo install -m 0755 /tmp/kind /usr/local/bin/kind
  rm -f /tmp/kind
fi

echo "[setup] Waiting for Docker daemon..."
for _ in $(seq 1 30); do
  if docker info >/dev/null 2>&1; then
    break
  fi
  sleep 2
done

if ! kind get clusters 2>/dev/null | grep -qx 'ckad'; then
  echo "[setup] Creating 2-node kind cluster 'ckad' (Calico CNI + Ingress port mappings)..."
  cat <<'EOF' > /tmp/kind-ckad.yaml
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
  kind create cluster --config /tmp/kind-ckad.yaml
  rm -f /tmp/kind-ckad.yaml

  echo "[setup] Installing Calico CNI for NetworkPolicy enforcement..."
  kubectl apply -f https://raw.githubusercontent.com/projectcalico/calico/v3.29.1/manifests/calico.yaml

  echo "[setup] Installing metrics-server..."
  kubectl apply -f https://github.com/kubernetes-sigs/metrics-server/releases/latest/download/components.yaml
  kubectl -n kube-system patch deployment metrics-server --type='json' \
    -p='[{"op":"add","path":"/spec/template/spec/containers/0/args/-","value":"--kubelet-insecure-tls"}]' || true

  echo "[setup] Installing ingress-nginx controller..."
  kubectl apply -f https://raw.githubusercontent.com/kubernetes/ingress-nginx/main/deploy/static/provider/kind/deploy.yaml || true
fi

echo "[setup] Starting CKAD WebSocket/HTTP bridge on port 8766..."
if ! pgrep -f "tools/bridge.py" >/dev/null 2>&1; then
  nohup python3 tools/bridge.py --host 0.0.0.0 --port 8766 >/tmp/ckad-bridge.log 2>&1 &
fi

echo "[setup] Ready! Open port 8766 in your browser for the CKAD Interactive Workbench."
