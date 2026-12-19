# 講義補充寫檔（固定流程第 2 步）：python -I -X utf8 book_write.py <bank_q.json> <book_notes/輸出.json> <範圍說明> <科目或*> <引用書名> <書全名> < 稿.py
# 稿.py 每行 A(題目id, 補充文字, 頁碼, [(原解析片段, 改成)...])；補充文字會自動加【講義補充】與（參考：《引用書名》講義 p.頁碼）
import sys, datetime
SUBJ,BK,BOOKN=sys.argv[4],sys.argv[5],sys.argv[6]
import json,sys
Q={q.get('id'):q for q in json.load(open(sys.argv[1],encoding='utf-8')) if isinstance(q,dict)}
N=[]
def A(i,t,p,rep=None):
    e={'id':i}; assert Q[i].get('type')!='es' and SUBJ in ('*',Q[i].get('subject')),i
    if rep:
        for a,b in rep: assert a in Q[i]['note'],(i,a)
        e['rep']=[{'a':a,'b':b} for a,b in rep]
    if t: e['add']=f'【講義補充】{t}（參考：《{BK}》講義 p.{p}）'
    N.append(e)
exec(sys.stdin.buffer.read().decode('utf-8'))
json.dump({'book':BOOKN,'law':sys.argv[3],'date':datetime.date.today().isoformat(),'notes':N},open(sys.argv[2],'w',encoding='utf-8',newline='\n'),ensure_ascii=False,indent=1)
print(len(N))
