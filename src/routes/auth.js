'use strict';
const { Router } = require('express');
const { v4: uuidv4 } = require('uuid');
const store = require('../store');

const router = Router();

// POST /v1/auth
router.post('/', (req, res) => {
  const token     = `fake-jwt-${uuidv4()}`;
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

  store.setAuthToken(token, expiresAt);

  console.log(`[fake-np] Auth → token issued`);

  res.json({
    token,
    expires_in: 600,
  });
});

module.exports = router;
