'use strict';
const {createPackage} = require('./lib/resources.cjs');
const layers = require('./lib/patterns.cjs').patternLayers({directory: __dirname});
module.exports = createPackage({directory: __dirname, dependencies: layers.dependencies, patterns: layers.report});
