'use strict';
// Shared tool roles (Publisher, Source Reader, Instance CRUD, ...) composed with the Assistant Base.
const sdk = require('../lib/resources.cjs').createPackage({directory: __dirname, dependencies: [require('../index.cjs')]});
module.exports = Object.freeze({...sdk});
