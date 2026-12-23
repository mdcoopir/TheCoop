const ALLOWED_TAGS = new Set([
  "P",
  "DIV",
  "BR",
  "STRONG",
  "B",
  "EM",
  "I",
  "U",
  "H2",
  "H3",
  "UL",
  "OL",
  "LI",
  "BLOCKQUOTE",
  "MARK",
  "SPAN",
  "A",
]);

export function sanitizeRichText(html: string): string {
  if (typeof DOMParser === "undefined") return "";

  const document = new DOMParser().parseFromString(html, "text/html");
  const forbidden = ["SCRIPT", "STYLE", "IFRAME", "OBJECT", "EMBED", "SVG", "FORM", "INPUT"];

  document.body.querySelectorAll(forbidden.join(",")).forEach((element) => {
    element.remove();
  });

  // Walk bottom-up inside document.body so unwrapping nested disallowed tags preserves children
  Array.from(document.body.querySelectorAll("*"))
    .reverse()
    .forEach((element) => {
      if (!ALLOWED_TAGS.has(element.tagName)) {
        element.replaceWith(...Array.from(element.childNodes));
        return;
      }

      for (const attribute of Array.from(element.attributes)) {
        if (attribute.name.toLowerCase() === "href" && element.tagName === "A") {
          const value = attribute.value.trim();
          if (!/^https?:\/\/|^mailto:/i.test(value)) {
            element.removeAttribute(attribute.name);
          }
          continue;
        }

        if (attribute.name.toLowerCase() === "style") {
          const styles = attribute.value
            .split(";")
            .map((item) => item.trim())
            .filter((item) => {
              if (/^text-align\s*:\s*(left|center|right|justify)$/i.test(item)) return true;
              if (element.tagName !== "SPAN") return false;
              return /^background-color\s*:\s*(#[0-9a-f]{6}|rgb\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\))$/i.test(item);
            });
          if (styles.length > 0) {
            element.setAttribute("style", styles.join(";"));
          } else {
            element.removeAttribute(attribute.name);
          }
          continue;
        }

        element.removeAttribute(attribute.name);
      }

      if (element.tagName === "A") {
        element.setAttribute("target", "_blank");
        element.setAttribute("rel", "noopener noreferrer");
      }
    });

  return document.body.innerHTML;
}

export function richTextToPlainText(html: string): string {
  if (typeof DOMParser === "undefined") return "";
  const document = new DOMParser().parseFromString(html, "text/html");
  return (document.body.textContent ?? "").replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
}
