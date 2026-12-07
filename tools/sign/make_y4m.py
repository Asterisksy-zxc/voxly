# Тестовое «видео с камеры» для Chrome (--use-file-for-fake-video-capture):
# ролики Slovo с жестами подряд, между ними человек стоит неподвижно (пауза).
import json, sys, cv2, numpy as np
from vocab import load_labels
out = sys.argv[1]; words = sys.argv[2].split(',')
USER = sys.argv[3] if len(sys.argv) > 3 else ''
W, H = (640, 360) if USER else (640, 480)
labels = load_labels()
idx = {l: i for i, l in enumerate(labels)}
meta = json.load(open('slovo/meta.json', encoding='utf-8'))
res = np.load('slovo/probs-squash.npy', allow_pickle=True)
score = {r['id']: float(r['probs'][:, idx[r['label']]].max()) for r in res if r['kind'] == 'basic'}

def place(f):
    h, w = f.shape[:2]; s = min(W / w, H / h)
    f = cv2.resize(f, (int(w * s), int(h * s)), interpolation=cv2.INTER_AREA)
    canvas = np.full((H, W, 3), (150, 146, 140), np.uint8)
    y, x = (H - f.shape[0]) // 2, (W - f.shape[1]) // 2
    canvas[y:y + f.shape[0], x:x + f.shape[1]] = f
    return canvas

frames = []
used = []
for wd in words:
    pause = 90 if wd == '|' else None
    if pause:   # длинная пауза — фраза должна прозвучать
        frames += [frames[-1]] * pause; continue
    clips = sorted([m for m in meta if m['label'] == wd and m['split'] == 'test' and (m['user'].startswith(USER) if USER else m['h'] >= m['w'])], key=lambda m: -score.get(m['id'], 0))
    m = clips[0]; used.append((wd, m['id'][:8], round(score.get(m['id'], 0), 2)))
    c = cv2.VideoCapture(f'slovo/video/{m["id"]}.mp4'); fr = []
    while True:
        ok, f = c.read()
        if not ok: break
        fr.append(place(f))
    frames += [fr[0]] * 20 + fr + [fr[-1]] * 30
frames += [frames[-1]] * 120
with open(out, 'wb') as fo:
    fo.write(f'YUV4MPEG2 W{W} H{H} F30:1 Ip A1:1 C420jpeg\n'.encode())
    for f in frames:
        yuv = cv2.cvtColor(f, cv2.COLOR_BGR2YUV_I420)
        fo.write(b'FRAME\n'); fo.write(yuv.tobytes())
print('frames', len(frames), f'{len(frames) / 30:.1f}s', used)
