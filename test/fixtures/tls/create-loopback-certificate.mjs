import { generateKeyPairSync, randomBytes, sign } from 'node:crypto';

// Minimal self-signed certificate for the loopback HTTPS test, generated in memory.
export function createLoopbackCertificate() {
  const der = (tag, ...parts) => {
    const body = Buffer.concat(parts);
    let length = Buffer.from([body.length]);
    if (body.length >= 128) {
      const hex = body.length.toString(16).padStart(Math.ceil(body.length.toString(16).length / 2) * 2, '0');
      const bytes = Buffer.from(hex, 'hex');
      length = Buffer.concat([Buffer.from([0x80 | bytes.length]), bytes]);
    }
    return Buffer.concat([Buffer.from([tag]), length, body]);
  };
  const seq = (...parts) => der(0x30, ...parts);
  const oid = hex => der(0x06, Buffer.from(hex, 'hex'));
  const algorithm = seq(oid('2a864886f70d01010b'), der(0x05));
  const name = seq(der(0x31, seq(oid('550403'), der(0x0c, Buffer.from('localhost')))));
  const time = date => der(0x17, Buffer.from(date.toISOString().replace(/[-:T]/g, '').slice(2, 14) + 'Z'));
  const now = Date.now();
  const validity = seq(time(new Date(now - 86400000)), time(new Date(now + 86400000)));
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const extension = (id, value, critical = false) => seq(oid(id), ...(critical ? [der(0x01, Buffer.from([0xff]))] : []), der(0x04, value));
  const extensions = der(0xa3, seq(
    extension('551d13', seq(der(0x01, Buffer.from([0xff]))), true),
    extension('551d11', seq(der(0x87, Buffer.from([127, 0, 0, 1]))))
  ));
  const serial = randomBytes(16);
  serial[0] = (serial[0] & 0x7f) || 1;
  const tbs = seq(der(0xa0, der(0x02, Buffer.from([2]))), der(0x02, serial), algorithm,
    name, validity, name, publicKey.export({ type: 'spki', format: 'der' }), extensions);
  const certificate = seq(tbs, algorithm, der(0x03, Buffer.from([0]), sign('sha256', tbs, privateKey)));
  const pem = (label, bytes) => Buffer.from('-----BEGIN ' + label + '-----\n' +
    bytes.toString('base64').match(/.{1,64}/g).join('\n') + '\n-----END ' + label + '-----\n');
  return { cert: pem('CERTIFICATE', certificate), key: privateKey.export({ type: 'pkcs8', format: 'pem' }) };
}
