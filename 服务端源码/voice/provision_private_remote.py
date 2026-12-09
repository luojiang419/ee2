"""在115服务器执行：只绑定专用空闲端口，证书密钥和API密钥不输出。"""
from pathlib import Path
import socket, subprocess, secrets, pwd

BASE=Path('/opt/ee2x/voice')
def command(*args):subprocess.run(args,check=True)
def put(path,text,mode=0o644):
    p=Path(path);p.parent.mkdir(parents=True,exist_ok=True);p.write_text(text);p.chmod(mode)

for kind,ports in [(socket.SOCK_STREAM,[9444,7880,7881]),(socket.SOCK_DGRAM,[7882,3478])]:
    for port in ports:
        sock=socket.socket(socket.AF_INET,kind)
        try:sock.bind(('0.0.0.0',port))
        except OSError:raise RuntimeError(f'端口{port}已占用，停止部署，不结束原进程')
        finally:sock.close()
try:pwd.getpwnam('ee2x-voice')
except KeyError:command('useradd','--system','--no-create-home','--shell','/usr/sbin/nologin','ee2x-voice')
BASE.chmod(0o755)
command('install','-d','-m','750','-o','root','-g','ee2x-voice',str(BASE/'tls'))
command('install','-d','-m','755',str(BASE/'proxy'))
env=Path('/etc/ee2x-voice.env');values={}
if env.exists():
    for line in env.read_text().splitlines():
        if '=' in line:
            key,value=line.split('=',1);values[key]=value.strip('"')
key=values.get('EE2X_VOICE_API_KEY') or 'voice_'+secrets.token_hex(12)
secret=values.get('EE2X_VOICE_API_SECRET') or secrets.token_urlsafe(48)
put(env,'EE2X_VOICE_URL=wss://115.231.35.105:9444\nEE2X_VOICE_INTERNAL_URL=http://127.0.0.1:7880\nEE2X_VOICE_REQUIRED_TRANSPORT=pinned-v1\nEE2X_VOICE_API_KEY='+key+'\nEE2X_VOICE_API_SECRET='+secret+'\nLIVEKIT_KEYS="'+key+': '+secret+'"\n',0o600)
command('install','-m','644',str(BASE/'pki/fullchain.pem'),str(BASE/'tls/fullchain.pem'))
command('install','-m','640','-o','root','-g','ee2x-voice',str(BASE/'pki/server.key'),str(BASE/'tls/privkey.pem'))
put(BASE/'livekit.yaml','''port: 7880
bind_addresses: ["0.0.0.0"]
rtc:
  tcp_port: 7881
  udp_port: 7882
  use_external_ip: false
room:
  empty_timeout: 60
  max_participants: 64
turn:
  enabled: true
  domain: "115.231.35.105"
  udp_port: 3478
logging:
  level: warn
''')
put('/etc/systemd/system/ee2x-voice.service','''[Unit]
Description=EE2X team voice media
After=network-online.target ee2x-voice-ports.service
Wants=network-online.target
[Service]
Type=simple
User=ee2x-voice
Group=ee2x-voice
EnvironmentFile=/etc/ee2x-voice.env
ExecStart=/opt/ee2x/voice/bin/livekit-server --config /opt/ee2x/voice/livekit.yaml --node-ip 115.231.35.105
Restart=on-failure
RestartSec=2
LimitNOFILE=65536
NoNewPrivileges=true
PrivateTmp=true
ProtectHome=true
ProtectSystem=strict
[Install]
WantedBy=multi-user.target
''')
put(BASE/'proxy/nginx.conf','''worker_processes 1;
pid /run/ee2x-voice-proxy/nginx.pid;
error_log stderr crit;
events { worker_connections 1024; }
http {
 access_log off;
 client_body_temp_path /run/ee2x-voice-proxy/body;
 proxy_temp_path /run/ee2x-voice-proxy/proxy;
 fastcgi_temp_path /run/ee2x-voice-proxy/fastcgi;
 uwsgi_temp_path /run/ee2x-voice-proxy/uwsgi;
 scgi_temp_path /run/ee2x-voice-proxy/scgi;
 server {
  listen 9444 ssl;
  server_name 115.231.35.105;
  ssl_certificate /opt/ee2x/voice/tls/fullchain.pem;
  ssl_certificate_key /opt/ee2x/voice/tls/privkey.pem;
  ssl_protocols TLSv1.2 TLSv1.3;
  location = /api/voice/session {
   proxy_pass http://127.0.0.1:3001;
   proxy_http_version 1.1;
   proxy_set_header Host $host;
   proxy_set_header X-Real-IP $remote_addr;
  }
  location / {
   proxy_pass http://127.0.0.1:7880;
   proxy_http_version 1.1;
   proxy_set_header Upgrade $http_upgrade;
   proxy_set_header Connection "upgrade";
   proxy_set_header Host $host;
   proxy_buffering off;
   proxy_read_timeout 90s;
  }
 }
}
''')
put('/etc/systemd/system/ee2x-voice-proxy.service','''[Unit]
Description=EE2X dedicated voice TLS proxy on 9444
After=ee2x-voice.service
[Service]
Type=simple
User=ee2x-voice
Group=ee2x-voice
RuntimeDirectory=ee2x-voice-proxy
ExecStart=/usr/sbin/nginx -p /opt/ee2x/voice/proxy/ -c /opt/ee2x/voice/proxy/nginx.conf -g "daemon off;"
ExecReload=/bin/kill -HUP $MAINPID
Restart=on-failure
RestartSec=2
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
[Install]
WantedBy=multi-user.target
''')
put('/etc/systemd/system/ee2x-voice-ports.service','''[Unit]
Description=EE2X voice private control port
Before=ee2x-voice.service
[Service]
Type=oneshot
ExecStart=/bin/sh -c 'iptables -C INPUT ! -i lo -p tcp --dport 7880 -j REJECT 2>/dev/null || iptables -I INPUT ! -i lo -p tcp --dport 7880 -j REJECT'
RemainAfterExit=yes
[Install]
WantedBy=multi-user.target
''')
put(BASE/'renew-private-leaf.sh','''#!/bin/sh
set -eu
cd /opt/ee2x/voice/pki
if openssl x509 -checkend 2592000 -noout -in server.crt; then exit 0; fi
openssl req -new -newkey rsa:2048 -nodes -keyout server.next.key -out server.next.csr -subj /CN=115.231.35.105
openssl x509 -req -in server.next.csr -CA ca.crt -CAkey ca.key -CAserial ca.srl -out server.next.crt -days 365 -sha256 -extfile server.ext
openssl verify -CAfile ca.crt -verify_ip 115.231.35.105 server.next.crt
mv server.next.key server.key
mv server.next.crt server.crt
cat server.crt ca.crt > fullchain.pem
chmod 600 server.key
install -m 644 fullchain.pem ../tls/fullchain.pem
install -m 640 -o root -g ee2x-voice server.key ../tls/privkey.pem
systemctl reload ee2x-voice-proxy.service
''',0o700)
put('/etc/systemd/system/ee2x-voice-cert-renew.service','''[Unit]
Description=Renew EE2X dedicated voice leaf certificate
[Service]
Type=oneshot
ExecStart=/opt/ee2x/voice/renew-private-leaf.sh
''')
put('/etc/systemd/system/ee2x-voice-cert-renew.timer','''[Unit]
Description=EE2X dedicated voice certificate check
[Timer]
OnCalendar=*-*-* 03:17:00 Asia/Shanghai
Persistent=true
RandomizedDelaySec=300
[Install]
WantedBy=timers.target
''')
command('systemctl','daemon-reload')
command('systemctl','enable','--now','ee2x-voice-ports.service','ee2x-voice.service','ee2x-voice-proxy.service','ee2x-voice-cert-renew.timer')
command('systemctl','is-active','ee2x-voice.service','ee2x-voice-proxy.service')
print('独立语音服务已启动；未修改原有Nginx/OpenResty监听和配置')
