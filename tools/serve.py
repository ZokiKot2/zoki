"""Запускает ZOKI на этом компьютере и в домашней сети.
Запуск из папки проекта:  python tools/serve.py"""
import functools, http.server, pathlib, socket, sys, webbrowser

args = [a for a in sys.argv[1:] if a.isdigit()]
PORT = int(args[0]) if args else 8080
ROOT = pathlib.Path(__file__).resolve().parent.parent / "app"

class Server(http.server.ThreadingHTTPServer):
    request_queue_size = 128  # браузер просит все файлы разом

class Handler(http.server.SimpleHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    timeout = 30
    # Windows иногда подсовывает неверные типы файлов, поэтому задаём их явно.
    extensions_map = {"": "application/octet-stream", ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
                      ".css": "text/css; charset=utf-8", ".png": "image/png", ".webmanifest": "application/manifest+json"}
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()
    def list_directory(self, path):
        self.send_error(404)
    def log_message(self, *args):
        pass

def lan():
    try:
        ips = socket.gethostbyname_ex(socket.gethostname())[2]
    except OSError:
        ips = []
    return [ip for ip in ips if ip.startswith(("192.168.", "10.", "172."))]

server = Server(("0.0.0.0", PORT), functools.partial(Handler, directory=str(ROOT)))
print(f"На этом компьютере:  http://localhost:{PORT}")
for ip in lan():
    print(f"На айпаде (тот же Wi-Fi):  http://{ip}:{PORT}")
print("Остановить: закрой это окно", flush=True)
if "--open" in sys.argv:
    webbrowser.open(f"http://localhost:{PORT}")
try:
    server.serve_forever()
except KeyboardInterrupt:
    pass
