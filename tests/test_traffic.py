import runpy
import unittest
from datetime import date
from pathlib import Path
update = runpy.run_path(str(Path(__file__).resolve().parents[1]/'.github/scripts/traffic.py'))['update']


class Traffic(unittest.TestCase):
    def test_rollup(self):
        data = {}
        today = date(2026, 12, 12)
        assets = [{'id':1, 'name':'EasyLauncher-1.4.1-update-v1.4.4.zip','download_count':5},
                  {'id':2, 'name':'source.zip','download_count':30}]
        snap = {m:{'count':7,'uniques':3,m:[{'timestamp':str(today),'count':7,'uniques':3}]} for m in ['clones','views']}
        for _ in range(2):
            update(data, [{'assets':assets}], today, date(2026,12,10), snap)
        self.assertEqual(len(data['clones']),3)
        self.assertEqual(sum(data['assets'].values()),5)
        assets[0]['id']=3
        result=update(data,[{'assets':assets}],date(2026,12,13),today,None)
        self.assertIn('10 次',result['README.md'])
        self.assertNotIn('v1.4.4',result['README.md'])
        self.assertNotIn('2026-12-13',data['clones'])
        self.assertEqual(data['clones'][str(today)],[7,3])


if __name__=='__main__':
    unittest.main()
