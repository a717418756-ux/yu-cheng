"""比對精簡版與原擬答：引用（條號、釋字、判決字號、數字）有沒有漏掉。
用法：python cond_check.py 狀態檔 精簡版.json"""
import json, sys, re
Q = {str(q['id']): q for q in json.load(open(sys.argv[1], encoding='utf-8'))['questions']}
N = json.load(open(sys.argv[2], encoding='utf-8'))
def cites(s):
    s = s.replace('第', '第')
    out = set(re.findall(r'§\s?\d+(?:-\d+)?', s))          # 條（項款另看全文）
    out |= {'§' + x for x in re.findall(r'第(\d+)條', s)}
    out |= set(re.findall(r'釋字第\d+號|憲判字第\d+號|\d+年度?[台臺]?[上非抗訴]+字第\d+號|\d+台上\d+|\d+上\d+', s))
    return out
def nums(s): return set(re.findall(r'\d+(?:\.\d+)?(?:小時|日|個月|年|萬|千|毫克|人|點)', s))
tot = [0, 0]
for k, new in N.items():
    old = Q[k]['answerEs']; tot[0] += len(old); tot[1] += len(new)
    lc, ln = cites(old) - cites(new), nums(old) - nums(new)
    print(k, len(old), '->', len(new), f'{round((1 - len(new) / len(old)) * 100)}%', '漏引用:' + ('、'.join(sorted(lc)) or '無'), '漏數字:' + ('、'.join(sorted(ln)) or '無'), '新增:' + '、'.join(sorted(cites(new) - cites(old))))
print('合計', tot, f'{round((1 - tot[1] / tot[0]) * 100)}%')
