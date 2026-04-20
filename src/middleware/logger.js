'use strict';

module.exports = function requestLogger(req, res, next) {
  const start = Date.now();
  res.on('finish', () => {
    const ms     = Date.now() - start;
    const color  = res.statusCode >= 400 ? '\x1b[31m' : '\x1b[32m';
    const reset  = '\x1b[0m';
    const group  = req.path.startsWith('/control') ? '⚙ ' : '⇄ ';
    console.log(`${color}${group}${req.method} ${req.path} → ${res.statusCode} (${ms}ms)${reset}`);
  });
  next();
};
