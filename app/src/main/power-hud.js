'use strict';

// Flash HUD measurements in the 1x layout. The orange details button and
// red label bracket the number. Unknown glyphs invalidate the whole reading.
const digits = new Map([
  ['1110111',0], ['1011101',2], ['1011011',3], ['0111010',4],
  ['1101011',5], ['1101111',6], ['1010010',7], ['1111111',8], ['1111011',9]
]);
const regions = [[5,0,13,3], [0,3,6,6], [11,3,18,6], [5,6,12,9],
  [0,8,6,12], [10,9,17,11], [3,11,12,14]];

function readHud({width, height, data}) {
  if (width !== 340 || height !== 90 || data.length !== width * height * 4) return null;
  function ink(x,y,w,h,orange = false) {
    let count = 0;
    for (let j = 58+y; j < 58+y+h; j++) {
      for (let i = 150+x; i < 150+x+w; i++) {
        const pos = (j*width+i)*4;
        const r = data[pos+2], g = data[pos+1], b = data[pos];
        if (orange ? r > 163 && g >= 65 && g < 177 && b < 80 : r > 135 && g < 65 && b < 65) count++;
      }
    }
    return count / (w*h);
  }
  // Require the 1x grid. Searching shifted positions can confuse 9 and 8.
  if (ink(155,2,16,14,true) < .48 || ink(-55,-3,49,11) < .14 ||
      ink(0,-5,146,4) > .09 || ink(0,16,146,4) > .09) return null;
  let value = '';
  for (let index = 0; index < 7; index++) {
    const offset = index*21;
    const amount = ink(offset,0,19,14);
    if (amount < .04) {
      if (ink(offset,0,147-offset,14) > .025) return null;
      break;
    }
    if (ink(offset+18,0,3,13) > .2 || amount < .12) return null;
    if (amount < .31 && ink(offset+6,1,7,10) > .38 && ink(offset,0,4,13) < .06 &&
        ink(offset+15,0,4,13) < .06) { value += '1'; continue; }
    const areas = regions.map(([l,t,r,b]) => ink(offset+l,t,r-l,b-t));
    // Reject a shifted horizontal stroke masquerading as a lower left bar.
    if (areas[4] > .4 && areas[4] < .6) return null;
    if (areas.some((v, i) => i !== 4 && v > .21 && v < .36)) return null;
    const digit = digits.get(areas.map((v,i) => v >= (i === 4 ? .6 : .36) ? 1 : 0).join(''));
    if (digit === undefined) return null;
    value += digit;
  }
  return /^[1-9][0-9]{3,6}$/.test(value) ? Number(value) : null;
}
module.exports = { readHud };
