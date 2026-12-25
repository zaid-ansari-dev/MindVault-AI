import { describe, it, expect } from 'vitest';
import { chunkText } from '../src/utils/chunker.js';

describe('chunkText — hard size guarantee', () => {
  it('never returns a chunk longer than maxChars (small maxChars)', () => {
    const text = Array.from({ length: 30 }, (_, i) =>
      `Paragraph ${i}. ` + 'x'.repeat(150)
    ).join('\n\n');
    const chunks = chunkText(text, { maxChars: 500, overlapChars: 100 });
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) {
      expect(c.content.length).toBeLessThanOrEqual(500);
    }
  });

  it('never returns a chunk longer than maxChars (large overlap)', () => {
    const text = Array.from({ length: 20 }, (_, i) =>
      `Segment ${i}. ` + 'y'.repeat(200)
    ).join('\n\n');
    const chunks = chunkText(text, { maxChars: 600, overlapChars: 300 });
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) {
      expect(c.content.length).toBeLessThanOrEqual(600);
    }
  });

  it('never returns a chunk longer than maxChars (tiny maxChars)', () => {
    const text = 'word '.repeat(500);
    const chunks = chunkText(text, { maxChars: 100, overlapChars: 20 });
    for (const c of chunks) {
      expect(c.content.length).toBeLessThanOrEqual(100);
    }
  });

  it('never returns a chunk longer than maxChars (overlap at the boundary)', () => {
    const text = Array.from({ length: 12 }, (_, i) =>
      `Block ${i}. ` + 'q'.repeat(180)
    ).join('\n\n');
    const chunks = chunkText(text, { maxChars: 400, overlapChars: 200 });
    for (const c of chunks) {
      expect(c.content.length).toBeLessThanOrEqual(400);
    }
  });

  it('never returns a chunk longer than maxChars (giant single paragraph)', () => {
    const text = 'This is a sentence. '.repeat(1000);
    const chunks = chunkText(text, { maxChars: 300, overlapChars: 50 });
    for (const c of chunks) {
      expect(c.content.length).toBeLessThanOrEqual(300);
    }
  });
});

describe('chunkText — behaviour', () => {
  it('returns empty array for empty / whitespace-only / non-string input', () => {
    expect(chunkText('')).toEqual([]);
    expect(chunkText('   \n\n  ')).toEqual([]);
    expect(chunkText(null)).toEqual([]);
    expect(chunkText(undefined)).toEqual([]);
    expect(chunkText(42)).toEqual([]);
  });

  it('returns a single chunk with index 0 for short text', () => {
    const chunks = chunkText('Short paragraph about operating systems.', {
      maxChars: 500,
    });
    expect(chunks).toHaveLength(1);
    expect(chunks[0].chunkIndex).toBe(0);
    expect(chunks[0].content).toContain('operating systems');
  });

  it('preserves paragraph boundaries when possible', () => {
    const text = 'First paragraph.\n\nSecond paragraph.\n\nThird paragraph.';
    const chunks = chunkText(text, { maxChars: 500 });
    expect(chunks).toHaveLength(1);
    expect(chunks[0].content).toContain('First paragraph.');
    expect(chunks[0].content).toContain('Third paragraph.');
  });

  it('produces strictly sequential chunk indices from 0', () => {
    const text = Array.from({ length: 20 }, (_, i) =>
      `Block ${i}. `.repeat(30)
    ).join('\n\n');
    const chunks = chunkText(text, { maxChars: 500, overlapChars: 50 });
    expect(chunks.length).toBeGreaterThan(1);
    chunks.forEach((c, i) => expect(c.chunkIndex).toBe(i));
  });

  it('applies overlap between consecutive chunks', () => {
    const text = Array.from({ length: 10 }, (_, i) =>
      `Para ${i} ` + 'z'.repeat(250)
    ).join('\n\n');
    const chunks = chunkText(text, { maxChars: 600, overlapChars: 100 });
    expect(chunks.length).toBeGreaterThan(1);
    const tail = chunks[0].content.slice(-50);
    expect(chunks[1].content).toContain(tail.slice(-20));
  });

  it('handles a giant unbroken string', () => {
    const text = 'a'.repeat(5000);
    const chunks = chunkText(text, { maxChars: 500, overlapChars: 50 });
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) {
      expect(c.content.length).toBeLessThanOrEqual(500);
    }
  });

  it('handles unicode safely and preserves characters', () => {
    const text = 'こんにちは世界。'.repeat(200) + '\n\n' + '🎉🎉🎉'.repeat(50);
    const chunks = chunkText(text, { maxChars: 500, overlapChars: 50 });
    for (const c of chunks) {
      expect(c.content.length).toBeLessThanOrEqual(500);
    }
    const all = chunks.map((c) => c.content).join('');
    expect(all).toContain('🎉');
    expect(all).toContain('こんにちは');
  });

  it('normalizes CRLF and repeated whitespace', () => {
    const text = 'Line A\r\n\r\n\r\nLine B      with     spaces.';
    const chunks = chunkText(text, { maxChars: 500 });
    expect(chunks[0].content).not.toContain('\r');
    expect(chunks[0].content).not.toMatch(/  +/);
  });

  it('never produces empty chunks', () => {
    const text = 'Hello.\n\n\n\nWorld.\n\n\n\n';
    const chunks = chunkText(text, { maxChars: 500 });
    for (const c of chunks) {
      expect(c.content.trim().length).toBeGreaterThan(0);
    }
  });
});

describe('chunkText — invalid options', () => {
  it('rejects maxChars below 100', () => {
    expect(() => chunkText('text', { maxChars: 50 })).toThrow();
  });

  it('rejects non-integer maxChars', () => {
    expect(() => chunkText('text', { maxChars: 500.5 })).toThrow();
  });

  it('rejects negative overlapChars', () => {
    expect(() => chunkText('text', { maxChars: 500, overlapChars: -1 })).toThrow();
  });

  it('rejects overlapChars greater than maxChars / 2', () => {
    expect(() => chunkText('text', { maxChars: 500, overlapChars: 300 })).toThrow();
  });

  it('accepts overlapChars exactly equal to maxChars / 2', () => {
    expect(() =>
      chunkText('some text', { maxChars: 500, overlapChars: 250 })
    ).not.toThrow();
  });
});