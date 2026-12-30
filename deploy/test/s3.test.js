const test = require('node:test'), assert = require('node:assert');
const s3 = require('../control/s3');

// the worked example from AWS's own documentation (Signature V4, query string authentication)
test('presign matches the AWS documentation example', () => {
  const c = { host: 'examplebucket.s3.amazonaws.com', region: 'us-east-1', accessKey: 'AKIAIOSFODNN7EXAMPLE', secret: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY' };
  const u = s3.presign(c, 'GET', 'test.txt', { expires: 86400, now: new Date('2013-05-24T00:00:00Z') });
  assert.match(u, /X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404$/);
});

test('keys are encoded per segment, including Arabic names', () => {
  const c = { bucket: 'b', region: 'eu-central-1', accessKey: 'AKIAEXAMPLE', secret: 'x'.repeat(40) };
  const u = new URL(s3.presign(c, 'PUT', 'taqat/media/فيديو (1).mp4'));
  assert.equal(u.hostname, 'b.s3.eu-central-1.amazonaws.com');
  assert.match(u.pathname, /^\/taqat\/media\/%D9%81.*%20%281%29\.mp4$/);
  assert.equal(u.searchParams.get('X-Amz-SignedHeaders'), 'host');
});
