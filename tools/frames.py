"""Сжимает кадры ролика в один zip для раздела «Правки» в ZOKI. Исходные кадры не меняет.
Запуск:  python tools/frames.py "<папка с кадрами или папка ролика>" ["<ещё папка>" …]
Готовые файлы кладёт на рабочий стол, в папку «ZOKI правки»."""
import ast, io, json, pathlib, re, sys, zipfile
from PIL import Image

OUT = pathlib.Path.home() / "Desktop" / "ZOKI правки"
SIDE, QUALITY = 1920, 90
natural = lambda p: [int(x) if x.isdigit() else x.lower() for x in re.split(r"(\d+)", p.name)]

def times(roll, num):
    """Время и фраза каждого кадра, если рядом есть нарезка и «обзор.py» со списком сцен. Если нет — просто без подписей."""
    try:
        code = (roll.parent / "обзор.py").read_text("utf-8")
        table = next(ast.literal_eval(n) for n in ast.walk(ast.parse(code)) if isinstance(n, ast.Dict) and n.keys and all(isinstance(k, ast.Constant) for k in n.keys) and num in [k.value for k in n.keys])[num]
        texts, by = json.loads((roll / "нарезка/нарезка.json").read_text("utf-8"))["texts"], {}
        extra = 3 if num == "14" else 0  # у ролика 14 первые куски записаны отдельно
        for i, o in enumerate(texts):
            by.setdefault(("X" if i < extra else "") + str(o["k"]), o)
        out = {}
        for row in table.split("|"):
            name, key = row.split()
            key, _, add = key.partition("+")
            out[name] = (round(by[key]["t"] + float(add or 0), 1), by[key]["text"].strip())
        return out
    except Exception as e:
        print("  без таймкодов: рядом нет списка сцен" if isinstance(e, FileNotFoundError) else f"  без таймкодов: {type(e).__name__} {e}")
        return {}

def pack(folder):
    folder = pathlib.Path(folder).resolve()
    if (folder / "кадры").is_dir():
        folder = folder / "кадры"
    roll = folder.parent if folder.name.startswith("кадры") else folder
    files = [p for p in folder.iterdir() if p.suffix.lower() in (".png", ".jpg", ".jpeg", ".webp") and not p.name.startswith("обзор")]
    if not files:
        return print("Нет картинок:", folder)
    num = re.search(r"\d+", roll.name)
    about = times(roll, num[0]) if num and folder.name == "кадры" else {}
    files.sort(key=lambda p: (about.get(p.stem.split("_")[0], (1e9,))[0], natural(p)))
    name = roll.name[:1].upper() + roll.name[1:] + ("" if folder.name == "кадры" or folder == roll else f", {folder.name}")
    OUT.mkdir(exist_ok=True)
    target, frames = OUT / f"Кадры - {name}.zip", []
    with zipfile.ZipFile(target, "w", zipfile.ZIP_STORED) as z:
        for p in files:
            im = Image.open(p).convert("RGB")
            im.thumbnail((SIDE, SIDE), Image.LANCZOS)
            buf = io.BytesIO()
            im.save(buf, "JPEG", quality=QUALITY, subsampling=0)
            t, say = about.get(p.stem.split("_")[0], (None, ""))
            frames.append({"file": p.stem + ".jpg", "source": p.name, "time": t, "say": say})
            z.writestr(p.stem + ".jpg", buf.getvalue())
        z.writestr("zoki.json", json.dumps({"v": 1, "name": name, "frames": frames}, ensure_ascii=False, indent=1))
    print(f"{target}\n  кадров {len(files)}, с таймкодом {sum(f['time'] is not None for f in frames)}, было {sum(p.stat().st_size for p in files)/1e6:.0f} МБ, стало {target.stat().st_size/1e6:.0f} МБ")

if len(sys.argv) < 2:
    print("Перетащи папку с кадрами на файл «Кадры на айпад».")
for a in sys.argv[1:]:
    pack(a)
