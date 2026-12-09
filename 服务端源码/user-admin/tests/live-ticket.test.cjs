const test = require('node:test');
const assert = require('node:assert/strict');
const { issueLiveTicket, verifyLiveTicket } = require('../live-ticket.cjs');

test('短期直播凭证绑定逐局、租约与设备，篡改或过期无效', () => {
  const secret = '1'.repeat(64);
  const now = 1_000_000;
  const ticket = issueLiveTicket({ roundId: 'a'.repeat(64), leaseId: 'b'.repeat(64),
    userId: 3, deviceId: 'device-0001', localSlot: 2, gameName: '玩家乙', exeHash: 'A'.repeat(64) }, secret, now);
  const claim = verifyLiveTicket(ticket, secret, now + 1);
  assert.equal(claim.roundId, 'a'.repeat(64));
  assert.equal(claim.leaseId, 'b'.repeat(64));
  assert.equal(claim.userId, 3);
  assert.equal(claim.deviceId, 'device-0001');
  assert.equal(claim.localSlot, 2);
  assert.equal(verifyLiveTicket(ticket, secret, now + 600_000), null);
  assert.equal(verifyLiveTicket(ticket, '2'.repeat(64), now + 1), null);
  assert.equal(verifyLiveTicket(`x${ticket.slice(1)}`, secret, now + 1), null);
});
