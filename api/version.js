// Live deployment version endpoint for automatic client refresh on Vercel.
// Works natively as a Vercel Serverless Function (/api/version) and Express route.

const fs = require('fs');
const path = require('path');

let _fallbackVersion = null;
function getFallbackVersion() {
  if (_fallbackVersion) return _fallbackVersion;
  try {
    const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    const m = html.match(/js\/main\.js\?v=([A-Za-z0-9._-]+)/);
    _fallbackVersion = m ? `asset-${m[1]}` : 'local';
  } catch (e) {
    _fallbackVersion = 'local';
  }
  return _fallbackVersion;
}

module.exports = function versionHandler(req, res) {
  if (req.method && req.method !== 'GET' && req.method !== 'HEAD') {
    res.statusCode = 405;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ error: 'Method Not Allowed' }));
    return;
  }

  const deployId = process.env.VERCEL_DEPLOYMENT_ID || '';
  const commitSha = process.env.VERCEL_GIT_COMMIT_SHA || '';
  const env = process.env.VERCEL_ENV || (process.env.VERCEL ? 'production' : 'local');
  const version = deployId || commitSha || getFallbackVersion();

  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');

  if (req.method === 'HEAD') {
    res.end();
    return;
  }

  res.end(JSON.stringify({
    version,
    sha: commitSha ? commitSha.slice(0, 7) : null,
    env,
  }));
};
