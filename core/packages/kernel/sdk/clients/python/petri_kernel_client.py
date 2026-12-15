"""Petri Kernel SDK protocol v1 薄 client（Python stdlib，零第三方依赖）。

通过 Node CLI 的 `--protocol` JSON-lines 模式与 @petri/kernel 通信：
每次请求启动一次 CLI 进程并交换一行 JSON request/response（transport 可替换）。
"""
import json
import shutil
import subprocess


class PetriKernelClient:
    def __init__(self, cli_path, cli_args=None, node=None):
        self.cli_path = cli_path
        self.cli_args = list(cli_args or [])
        self.node = node or shutil.which("node") or "node"
        self._seq = 0

    def _request(self, kind, payload=None):
        self._seq += 1
        request = {
            "protocolVersion": 1,
            "id": "py_req_%d" % self._seq,
            "kind": kind,
            "payload": payload or {},
        }
        proc = subprocess.run(
            [self.node, self.cli_path, "--protocol", *self.cli_args],
            input=json.dumps(request) + "\n",
            text=True,
            capture_output=True,
        )
        lines = [line for line in proc.stdout.splitlines() if line.strip()]
        if not lines:
            raise RuntimeError(proc.stderr.strip() or "empty protocol response")
        response = json.loads(lines[-1])
        if response.get("protocolVersion") != 1:
            raise RuntimeError("protocol_version_mismatch")
        if response.get("requestId") != request["id"]:
            raise RuntimeError("protocol_request_mismatch")
        if not response.get("ok"):
            error = response.get("error") or {}
            raise RuntimeError(error.get("code") or "protocol_error")
        return response.get("result")

    def describe(self):
        return self._request("describe")

    def capabilities(self):
        return self._request("capabilities")

    def run_task(self, task, context=None):
        return self._request("run_task", {"task": task, "context": context or {}})

    def export_state(self, data=None):
        return self._request("export_state", {"data": data or {}})

    def import_state(self, envelope):
        return self._request("import_state", {"envelope": envelope})

    def close(self):
        return None
