# Собирает public/sign/vocab.json и образцы жестов (полоски из 16 кадров) из видео Slovo.
import json, os, sys, cv2, numpy as np
from vocab import BASIC, load_labels
OUT = sys.argv[1]
os.makedirs(os.path.join(OUT, 'samples'), exist_ok=True)
labels = load_labels()
idx = {l: i for i, l in enumerate(labels)}
meta = json.load(open('slovo/meta.json', encoding='utf-8'))
res = np.load('slovo/probs-squash.npy', allow_pickle=True)
score = {r['id']: float(r['probs'][:, idx[r['label']]].max()) for r in res if r['kind'] == 'basic'}
FW, FH, N = 96, 128, 16

def sprite(vid, dst):
    c = cv2.VideoCapture(f'slovo/video/{vid}.mp4'); fr = []
    while True:
        ok, f = c.read()
        if not ok: break
        fr.append(f)
    if len(fr) < 8: return False
    pick = [fr[int(round(i * (len(fr) - 1) / (N - 1)))] for i in range(N)]
    tiles = []
    for f in pick:
        h, w = f.shape[:2]
        if w / h > 3 / 4:   # шире 3:4 — обрезаем бока
            cw = int(h * 3 / 4); x = (w - cw) // 2; f = f[:, x:x + cw]
        else:               # уже 3:4 — обрезаем по высоте, чуть выше середины (голова в кадре)
            ch = int(w * 4 / 3); y = int((h - ch) * 0.35); f = f[y:y + ch]
        tiles.append(cv2.resize(f, (FW, FH), interpolation=cv2.INTER_AREA))
    cv2.imwrite(dst, np.concatenate(tiles, axis=1), [cv2.IMWRITE_JPEG_QUALITY, 72, cv2.IMWRITE_JPEG_PROGRESSIVE, 1])
    return True

words = []; total = 0
for i, (label, word, cat) in enumerate(BASIC):
    clips = [m for m in meta if m['kind'] == 'basic' and m['label'] == label]
    # лучший пример: модель узнаёт его увереннее всего, вертикальное видео
    clips.sort(key=lambda m: (-(score.get(m['id'], -1)), m['w'] > m['h']))
    sample = None
    for m in clips:
        name = f'w{i:02d}.jpg'
        if sprite(m['id'], os.path.join(OUT, 'samples', name)):
            sample = name; total += os.path.getsize(os.path.join(OUT, 'samples', name)); break
    words.append({'label': label, 'word': word, 'cat': cat, 'sample': sample})
cats = []
for _, _, c in BASIC:
    if c not in cats: cats.append(c)
json.dump({
    'model': 'easy_sign S3D (ai-forever), 1598 жестов РЖЯ, CC BY-SA 4.0',
    'samples': 'Кадры из набора Slovo (SberDevices), лицензия Slovo: https://github.com/hukenovs/slovo/blob/master/license/en_us.pdf',
    'categories': cats, 'words': words,
}, open(os.path.join(OUT, 'vocab.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print('words', len(words), 'with samples', sum(1 for w in words if w['sample']), 'bytes', total)
