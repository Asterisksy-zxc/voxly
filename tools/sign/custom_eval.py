# Свои жесты: насколько похожи «отпечатки» одного жеста у разных людей и разных жестов.
# Отпечаток = логиты окна без среднего, длина 1 (как в sign/session.js). Берём окно, где жест виден лучше всего.
import numpy as np, random
from vocab import load_labels
from collections import defaultdict
labels = load_labels()
NO = labels.index('no')
res = np.load('slovo/probs-squash.npy', allow_pickle=True)
def emb(p):
    z = np.log(np.maximum(p.astype(np.float64), 1e-30)); z = z - z.mean(); return z / np.linalg.norm(z)
by = defaultdict(list)
for r in res:
    P = r['probs']; q = P.copy(); q[:, NO] = 0; w = q.max(1).argmax()
    by[r['label']].append(emb(P[w]))
random.seed(1)
same, diff = [], []
words = [w for w in by if len(by[w]) >= 5 and w != 'no_event']
for w in words:
    E = by[w]; tmpl = E[:3]; probe = E[3:]
    for e in probe:
        same.append(max(float(e @ t) for t in tmpl))
    for o in random.sample([x for x in by if x != w], 30):
        for e in by[o][:2]:
            diff.append(max(float(e @ t) for t in tmpl))
same, diff = np.array(same), np.array(diff)
print(f'один и тот же жест (разные люди): медиана {np.median(same):.3f}, 10% {np.percentile(same,10):.3f}, n={len(same)}')
print(f'разные жесты: медиана {np.median(diff):.3f}, 99% {np.percentile(diff,99):.3f}, 99.9% {np.percentile(diff,99.9):.3f}, n={len(diff)}')
for th in (0.7, 0.75, 0.8, 0.85, 0.86, 0.9, 0.92):
    print(f'порог {th:.2f}: узнаёт свой {np.mean(same >= th):6.1%} | путает с чужим {np.mean(diff >= th):6.2%}')
