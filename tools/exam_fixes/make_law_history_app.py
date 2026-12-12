"""App 修法提醒用的逐條沿革：python -X utf8 make_law_history_app.py <備份檔（exam_data.json 或雲端備份）>

- laws：tools/tests/law_history.py 抓的全國法規資料庫沿革（{法規: [[民國年, 修正|增訂|刪除|全文, [條號×1000+之幾]]]}）。
- checked：已逐條核對、修法不影響答案的題目（docs/刑訴修法核對_2026-12-12.md、docs/刑法修法核對_2026-12-12.md），
  鍵＝考試別|年度|科目|題號|法規，值＝核對日期。已補【修法註記】的題目由解析本身判斷，不列；等使用者決定的（3628）不列。
只寫 data/law_history.json，不改備份檔。"""
import json, sys, os

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '..', '..')
CHECKED = {   # 核對日期：{法規: [題目 id]}
  '2026-12-12': {
    '刑事訴訟法': [3615, 3630, 5759, 3405, 3629, 3010, 3022, 3018, 3607, 2003, 1508, 1534, 1701, 3019, 1837, 3217, 3638,
                1839, 1863, 2609, 2000, 2899, 2991, 3201, 1335, 1519, 1532, 2803, 3195, 3616, 3637, 3221, 5717,
                3218, 1676, 1702, 1842, 2021, 2057],
    '中華民國刑法': [1984, 1986, 1987, 1988, 1996, 1997, 2005, 2009, 2015, 2017, 2019, 3188, 3190, 3193, 3207, 3394, 3398,
                3400, 3401, 3403, 3419, 3420, 3611, 3621, 3640, 547, 1665, 1685, 1825, 1850, 1852, 2010, 2014, 2405,
                2805, 2817, 3005, 3391, 3418, 3421, 3427, 3612, 3624, 3626, 3641],
  }
}

if __name__ == '__main__':
    sys.path.insert(0, os.path.join(HERE, '..')); from yc_backup_load import load
    by = {q.get('id'): q for q in load(sys.argv[1])['questions']}
    laws = json.load(open(os.path.join(ROOT, 'tools', 'tests', 'law_history.json'), encoding='utf8'))
    chk = {}
    for d, m in CHECKED.items():
        for law, ids in m.items():
            assert law in laws, law
            for i in ids:
                q = by[i]
                assert any((r.get('ref') if isinstance(r, dict) else r or '').startswith(law + '§') for r in q.get('relatedLaws') or []), (i, law)
                chk['|'.join([q['exam'], str(q['year']), q['subject'], str(q['num']), law])] = d
    out = {'date': max(CHECKED), 'source': '全國法規資料庫法規沿革（逐條）；checked＝已逐條核對、修法不影響答案', 'laws': laws, 'checked': chk}
    json.dump(out, open(os.path.join(ROOT, 'data', 'law_history.json'), 'w', encoding='utf8', newline=''), ensure_ascii=False, separators=(',', ':'))
    print('laws', len(laws), 'checked', len(chk))
