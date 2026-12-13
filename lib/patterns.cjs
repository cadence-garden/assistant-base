'use strict';
// Patterns used by the Base Assistant are bundled as resources under cadence-patterns/.
const fs = require('node:fs');
const path = require('node:path');
const PUBLIC_MOUNT = 'cadence-patterns/';
function patternLayers({directory}) {
  const metadata = JSON.parse(fs.readFileSync(path.join(directory, 'package.json'), 'utf8'));
  return {dependencies: [], report: {mode: 'public', public: {name: metadata.name, version: metadata.version, mount: PUBLIC_MOUNT}, internal: null, overlay: {}}};
}
module.exports = {PUBLIC_MOUNT, patternLayers};
