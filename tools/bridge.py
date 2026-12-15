#!/usr/bin/env python3
"""Zero-dependency HTTP static file server + RFC 6455 WebSocket PTY bridge.

Serves the CKAD Drills web app and exposes /ws for an interactive bash PTY
session (loading ckad-env.sh when present) so the browser terminal can connect
to a real local or GitHub Codespaces cluster.
"""

from __future__ import annotations

import argparse
import base64
import codecs
import errno
import fcntl
import hashlib
import json
import mimetypes
import os
import pty
import re
import select
import shutil
import signal
import struct
import subprocess
import sys
import termios
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlparse, urlsplit

WS_MAGIC = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"

EXTRA_MIME_TYPES = {
    ".js": "application/javascript; charset=utf-8",
    ".mjs": "application/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".html": "text/html; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".md": "text/markdown; charset=utf-8",
    ".sh": "text/plain; charset=utf-8",
    ".yaml": "text/yaml; charset=utf-8",
    ".yml": "text/yaml; charset=utf-8",
}


def recv_exact(sock, n: int) -> bytes | None:
    chunks = []
    remaining = n
    while remaining > 0:
        try:
            chunk = sock.recv(remaining)
        except OSError:
            return None
        if not chunk:
            return None
        chunks.append(chunk)
        remaining -= len(chunk)
    return b"".join(chunks)


def read_ws_frame(sock) -> tuple[int, bytes] | None:
    """Read a single RFC 6455 frame (handling fragmented messages)."""
    fragments = []
    first_opcode = None

    while True:
        hdr = recv_exact(sock, 2)
        if hdr is None:
            return None
        b1, b2 = hdr[0], hdr[1]
        fin = (b1 & 0x80) != 0
        opcode = b1 & 0x0F
        masked = (b2 & 0x80) != 0
        length = b2 & 0x7F

        if length == 126:
            ext = recv_exact(sock, 2)
            if ext is None:
                return None
            length = struct.unpack("!H", ext)[0]
        elif length == 127:
            ext = recv_exact(sock, 8)
            if ext is None:
                return None
            length = struct.unpack("!Q", ext)[0]

        mask_key = b""
        if masked:
            mask_key = recv_exact(sock, 4)
            if mask_key is None:
                return None

        payload = recv_exact(sock, length) if length > 0 else b""
        if payload is None:
            return None

        if masked and payload:
            payload = bytes(payload[i] ^ mask_key[i % 4] for i in range(len(payload)))

        # Control frames (ping, pong, close) must not be fragmented
        if opcode >= 0x8:
            return opcode, payload

        if first_opcode is None:
            first_opcode = opcode
        fragments.append(payload)
        if fin:
            return first_opcode, b"".join(fragments)


def encode_ws_frame(opcode: int, payload: bytes) -> bytes:
    header = bytearray([0x80 | (opcode & 0x0F)])
    n = len(payload)
    if n < 126:
        header.append(n)
    elif n <= 0xFFFF:
        header.append(126)
        header.extend(struct.pack("!H", n))
    else:
        header.append(127)
        header.extend(struct.pack("!Q", n))
    return bytes(header) + payload


def set_pty_size(fd: int, cols: int, rows: int) -> None:
    try:
        cols = max(20, min(500, int(cols)))
        rows = max(5, min(200, int(rows)))
        winsize = struct.pack("HHHH", rows, cols, 0, 0)
        fcntl.ioctl(fd, termios.TIOCSWINSZ, winsize)
    except OSError:
        pass


def _kubectl_env(kubeconfig: str | None) -> dict[str, str]:
    env = os.environ.copy()
    ckad_bin = str(Path.home() / ".ckad-drills" / "bin")
    if os.path.isdir(ckad_bin):
        cur_path = env.get("PATH", "")
        if ckad_bin not in cur_path.split(os.pathsep):
            env["PATH"] = ckad_bin + (os.pathsep + cur_path if cur_path else "")
    if kubeconfig:
        env["KUBECONFIG"] = kubeconfig
    return env


def _run_short(cmd: list[str], env: dict[str, str], timeout: float = 2.5) -> tuple[int, str]:
    try:
        res = subprocess.run(
            cmd,
            env=env,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            timeout=timeout,
            shell=False,
        )
        return res.returncode, (res.stdout or "").strip()
    except (OSError, subprocess.TimeoutExpired):
        return 1, ""


def collect_cluster_info(kubeconfig: str | None = None, pinned_context: str | None = None) -> dict:
    env = _kubectl_env(kubeconfig)
    docker_available = False
    if shutil.which("docker", path=env.get("PATH")):
        rc, _ = _run_short(["docker", "info"], env, timeout=2.5)
        docker_available = rc == 0

    kubectl_bin = shutil.which("kubectl", path=env.get("PATH"))
    if not kubectl_bin:
        return {
            "context": pinned_context or "",
            "contexts": [],
            "nodes": [],
            "k8sVersion": "",
            "dockerAvailable": docker_available,
        }

    rc_ctx, current_ctx = _run_short([kubectl_bin, "config", "current-context"], env)
    active_ctx = current_ctx if rc_ctx == 0 and current_ctx else (pinned_context or "")

    rc_ctxs, raw_ctxs = _run_short([kubectl_bin, "config", "get-contexts", "-o", "name"], env)
    contexts = [line.strip() for line in raw_ctxs.splitlines() if line.strip()] if rc_ctxs == 0 else []

    nodes = []
    k8s_version = ""
    if active_ctx:
        rc_nodes, raw_nodes = _run_short(
            [kubectl_bin, "--context", active_ctx, "get", "nodes", "-o", "json", "--request-timeout=2s"],
            env,
            timeout=2.5,
        )
        if rc_nodes == 0 and raw_nodes:
            try:
                node_list = json.loads(raw_nodes)
                for item in node_list.get("items", []):
                    meta = item.get("metadata") or {}
                    status = item.get("status") or {}
                    info = status.get("nodeInfo") or {}
                    if not k8s_version and info.get("kubeletVersion"):
                        k8s_version = str(info.get("kubeletVersion"))
                    ready = "Unknown"
                    for cond in status.get("conditions", []):
                        if cond.get("type") == "Ready":
                            ready = "Ready" if cond.get("status") == "True" else "NotReady"
                            break
                    nodes.append({
                        "name": meta.get("name", ""),
                        "status": ready,
                        "version": info.get("kubeletVersion", ""),
                    })
            except json.JSONDecodeError:
                pass

    return {
        "context": active_ctx,
        "contexts": contexts,
        "nodes": nodes,
        "k8sVersion": k8s_version,
        "dockerAvailable": docker_available,
    }


# Everything the drill checks read. One kubectl call fetches the first list; the
# Gateway API kinds are fetched separately because their CRDs may not be installed.
SNAPSHOT_RESOURCES = [
    "namespaces", "nodes", "pods", "services", "endpoints", "configmaps", "secrets",
    "serviceaccounts", "persistentvolumes", "persistentvolumeclaims", "resourcequotas",
    "limitranges", "events",
    "deployments.apps", "replicasets.apps", "statefulsets.apps", "daemonsets.apps",
    "jobs.batch", "cronjobs.batch",
    "endpointslices.discovery.k8s.io",
    "ingresses.networking.k8s.io", "ingressclasses.networking.k8s.io",
    "networkpolicies.networking.k8s.io",
    "roles.rbac.authorization.k8s.io", "rolebindings.rbac.authorization.k8s.io",
    "clusterroles.rbac.authorization.k8s.io", "clusterrolebindings.rbac.authorization.k8s.io",
    "horizontalpodautoscalers.autoscaling", "poddisruptionbudgets.policy",
    "storageclasses.storage.k8s.io",
    "customresourcedefinitions.apiextensions.k8s.io",
]
SNAPSHOT_OPTIONAL = [
    "gateways.gateway.networking.k8s.io",
    "httproutes.gateway.networking.k8s.io",
    "gatewayclasses.gateway.networking.k8s.io",
]
# Secret types whose payload no check reads and which can be large or sensitive.
SNAPSHOT_OPAQUE_SECRET_TYPES = {"helm.sh/release.v1", "kubernetes.io/service-account-token"}

# The grader may read answer files only from the folders the drills write to.
GRADER_FILE_ROOTS = ("/opt/course", "/tmp")
GRADER_MAX_FILES = 64
GRADER_MAX_FILE_BYTES = 256 * 1024


def _slim_object(item: dict) -> dict:
    meta = item.get("metadata")
    if isinstance(meta, dict):
        meta.pop("managedFields", None)
    kind = item.get("kind")
    if kind == "CustomResourceDefinition":
        for version in (item.get("spec") or {}).get("versions") or []:
            if isinstance(version, dict):
                version.pop("schema", None)
    elif kind == "Secret" and item.get("type") in SNAPSHOT_OPAQUE_SECRET_TYPES:
        item.pop("data", None)
    return item


def _kubectl_list(kubectl_bin: str, env: dict[str, str], resources: list[str]) -> tuple[list[dict], str]:
    """Return (items, error). error is empty on success."""
    cmd = [kubectl_bin, "get", ",".join(resources), "--all-namespaces", "-o", "json", "--request-timeout=15s"]
    try:
        res = subprocess.run(cmd, env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                             text=True, timeout=25, shell=False)
    except (OSError, subprocess.TimeoutExpired) as exc:
        return [], f"kubectl get failed: {exc}"
    if res.returncode != 0:
        return [], (res.stderr or "").strip()[-400:] or "kubectl get failed"
    try:
        data = json.loads(res.stdout or "{}")
    except json.JSONDecodeError:
        return [], "kubectl returned invalid JSON"
    items = data.get("items") if isinstance(data, dict) else None
    return [_slim_object(i) for i in (items or []) if isinstance(i, dict)], ""


def collect_cluster_snapshot(kubeconfig: str | None = None) -> dict:
    """Read-only dump of the objects the drill checks look at, for grading in the browser."""
    env = _kubectl_env(kubeconfig)
    kubectl_bin = shutil.which("kubectl", path=env.get("PATH"))
    if not kubectl_bin:
        return {"ok": False, "error": "kubectl not found on PATH"}
    _, context = _run_short([kubectl_bin, "config", "current-context"], env)
    items, err = _kubectl_list(kubectl_bin, env, SNAPSHOT_RESOURCES)
    if err:
        return {"ok": False, "error": err}
    warnings = []
    extra, err = _kubectl_list(kubectl_bin, env, SNAPSHOT_OPTIONAL)
    if err:
        warnings.append("Gateway API resources are not installed")
    items.extend(extra)
    return {"ok": True, "context": context, "items": items, "warnings": warnings}


def read_grader_files(paths: list) -> dict:
    """Return {path: content or None} for answer files under GRADER_FILE_ROOTS."""
    roots = [os.path.realpath(r) for r in GRADER_FILE_ROOTS]
    out: dict[str, str | None] = {}
    for raw in paths[:GRADER_MAX_FILES]:
        if not isinstance(raw, str) or not raw.startswith("/"):
            continue
        out[raw] = None
        real = os.path.realpath(raw)
        if not any(real == root or real.startswith(root + os.sep) for root in roots):
            continue
        try:
            if not os.path.isfile(real):
                continue
            with open(real, "rb") as fh:
                out[raw] = fh.read(GRADER_MAX_FILE_BYTES).decode("utf-8", errors="replace")
        except OSError:
            continue
    return out


# The bridge hands out a shell and cluster data, so only pages of the app may call
# it. A browser states the calling page in the Origin header and cannot be made to
# lie about it; the Host check stops DNS rebinding, where a hostile name resolves
# to 127.0.0.1 and its page then looks same-origin.
DEFAULT_ALLOWED_ORIGINS = ("https://dariuszparys.github.io",)
LOOPBACK_HOSTS = {"localhost", "127.0.0.1", "::1"}


def normalize_origin(value: str) -> str:
    """Return scheme://host[:port] in lower case, "null" as is, or "" if unusable."""
    raw = (value or "").strip().lower()
    if raw == "null":
        return "null"
    try:
        parts = urlsplit(raw)
        port = parts.port
    except ValueError:
        return ""
    if parts.scheme not in ("http", "https") or not parts.hostname:
        return ""
    host = f"[{parts.hostname}]" if ":" in parts.hostname else parts.hostname
    default_port = 443 if parts.scheme == "https" else 80
    return f"{parts.scheme}://{host}" + (f":{port}" if port and port != default_port else "")


def _is_loopback(hostname: str) -> bool:
    return hostname in LOOPBACK_HOSTS or hostname.endswith(".localhost")


class OriginPolicy:
    def __init__(self, extra_origins=(), environ=None):
        env = os.environ if environ is None else environ
        self.origins = set()
        for value in list(DEFAULT_ALLOWED_ORIGINS) + list(extra_origins):
            origin = normalize_origin(value)
            if origin:
                self.origins.add(origin)
        # Pages opened from file:// (and sandboxed frames on any site) send "null",
        # so it is honoured only when asked for explicitly.
        self.allow_null = "null" in self.origins
        self.hosts = {urlsplit(o).hostname for o in self.origins if o != "null"}
        # In Codespaces the page is served through GitHub's authenticated port proxy.
        self.codespaces = env.get("CODESPACES") == "true"
        domain = (env.get("GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN") or "app.github.dev").lower()
        name = (env.get("CODESPACE_NAME") or "").lower()
        prefix = re.escape(name) + r"-\d+" if name else r"[a-z0-9-]+"
        self._codespace_host = re.compile(rf"^{prefix}\.{re.escape(domain)}$")

    def origin_allowed(self, origin: str | None) -> bool:
        if not origin:
            return True  # not a cross-origin browser request (curl, or a same-origin GET)
        normalized = normalize_origin(origin)
        if normalized == "null":
            return self.allow_null
        if not normalized:
            return False
        if normalized in self.origins:
            return True
        parts = urlsplit(normalized)
        hostname = parts.hostname or ""
        if _is_loopback(hostname):
            return True
        return self.codespaces and parts.scheme == "https" and bool(self._codespace_host.match(hostname))

    def host_allowed(self, host_header: str | None) -> bool:
        if self.codespaces or not host_header:
            return True  # behind GitHub's proxy the Host header is not the browser's
        try:
            hostname = urlsplit("//" + host_header.strip().lower()).hostname or ""
        except ValueError:
            return False
        return _is_loopback(hostname) or hostname in self.hosts


class BridgeHTTPServer(ThreadingHTTPServer):
    allow_reuse_address = True
    daemon_threads = True

    def __init__(self, server_address, RequestHandlerClass, root_dir: Path, kubeconfig: str | None = None,
                 context: str | None = None, policy: OriginPolicy | None = None):
        self.root_dir = root_dir.resolve()
        self.kubeconfig = kubeconfig
        self.pinned_context = context
        self.policy = policy or OriginPolicy()
        super().__init__(server_address, RequestHandlerClass)


class BridgeHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, format: str, *args) -> None:
        # Keep terminal logs concise
        sys.stderr.write(f"[bridge] {self.address_string()} - {format % args}\n")

    def _caller_refusal(self) -> str:
        """Why this request may not use the shell or the API, or "" if it may."""
        policy: OriginPolicy = self.server.policy
        origin = self.headers.get("Origin")
        if not policy.host_allowed(self.headers.get("Host")):
            return f"Host {self.headers.get('Host')!r} is not this bridge"
        if not policy.origin_allowed(origin):
            return f"Origin {origin!r} is not allowed; start the bridge with --allow-origin '{origin}' to permit it"
        if not origin and (self.headers.get("Sec-Fetch-Site") or "").lower() == "cross-site":
            return "Cross-site request without an Origin header"
        return ""

    def _refuse_caller(self) -> bool:
        reason = self._caller_refusal()
        if not reason:
            return False
        sys.stderr.write(f"[bridge] refused {self.command} {self.path}: {reason}\n")
        body = json.dumps({"ok": False, "error": reason}).encode("utf-8")
        self.send_response(403)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)
        self.close_connection = True
        return True

    def _send_cors_headers(self) -> None:
        origin = self.headers.get("Origin")
        self.send_header("Vary", "Origin")
        if not origin or not self.server.policy.origin_allowed(origin):
            return
        self.send_header("Access-Control-Allow-Origin", origin)
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Allow-Private-Network", "true")

    def _send_json(self, code: int, payload_obj: dict) -> None:
        body = json.dumps(payload_obj).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self._send_cors_headers()
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self) -> None:
        if self._refuse_caller():
            return
        self.send_response(204)
        self._send_cors_headers()
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        req_path = unquote(parsed.path)

        # Static files are the public app; everything else touches the shell or the cluster.
        guarded = req_path in ("/healthz", "/ws") or req_path.startswith("/api/")
        if guarded and self._refuse_caller():
            return

        if req_path == "/healthz":
            info = collect_cluster_info(self.server.kubeconfig, self.server.pinned_context)
            self._send_json(200, {"ok": True, "service": "ckad-bridge", "ws": "/ws", **info})
            return

        if req_path == "/ws":
            self._handle_websocket()
            return

        if req_path == "/api/snapshot":
            snap = collect_cluster_snapshot(self.server.kubeconfig)
            self._send_json(200 if snap.get("ok") else 502, snap)
            return

        if req_path.startswith("/api/"):
            # JSON with CORS headers, so a page on another origin can tell "unknown
            # endpoint" from "bridge unreachable".
            self._send_json(404, {"ok": False, "error": "Not Found"})
            return

        self._serve_static(req_path)

    def do_POST(self) -> None:
        parsed = urlparse(self.path)
        req_path = unquote(parsed.path)

        if self._refuse_caller():
            return

        if req_path not in ("/api/context", "/api/files"):
            self._send_json(404, {"ok": False, "error": "Not Found"})
            return

        try:
            length = int(self.headers.get("Content-Length") or "0")
        except ValueError:
            length = 0
        raw = self.rfile.read(min(max(length, 0), 65536)) if length > 0 else b"{}"
        try:
            data = json.loads(raw.decode("utf-8", errors="replace"))
        except json.JSONDecodeError:
            self._send_json(400, {"ok": False, "error": "Invalid JSON body"})
            return

        if req_path == "/api/files":
            paths = data.get("paths") if isinstance(data, dict) else None
            if not isinstance(paths, list):
                self._send_json(400, {"ok": False, "error": "Missing paths list"})
                return
            self._send_json(200, {"ok": True, "files": read_grader_files(paths)})
            return

        ctx_name = str(data.get("context") or "").strip() if isinstance(data, dict) else ""
        if not ctx_name:
            self._send_json(400, {"ok": False, "error": "Missing context name"})
            return

        env = _kubectl_env(self.server.kubeconfig)
        kubectl_bin = shutil.which("kubectl", path=env.get("PATH"))
        if not kubectl_bin:
            self._send_json(500, {"ok": False, "error": "kubectl not found on PATH"})
            return

        rc_list, raw_ctxs = _run_short([kubectl_bin, "config", "get-contexts", "-o", "name"], env)
        valid_contexts = {c.strip() for c in raw_ctxs.splitlines() if c.strip()} if rc_list == 0 else set()
        if ctx_name not in valid_contexts:
            self._send_json(400, {"ok": False, "error": f"Unknown context: {ctx_name}"})
            return

        rc_use, _ = _run_short([kubectl_bin, "config", "use-context", "--", ctx_name], env)
        if rc_use != 0:
            self._send_json(500, {"ok": False, "error": f"Failed to switch context to {ctx_name}"})
            return

        self.server.pinned_context = ctx_name
        info = collect_cluster_info(self.server.kubeconfig, ctx_name)
        self._send_json(200, {"ok": True, **info})

    def _serve_static(self, req_path: str) -> None:
        root: Path = self.server.root_dir
        rel = req_path.lstrip("/") or "index.html"
        target = (root / rel).resolve()
        try:
            target.relative_to(root)
        except ValueError:
            self.send_error(403, "Forbidden")
            return

        if target.is_dir():
            target = target / "index.html"

        if not target.is_file():
            if rel == "index.html":
                html = (
                    "<!DOCTYPE html><html lang='en'><head><meta charset='utf-8'>"
                    "<title>CKAD Drills Bridge</title>"
                    "<style>body{font-family:system-ui,sans-serif;max-width:620px;margin:48px auto;padding:0 20px;line-height:1.55}"
                    "code{background:#f1f3f8;padding:2px 6px;border-radius:4px}</style></head><body>"
                    "<h1>CKAD Drills WebSocket Bridge is running</h1>"
                    "<p>Your local shell &amp; Kubernetes bridge is listening on <code>/ws</code>.</p>"
                    "<p>Return to <a href='https://dariuszparys.github.io/ckad-drills/'>CKAD Drills</a> "
                    "and click <strong>Connect Now</strong> in the Cluster Connection modal.</p>"
                    "</body></html>"
                ).encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.send_header("Content-Length", str(len(html)))
                self.send_header("Cache-Control", "no-store")
                self.end_headers()
                self.wfile.write(html)
                return
            self.send_error(404, "Not Found")
            return

        suffix = target.suffix.lower()
        ctype = EXTRA_MIME_TYPES.get(suffix) or mimetypes.guess_type(str(target))[0] or "application/octet-stream"
        data = target.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(data)

    def _handle_websocket(self) -> None:
        upgrade = (self.headers.get("Upgrade") or "").lower()
        key = self.headers.get("Sec-WebSocket-Key")
        if upgrade != "websocket" or not key:
            self.send_error(400, "Expected WebSocket Upgrade")
            return

        accept_raw = hashlib.sha1((key.strip() + WS_MAGIC).encode("utf-8")).digest()
        accept_b64 = base64.b64encode(accept_raw).decode("ascii")

        self.send_response(101, "Switching Protocols")
        self.send_header("Upgrade", "websocket")
        self.send_header("Connection", "Upgrade")
        self.send_header("Sec-WebSocket-Accept", accept_b64)
        self.end_headers()
        self.close_connection = True

        self._run_pty_session()

    def _run_pty_session(self) -> None:
        root: Path = self.server.root_dir
        rcfile = root / "ckad-env.sh"
        bash_bin = os.environ.get("CKAD_SHELL", "")
        if not bash_bin:
            for candidate in ("/opt/homebrew/bin/bash", "/usr/local/bin/bash", "/bin/bash"):
                if os.path.exists(candidate):
                    bash_bin = candidate
                    break
        if not bash_bin or not os.path.exists(bash_bin):
            bash_bin = "bash"

        argv = [bash_bin, "--rcfile", str(rcfile), "-i"] if rcfile.is_file() else [bash_bin, "-i"]

        master_fd, slave_fd = pty.openpty()
        set_pty_size(master_fd, 120, 32)

        def _preexec():
            os.setsid()
            try:
                fcntl.ioctl(slave_fd, termios.TIOCSCTTY, 0)
            except OSError:
                pass

        env = _kubectl_env(self.server.kubeconfig)
        # The browser end is xterm.js whatever terminal the bridge was started
        # from, so programs must not pick up that terminal's identity.
        env["TERM"] = "xterm-256color"
        env["COLORTERM"] = "truecolor"
        for inherited in ("TERM_PROGRAM", "TERM_PROGRAM_VERSION", "TMUX", "TMUX_PANE"):
            env.pop(inherited, None)

        proc = subprocess.Popen(
            argv,
            stdin=slave_fd,
            stdout=slave_fd,
            stderr=slave_fd,
            cwd=str(root),
            env=env,
            preexec_fn=_preexec,
            close_fds=True,
        )
        os.close(slave_fd)

        send_lock = threading.Lock()
        stop_event = threading.Event()
        sock = self.connection

        def ws_send_json(obj: dict) -> bool:
            payload = json.dumps(obj).encode("utf-8")
            frame = encode_ws_frame(0x1, payload)
            with send_lock:
                try:
                    sock.sendall(frame)
                    return True
                except OSError:
                    return False

        # A read can end in the middle of a multi-byte character; decoding each
        # chunk on its own would turn its two halves into U+FFFD.
        decoder = codecs.getincrementaldecoder("utf-8")(errors="replace")

        def pty_reader_loop() -> None:
            while not stop_event.is_set():
                try:
                    rlist, _, _ = select.select([master_fd], [], [], 0.25)
                except (OSError, ValueError):
                    break
                if master_fd in rlist:
                    try:
                        data = os.read(master_fd, 4096)
                    except OSError as exc:
                        if exc.errno in (errno.EIO, errno.EBADF):
                            break
                        continue
                    if not data:
                        break
                    text = decoder.decode(data)
                    if text and not ws_send_json({"type": "output", "data": text}):
                        break
                if proc.poll() is not None:
                    # Drain any remaining bytes once process exits
                    try:
                        while True:
                            r2, _, _ = select.select([master_fd], [], [], 0.05)
                            if master_fd not in r2:
                                break
                            rem = os.read(master_fd, 4096)
                            if not rem:
                                break
                            text = decoder.decode(rem)
                            if text:
                                ws_send_json({"type": "output", "data": text})
                    except OSError:
                        pass
                    ws_send_json({"type": "exit", "code": proc.returncode})
                    break
            stop_event.set()

        reader_thread = threading.Thread(target=pty_reader_loop, daemon=True)
        reader_thread.start()

        try:
            while not stop_event.is_set():
                frame = read_ws_frame(sock)
                if frame is None:
                    break
                opcode, payload = frame
                if opcode == 0x8:  # Close
                    with send_lock:
                        try:
                            sock.sendall(encode_ws_frame(0x8, b""))
                        except OSError:
                            pass
                    break
                if opcode == 0x9:  # Ping
                    with send_lock:
                        try:
                            sock.sendall(encode_ws_frame(0xA, payload))
                        except OSError:
                            pass
                    continue
                if opcode in (0x1, 0x2):
                    text = payload.decode("utf-8", errors="replace")
                    handled = False
                    if text.lstrip().startswith("{"):
                        try:
                            msg = json.loads(text)
                            if isinstance(msg, dict):
                                mtype = msg.get("type")
                                if mtype == "input":
                                    os.write(master_fd, str(msg.get("data", "")).encode("utf-8"))
                                    handled = True
                                elif mtype == "resize":
                                    set_pty_size(master_fd, msg.get("cols", 120), msg.get("rows", 32))
                                    handled = True
                                elif mtype == "ping":
                                    ws_send_json({"type": "pong"})
                                    handled = True
                        except json.JSONDecodeError:
                            pass
                    if not handled:
                        os.write(master_fd, payload)
        except OSError:
            pass
        finally:
            stop_event.set()
            try:
                os.close(master_fd)
            except OSError:
                pass
            if proc.poll() is None:
                try:
                    os.killpg(os.getpgid(proc.pid), signal.SIGTERM)
                except OSError:
                    try:
                        proc.terminate()
                    except OSError:
                        pass
                try:
                    proc.wait(timeout=2)
                except subprocess.TimeoutExpired:
                    try:
                        proc.kill()
                    except OSError:
                        pass
            reader_thread.join(timeout=1)


def main() -> None:
    default_root = Path(__file__).resolve().parent.parent
    default_host = "0.0.0.0" if os.environ.get("CODESPACES") == "true" else "127.0.0.1"

    parser = argparse.ArgumentParser(description="CKAD Drills HTTP + WebSocket PTY Bridge")
    parser.add_argument("--host", default=default_host, help="Bind host (default: 127.0.0.1, or 0.0.0.0 in Codespaces)")
    parser.add_argument("--port", type=int, default=8766, help="Bind port (default: 8766)")
    parser.add_argument("--root", default=str(default_root), help="Static web root directory")
    parser.add_argument("--kubeconfig", default=None, help="Optional kubeconfig path to expose to PTY and status")
    parser.add_argument("--context", default=None, help="Optional pinned kubectl context name")
    parser.add_argument("--allow-origin", action="append", default=[], metavar="ORIGIN",
                        help="Extra web origin that may use the bridge, e.g. https://you.github.io (repeatable; "
                             "'null' admits pages opened from file://). Localhost pages and "
                             + ", ".join(DEFAULT_ALLOWED_ORIGINS) + " are always allowed. "
                             "Also read from CKAD_ALLOWED_ORIGINS (comma-separated).")
    args = parser.parse_args()

    if args.kubeconfig:
        os.environ["KUBECONFIG"] = args.kubeconfig
    if args.context:
        env = _kubectl_env(args.kubeconfig)
        kubectl_bin = shutil.which("kubectl", path=env.get("PATH"))
        if kubectl_bin:
            _run_short([kubectl_bin, "config", "use-context", "--", args.context], env)

    root_dir = Path(args.root).resolve()
    env_origins = [o for o in (os.environ.get("CKAD_ALLOWED_ORIGINS") or "").split(",") if o.strip()]
    policy = OriginPolicy(args.allow_origin + env_origins)
    server = BridgeHTTPServer((args.host, args.port), BridgeHandler, root_dir, kubeconfig=args.kubeconfig,
                              context=args.context, policy=policy)
    sys.stderr.write(f"[bridge] Serving {root_dir} at http://{args.host}:{args.port} (WS /ws)\n")
    sys.stderr.write("[bridge] Shell and API open to: localhost pages, " + ", ".join(sorted(policy.origins))
                     + (", this Codespace" if policy.codespaces else "") + "\n")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        sys.stderr.write("\n[bridge] Shutting down...\n")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
