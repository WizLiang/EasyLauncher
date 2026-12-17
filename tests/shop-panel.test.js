/* eslint-env browser */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const {pathToFileURL} = require('node:url');

const browser = process.env.CHROME_BIN || ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/microsoft-edge']
  .find(file => fs.existsSync(file));

async function exercise(wine) {
  const $ = s => document.querySelector(s);
  const key = (e,k) => e.dispatchEvent(new KeyboardEvent('keydown',{key:k,bubbles:true,cancelable:true}));
  const writes = [];
  let id = 7, saved = {};
  const panel = window.EasyShopPanel.install({
    container:$('#area'), activeGuestId:()=>id,
    async invoke(channel,action,guest,plan){
      if (channel !== 'shop-purchase' || guest !== id) throw Error('wrong target');
      if (action === 'load') return saved;
      if (action === 'locate') return {open:true,x:.7,y:.1};
      writes.push([action,guest,plan]);
      if (action === 'save') saved = plan;
    }
  });
  panel.setEnabled(true,wine);
  panel.setShopOpen(id,true);
  const open = () => $('.easy-shop-settings').onclick();
  const picker = () => $('#settingChoices');
  await open();
  const first = $('#shop-day-refine'), second = $('#shop-moon-potion');
  const quantity = first.nextElementSibling;
  const check = (ok,text) => { if (!ok) throw Error(text); };
  check(!!first && quantity.disabled && quantity.hidden,'initial');
  if (wine) {
    for (const mode of document.querySelectorAll('.easy-shop-dialog select')) {
      mode.click();
      check(picker()?.parentNode === $('.easy-shop-overlay') && picker().children.length === 3,'inline choices');
      check(picker().getAttribute('aria-label') === mode.labels[0].textContent,'product label');
      key(picker(),'Escape');
      check(!picker() && document.activeElement === mode && mode.isConnected,'Escape closes choices only');
    }
    key(first,'ArrowDown');
    key(picker(),'End');
    check(document.activeElement.textContent === '指定数量','keyboard navigation');
    document.activeElement.click();
    second.click();
    picker().children[1].click();
  } else {
    check(!first.hasAttribute('aria-haspopup'),'Windows uses native select');
    first.value = 'quantity';
    first.dispatchEvent(new Event('change'));
    second.value = 'remaining';
  }
  check(!quantity.disabled && !quantity.hidden,'quantity not editable');
  quantity.value = '3';
  const form = $('.easy-shop-dialog');
  form.dispatchEvent(new Event('submit',{cancelable:true}));
  check(!writes.length,'implicit submission started an order');
  await $('.easy-shop-save').onclick();
  check(!$('.easy-shop-dialog'),'save closes');
  await open();
  if (wine) {
    const select = $('#shop-day-refine');
    select.click();
    check(picker() && panel.dismiss() && !picker() && select.isConnected &&
      document.activeElement === select,'shortcut closes menu and returns focus');
  }
  check(panel.dismiss() && !$('.easy-shop-dialog') && !panel.dismiss(),'only forward Escape after dialog closes');
  check(writes.length === 1,'dismiss must not save or start a purchase');
  await open();
  check($('#shop-day-refine').value === 'quantity' && $('#shop-day-refine').nextElementSibling.value === '3','quantity round trip');
  check($('#shop-moon-potion').value === 'remaining','remaining round trip');
  if (wine) {
    $('#shop-day-refine').click();
    picker().children[0].click();
    check($('#shop-day-refine').nextElementSibling.disabled,'off disables quantity');
    $('#shop-day-refine').click();
    id = 8; panel.refresh();
    check(!picker() && !$('.easy-shop-dialog'),'stale choices on tab switch');
    panel.setShopOpen(id,true);
    await open();
    $('#shop-day-refine').click();
    panel.setEnabled(false);
    check(!picker() && !$('.easy-shop-dialog'),'stale choices on disable');
    id = 7; panel.setEnabled(true); panel.setShopOpen(id,true);
    await open();
  }
  await $('.easy-shop-dialog .easy-shop-run').onclick();
  return writes;
}

test('shop choices keep the saved plan and issue a purchase only on explicit action', {
  skip: !browser && 'Set CHROME_BIN to a Chromium-based browser to run the renderer test'
}, t => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(),'easy-shop-menu-'));
  t.after(()=>fs.rmSync(tmp,{recursive:true,force:true,maxRetries:3}));
  const renderer = path.join(__dirname,'../app/src/renderer');
  const html = fs.readFileSync(path.join(renderer,'game.html'),'utf8');
  const scripts = [...html.matchAll(/<script src="([^"]*(?:shop-items|setting-choices|shop-panel)\.js)"/g)].map(m=>m[1]);
  assert.equal(scripts.length,3);
  for (const file of scripts) fs.copyFileSync(path.join(renderer,file),path.join(tmp,path.basename(file)));
  const page = path.join(tmp,'shop.html');
  for (const wine of [true,false]) {
    fs.writeFileSync(page,'<!doctype html><meta charset="utf-8"><main id="area"></main><output></output>'+
      scripts.map(s=>'<script src="'+path.basename(s)+'"></script>').join('')+
      '<script>('+exercise.toString()+')('+wine+').then(v=>document.querySelector("output").textContent=JSON.stringify(v),e=>document.querySelector("output").textContent=String(e))</script>');
    const run = spawnSync(browser,['--headless','--disable-gpu','--disable-background-networking',
      '--user-data-dir='+path.join(tmp,'profile'),'--dump-dom',pathToFileURL(page).href],{encoding:'utf8',timeout:30000});
    assert.ifError(run.error);
    assert.equal(run.status,0,run.stderr);
    const observed = run.stdout.match(/<output>([^<]*)<\/output>/)?.[1];
    assert.ok(observed?.startsWith('['),observed);
    const plan = {'day-refine':3,'moon-potion':null};
    assert.deepEqual(JSON.parse(observed),[['save',7,plan],['start',7,plan]]);
  }
});
