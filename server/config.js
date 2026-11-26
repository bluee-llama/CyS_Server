const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });

const config = {
  ROOT_DIR: __dirname,
  URL_PORT: Number(process.env.PORT) || 8080,
  URL_PATH: process.env.URL_PATH || 'http://localhost',
  BASE_VERSION: '',
  CONTROLLER_DIRECTORY: path.join(__dirname, 'controllers'),
  PROJECT_DIR: __dirname,
  JWT_SECRET: process.env.JWT_SECRET || 'cys_fase2_secreto_jwt_super_seguro_2026',
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || '24h',
};
config.OPENAPI_YAML = path.join(config.ROOT_DIR, 'api', 'openapi.yaml');
config.FULL_PATH = `${config.URL_PATH}:${config.URL_PORT}/${config.BASE_VERSION}`;
config.FILE_UPLOAD_PATH = path.join(config.PROJECT_DIR, 'uploaded_files');

module.exports = config;
