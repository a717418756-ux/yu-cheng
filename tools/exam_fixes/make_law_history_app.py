"""App 修法提醒用的逐條沿革：python -X utf8 make_law_history_app.py <備份檔（exam_data.json 或雲端備份）>

- laws：tools/tests/law_history.py 抓的全國法規資料庫沿革（{法規: [[民國年, 修正|增訂|刪除|全文, [條號×1000+之幾]]]}）。
- checked：已逐條核對、修法不影響答案的題目（docs/刑訴修法核對_2026-12-12.md、docs/刑法修法核對_2026-12-12.md、docs/其他法規修法核對_2026-12-13.md），
  鍵＝考試別|年度|科目|題號|法規，值＝核對日期。已補【修法註記】的題目（含 3628、912、1192、1369、3538）由解析本身判斷，不列。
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
  },
  '2026-12-13': {   # docs/其他法規修法核對_2026-12-13.md
    '警察人員人事條例': [9, 244, 436, 450, 739, 1868, 1881, 2632, 2652, 3071, 3455, 3824],
    '社會秩序維護法': [226, 242, 255, 935, 936, 1130, 1423, 1549, 1876, 2051, 2662, 2778, 2861, 3462, 3828, 5432],
    '公務人員考績法': [407, 854, 2056, 3708, 4875, 5434, 5504, 5595, 5597],
    '警械使用條例': [984, 1883],
    '行政罰法': [1037, 4866],
    '國家賠償法': [1052, 1205],
    '集會遊行法': [1134, 2658],
    '公務人員保障法': [1178],
    '地方制度法': [1661, 1819, 4842],
    '治安顧慮人口查訪辦法': [2471],
    '各級警察機關學校武器彈藥統籌調配辦法': [3102],
    '警察遴選第三人蒐集資料辦法': [3444],
    '通訊保障及監察法': [4851],
  },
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
