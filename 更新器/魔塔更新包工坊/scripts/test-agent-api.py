"""本机 API 的 HTTP、互斥、重试和真实签名包测试；不写正式远端。"""
import copy
import http.client
import json
import importlib.util
import io
import errno
import socket
from pathlib import Path
import shutil
import sys
import tempfile
import threading
import time
import unittest
from unittest.mock import patch, Mock

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "engine"))
from agent_api import (AgentServer, Jobs, TERMINAL, autostart_api, cli, api_status,
                       api_start, api_token, bind_server, saved_port, profile_id, DEFAULT_PORT)
from agent_contract import COMMANDS, openapi
from runtime import Context, atomic_json, hash_file, operation_lock, public_key
from worker import FIXED_REPO_ID, dispatch, bootstrap


class MemoryStore:
    def __init__(self): self.values = {}
    def get(self, key): return copy.deepcopy(self.values.get(key))
    def set(self, key, value): self.values[key] = copy.deepcopy(value)
    def delete(self, key): self.values.pop(key, None)


class APITests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name).resolve()
        self.store = MemoryStore()
        self.token = "test-agent-token-without-real-credentials"
        self.jobs = Jobs(self.root / "profile", self.token, context_factory=self.context, dispatcher=dispatch)
        self.server = AgentServer(("127.0.0.1", 0), self.jobs)
        self.port = self.server.server_address[1]
        self.thread = threading.Thread(target=self.server.serve_forever, kwargs={"poll_interval": .01}, daemon=True)
        self.thread.start()

    def tearDown(self):
        if self.jobs.active:
            job = self.jobs.cancel(self.jobs.active)
            self.wait(job["id"])
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=3)
        self.temp.cleanup()

    def context(self, cancel=None, emit=None):
        return Context(self.root / "profile", cancel, emit=emit or (lambda _: None),
                       store=self.store, fixed_repo_id=FIXED_REPO_ID)

    def request(self, method, path, body=None, *, auth=True, headers=None, raw=None):
        connection = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        defaults = {"Content-Type": "application/json"}
        if auth:
            defaults["Authorization"] = "Bearer " + self.token
        defaults.update(headers or {})
        data = raw if raw is not None else json.dumps(body or {}).encode()
        connection.request(method, path, body=data if method == "POST" else None, headers=defaults)
        response = connection.getresponse()
        value = json.loads(response.read().decode())
        status = response.status
        connection.close()
        return status, value

    def submit(self, command, args=None, key=""):
        return self.request("POST", "/v1/jobs", {"command": command, "args": args or {}},
                            headers={"Idempotency-Key": key} if key else None)

    def wait(self, job_id):
        deadline = time.monotonic() + 10
        while time.monotonic() < deadline:
            row = self.jobs.snapshot(job_id)
            if row["status"] in TERMINAL and self.jobs.active != job_id:
                return row
            time.sleep(.01)
        self.fail("任务未结束")

    def success(self, command, args=None):
        status, job = self.submit(command, args)
        self.assertEqual(status, 202, job)
        result = self.wait(job["id"])
        self.assertEqual(result["status"], "succeeded", result)
        return result["result"]

    def folder(self, name, files):
        root = self.root / name
        for name, value in files.items():
            path = root / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(value, encoding="utf-8")
        root.mkdir(exist_ok=True)
        return root

    def bundle(self):
        before = self.folder("旧版", {"game.txt": "old", "Saves/player.sav": "keep", "obsolete.txt": "remove"})
        after = self.folder("新版", {"game.txt": "new", "added.txt": "new content", "Saves/player.sav": "keep"})
        comparison = self.success("scan", {"oldPath": str(before), "newPath": str(after)})
        artifact = self.success("pack", {"scanId": comparison["scanId"],
            "selectedPaths": [x["path"] for x in comparison["files"]], "baseVersion": "1.0.0", "version": "1.0.1",
            "notes": "API 隔离验证", "outputDir": str(self.root / "output"), "allowDelete": True})
        return before, after, artifact

    def test_authentication_and_origin_boundary(self):
        self.assertEqual(self.request("GET", "/v1/health", auth=False)[0], 401)
        self.assertEqual(self.request("GET", "/v1/health", headers={"Authorization": "Bearer wrong"})[0], 401)
        self.assertEqual(self.request("GET", "/v1/health", headers={"Origin": "https://example.com"})[0], 403)
        self.assertEqual(self.request("GET", "/v1/health", headers={"Host": "example.com"})[0], 403)
        status, value = self.request("GET", "/v1/health")
        self.assertEqual(status, 200)
        self.assertEqual(value["repoId"], FIXED_REPO_ID)
        self.assertEqual(self.request("GET", "/missing")[0], 404)
        with self.assertRaises(ValueError):
            AgentServer(("0.0.0.0", 0), self.jobs)

    def test_contract_and_invalid_requests(self):
        for body in ([], {"command": "run_shell"}, {"command": "api_token"},
                     {"command": "scan", "args": {}}, {"command": "scan", "args": {"oldPath": 1, "newPath": "x"}},
                     {"command": "history", "args": {"repoId": "different/repo"}},
                     {"command": "pack", "args": {"allowDelete": "false"}},
                     {"command": "verify_package", "args": {}},
                     {"command": "verify_package", "args": {"artifactId": "x", "packagePath": "y"}}):
            self.assertEqual(self.request("POST", "/v1/jobs", body)[0], 422, body)
        self.assertEqual(self.request("POST", "/v1/jobs", raw=b"bad-json")[0], 400)
        self.assertEqual(self.request("POST", "/v1/jobs", raw=b"{}", headers={"Content-Type": "text/plain"})[0], 400)
        self.assertEqual(self.request("POST", "/v1/jobs", raw=b"{}", headers={"Content-Length": str(17 * 1024**2)})[0], 413)
        self.assertEqual(self.request("GET", "/v1/jobs/" + "0" * 32)[0], 404)

    def test_job_progress_and_incremental_events(self):
        def action(ctx, command, args):
            for i in range(205):
                ctx.log(f"event {i}")
            return {"done": True}
        self.jobs.dispatcher = action
        _, row = self.submit("history")
        done = self.wait(row["id"])
        self.assertEqual(done["status"], "succeeded")
        self.assertEqual(done["lastEventSeq"], 205)
        self.assertEqual(len(done["events"]), 200)
        status, part = self.request("GET", f'/v1/jobs/{row["id"]}?after=203')
        self.assertEqual(status, 200)
        self.assertEqual([e["seq"] for e in part["events"]], [204, 205])
        self.assertEqual(self.request("GET", f'/v1/jobs/{row["id"]}?after=-1')[0], 400)
        listing = self.request("GET", "/v1/jobs")[1]["items"][0]
        self.assertNotIn("events", listing)
        self.assertNotIn("result", listing)

    def test_remote_mutations_dispatch_and_persistent_idempotency(self):
        calls = []
        def action(ctx, command, args):
            calls.append((command, args))
            return {"verified": True}
        with patch("worker.publish", side_effect=lambda ctx, args: action(ctx, "publish", args)), \
             patch("worker.repair_publication", side_effect=lambda ctx, args: action(ctx, "repair_publication", args)), \
             patch("worker.withdraw_official", side_effect=lambda ctx, args: action(ctx, "withdraw_official", args)):
            self.assertEqual(self.submit("publish", {"artifactId": "fixture"})[0], 400)
            self.assertEqual(self.submit("repair_publication", {"version": "8.62.7"})[0], 400)
            for name, args in (("publish", {"artifactId": "fixture"}),
                               ("repair_publication", {"version": "8.62.7"}),
                               ("withdraw_official", {"version": "1.0.1", "revision": "revision-from-preview"})):
                status, row = self.submit(name, args, name)
                self.assertEqual(status, 202)
                self.assertEqual(self.wait(row["id"])["status"], "succeeded")
                again = self.submit(name, args, name)[1]
                self.assertEqual(again["id"], row["id"])
                reloaded = Jobs(self.root / "profile", self.token, context_factory=self.context, dispatcher=dispatch)
                self.assertEqual(reloaded.submit({"command": name, "args": args}, name)["id"], row["id"])
            self.assertEqual(len(calls), 3)
            self.assertTrue(all(args["repoId"] == FIXED_REPO_ID for _, args in calls))
            self.assertEqual(self.submit("publish", {"artifactId": "different"}, "publish")[0], 409)

    def test_cancel_busy_and_shutdown(self):
        entered = threading.Event()
        def long_action(ctx, name, args):
            entered.set()
            while True:
                ctx.check_cancel()
                time.sleep(.01)
        self.jobs.dispatcher = long_action
        _, row = self.submit("history")
        self.assertTrue(entered.wait(2))
        self.assertEqual(self.submit("history")[0], 409)
        self.assertEqual(self.request("POST", "/v1/shutdown")[0], 409)
        self.assertEqual(self.request("POST", f'/v1/jobs/{row["id"]}/cancel')[0], 202)
        result = self.wait(row["id"])
        self.assertEqual(result["status"], "cancelled")
        self.assertTrue(result["cancelRequested"])

    def test_final_commit_finishes_despite_cancellation(self):
        entered, release = threading.Event(), threading.Event()
        def committing(ctx, name, args):
            ctx.can_cancel = False
            entered.set()
            release.wait(2)
            ctx.check_cancel()
            return {"committed": True}
        self.jobs.dispatcher = committing
        _, row = self.submit("publish", {"artifactId": "fixture"}, "commit-key")
        self.assertTrue(entered.wait(2))
        self.jobs.cancel(row["id"])
        release.set()
        self.assertEqual(self.wait(row["id"])["status"], "succeeded")

    def test_gui_operation_lock_is_shared(self):
        with operation_lock(self.root / "profile"):
            _, row = self.submit("save_settings", {"notes": "must not save"})
            result = self.wait(row["id"])
            self.assertEqual(result["status"], "failed")
        self.assertFalse((self.root / "profile/settings.json").exists())

    def test_secrets_not_persisted_in_results_events_or_errors(self):
        secret = 'fixture-token-"with-quote'
        self.store.set("auth", {"value": secret})
        def leaking(ctx, name, args):
            ctx.log(secret)
            ctx.progress("test", 100, path=secret)
            return {"values": [secret, self.token], "count": 123}
        self.jobs.dispatcher = leaking
        _, row = self.submit("history")
        result = self.wait(row["id"])
        self.assertEqual(result["result"]["values"], ["[已隐藏]", "[已隐藏]"])
        self.assertEqual(result["result"]["count"], 123)
        disk = (self.jobs.folder / (row["id"] + ".json")).read_text(encoding="utf-8")
        self.assertNotIn("fixture-token", disk)
        self.assertNotIn(self.token, disk)
        self.assertNotIn('"args"', disk)

    def test_bootstrap_can_load_readonly_while_another_operation_is_running(self):
        ctx = self.context()
        with operation_lock(ctx.root), patch("worker.recover") as recover, patch("worker.environment", return_value={}):
            result = bootstrap(ctx, {}, readonly=True)
        recover.assert_not_called()
        self.assertTrue(result["deferredRecovery"])
        self.assertEqual(result["settings"]["repoId"], FIXED_REPO_ID)
        self.assertFalse((ctx.root / "settings.json").exists())
        self.assertFalse((ctx.root / "received").exists())
        self.assertFalse(self.store.get("signing"))

    def test_real_scan_pack_verify_and_isolated_update_keep_original(self):
        before, after, artifact = self.bundle()
        original = {p.relative_to(before).as_posix(): hash_file(p) for p in before.rglob("*") if p.is_file()}
        verified = self.success("verify_package", {"artifactId": artifact["artifactId"]})
        self.assertTrue(verified["passed"])
        report = self.success("test_update", {"artifactId": artifact["artifactId"], "basePath": str(before)})
        self.assertTrue(report["passed"])
        self.assertEqual(report["version"], "1.0.1")
        target = Path(report["target"])
        self.assertEqual((target / "game.txt").read_text(), "new")
        self.assertEqual((target / "Saves/player.sav").read_text(), "keep")
        self.assertFalse((target / "obsolete.txt").exists())
        self.assertTrue((Path(report["testDirectory"]) / "report.json").is_file())
        self.assertEqual(original, {p.relative_to(before).as_posix(): hash_file(p) for p in before.rglob("*") if p.is_file()})

    def test_headless_pack_can_read_previous_and_increment_without_version_arguments(self):
        before = self.folder("auto-old", {"game.txt": "old"})
        after = self.folder("auto-new", {"game.txt": "new"})
        with patch("publishing.fetch_index", return_value={"latestVersion": "", "releases": []}), \
             patch("publishing.official_history", return_value=("8.62.4", [])):
            plan = self.success("release_versions")
            self.assertEqual(plan["previousVersion"], "8.62.4")
            diff = self.success("scan", {"oldPath": str(before), "newPath": str(after)})
            record = self.success("pack", {"scanId": diff["scanId"], "selectedPaths": ["game.txt"],
                "notes": "API auto versions", "outputDir": str(self.root / "auto-pack")})
        self.assertEqual((record["baseVersion"], record["version"]), ("8.62.4", "8.62.5"))

    def test_combined_api_persists_local_artifact_on_failure_and_retries_by_id(self):
        self.store.set("auth", {"kind": "gitToken", "value": "fixture-token"})
        old = self.folder("combined-old", {"a.txt": "old"})
        new = self.folder("combined-new", {"a.txt": "new"})
        diff = self.success("scan", {"oldPath": str(old), "newPath": str(new)})
        args = {"scanId": diff["scanId"], "selectedPaths": ["a.txt"], "baseVersion": "1.0.0", "version": "1.0.1",
                "notes": "combined API", "outputDir": str(self.root / "combined-output")}
        self.assertEqual(self.submit("pack_and_publish", args)[0], 400)
        self.assertEqual(self.submit("pack_and_publish", {"artifactId": "a" * 32, "scanId": "b" * 32}, "invalid")[0], 422)
        with patch("publishing.publish", side_effect=ValueError("network unavailable")):
            status, job = self.submit("pack_and_publish", args, "combined-first")
            self.assertEqual(status, 202)
            failed = self.wait(job["id"])
        self.assertEqual(failed["status"], "failed")
        artifact = next(event["value"] for event in failed["events"] if event["type"] == "artifact")
        self.assertTrue((Path(artifact["localDir"]) / "game-update.zip").is_file())
        self.assertIn(artifact["artifactId"], failed["error"]["message"])
        with patch("publishing.pack", side_effect=AssertionError("must not repack")), \
             patch("publishing.publish", return_value={**artifact, "status": "已发布"}):
            status, job = self.submit("pack_and_publish", {"artifactId": artifact["artifactId"]}, "combined-retry")
            done = self.wait(job["id"])
        self.assertEqual(done["status"], "succeeded")
        self.assertEqual(done["result"]["artifactId"], artifact["artifactId"])

    def test_wrong_baseline_and_corrupt_package_fail(self):
        before, _, artifact = self.bundle()
        (before / "game.txt").write_text("wrong")
        _, job = self.submit("test_update", {"artifactId": artifact["artifactId"], "basePath": str(before)})
        self.assertEqual(self.wait(job["id"])["status"], "failed")
        self.assertEqual((before / "game.txt").read_text(), "wrong")
        package = Path(artifact["localDir"]) / "game-update.zip"
        package.write_bytes(b"corrupt")
        _, job = self.submit("verify_package", {"artifactId": artifact["artifactId"]})
        self.assertEqual(self.wait(job["id"])["status"], "failed")

    def test_interrupted_task_is_not_replayed(self):
        row = {"id": "f" * 32, "status": "running", "command": "publish", "events": [], "createdAt": "old"}
        atomic_json(self.jobs.folder / (row["id"] + ".json"), row)
        jobs = Jobs(self.root / "profile", self.token, context_factory=self.context, dispatcher=dispatch)
        self.assertEqual(jobs.snapshot(row["id"])["status"], "interrupted")
        self.assertIsNone(jobs.active)

    def test_openapi_uses_the_same_command_contract(self):
        document = self.request("GET", "/v1/openapi.json")[1]
        self.assertEqual(document["openapi"], "3.1.0")
        schemas = document["paths"]["/v1/jobs"]["post"]["requestBody"]["content"]["application/json"]["schema"]["oneOf"]
        self.assertEqual({x["properties"]["command"]["enum"][0] for x in schemas}, set(COMMANDS))
        self.assertNotIn("api_token", self.request("GET", "/v1/commands")[1]["commands"])

    def test_autostart_reuses_running_service(self):
        status = {"running": True, "port": 1440, "activeJob": "existing-task"}
        with patch("agent_api.api_status", return_value=status), patch("agent_api.api_start") as start:
            self.assertEqual(autostart_api(self.context()), {"agentAPI": status})
        start.assert_not_called()

    def test_autostart_restores_last_port(self):
        status = {"running": True, "port": 1440}
        with patch("agent_api.api_status", return_value={"running": False, "port": 1440}), \
             patch("agent_api.api_start", return_value=status) as start:
            self.assertEqual(autostart_api(self.context()), {"agentAPI": status})
        self.assertEqual(start.call_args.args[1], {})

    def test_autostart_failure_does_not_abort_bootstrap(self):
        with patch("agent_api.api_status", side_effect=ValueError("端口已占用")):
            self.assertEqual(autostart_api(self.context()), {"apiStartupError": "端口已占用"})

    def test_headless_cli_start_uses_last_port_and_returns_json(self):
        with patch("agent_api.Context", return_value=self.context()), \
             patch("agent_api.api_status", return_value={"port": 1441}), \
             patch("agent_api.api_start", return_value={"running": True, "port": 1441}) as start, \
             patch("sys.stdout", new_callable=io.StringIO) as output:
            code = cli(["--api-start", "--data-dir", str(self.root)])
        self.assertEqual(code, 0)
        self.assertTrue(json.loads(output.getvalue())["running"])
        self.assertEqual(start.call_args.args[1], {})

    def test_headless_cli_failure_has_structured_error(self):
        with patch("agent_api.Context", return_value=self.context()), \
             patch("agent_api.api_stop", side_effect=ValueError("任务正在运行")), \
             patch("sys.stdout", new_callable=io.StringIO) as output:
            code = cli(["--api-stop", "--data-dir", str(self.root)])
        self.assertEqual(code, 1)
        self.assertEqual(json.loads(output.getvalue())["error"]["message"], "任务正在运行")

    def test_client_ensures_headless_service_and_keeps_token_in_memory(self):
        spec = importlib.util.spec_from_file_location("agent_client", ROOT / "scripts/agent-api-client.py")
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        engine = self.root / "studio-engine.exe"
        engine.write_bytes(b"test-only")
        result = Mock(returncode=0, stdout=json.dumps({"running": True, "baseUrl": "http://127.0.0.1:1441", "token": self.token}).encode())
        with patch.object(module.subprocess, "run", return_value=result) as run, \
             patch.object(module.WorkshopAPI, "request", return_value={"status": "ok"}) as health:
            api = module.WorkshopAPI.ensure_service(engine, self.root, port=1441)
        self.assertEqual(api.token, self.token)
        self.assertIn("--api-start", run.call_args.args[0])
        self.assertIn("--show-token", run.call_args.args[0])
        self.assertNotIn(self.token, " ".join(run.call_args.args[0]))
        health.assert_called_once_with("GET", "/v1/health")

    def test_status_restores_missing_or_stale_metadata_using_authenticated_profile(self):
        ctx = self.context()
        ctx.store.set("agent_api", {"token": self.token})
        folder = ctx.root / "agent-api"
        atomic_json(folder / "port.json", {"port": 1451})
        for metadata in (None, {"port": 1451, "instanceId": "stale"}):
            (folder / "server.json").unlink(missing_ok=True)
            if metadata:
                atomic_json(folder / "server.json", metadata)
            health = {"profileId": profile_id(ctx.root), "instanceId": "live-instance", "startedAt": "now", "activeJob": "work"}
            with patch("agent_api.local_request", return_value=health):
                status = api_status(ctx)
            self.assertTrue(status["running"])
            self.assertEqual(status["port"], 1451)
            self.assertEqual(json.loads((folder / "server.json").read_text())["instanceId"], "live-instance")

    def test_status_does_not_adopt_another_profile(self):
        ctx = self.context()
        ctx.store.set("agent_api", {"token": self.token})
        health = {"profileId": "other-profile", "instanceId": "other-instance", "startedAt": "now"}
        with patch("agent_api.local_request", return_value=health):
            self.assertFalse(api_status(ctx)["running"])

    def test_auto_bind_skips_occupied_ports_and_keeps_listener_exclusive(self):
        with socket.socket() as listener:
            listener.bind(("127.0.0.1", 0))
            listener.listen()
            port = listener.getsockname()[1]
            with bind_server(self.jobs, port, automatic=True) as server:
                self.assertNotEqual(server.server_address[1], port)
                with self.assertRaises(OSError):
                    AgentServer(server.server_address, self.jobs)
            with self.assertRaisesRegex(ValueError, "省略 --port"):
                bind_server(self.jobs, port, automatic=False)

    def test_auto_bind_uses_saved_preferred_port_and_preserves_unexpected_errors(self):
        with socket.socket() as reservation:
            reservation.bind(("127.0.0.1", 0))
            available = reservation.getsockname()[1]
        with bind_server(self.jobs, available, automatic=True) as server:
            self.assertEqual(server.server_address[1], available)
        with patch("agent_api.AgentServer", side_effect=OSError(errno.EIO, "disk error")), self.assertRaises(OSError):
            bind_server(self.jobs, available, automatic=True)

    def test_reserved_ports_are_skipped_and_exhaustion_is_explicit(self):
        marker = Mock()
        with patch("agent_api.AgentServer", side_effect=[PermissionError(errno.EACCES, "reserved"), marker]) as create:
            self.assertIs(bind_server(self.jobs, DEFAULT_PORT, automatic=True), marker)
        self.assertEqual(create.call_args_list[1].args[0][1], DEFAULT_PORT + 1)
        with patch("agent_api.AgentServer", side_effect=OSError(errno.EADDRINUSE, "busy")), self.assertRaisesRegex(ValueError, "全部被占用"):
            bind_server(self.jobs, DEFAULT_PORT, automatic=True)

    def test_losing_child_exit_does_not_override_healthy_existing_service(self):
        ctx = self.context()
        status = {"running": True, "port": 1452}
        with patch("agent_api.api_status", side_effect=[{"running": False}, status]), \
             patch("agent_api.subprocess.Popen") as spawn:
            spawn.return_value.poll.return_value = 1
            self.assertEqual(api_start(ctx, {}), status)
        self.assertIn("--auto-port", spawn.call_args.args[0])

    def test_child_failure_reports_real_diagnostic_instead_of_guessing_port_conflict(self):
        ctx = self.context()
        def failed_process(*args, **kwargs):
            atomic_json(ctx.root / "agent-api/startup-error.json", {"message": "fixture startup failure"})
            return Mock(poll=Mock(return_value=1), returncode=1)
        with patch("agent_api.api_status", return_value={"running": False}), \
             patch("agent_api.subprocess.Popen", side_effect=failed_process), self.assertRaisesRegex(ValueError, "fixture startup failure"):
            api_start(ctx, {})


if __name__ == "__main__":
    unittest.main(verbosity=2)
