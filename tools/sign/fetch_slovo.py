# Запускать из папки для данных. Скачивает из slovo.zip (16 ГБ) только нужные видео: базовые слова (все записи) + «чужие» примеры для проверки ложных срабатываний.
import csv, json, os, random, struct, sys, time, urllib.request, zlib
from concurrent.futures import ThreadPoolExecutor
from remotezip import open_zip
from vocab import BASIC, SLOVO_ALIAS
URL = 'https://rndml-team-cv.obs.ru-moscow-1.hc.sbercloud.ru/datasets/slovo/slovo.zip'
OUT = 'slovo/video'
os.makedirs(OUT, exist_ok=True)
limit = int(sys.argv[1]) if len(sys.argv) > 1 else 10**9

def norm(t):
    if len(t) == 1 and t.isupper(): return '#' + t  # буква дактиля, не местоимение
    t = t.lower(); return SLOVO_ALIAS.get(t, t)

z = open_zip(URL)
if not os.path.exists('slovo/annotations.csv'):  # подписи к видео: id → слово, человек, обучение/проверка
    open('slovo/annotations.csv', 'wb').write(z.read('annotations.csv'))
rows = list(csv.DictReader(open('slovo/annotations.csv', encoding='utf-8'), delimiter='\t'))
basic = {b[0] for b in BASIC}
pick = []
for r in rows:
    lbl = norm(r['text'])
    if lbl in basic: pick.append((r, lbl, 'basic'))
random.seed(7)
others = sorted({norm(r['text']) for r in rows} - basic - {'no_event'})
neg_words = set(random.sample(others, 150))
seen = {}
for r in rows:
    lbl = norm(r['text'])
    if r['train'] == 'False' and (lbl == 'no_event' or (lbl in neg_words and seen.get(lbl, 0) < 2)):
        seen[lbl] = seen.get(lbl, 0) + 1
        pick.append((r, lbl, 'neg'))
pick = pick[:limit]
infos ={i.filename: i for i in z.infolist()}
meta = []

def fetch(item):
    r, lbl, kind = item
    name = ('train/' if r['train'] == 'True' else 'test/') + r['attachment_id'] + '.mp4'
    dst = os.path.join(OUT, r['attachment_id'] + '.mp4')
    info = infos[name]
    if not os.path.exists(dst):
        span = 30 + len(info.filename.encode()) + 1024 + info.compress_size
        req = urllib.request.Request(URL, headers={'Range': f'bytes={info.header_offset}-{info.header_offset + span}'})
        for a in range(4):
            try: raw = urllib.request.urlopen(req, timeout=120).read(); break
            except Exception:
                if a == 3: raise
                time.sleep(2)
        n, m = struct.unpack('<HH', raw[26:30])
        data = raw[30 + n + m: 30 + n + m + info.compress_size]
        if info.compress_type == 8: data = zlib.decompressobj(-15).decompress(data)
        assert len(data) == info.file_size, (name, len(data), info.file_size)
        open(dst, 'wb').write(data)
    return {'id': r['attachment_id'], 'label': lbl, 'kind': kind, 'user': r['user_id'], 'split': 'train' if r['train'] == 'True' else 'test',
            'h': int(r['height']), 'w': int(r['width']), 'frames': float(r['length'])}

t0 = time.time()
with ThreadPoolExecutor(8) as ex:
    for i, m in enumerate(ex.map(fetch, pick)):
        meta.append(m)
        if i % 100 == 0: print(i, len(pick), f'{time.time() - t0:.0f}s', flush=True)
json.dump(meta, open('slovo/meta.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
print('done', len(meta), f'{time.time() - t0:.0f}s')
