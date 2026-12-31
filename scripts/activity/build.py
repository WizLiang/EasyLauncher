"""Rebuild EasyLauncher's own activity adapter with Haxe 4.3.3."""
import base64
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parent
adapters = {
    'battleStatus': 'EasyBattleStatus',
    'jigsaw': 'EasyJigsaw',
    'missionCards': 'EasyMissionCards',
    'missionMerchant': 'EasyMissionMerchant',
    'carnival': 'EasyCarnivalOdds',
    'street': 'EasyStreet',
    'mailFilter': 'EasyMailFilter',
    'boss': 'EasyBoss',
    'damo': 'EasyDamo',
    'treasure': 'EasyTreasure',
    'sealed': 'EasySealed',
    'copper': 'EasyCopperMarket',
    'escortBrowse': 'EasyEscortBrowse',
    'escortWatch': 'EasyEscortWatch',
}
name = adapters[sys.argv[1] if len(sys.argv)>1 else 'boss']
output = ROOT.parents[1] / 'app/src/main' / (name[4:].lower()+'-adapter.json')
with tempfile.TemporaryDirectory() as work:
    movie = Path(work) / 'boss.swf'
    subprocess.run(['haxe', '-swf', str(movie), '-swf-version', '11.4', name,
                    '-D', 'no-traces', '-D', 'swf-use-doabc', '-D', 'no-swf-compress',
                    '-dce', 'full'], cwd=ROOT, check=True)
    data = movie.read_bytes()
# This adapter has exactly two class scripts. Eager DoABC runs the final
# script, so make the adapter the initializer instead of the empty document class.
start = data.index(b'\xbf\x14')
length = int.from_bytes(data[start+2:start+6], 'little')
abc = data[data.index(b'\0', start+10)+1:start+6+length]
# Adding a static helper shifts both script initializer indices and the body count.
# Check their relative positions and the two class traits before swapping.
# A class trait name is a U30 multiname index. EasyBoss now exceeds 127.
trait = rb'[\x01-\x7f]\x01(?:[\x01-\x7f]|[\x80-\xff][\x01-\x7f])\x04\x00'
pair = re.compile(rb'\x02(' + trait + rb'\x00)(' + trait + rb'\x01)([\x01-\x7f])')
matches = list(pair.finditer(abc))
if len(matches) != 1 or abc[:4] != b'\x10\x00\x2e\x00':
    raise ValueError('Unexpected compiler layout. Verify the Haxe version before updating the adapter.')
m = matches[0]
if m[1][0]+3 != m[2][0] or m[2][0]+1 != m[3][0]:
    raise ValueError('Unexpected script initializers or method body count.')
abc = abc[:m.start(1)] + m[2] + m[1] + abc[m.end(2):]
output.write_text(json.dumps({'source': hashlib.sha256((ROOT/(name+'.hx')).read_bytes()).hexdigest(),
                              'abc': base64.b64encode(abc).decode()}, indent=2)+'\n')
