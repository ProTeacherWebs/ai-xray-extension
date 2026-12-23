import { describe, expect, it } from 'vitest';
import { createZipBytes } from '../../src/shared/zip';

describe('createZipBytes', () => {
  it('builds a valid STORE PKZIP archive with expected file names', () => {
    const bytes = createZipBytes([
      { name: 'block.html', content: '<section>Hello</section>' },
      { name: 'fields.json', content: JSON.stringify({ ru: { title: 'Привет' }, uz: { title: 'Salom' } }) },
    ]);

    // PK\x03\x04 local file header signature
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
    expect(bytes[2]).toBe(0x03);
    expect(bytes[3]).toBe(0x04);

    const text = new TextDecoder().decode(bytes);
    expect(text).toContain('block.html');
    expect(text).toContain('fields.json');
    expect(text).toContain('<section>Hello</section>');
  });
});
