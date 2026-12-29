"""Готовит приложение к публикации: ставит номер версии и список файлов в sw.js.
Запуск из папки проекта:  python tools/release.py"""
import datetime, hashlib, json, pathlib, re

app = pathlib.Path(__file__).resolve().parent.parent / "app"
files = sorted(p for p in app.rglob("*") if p.is_file() and p.name != "sw.js" and not p.name.startswith("."))
digest = hashlib.sha256()
for p in files:
    digest.update(p.relative_to(app).as_posix().encode() + b"\0" + p.read_bytes())
sw = app / "sw.js"
text = sw.read_text("utf-8")
# В отпечаток входит и сам sw.js, но без строк, которые мы сюда же и вписываем.
digest.update(re.sub(r"const (VERSION|FILES) = .*?;", "", text, flags=re.S).encode())
version = f"{datetime.date.today():%Y.%m.%d}-{digest.hexdigest()[:6]}"
urls = ["./"] + [p.relative_to(app).as_posix() for p in files if p.name != "index.html"]

old = re.search(r"const VERSION = '([^']*)'", text).group(1)
if old.split("-")[-1] == digest.hexdigest()[:6]:
    print("Изменений нет, версия", old)
else:
    text = re.sub(r"const VERSION = '[^']*';", f"const VERSION = '{version}';", text)
    text = re.sub(r"const FILES = \[.*?\];", lambda _: "const FILES = " + json.dumps(urls) + ";", text, flags=re.S)
    sw.write_text(text, "utf-8", newline="\n")
    print("Готово, версия", version, "| файлов:", len(urls))
