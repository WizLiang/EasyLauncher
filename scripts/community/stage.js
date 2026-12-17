'use strict';
const path = require('path');
const {buildVerifiedApp} = require('../verify-asar');
const {writeIcons} = require('./icons');

async function stage(resources) {
  writeIcons(path.join(resources,'icons'));
  await buildVerifiedApp(path.join(resources,'app.asar'));
}

stage(process.argv[2]).catch(error => {console.error(error.message); process.exitCode=1;});
