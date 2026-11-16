// Self-contained EIP-55 Checksum Address Validation

function keccak256(input: Buffer | string): string {
  const bytes = Buffer.isBuffer(input) ? input : Buffer.from(input, 'utf8');
  const state = new BigUint64Array(25);
  const rate = 136;
  let offset = 0;

  const RC = [
    0x0000000000000001n, 0x0000000000008082n, 0x800000000000808an, 0x8000000080008000n,
    0x000000000000808bn, 0x0000000080000001n, 0x8000000080008081n, 0x8000000000008009n,
    0x000000000000008an, 0x0000000000000088n, 0x0000000080008009n, 0x000000008000000an,
    0x000000008000808bn, 0x800000000000008bn, 0x8000000000008089n, 0x8000000000008003n,
    0x8000000000008002n, 0x8000000000000080n, 0x000000000000800an, 0x800000008000000an,
    0x8000000080008081n, 0x8000000000008080n, 0x0000000080000001n, 0x8000000080008008n,
  ];

  const ROT = [
    0, 1, 62, 28, 27, 36, 44, 6, 55, 20, 3, 10, 43, 25, 39, 41, 45, 15, 21, 8, 18, 2, 61, 56, 14,
  ];

  function rotl64(n: bigint, s: number): bigint {
    const shift = BigInt(s % 64);
    return ((n << shift) | (n >> (64n - shift))) & 0xffffffffffffffffn;
  }

  function permute() {
    for (let round = 0; round < 24; round++) {
      const C = new BigUint64Array(5);
      for (let x = 0; x < 5; x++) {
        C[x] = state[x] ^ state[x + 5] ^ state[x + 10] ^ state[x + 15] ^ state[x + 20];
      }
      const D = new BigUint64Array(5);
      for (let x = 0; x < 5; x++) {
        D[x] = C[(x + 4) % 5] ^ rotl64(C[(x + 1) % 5], 1);
      }
      for (let i = 0; i < 25; i++) {
        state[i] ^= D[i % 5];
      }

      const B = new BigUint64Array(25);
      for (let x = 0; x < 5; x++) {
        for (let y = 0; y < 5; y++) {
          const idx = x + 5 * y;
          const newIdx = y + 5 * ((2 * x + 3 * y) % 5);
          B[newIdx] = rotl64(state[idx], ROT[idx]);
        }
      }

      for (let x = 0; x < 5; x++) {
        for (let y = 0; y < 5; y++) {
          state[x + 5 * y] = B[x + 5 * y] ^ (~B[((x + 1) % 5) + 5 * y] & B[((x + 2) % 5) + 5 * y]);
        }
      }

      state[0] ^= RC[round];
    }
  }

  while (offset + rate <= bytes.length) {
    for (let i = 0; i < rate / 8; i++) {
      state[i] ^= bytes.readBigUInt64LE(offset + i * 8);
    }
    permute();
    offset += rate;
  }

  const pad = Buffer.alloc(rate, 0);
  const remaining = bytes.length - offset;
  if (remaining > 0) {
    bytes.copy(pad, 0, offset, bytes.length);
  }
  pad[remaining] ^= 0x01;
  pad[rate - 1] ^= 0x80;

  for (let i = 0; i < rate / 8; i++) {
    state[i] ^= pad.readBigUInt64LE(i * 8);
  }
  permute();

  const out = Buffer.alloc(32);
  for (let i = 0; i < 4; i++) {
    out.writeBigUInt64LE(state[i], i * 8);
  }
  return out.toString('hex');
}

/**
 * Validates whether an address conforms to EIP-55 checksum standards.
 * Rejects non-hex, invalid lengths, and addresses where mixed-case casing does not match the keccak256 hash.
 */
export function isValidChecksumAddress(address: string): boolean {
  if (typeof address !== 'string') return false;
  if (!/^0x[0-9a-fA-F]{40}$/.test(address)) return false;

  const addr = address.slice(2);
  const lower = addr.toLowerCase();
  const hash = keccak256(lower);

  for (let i = 0; i < 40; i++) {
    const char = addr[i];
    const hashNibble = parseInt(hash[i], 16);
    if (hashNibble > 7) {
      if (char !== lower[i].toUpperCase()) return false;
    } else {
      if (char !== lower[i]) return false;
    }
  }
  return true;
}

/**
 * Converts any valid 20-byte hex address to its EIP-55 checksummed format.
 */
export function toChecksumAddress(address: string): string {
  if (!/^0x[0-9a-fA-F]{40}$/.test(address)) {
    throw new Error('Invalid address format');
  }
  const addr = address.slice(2).toLowerCase();
  const hash = keccak256(addr);
  let ret = '0x';
  for (let i = 0; i < 40; i++) {
    if (parseInt(hash[i], 16) > 7) {
      ret += addr[i].toUpperCase();
    } else {
      ret += addr[i];
    }
  }
  return ret;
}
