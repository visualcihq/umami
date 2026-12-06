// Loaded with `node --import` so that screenshots don't change from one run to
// the next: the clock starts at VISUALCI_NOW (and keeps running), and with
// VISUALCI_SEED set, Math.random and crypto.randomUUID are seeded too (for the
// sample data generator only; the server keeps real randomness).
import crypto from 'node:crypto';
import { syncBuiltinESMExports } from 'node:module';

const start = Date.parse(process.env.VISUALCI_NOW ?? '');

if (!Number.isNaN(start)) {
  const RealDate = Date;
  const startedAt = RealDate.now();
  const now = () => start + (RealDate.now() - startedAt);

  // A function rather than a subclass, so the statics (Date.UTC, Date.parse)
  // and instanceof keep working for every caller.
  function VisualCIDate(...args) {
    if (!new.target) return new RealDate(now()).toString();
    return args.length === 0 ? new RealDate(now()) : new RealDate(...args);
  }
  Object.setPrototypeOf(VisualCIDate, RealDate);
  VisualCIDate.prototype = RealDate.prototype;
  VisualCIDate.now = now;
  VisualCIDate.UTC = RealDate.UTC;
  VisualCIDate.parse = RealDate.parse;

  globalThis.Date = VisualCIDate;
}

if (process.env.VISUALCI_SEED) {
  // mulberry32
  let state = Number(process.env.VISUALCI_SEED) >>> 0;
  const random = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  Math.random = random;

  const randomUUID = () => {
    const bytes = Array.from({ length: 16 }, () => Math.floor(random() * 256));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = bytes.map(b => b.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  };

  // uuid uses node:crypto's randomUUID or the Web Crypto one, depending on its build.
  crypto.randomUUID = randomUUID;
  if (globalThis.crypto) {
    Object.defineProperty(globalThis.crypto, 'randomUUID', { value: randomUUID, configurable: true });
  }
  syncBuiltinESMExports();
}
