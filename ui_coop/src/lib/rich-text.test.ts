import { describe, expect, it } from "vitest";
import { richTextToPlainText, sanitizeRichText } from "./rich-text";

describe("rich-text utilities", () => {
  it("sanitizes allowed HTML without throwing on DOMParser document root", () => {
    const html =
      '<p style="text-align: center; color: red;">Welcome to <strong>TheCoop</strong>!</p>';
    const sanitized = sanitizeRichText(html);
    expect(sanitized).toContain("<p");
    expect(sanitized).toContain("text-align: center");
    expect(sanitized).not.toContain("color: red");
    expect(sanitized).toContain("<strong>TheCoop</strong>");
  });

  it("removes forbidden elements and unwraps disallowed tags while preserving text", () => {
    const html =
      '<section><font>Cozy</font> cabin</section><script>alert("xss")</script><iframe src="https://evil.example"></iframe>';
    const sanitized = sanitizeRichText(html);
    expect(sanitized).toBe("Cozy cabin");
  });

  it("strips unsafe javascript: hrefs and hardens valid links", () => {
    const html =
      '<a href="javascript:alert(1)">Bad</a><a href="https://example.com" onclick="evil()">Good</a>';
    const sanitized = sanitizeRichText(html);
    expect(sanitized).not.toContain("javascript:");
    expect(sanitized).not.toContain("onclick");
    expect(sanitized).toContain('href="https://example.com"');
    expect(sanitized).toContain('rel="noopener noreferrer"');
    expect(sanitized).toContain('target="_blank"');
  });

  it("converts rich text HTML to normalized plain text", () => {
    expect(richTextToPlainText("<p>Hello&nbsp;  <b>world</b></p>")).toBe("Hello world");
  });
});
