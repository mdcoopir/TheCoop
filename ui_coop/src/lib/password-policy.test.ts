import { describe, expect, it } from "vitest";
import { PASSWORD_MIN_LENGTH, evaluatePasswordPolicy } from "./password-policy";

describe("evaluatePasswordPolicy", () => {
  it("flags each missing requirement and scores weak passwords accurately", () => {
    const res = evaluatePasswordPolicy("short");
    expect(res.isValid).toBe(false);
    expect(res.strength).toBe("weak");
    expect(res.firstError).toContain(`at least ${PASSWORD_MIN_LENGTH} characters`);
    expect(res.firstError).toContain("uppercase");
    expect(res.firstError).toContain("number");
    expect(res.firstError).toContain("special character");
  });

  it("rejects long passwords missing complexity", () => {
    const res = evaluatePasswordPolicy("alllowercaseletters");
    expect(res.isValid).toBe(false);
    expect(res.score).toBe(2);
  });

  it("accepts strong passwords meeting all 5 requirements", () => {
    const res = evaluatePasswordPolicy("Vacation#2027");
    expect(res.isValid).toBe(true);
    expect(res.score).toBe(5);
    expect(res.strength).toBe("strong");
    expect(res.firstError).toBeNull();
  });

  it("rejects passwords exceeding maximum length", () => {
    const res = evaluatePasswordPolicy(`A1!${"a".repeat(130)}`);
    expect(res.isValid).toBe(false);
    expect(res.exceedsMaxLength).toBe(true);
    expect(res.firstError).toContain("128");
  });
});
