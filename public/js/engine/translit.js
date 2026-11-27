// One transliterator for nine Indic scripts. Unicode lays out Devanagari,
// Bengali, Gurmukhi, Gujarati, Odia, Tamil, Telugu, Kannada and Malayalam in
// parallel 128-code-point blocks, so a single offset table covers all of them.
// The output is rough Latin used only for fuzzy matching, e.g.
// "నాకు నీళ్ళు కావాలి" -> "naaku niiLLu kaavaali" -> (folded) "naku nilu kavali".

const BLOCKS = [
  [0x0900, 'deva'],
  [0x0980, 'beng'],
  [0x0a00, 'guru'],
  [0x0a80, 'gujr'],
  [0x0b00, 'orya'],
  [0x0b80, 'taml'],
  [0x0c00, 'telu'],
  [0x0c80, 'knda'],
  [0x0d00, 'mlym'],
];

// Offsets within a block.
const VOWELS = {
  0x05: 'a', 0x06: 'aa', 0x07: 'i', 0x08: 'ii', 0x09: 'u', 0x0a: 'uu', 0x0b: 'ri', 0x0c: 'li',
  0x0d: 'e', 0x0e: 'e', 0x0f: 'e', 0x10: 'ai', 0x11: 'o', 0x12: 'o', 0x13: 'o', 0x14: 'au',
  0x60: 'rii', 0x61: 'lii',
};
const CONSONANTS = {
  0x15: 'k', 0x16: 'kh', 0x17: 'g', 0x18: 'gh', 0x19: 'ng',
  0x1a: 'ch', 0x1b: 'chh', 0x1c: 'j', 0x1d: 'jh', 0x1e: 'ny',
  0x1f: 't', 0x20: 'th', 0x21: 'd', 0x22: 'dh', 0x23: 'n',
  0x24: 't', 0x25: 'th', 0x26: 'd', 0x27: 'dh', 0x28: 'n', 0x29: 'n',
  0x2a: 'p', 0x2b: 'ph', 0x2c: 'b', 0x2d: 'bh', 0x2e: 'm',
  0x2f: 'y', 0x30: 'r', 0x31: 'r', 0x32: 'l', 0x33: 'l', 0x34: 'zh', 0x35: 'v',
  0x36: 'sh', 0x37: 'sh', 0x38: 's', 0x39: 'h',
};
const MATRAS = {
  0x3e: 'aa', 0x3f: 'i', 0x40: 'ii', 0x41: 'u', 0x42: 'uu', 0x43: 'ri', 0x44: 'rii',
  0x45: 'e', 0x46: 'e', 0x47: 'e', 0x48: 'ai', 0x49: 'o', 0x4a: 'o', 0x4b: 'o', 0x4c: 'au',
  0x62: 'li', 0x63: 'lii',
};
const VIRAMA = 0x4d;
const NUKTA = 0x3c;
// Script-specific extras at 0x58-0x5F and elsewhere.
const EXTRA = {
  deva: { 0x58: 'k', 0x59: 'kh', 0x5a: 'g', 0x5b: 'z', 0x5c: 'r', 0x5d: 'rh', 0x5e: 'f', 0x5f: 'y' },
  beng: { 0x5c: 'r', 0x5d: 'rh', 0x5f: 'y' },
  guru: { 0x59: 'kh', 0x5a: 'g', 0x5b: 'z', 0x5c: 'r', 0x5e: 'f' },
  telu: { 0x58: 'ts', 0x59: 'dz', 0x5a: 'r' },
  orya: { 0x5c: 'r', 0x5d: 'rh', 0x5f: 'y', 0x71: 'w' },
};
// Malayalam chillu letters (consonants with no vowel).
const CHILLU = { 0x0d7a: 'n', 0x0d7b: 'n', 0x0d7c: 'r', 0x0d7d: 'l', 0x0d7e: 'l', 0x0d7f: 'k', 0x0d54: 'm', 0x0d55: 'y', 0x0d56: 'zh' };
// Assamese ra/wa in the Bengali block.
const ASSAMESE = { 0x09f0: 'r', 0x09f1: 'w' };
// Hindi-family scripts drop the final inherent "a" (राम -> ram).
const SCHWA_DELETION = new Set(['deva', 'guru', 'gujr']);

function blockOf(cp) {
  for (const [base, name] of BLOCKS) if (cp >= base && cp < base + 0x80) return { base, name };
  return null;
}

const isWordChar = (ch) => /[\p{L}\p{M}\p{N}]/u.test(ch);

export function transliterate(text) {
  if (!text) return '';
  const out = [];
  let pendingA = false; // a consonant waits to see if a matra/virama follows
  let pendingScript = null;
  const flush = (atWordEnd) => {
    if (!pendingA) return;
    if (!(atWordEnd && SCHWA_DELETION.has(pendingScript))) out.push('a');
    pendingA = false;
  };

  const chars = Array.from(text.normalize('NFC'));
  for (let idx = 0; idx < chars.length; idx++) {
    const ch = chars[idx];
    const cp = ch.codePointAt(0);
    if (cp === 0x200c || cp === 0x200d) continue; // ZWNJ / ZWJ
    if (CHILLU[cp] || ASSAMESE[cp]) {
      flush(false);
      out.push(CHILLU[cp] || ASSAMESE[cp]);
      if (ASSAMESE[cp]) {
        pendingA = true;
        pendingScript = 'beng';
      }
      continue;
    }
    const block = blockOf(cp);
    if (!block) {
      flush(!isWordChar(ch));
      out.push(ch);
      continue;
    }
    const off = cp - block.base;
    const extra = EXTRA[block.name]?.[off];
    if (CONSONANTS[off] || extra) {
      flush(false);
      out.push(extra || CONSONANTS[off]);
      pendingA = true;
      pendingScript = block.name;
    } else if (MATRAS[off]) {
      pendingA = false;
      out.push(MATRAS[off]);
    } else if (off === VIRAMA) {
      pendingA = false;
    } else if (off === NUKTA || off === 0x3d || off === 0x55 || off === 0x56 || off === 0x57 || off === 0x71) {
      // nukta, avagraha, length marks, Gurmukhi addak: no sound of their own here
    } else if (VOWELS[off]) {
      flush(false);
      out.push(VOWELS[off]);
    } else if (off === 0x01 || off === 0x02 || off === 0x70) {
      flush(false);
      out.push('n'); // candrabindu / anusvara / tippi
    } else if (off === 0x03) {
      flush(false);
      out.push('h'); // visarga
    } else if (off === 0x64 || off === 0x65) {
      flush(true);
      out.push(' '); // danda
    } else if (off >= 0x66 && off <= 0x6f) {
      flush(true);
      out.push(String(off - 0x66));
    }
  }
  flush(true);
  return out.join('');
}

// Phonetic folding for Latin text: makes "neellu", "nelu" and "neLLu" compare equal-ish.
export function fold(text) {
  let s = text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ');
  s = s
    .replace(/ph/g, 'f')
    .replace(/sh/g, 's')
    .replace(/ch/g, 'c')
    .replace(/zh/g, 'l')
    .replace(/([kgcjtdpb])h/g, '$1')
    .replace(/ck/g, 'k')
    .replace(/q/g, 'k')
    .replace(/x/g, 'ks')
    .replace(/z/g, 'j')
    .replace(/w/g, 'v')
    .replace(/ee/g, 'i')
    .replace(/oo/g, 'u')
    .replace(/([a-z])\1+/g, '$1');
  return s.replace(/\s+/g, ' ').trim();
}

export function toMatchKey(text) {
  return fold(transliterate(text || ''));
}
