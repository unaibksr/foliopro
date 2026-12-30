import { describe, expect, it } from 'vitest';
import { escapeHtml, sanitizeHttpUrl } from './text';

describe('security text helpers', () => {
  it('escapes HTML special characters to prevent XSS', () => {
    expect(escapeHtml(`<script>alert("x" & 'y')</script>`)).toBe(
      '&lt;script&gt;alert(&quot;x&quot; &amp; &#39;y&#39;)&lt;/script&gt;',
    );
  });

  it('allows only http and https URLs in sanitizeHttpUrl', () => {
    expect(sanitizeHttpUrl('https://example.com/notes?a=1')).toBe(
      'https://example.com/notes?a=1',
    );
    expect(sanitizeHttpUrl('  http://localhost:5173/test  ')).toBe(
      'http://localhost:5173/test',
    );
    expect(sanitizeHttpUrl('javascript:alert(1)')).toBeNull();
    expect(sanitizeHttpUrl('data:text/html,<script>alert(1)</script>')).toBeNull();
    expect(sanitizeHttpUrl('not a url')).toBeNull();
    expect(sanitizeHttpUrl('')).toBeNull();
  });
});
