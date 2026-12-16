"""Rebuild EasyLauncher's own priority adapter with Haxe 4.3.3."""
import base64
import hashlib
import json
from pathlib import Path
import re
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parent
output = ROOT.parents[1] / 'app/src/main/priority-adapter.json'
with tempfile.TemporaryDirectory() as work:
    movie = Path(work) / 'priority.swf'
    subprocess.run(['haxe', '-cp', '../activity', '-swf', str(movie), '-swf-version', '11.4', 'EasyPriority',
                    '-D', 'no-traces', '-D', 'swf-use-doabc', '-D', 'no-swf-compress',
                    '-dce', 'full'], cwd=ROOT, check=True)
    data = movie.read_bytes()
# This adapter has exactly two class scripts. Eager DoABC runs the final
# script, so make EasyPriority the initializer instead of the empty document class.
start = data.index(b'\xbf\x14')
length = int.from_bytes(data[start+2:start+6], 'little')
abc = data[data.index(b'\0', start+10)+1:start+6+length]
pair = re.compile(rb'\x02(\x05\x01.\x04\x00\x00)(\x08\x01.\x04\x00\x01)\x09', re.S)
abc, swapped = pair.subn(lambda m: bytes([2])+m[2]+m[1]+bytes([9]), abc)
if swapped != 1 or abc[:4] != b'\x10\x00\x2e\x00':
    raise ValueError('Unexpected compiler layout. Verify the Haxe version before updating the adapter.')
output.write_text(json.dumps({'source': hashlib.sha256((ROOT/'EasyPriority.hx').read_bytes()).hexdigest(),
                              'abc': base64.b64encode(abc).decode()}, indent=2)+'\n')
