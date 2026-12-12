# 法規各版本條文（修法核對用，只讀）：python -X utf8 law_versions.py <pcode> <起始民國年>
# 在目前資料夾存 <pcode>_<公布日 YYYYMMDD>.json（那次修正後到下次修正前的全部條文）與 <pcode>_now.json（現行），
# 格式 {條號: 條文（各項換行）}；舊版頁面是固定寬度斷行文字，比對前請先去掉空白換行。已抓過的版本不重抓，每頁停 1 秒。
import urllib.request,re,html,time,os,json,sys
UA={'User-Agent':'Mozilla/5.0'}
g=lambda u:urllib.request.urlopen(urllib.request.Request(u,headers=UA),timeout=90).read().decode('utf8')
D1=dict(zip('零一二三四五六七八九',range(10)))
def cn(s):
    n,cur=0,0
    for ch in s:
        if ch in D1: cur=D1[ch]
        elif ch=='十': n+=(cur or 1)*10; cur=0
        elif ch=='百': n+=(cur or 1)*100; cur=0
    return n+cur
pc=sys.argv[1]; lo=int(sys.argv[2])
h=open('hist_%s.html'%pc,encoding='utf8').read() if os.path.exists('hist_%s.html'%pc) else g('https://law.moj.gov.tw/LawClass/LawHistory.aspx?pcode='+pc)
open('hist_%s.html'%pc,'w',encoding='utf8').write(h)
t=re.sub(r'\s+','',html.unescape(re.sub(r'<[^>]+>',' ',h)))
ds=sorted({'%d%02d%02d'%(cn(a)+1911,cn(b),cn(c)) for a,b,c in re.findall(r'中華民國([零一二三四五六七八九十百]+)年([零一二三四五六七八九十]+)月([零一二三四五六七八九十]+)日總統',t) if cn(a)>=lo})
print(ds)
def arts(page):
    A={}
    for m in re.finditer(r'<div class="col-no">(?:(?!</div>).)*?第\s*([\d\-]+)\s*條.*?</div>\s*<div class="col-data([^"]*)">(.*?)</div>\s*</div>',page,re.S):
        body=m.group(3)
        if 'text-pre' in m.group(2): txt=html.unescape(re.sub(r'<[^>]+>','',body))
        else: txt='\n'.join(html.unescape(re.sub(r'<[^>]+>','',x)).strip() for x in re.findall(r'<div class="line-[^"]*">(.*?)(?:</div>|$)',body,re.S))
        A[m.group(1)]=txt.strip()
    return A
V={}
for d in ds:
    f='%s_%s.json'%(pc,d)
    if not os.path.exists(f):
        p=g('https://law.moj.gov.tw/LawClass/LawOldVer.aspx?pcode=%s&lnndate=%s&lser=001'%(pc,d)); json.dump(arts(p),open(f,'w',encoding='utf8'),ensure_ascii=False); time.sleep(1)
    V[d]=len(json.load(open(f,encoding='utf8')))
f='%s_now.json'%pc
if True: json.dump(arts(g('https://law.moj.gov.tw/LawClass/LawAll.aspx?pcode='+pc)),open(f,'w',encoding='utf8'),ensure_ascii=False)
V['now']=len(json.load(open(f,encoding='utf8')))
print(V)
