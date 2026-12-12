"""2026-12-13：其他法規修法核對（docs/其他法規修法核對_2026-12-13.md），使用者確認「1」：
- 4 題解析最後補【修法註記】（912、1192、1369、3538）。
- 3 題解析條號更正（255 §64→§78②／§76②，並補關聯法條；1369、4842 §55Ⅲ→§55Ⅱ），只換仍是原句的部分。
題目、選項、答案不動（答案依出題時法律及官方公告）。條文已對照全國法規資料庫出題當年版本與現行條文。

用法：python -X utf8 make_fixes_1213.py <備份檔（exam_data.json 或雲端備份）>
      （只寫 data/exam_fixes.json，不改備份檔）"""
import json, sys, os

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '..', '..')
ROUND = '2026-12-13'
FIX = {   # id：(考試別, 年度, 科目, 題號, 其他欄位)
  912:  ('升官等', '109', '警察法規', '16', {'noteAdd': '【修法註記】110 年修正社維法§87，刪除「三日以下拘留」，現行只處新臺幣一萬八千元以下罰鍰（互相鬥毆等案件改由警察機關處分）；答案不受影響。'}),
  1192: ('升官等', '105', '行政法', '19', {'noteAdd': '【修法註記】108 年修正國家賠償法，公共設施之求償權由第 3 條第 2 項移為第 5 項；求償權時效仍為 2 年（§8Ⅱ），答案不受影響。'}),
  1369: ('警佐班', '111', '憲法、法學緒論', '16', {'noteRep': [{'a': '依地制法§55Ⅲ', 'b': '依地制法§55Ⅱ'}],
         'noteAdd': '【修法註記】114 年修正地制法§55（115 年 1 月 1 日施行）：直轄市副市長改為 3 人，刪除「人口二百五十萬以上得增置副市長一人」，另置副秘書長 3 人；(B)(D)依現行法仍錯，答案不受影響。'}),
  3538: ('警大二技', '105', '憲法、法學緒論', '25', {'noteAdd': '【修法註記】114 年修正地制法§55，副市長、副秘書長員額有變動，第 2 項主計、人事、警察、政風依專屬人事管理法律任免之規定未變，答案不受影響。'}),
  255:  ('警佐班', '113', '警察法規', '33', {'noteRep': [{'a': '仿製通用貨幣（§64）、發現槍械不報告（§64）', 'b': '仿製通用貨幣（§78②）、發現槍械不報告（§76②）'}],
         'addLaws': ['社會秩序維護法§76', '社會秩序維護法§78']}),
  4842: ('三等考試', '111', '警察法規', '3', {'noteRep': [{'a': '依§55Ⅲ', 'b': '依§55Ⅱ'}]}),
}

if __name__ == '__main__':
    sys.path.insert(0, os.path.join(HERE, '..')); from yc_backup_load import load
    P = load(sys.argv[1])
    by = {q.get('id'): q for q in P['questions']}
    out = []
    for qid, (exam, year, subj, num, f) in FIX.items():
        q = by[qid]   # 對照備份確認考試別／年度／科目／題號、原句還在、沒有註記過
        assert (q['exam'], str(q['year']), q['subject'], str(q['num'])) == (exam, year, subj, num), qid
        note = q.get('note') or ''
        assert '修法註記' not in note, qid
        for r in f.get('noteRep', []): assert note.count(r['a']) == 1, (qid, r['a'])
        out.append(dict({'exam': exam, 'year': year, 'subject': subj, 'num': num, 'qid': qid, 'round': ROUND}, **f))
    fx_path = os.path.join(ROOT, 'data', 'exam_fixes.json')
    FX = json.load(open(fx_path, encoding='utf8'))
    FX['fixes'] = [f for f in FX['fixes'] if f.get('round') != ROUND] + out   # 重跑時換掉同一輪
    FX['date'] = ROUND
    tag = '；12-13 其他法規修法核對：4 題補【修法註記】、3 題解析條號更正（題目、答案不動）'
    if tag not in FX['source']: FX['source'] += tag
    json.dump(FX, open(fx_path, 'w', encoding='utf8', newline=''), ensure_ascii=False, indent=1)
    print('fixes', len(out))
