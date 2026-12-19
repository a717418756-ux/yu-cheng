"""法規庫逐條比對全國法規資料庫現行條文（只讀，不改任何資料）
用法：python -I -X utf8 tools/tests/law_moj_check.py <題庫備份或模擬手機狀態 json> <暫存資料夾>
法規名 → pcode 在 tools/tests/law_pcodes.json（新增法規時補上）；下載的頁面存在暫存資料夾，重跑不重抓（要最新就清空）。
列出：全國法規有、法規庫沒有的條（刪除條除外）、法規庫多的條、內文不同的條（忽略空白與﹝1﹞項次標記）。"""
import json,re,sys,os,html,time,urllib.request,collections
sys.path.insert(0,'tools'); from yc_backup_load import load
S=sys.argv[2]; os.makedirs(os.path.join(S,'moj'),exist_ok=True)
PC=json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'law_pcodes.json'),encoding='utf-8'))
d=load(sys.argv[1])
db=collections.defaultdict(dict)
for l in d['laws']: db[l['lawName']][l['articleNumber']]=l.get('content') or ''
N=lambda t: re.sub(r'[\s　]+|﹝\d+﹞','',t or '')
def get(pc):
  f=os.path.join(S,'moj',pc+'.html')
  if not os.path.exists(f):
    req=urllib.request.Request('https://law.moj.gov.tw/LawClass/LawAll.aspx?pcode='+pc,headers={'User-Agent':'Mozilla/5.0'})
    open(f,'w',encoding='utf-8').write(urllib.request.urlopen(req,timeout=30).read().decode('utf-8')); time.sleep(0.5)
  return open(f,encoding='utf-8').read()
res={}
for name,pc in PC.items():
  s=get(pc); arts={}
  for blk in s.split('<div class="row">')[1:]:
    m=re.search(r'name="([\d\-]+)">第 [^<]+ 條</a>',blk)
    if not m or 'law-article' not in blk: continue
    no=m.group(1); x,_,y=no.partition('-'); k=int(x)*1000+(int(y) if y else 0)
    body=blk[blk.index('law-article'):]
    arts[k]='\n'.join(html.unescape(re.sub(r'<[^>]+>','',t)).strip() for t in re.findall(r'<div class="line-[^"]*">(.*?)</div>',body,re.S))
  D=db[name]
  if not arts: res[name]={'err':'noparse'}; continue
  miss=[k for k in arts if k not in D and '刪除' not in arts[k][:6]]
  extra=[k for k in D if k not in arts and k!=0]
  diff=[k for k in arts if k in D and N(arts[k])!=N(D[k]) and not D[k].startswith('data:')]
  stale_del=[k for k in arts if k in D and '刪除' in arts[k][:6] and '刪除' not in D[k][:8]]
  res[name]={'moj':len(arts),'db':len(D),'missing':miss,'extra':extra,'diff':diff}
  json.dump({k:arts[k] for k in set(miss)|set(diff)},open(os.path.join(S,'moj',pc+'.diff.json'),'w',encoding='utf-8'),ensure_ascii=False)
json.dump(res,open(os.path.join(S,'mojdiff.json'),'w',encoding='utf-8'),ensure_ascii=False,indent=0)
for n,r in res.items():
  if r.get('err') or r['missing'] or r['diff'] or r['extra']: print(n,r.get('err') or (r['moj'],r['db'],'miss',len(r['missing']),'diff',len(r['diff']),'extra',len(r['extra']),r['diff'][:8],r['missing'][:5]))
