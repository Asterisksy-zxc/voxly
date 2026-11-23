# Проверка easy_sign на видео Slovo: какой вариант подготовки кадров даёт лучшую точность.
import json, sys, time, cv2, numpy as np, onnxruntime as ort
from vocab import BASIC, load_labels
MODEL = sys.argv[1]; MODE = sys.argv[2]  # variants | full | landscape
labels = load_labels()
idx = {l: i for i, l in enumerate(labels)}
NO = idx['no']
basic_ids = np.array([idx[b[0]] for b in BASIC])
so = ort.SessionOptions(); so.intra_op_num_threads = 8
sess = ort.InferenceSession(MODEL, so, providers=['CPUExecutionProvider'])
inp = sess.get_inputs()[0].name
meta = json.load(open('slovo/meta.json', encoding='utf-8'))

def frames_of(vid):
    c = cv2.VideoCapture(f'slovo/video/{vid}.mp4'); out = []
    while True:
        ok, f = c.read()
        if not ok: break
        out.append(f)
    return out

def prep(f, variant):
    h, w = f.shape[:2]
    if 'crop' in variant:      # квадрат по центру
        s = min(h, w); y, x = (h - s) // 2, (w - s) // 2; f = f[y:y + s, x:x + s]
    elif 'pad' in variant:     # дополнить до квадрата чёрным
        s = max(h, w); canvas = np.zeros((s, s, 3), np.uint8); y, x = (s - h) // 2, (s - w) // 2; canvas[y:y + h, x:x + w] = f; f = canvas
    elif 'por' in variant:     # вырезать вертикальный кусок 3:4 (как с веб-камеры), затем сжать
        if w > h * 3 / 4: nw = int(h * 3 / 4); x = (w - nw) // 2; f = f[:, x:x + nw]
    f = cv2.resize(f, (224, 224), interpolation=cv2.INTER_AREA)
    if 'bgr' not in variant: f = f[:, :, ::-1]
    return f

def softmax(z): z = z - z.max(); e = np.exp(z); return e / e.sum()

def windows(fr, stride, maxwin=None):
    T = 32
    if len(fr) < T: fr = fr + [fr[-1]] * (T - len(fr))
    starts = list(range(0, len(fr) - T + 1, stride)) or [0]
    if maxwin and len(starts) > maxwin:
        starts = [starts[int(round(i * (len(starts) - 1) / (maxwin - 1)))] for i in range(maxwin)]
    for s in starts: yield fr[s:s + T]

def run(clip):
    x = np.stack(clip).astype(np.float32) / 255.0          # t h w c
    x = x.transpose(3, 0, 1, 2)[None]                        # 1 c t h w
    return softmax(sess.run(None, {inp: x})[0][0])

def score(items, variant, stride, maxwin=None, dump=None):
    res = []; t0 = time.time(); n = 0
    for m in items:
        fr = [prep(f, variant) for f in frames_of(m['id'])]
        probs = [run(c) for c in windows(fr, stride, maxwin)]; n += len(probs)
        res.append({'id': m['id'], 'label': m['label'], 'kind': m['kind'], 'landscape': m['w'] > m['h'], 'probs': np.stack(probs)})
    print(f'  {variant}: {len(items)} clips, {n} windows, {(time.time() - t0) / n * 1000:.0f} ms/window', flush=True)
    if dump: np.save(dump, np.array(res, dtype=object), allow_pickle=True)
    return res

def report(res, variant):
    ok_full = ok_basic = ok_basic3 = nb = 0
    for r in res:
        if r['kind'] != 'basic': continue
        nb += 1; P = r['probs']; tgt = idx[r['label']]
        # по всем 1598: самое уверенное окно, кроме «no»
        Q = P.copy(); Q[:, NO] = 0; w = Q.max(1).argmax()
        ok_full += Q[w].argmax() == tgt
        # только базовый словарь
        B = P[:, basic_ids]; w = B.max(1).argmax(); order = basic_ids[np.argsort(-B[w])]
        ok_basic += order[0] == tgt; ok_basic3 += tgt in order[:3]
    print(f'{variant:10s} basic clips {nb}: top1 all-1598 {ok_full / nb:.1%} | top1 basic-{len(basic_ids)} {ok_basic / nb:.1%} | top3 basic {ok_basic3 / nb:.1%}', flush=True)

if MODE == 'variants':
    per = {}
    items = []
    for m in meta:
        if m['kind'] == 'basic' and m['split'] == 'test' and per.get(m['label'], 0) < 2:
            per[m['label']] = per.get(m['label'], 0) + 1; items.append(m)
    for v in sys.argv[3].split(','):
        report(score(items, v, 16, maxwin=4), v)
elif MODE == 'full':
    v = sys.argv[3]
    items = [m for m in meta if m['split'] == 'test']
    res = score(items, v, 8, dump=f'slovo/probs-{v}.npy')
    report(res, v)

if MODE == 'landscape':
    items = [m for m in meta if m['kind'] == 'basic' and m['w'] > m['h']]
    print('landscape basic clips:', len(items), flush=True)
    for v in sys.argv[3].split(','):
        report(score(items, v, 16, maxwin=4), v)
