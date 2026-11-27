"""Сборка страниц хаба: web/ → data/ (то, что заливается в ESP32 через Upload Filesystem Image).

Подставляет данные предприятий (web/ent.json) в движок правил и сжимает каждый файл gzip:
в памяти ESP32 лежат только .gz (в 3–4 раза меньше), хаб отдаёт их браузеру как есть,
браузер распаковывает сам. Папка data/ перед сборкой очищается — лишнего в ней не останется.
Запуск из папки hub:
    python tools/build_web.py                 — в data/ для ESP32
    python tools/build_web.py build --raw     — несжатые файлы в build/ (для автотестов движка)
"""
import gzip, json, os, sys
HUB = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WEB = os.path.join(HUB, 'web')
args = [x for x in sys.argv[1:] if not x.startswith('--')]
RAW = '--raw' in sys.argv
OUT = args[0] if args else os.path.join(HUB, 'data')
ent = json.load(open(os.path.join(WEB, 'ent.json'), encoding='utf-8'))
os.makedirs(OUT, exist_ok=True)
for f in os.listdir(OUT):                       # чистим: всё в data/ — только результат сборки
    p = os.path.join(OUT, f)
    if os.path.isfile(p):
        os.remove(p)
    else:
        print('  ! в data/ есть папка', f, '— удалите её вручную, она займёт место в памяти ESP32')
raw = total = 0
for f in sorted(os.listdir(WEB)):
    if not f.endswith(('.html', '.js', '.css')):
        continue
    data = open(os.path.join(WEB, f), encoding='utf-8').read()
    if f == 'engine.js':
        data = data.replace('__ENT__', json.dumps(ent, ensure_ascii=False))
        assert '__ENT__' not in data
    b = data.encode('utf-8')
    z = b if RAW else gzip.compress(b, compresslevel=9, mtime=0)
    open(os.path.join(OUT, f if RAW else f + '.gz'), 'wb').write(z)
    raw += len(b); total += len(z)
print(f'собрано в {os.path.abspath(OUT)}: {len(os.listdir(OUT))} файлов, {raw // 1024} КБ → сжато {total // 1024} КБ (раздел памяти под страницы — 128 КБ)')
