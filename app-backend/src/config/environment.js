const { envFile } = require('./paths');

// Do not override variables supplied by the deployment environment.
require('dotenv').config({ path: envFile });
