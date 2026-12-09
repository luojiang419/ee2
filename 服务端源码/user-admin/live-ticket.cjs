const { createHmac, randomBytes, timingSafeEqual } = require('node:crypto');

const ID = /^[a-f0-9]{64}$/;

function signingKey(hex) {
  if (!/^[a-f0-9]{64}$/i.test(hex || '')) throw new Error('Live signing key is unavailable');
  return Buffer.from(hex, 'hex');
}

function issueLiveTicket({ roundId, leaseId, userId, deviceId, localSlot, gameName, exeHash }, secret, now = Date.now()) {
  if (!ID.test(roundId) || !ID.test(leaseId) || !Number.isSafeInteger(userId) || userId < 1 ||
      typeof deviceId !== 'string' || deviceId.length < 8 || deviceId.length > 128 ||
      !Number.isInteger(localSlot) || localSlot < 1 || localSlot > 10 ||
      typeof gameName !== 'string' || !gameName || gameName.length > 64 ||
      !/^[A-F0-9]{64}$/.test(exeHash || '')) {
    throw new Error('Invalid live ticket identity');
  }
  const payload = Buffer.from(JSON.stringify({ v: 1, roundId, leaseId, userId, deviceId, localSlot, gameName, exeHash,
    issuedAt: now, expiresAt: now + 10 * 60_000, nonce: randomBytes(16).toString('hex') })).toString('base64url');
  const signature = createHmac('sha256', signingKey(secret)).update(payload).digest('base64url');
  return `${payload}.${signature}`;
}

function verifyLiveTicket(ticket, secret, now = Date.now()) {
  if (typeof ticket !== 'string' || ticket.length > 1024 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(ticket)) {
    return null;
  }
  const [payload, signature] = ticket.split('.');
  const expected = createHmac('sha256', signingKey(secret)).update(payload).digest();
  const supplied = Buffer.from(signature, 'base64url');
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return null;
  try {
    const claim = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (claim.v !== 1 || !ID.test(claim.roundId) || !ID.test(claim.leaseId) ||
        !Number.isSafeInteger(claim.userId) || claim.userId < 1 ||
        typeof claim.deviceId !== 'string' || claim.deviceId.length < 8 || claim.deviceId.length > 128 ||
        !Number.isInteger(claim.localSlot) || claim.localSlot < 1 || claim.localSlot > 10 ||
        typeof claim.gameName !== 'string' || !claim.gameName || claim.gameName.length > 64 ||
        !/^[A-F0-9]{64}$/.test(claim.exeHash || '') ||
        !Number.isSafeInteger(claim.issuedAt) || !Number.isSafeInteger(claim.expiresAt) ||
        now < claim.issuedAt - 30_000 || now >= claim.expiresAt || claim.expiresAt - claim.issuedAt !== 600_000) return null;
    return claim;
  } catch {
    return null;
  }
}

module.exports = { issueLiveTicket, verifyLiveTicket };
