// Vercel serverless entry: every /api/* request arrives here (see vercel.json).
// vercel.json passes the original path in ?__p=..., and we restore it before Express routes the request,
// so routing works no matter how Vercel rewrites the URL.
const app = require('../app');

module.exports = (req, res) => {
  try {
    const u = new URL(req.url, 'http://local');
    if (u.searchParams.has('__p')) {
      const p = u.searchParams.get('__p').replace(/^\/+/, '');
      u.searchParams.delete('__p');
      const qs = u.searchParams.toString();
      req.url = `/api/${p}${qs ? `?${qs}` : ''}`;
    }
  } catch { /* leave the URL as it is */ }
  return app(req, res);
};
