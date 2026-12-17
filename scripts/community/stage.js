'use strict';
const path = require('path');
const fs = require('fs');
const asar = require('@electron/asar');
const {APP_NOTICES} = require('../stage-app');
const {buildVerifiedApp} = require('../verify-asar');
const {writeIcons} = require('./icons');

async function stage(resources, notices) {
  writeIcons(path.join(resources,'icons'));
  const archive = path.join(resources, 'app.asar');
  await buildVerifiedApp(archive);
  if (notices) {
    // Use the exact bytes shipped in the ASAR for both external copies.
    fs.mkdirSync(notices);
    for (const name of Object.keys(APP_NOTICES)) {
      fs.writeFileSync(path.join(notices, name), asar.extractFile(archive, name), {flag:'wx'});
    }
  }
}

stage(process.argv[2], process.argv[3]).catch(error => {console.error(error.message); process.exitCode=1;});
