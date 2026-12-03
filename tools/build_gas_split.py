# 把 docs/split-guest.html（朋友看到的網頁）塞進 docs/gas-split.gs 的 GUEST_HTML 那一行。
# 改了 split-guest.html 之後跑：python -X utf8 tools/build_gas_split.py
import json, os, re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
gs_p = os.path.join(ROOT, 'docs', 'gas-split.gs')
html_p = os.path.join(ROOT, 'docs', 'split-guest.html')

html = open(html_p, encoding='utf8').read()
gs = open(gs_p, encoding='utf8').read()
line = 'const GUEST_HTML = ' + json.dumps(html, ensure_ascii=False) + ';'
new, n = re.subn(r'^const GUEST_HTML = .*;$', lambda m: line, gs, flags=re.M)
assert n == 1, 'GUEST_HTML line not found'
open(gs_p, 'w', encoding='utf8', newline='\n').write(new)
print('ok', len(html), 'chars of HTML embedded')
