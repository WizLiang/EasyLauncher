'use strict';
// Only exact release ASARs can supply embedded runtime files. Never infer
// their version from package.json, a folder name or a local backup.
const legacyHashes = Object.freeze({
  '1.4.1': '8f4b03afb28faf2ae5ca457b765c4c066cb9e5b5b27cf1d3fcc0c282613cd57a',
  '1.4.6': '5c54edfb7f2d7822ebfd5545f63c98f6a480b0c7a4c066b457a01802249d5852',
  '1.4.7': 'a9d8739d8653cdef43da9a6de8cfcfdd16b160781ad69e5858450a133d0c62fb'
});

function legacyVersion(digest) {
  return Object.keys(legacyHashes).find(version => legacyHashes[version] === digest);
}

module.exports = {legacyHashes, legacyVersion};
