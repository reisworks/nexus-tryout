// Armazenamento seguro de credenciais: AES-256-GCM com chave-mestra local.
// A chave vem de NC_MASTER_KEY (base64, 32 bytes) ou é gerada em data/master.key (permissão 600).
// Credenciais NUNCA voltam ao navegador: a API só devolve versões mascaradas.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export function loadOrCreateSecrets(dataDir) {
  const file = path.join(dataDir, 'auth.json');
  let saved = {};
  if (fs.existsSync(file)) saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  const gen = () => crypto.randomBytes(24).toString('base64url');
  const out = {
    adminToken: process.env.NC_ADMIN_TOKEN || saved.adminToken || gen(),
    ingestToken: process.env.NC_INGEST_TOKEN || saved.ingestToken || gen(),
  };
  if (!process.env.NC_ADMIN_TOKEN || !process.env.NC_INGEST_TOKEN) {
    fs.writeFileSync(file, JSON.stringify({ adminToken: out.adminToken, ingestToken: out.ingestToken }, null, 2), { mode: 0o600 });
  }
  return out;
}

export function createVault(dataDir) {
  let key;
  if (process.env.NC_MASTER_KEY) {
    key = Buffer.from(process.env.NC_MASTER_KEY, 'base64');
  } else {
    const file = path.join(dataDir, 'master.key');
    if (!fs.existsSync(file)) fs.writeFileSync(file, crypto.randomBytes(32).toString('base64'), { mode: 0o600 });
    key = Buffer.from(fs.readFileSync(file, 'utf8').trim(), 'base64');
  }
  if (key.length !== 32) throw new Error('NC_MASTER_KEY precisa ter 32 bytes em base64');
  return {
    encrypt(obj) {
      const iv = crypto.randomBytes(12);
      const c = crypto.createCipheriv('aes-256-gcm', key, iv);
      const enc = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
      return [iv, c.getAuthTag(), enc].map((b) => b.toString('base64')).join('.');
    },
    decrypt(str) {
      if (!str) return {};
      const [iv, tag, enc] = str.split('.').map((s) => Buffer.from(s, 'base64'));
      const d = crypto.createDecipheriv('aes-256-gcm', key, iv);
      d.setAuthTag(tag);
      return JSON.parse(Buffer.concat([d.update(enc), d.final()]).toString('utf8'));
    },
  };
}

export function mask(v) {
  if (!v) return '';
  const s = String(v);
  return s.length <= 8 ? '••••' : `${s.slice(0, 3)}••••${s.slice(-3)}`;
}

export function safeEqual(a, b) {
  const x = Buffer.from(String(a ?? ''));
  const y = Buffer.from(String(b ?? ''));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
