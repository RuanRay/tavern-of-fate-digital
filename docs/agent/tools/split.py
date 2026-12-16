import re, sys
src = open('../spec/命運酒館_數位化技術規格書_v2.8.md', encoding='utf-8').read().split('\n')
# find body start after front matter
i = 0
if src[0] == '---':
    i = src.index('---', 1) + 1
lines = src[i:]
# index sections: keys like '4' (h1) and '4.1' (h2)
sec = {}; order = []
cur = None
for ln in lines:
    m1 = re.match(r'^# (\d+)\. ', ln); m2 = re.match(r'^## (\d+\.\d+) ', ln)
    if m1: cur = m1.group(1); order.append(cur); sec[cur] = [ln]; h1 = cur; continue
    if m2: cur = m2.group(1); order.append(cur); sec[cur] = [ln]; continue
    if re.match(r'^# 附錄', ln): cur = None; continue
    if cur: sec[cur].append(ln)
def get(key):
    if '.' in key:
        return '\n'.join(sec[key])
    # whole h1 incl. subsections
    out = list(sec[key])
    for k in order:
        if k.startswith(key + '.'): out += sec[k]
    return '\n'.join(out)
def demote(text):
    # shift headings down one level so module doc has its own H1
    return re.sub(r'^(#+) ', lambda m: '#' + m.group(1) + ' ', text, flags=re.M)

MODS = {
 'protocol': ('packages/protocol', ['3','4','8']),
 'catalog': ('packages/catalog、tools/catalog-import', ['7.1','8.4','9','19.1']),
 'game-rules': ('packages/game-rules', ['5','6','7','8','9','10','13.4','13.5','13.6','13.9','13.10','13.11','13.12','14','15']),
 'game-server': ('apps/game-server', ['2','3','4','10.4','12.6','13','15.4','16.3','16.5']),
 'screen-client': ('apps/screen-client', ['2.1','2.3','4.5','11','12.6','13.12','15.4','16.4']),
 'mobile-controller': ('apps/mobile-controller', ['2.3','4.4','6.7','10','12','13.2','13.7','13.8','13.9','13.11','13.12','15.4']),
}
for name,(path,keys) in MODS.items():
    head = open(f'tools/head-{name}.md', encoding='utf-8').read().rstrip()
    body = []
    for k in keys:
        body.append(demote(get(k)).strip())
    out = head + '\n\n---\n\n# 規格書摘錄（v2.8，自動產生，勿手改）\n\n> 以下由 `split.py` 從規格書 v2.8 原文擷取，章節編號保留原編號。規格書更新時重新產生。\n\n' + '\n\n'.join(body) + '\n'
    open(f'modules/{name}.md','w',encoding='utf-8').write(out)
    print(name, len(out))
