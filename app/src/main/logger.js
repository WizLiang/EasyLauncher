'use strict';
const fs = require('fs');
const path = require('path');
module.exports = function createLogger(directory) {
  const file = path.join(directory, 'EasyLauncher.log');
  return function log(message) {
    try {
      if (fs.existsSync(file) && fs.statSync(file).size > 2 * 1024 * 1024) {
        fs.copyFileSync(file, file + '.previous'); fs.truncateSync(file);
      }
      fs.appendFileSync(file, new Date().toISOString() + ' ' + String(message) + '\n');
    } catch (_) { /* Logging must not interrupt gameplay. Never log passwords, cookies or URLs. */ }
  };
};
