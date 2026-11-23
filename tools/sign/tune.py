# Подбор правила «слово показано» на записанных вероятностях окон (шаг 8 кадров).
# На сервере распознавание идёт примерно раз в 16 кадров (~0,5 с) — берём каждое второе окно.
import numpy as np, sys
STEP = int(sys.argv[1]) if len(sys.argv) > 1 else 2
from vocab import BASIC, load_labels
labels = load_labels()
idx = {l: i for i, l in enumerate(labels)}; NO = idx['no']
basic = np.array([idx[b[0]] for b in BASIC])
res = np.load('slovo/probs-squash.npy', allow_pickle=True)

def decode(P, hi, lo, ids, step=STEP):
    out = []; prev = None
    for k in range(0, len(P), step):
        p = P[k]; c = ids[np.argmax(p[ids])]; q = p[c]
        steady = prev is not None and prev[0] == c and q >= lo and prev[1] >= lo
        ok = q > p[NO] and (q >= hi or steady)
        prev = (c, q)
        if ok and (not out or out[-1] != c): out.append(c); prev = None
    return out

def evaluate(hi, lo, ids):
    ok = wrong = miss = 0; fp_no = fp_other = 0; n_no = n_other = 0
    for r in res:
        P = r['probs']
        # для коротких роликов окна шли с шагом 8 — для честности сдвигаем старт на 0 и 1
        outs = [decode(P[s:], hi, lo, ids) for s in (0, 1)] if len(P) > 1 else [decode(P, hi, lo, ids)]
        for out in outs:
            if r['kind'] == 'basic':
                tgt = idx[r['label']]
                if not out: miss += 1
                elif out[0] == tgt and len(out) == 1: ok += 1
                elif tgt in out: ok += 1; wrong += len(out) - 1
                else: wrong += 1
            else:
                if r['label'] == 'no_event': n_no += 1; fp_no += bool(out)
                else: n_other += 1; fp_other += bool(out)
    nb = ok + miss + (sum(1 for r in res if r['kind'] == 'basic') * 2 - ok - miss)  # число прогонов
    total = sum(len([0, 1]) if len(r['probs']) > 1 else 1 for r in res if r['kind'] == 'basic')
    return ok / total, wrong / total, miss / total, fp_no / max(1, n_no), fp_other / max(1, n_other)

print('mode basic-79:  hi   lo  | верно  ошибка  пропуск | ложн.на «ничего»  ложн.на чужих словах')
for hi in (0.4, 0.5, 0.6, 0.7):
    for lo in (0.2, 0.3, 0.4):
        if lo >= hi: continue
        a, w, m, f1, f2 = evaluate(hi, lo, basic)
        print(f'               {hi:.1f}  {lo:.1f} | {a:6.1%} {w:6.1%} {m:6.1%} | {f1:6.1%} {f2:6.1%}')
allids = np.array([i for i in range(len(labels)) if i != NO])
print('mode all-1598:')
for hi, lo in ((0.5, 0.3), (0.6, 0.3), (0.7, 0.4)):
    a, w, m, f1, f2 = evaluate(hi, lo, allids)
    print(f'               {hi:.1f}  {lo:.1f} | {a:6.1%} {w:6.1%} {m:6.1%} | {f1:6.1%} {f2:6.1%}')
