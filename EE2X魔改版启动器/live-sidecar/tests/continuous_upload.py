"""先 cargo build --release，再在 Windows 上运行此测试。使用临时探针和本机接收端。"""
import gzip
import json
import shutil
import subprocess
import tempfile
import threading
import time
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

WORKER = Path(__file__).resolve().parents[1] / 'target/release/live_sidecar.exe'
ROUND = 'a' * 64
PROBE = """param($GameRoot,$GamePid,[switch]$IncludeUnits)
$file = Join-Path $GameRoot 'counter'
$n = if (Test-Path $file) { 1 + [int](Get-Content $file) } else { 1 }
Set-Content $file $n
Add-Content (Join-Path $GameRoot 'times') ([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds())
@{matchId='%s'; gameSeconds=$n; phase=$(if($n -ge 15){'endgame'}else{'playing'})} | ConvertTo-Json -Compress
""" % ROUND


class UploadTest(unittest.TestCase):
    def test_slow_ack_and_five_renewals(self):
        frames = []

        class Receiver(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def reply(self, body):
                data = json.dumps(body).encode()
                self.send_response(200)
                self.send_header('Content-Length', str(len(data)))
                self.end_headers()
                self.wfile.write(data)

            def do_GET(self):
                self.reply({'nextSequence': 1})

            def do_POST(self):
                if self.path == '/api/close':
                    self.reply({})
                    return
                if not frames:
                    time.sleep(8)
                packet = json.loads(gzip.decompress(self.rfile.read(int(self.headers['Content-Length']))))
                frames.append((self.headers['Authorization'], packet['sequence'], packet['phase']))
                self.reply({'accepted': True, 'sequence': packet['sequence']})

        with ThreadingHTTPServer(('127.0.0.1', 0), Receiver) as server, tempfile.TemporaryDirectory() as tmp:
            threading.Thread(target=server.serve_forever, daemon=True).start()
            root = Path(tmp)
            probe = root / 'probe.ps1'
            probe.write_text(PROBE, encoding='utf8')
            config = dict(roundId=ROUND, localMatchId=ROUND, ticket='initial', gamePid=123,
                          gameRoot=tmp, probeScript=str(probe), pwshPath=shutil.which('pwsh'),
                          spoolDirectory=str(root / 'outbox'), expiresAtMs=int(time.time()*1000)+4800,
                          receiverUrl=f'http://127.0.0.1:{server.server_port}')
            with subprocess.Popen([WORKER], stdin=subprocess.PIPE, text=True) as worker:
                def send(message):
                    worker.stdin.write(json.dumps(message) + '\n')
                    worker.stdin.flush()

                try:
                    send(config)
                    for i in range(5):
                        time.sleep(8)
                        self.assertIsNone(worker.poll())
                        if i == 0:
                            self.assertGreaterEqual(int((root / 'counter').read_text()), 3)
                        send(dict(ticket=f'next{i}', expiresAtMs=int(time.time()*1000)+9000))
                    self.assertEqual(worker.wait(timeout=25), 0)
                finally:
                    if worker.poll() is None:
                        worker.kill()
                    server.shutdown()
            times = list(map(int, (root / 'times').read_text().splitlines()))
            self.assertEqual(len(times), 15)
            self.assertLess(max(b-a for a,b in zip(times,times[1:])), 6000)
            self.assertEqual([seq for _,seq,_ in frames], list(range(1,16)))
            self.assertEqual(frames[-1][2], 'endgame')
            for i in range(5):
                self.assertIn(f'Bearer next{i}', [auth for auth,_,_ in frames])


if __name__ == '__main__':
    unittest.main()
