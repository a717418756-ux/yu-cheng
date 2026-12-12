"""2026-12-12：刑訴修法核對（docs/刑訴修法核對_2026-12-12.md），使用者確認「1」：8 題解析最後補【修法註記】。
- 3218（警大二技 107 第 35 題）原建議以§41Ⅳ說明辯護人應簽名，複核現行條文§41Ⅳ只規定「受訊問人」簽名，不加。
- 刑法修法核對（docs/刑法修法核對_2026-12-12.md），使用者確認「1」：3628 題幹引用§122Ⅰ修正前罰金數額，補註記。

- 只用 noteAdd 附加在解析最後；題目、選項、答案不動（答案依出題時法律及官方公告）。
- 條文已對照全國法規資料庫現行條文與出題當年版本。

用法：python -X utf8 make_fixes_1212.py <備份檔（exam_data.json 或雲端備份）>
      （只寫 data/exam_fixes.json，不改備份檔）"""
import json, sys, os

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '..', '..')
ROUND = '2026-12-12'
S245 = '【修法註記】113 年修正刑訴§245，增訂第 3、4 項，原第 3 項（偵查不公開義務）移為第 5 項；解析所引§245Ⅲ，現行法為§245Ⅴ，答案不受影響。'
NOTE = {   # id：(考試別, 年度, 題號, 註記)，科目都是「刑法與刑事訴訟法」
  500:  ('警佐班', '112', '38', S245),
  1520: ('警佐班', '110', '17', S245),
  2410: ('警大二技', '111', '27', S245),
  3216: ('警大二技', '107', '33', S245),
  2133: ('警大二技', '112', '30', '【修法註記】題幹「第245條第3項」是出題時的條次；113 年修正後該項移為第 5 項（現行第 3 項是限制或禁止辯護人在場的事由應記明筆錄），答案不受影響。'),
  2012: ('警佐班', '107', '29', '【修法註記】112 年修正刑訴§321，增訂但書：依§258-3Ⅱ後段裁定（准許提起自訴）而提起自訴者，不受「對直系尊親屬或配偶不得提起自訴」之限制。依現行法，(C)「無論如何均不得」已不精確；本題答案依出題時法律及官方公告為(A)(C)(E)，不更動。'),
  2389: ('警大二技', '111', '6', '【修法註記】112 年修正刑訴§206、§208：囑託機關鑑定之書面報告，須符合§208Ⅲ所列情形之一（如依法令具有執掌鑑定、鑑識或檢驗等業務之機關所實施之鑑定）始得為證據；本題刑事警察局屬之，結論(C)不變。'),
  2398: ('警大二技', '111', '15', '【修法註記】114 年修正刑訴§205-2，增訂檢察事務官、司法警察（官）有相當理由並有鑑定必要時，報請檢察官許可以非侵入方式強制採尿，急迫時得逕行採取、24 小時內報請許可（§205-2Ⅱ、Ⅲ）；該程序仍無辯護人在場權，(B)仍錯，答案不受影響。'),
  3628: ('警大二技', '105', '25', '【修法註記】107 年修正刑法§122，第 1 項罰金提高為「得併科二百萬元以下罰金」（題幹引用的是修正前條文），答案不受影響。'),
}
SUBJ = '刑法與刑事訴訟法'

if __name__ == '__main__':
    sys.path.insert(0, os.path.join(HERE, '..')); from yc_backup_load import load
    P = load(sys.argv[1])
    by = {q.get('id'): q for q in P['questions']}
    out = []
    for qid, (exam, year, num, add) in NOTE.items():
        q = by[qid]   # 對照備份確認考試別／年度／題號，且原解析沒有註記過
        assert (q['exam'], str(q['year']), q['subject'], str(q['num']), q.get('type')) == (exam, year, SUBJ, num, 'mc'), qid
        assert '修法註記' not in (q.get('note') or ''), qid
        out.append({'exam': exam, 'year': year, 'subject': SUBJ, 'num': num, 'qid': qid, 'noteAdd': add, 'round': ROUND})
    fx_path = os.path.join(ROOT, 'data', 'exam_fixes.json')
    FX = json.load(open(fx_path, encoding='utf8'))
    FX['fixes'] = [f for f in FX['fixes'] if f.get('round') != ROUND] + out   # 重跑時換掉同一輪
    FX['date'] = ROUND
    for tag in ('；12-12 刑訴修法核對：8 題解析最後補【修法註記】（題目、答案不動）', '；12-12 刑法修法核對：3628 補【修法註記】（§122 罰金數額）'):
        if tag not in FX['source']: FX['source'] += tag
    json.dump(FX, open(fx_path, 'w', encoding='utf8', newline=''), ensure_ascii=False, indent=1)
    print('fixes', len(out))
