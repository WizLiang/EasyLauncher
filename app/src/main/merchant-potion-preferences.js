'use strict';
const fs = require('fs');
const { atomicWrite } = require('./settings');

function merchantPotionPreferences(file) {
  let selections;
  function read() {
    if (!selections) {
      try { selections = new Map(Object.entries(JSON.parse(fs.readFileSync(file, 'utf8')))); }
      catch (error) {
        if (error.code !== 'ENOENT') throw error;
        selections = new Map();
      }
    }
    return selections;
  }
  return {
    get: key => read().get(key) === true,
    set(key, enabled) {
      const previous = read();
      if (previous.get(key) === enabled) return;
      const next = new Map(previous);
      next.set(key, enabled);
      atomicWrite(file, JSON.stringify(Object.fromEntries(next)));
      selections = next;
    }
  };
}

module.exports = { merchantPotionPreferences };
