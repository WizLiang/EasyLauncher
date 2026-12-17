'use strict';
const https = require('https');

const releaseApiUrl = 'https://api.github.com/repos/WizLiang/EasyLauncher/releases/latest';
const maxBytes = 256 * 1024;
const maxRedirects = 2;

function parseVersion(value) {
  if (typeof value !== 'string') return null;
  const match = /^v?(\d{1,8})\.(\d{1,8})\.(\d{1,8})$/i.exec(value.trim());
  return match ? match.slice(1).map(Number) : null;
}

function extractRemoteVersion(payload) {
  if (typeof payload !== 'string') return null;
  const trimmed = payload.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('{')) {
    try {
      const data = JSON.parse(trimmed);
      if (data && !data.draft && !data.prerelease && typeof data.tag_name === 'string') {
        return data.tag_name;
      }
      return null;
    } catch (_) {
      return null;
    }
  }
  return trimmed;
}

function newerVersion(remote, current) {
  const candidate = extractRemoteVersion(remote);
  // Only the installed Community build can be a preview. The remote release
  // must still be stable, including when it has the same numeric version.
  const preview = typeof current === 'string' &&
    /^(v?\d+\.\d+\.\d+)-(?:alpha|beta|rc)\.\d{1,8}$/i.exec(current.trim());
  const latest = parseVersion(candidate), installed = parseVersion(preview ? preview[1] : current);
  if (!latest || !installed) return null;
  const difference = latest.findIndex((part, index) => part !== installed[index]);
  const newer = difference < 0 ? Boolean(preview) : latest[difference] > installed[difference];
  return newer ? latest.join('.') : null;
}

function releaseDetails(payload, current) {
  const latest = newerVersion(payload, current);
  if (!latest) return null;
  const body = payload.trim().startsWith('{') ? JSON.parse(payload).body : '';
  const summary = typeof body === 'string' ? body.split(/^## +安装/m)[0].replace(/^## +更新内容\s*/m, '').trim() : '';
  return { latest, notes: summary.slice(0, 2000) };
}

function allowedRedirectUrl(location, base) {
  try {
    const target = new URL(location, base);
    if (target.protocol !== 'https:') return null;
    if (target.hostname !== 'api.github.com' && !target.hostname.endsWith('.githubusercontent.com')) return null;
    return target.href;
  } catch (_) {
    return null;
  }
}

function checkForUpdate(current, url = releaseApiUrl, redirectsLeft = maxRedirects) {
  return new Promise(resolve => {
    let settled = false;
    const finish = value => {
      if (!settled) {
        settled = true;
        resolve(value);
      }
    };
    const headers = {
      'Accept': 'application/vnd.github+json',
      'Cache-Control': 'no-cache',
      'User-Agent': 'EasyLauncher/' + (String(current || '0.0.0').trim() || '0.0.0')
    };
    const request = https.get(url, { headers }, response => {
      const status = response.statusCode || 0;
      if ([301, 302, 307, 308].includes(status) && redirectsLeft > 0 && response.headers.location) {
        const nextUrl = allowedRedirectUrl(response.headers.location, url);
        response.resume();
        if (!nextUrl) {
          finish(null);
          return;
        }
        checkForUpdate(current, nextUrl, redirectsLeft - 1).then(finish);
        return;
      }
      if (status !== 200) {
        finish(null);
        request.destroy();
        return;
      }
      let bytes = 0;
      const chunks = [];
      response.on('data', chunk => {
        bytes += chunk.length;
        if (bytes <= maxBytes) chunks.push(chunk);
        else {
          finish(null);
          request.destroy();
        }
      });
      response.on('end', () => finish(releaseDetails(Buffer.concat(chunks).toString('utf8'), current)));
      response.on('error', () => finish(null));
    });
    const deadline = setTimeout(() => {
      finish(null);
      request.destroy();
    }, 5000);
    deadline.unref();
    request.on('close', () => clearTimeout(deadline));
    request.on('error', () => finish(null));
  });
}

module.exports = { releaseApiUrl, parseVersion, extractRemoteVersion, newerVersion, releaseDetails, checkForUpdate };
