#!/usr/bin/env python3
"""Zero-dependency HTTP static file server + RFC 6455 WebSocket PTY bridge.

Serves the CKAD Drills web app and exposes /ws for an interactive bash PTY
session (loading ckad-env.sh when present) so the browser terminal can connect
to a real local or GitHub Codespaces cluster.
"""

from __future__ import annotations

import argparse
import base64
import errno
import fcntl
import hashlib
import json
import mimetypes
import os
import pty
import select
import signal
import struct
import subprocess
import sys
import termios
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlparse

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


class BridgeHTTPServer(ThreadingHTTPServer):
    allow_reuse_address = True
    daemon_threads = True

    def __init__(self, server_address, RequestHandlerClass, root_dir: Path):
        self.root_dir = root_dir.resolve()
        super().__init__(server_address, RequestHandlerClass)


class BridgeHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, format: str, *args) -> None:
        # Keep terminal logs concise
        sys.stderr.write(f"[bridge] {self.address_string()} - {format % args}\n")

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        req_path = unquote(parsed.path)

        if req_path == "/healthz":
            body = json.dumps({"ok": True, "service": "ckad-bridge", "ws": "/ws"}).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)
            return

        if req_path == "/ws":
            self._handle_websocket()
            return

        self._serve_static(req_path)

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
        bash_bin = os.environ.get("CKAD_SHELL", "/bin/bash")
        if not os.path.exists(bash_bin):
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

        env = os.environ.copy()
        env.setdefault("TERM", "xterm-256color")
        env.setdefault("COLORTERM", "truecolor")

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
                    text = data.decode("utf-8", errors="replace")
                    if not ws_send_json({"type": "output", "data": text}):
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
                            ws_send_json({"type": "output", "data": rem.decode("utf-8", errors="replace")})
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
    args = parser.parse_args()

    root_dir = Path(args.root).resolve()
    server = BridgeHTTPServer((args.host, args.port), BridgeHandler, root_dir)
    sys.stderr.write(f"[bridge] Serving {root_dir} at http://{args.host}:{args.port} (WS /ws)\n")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        sys.stderr.write("\n[bridge] Shutting down...\n")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
