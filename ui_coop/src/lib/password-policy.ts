export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;

export const PASSWORD_POLICY_SUMMARY =
  "Password must be at least 12 characters and include uppercase, lowercase, a number, and a special character.";

export interface PasswordRuleResult {
  id: "length" | "uppercase" | "lowercase" | "number" | "special";
  label: string;
  met: boolean;
}

export interface PasswordEvaluation {
  rules: PasswordRuleResult[];
  isValid: boolean;
  exceedsMaxLength: boolean;
  score: number;
  strength: "empty" | "weak" | "fair" | "good" | "strong";
  firstError: string | null;
}

export function evaluatePasswordPolicy(password: string): PasswordEvaluation {
  const rules: PasswordRuleResult[] = [
    {
      id: "length",
      label: `At least ${PASSWORD_MIN_LENGTH} characters`,
      met: password.length >= PASSWORD_MIN_LENGTH,
    },
    {
      id: "uppercase",
      label: "Uppercase letter (A–Z)",
      met: /[A-Z]/.test(password),
    },
    {
      id: "lowercase",
      label: "Lowercase letter (a–z)",
      met: /[a-z]/.test(password),
    },
    {
      id: "number",
      label: "Number (0–9)",
      met: /[0-9]/.test(password),
    },
    {
      id: "special",
      label: "Special character (!@#$…)",
      met: /[^A-Za-z0-9\s]/.test(password),
    },
  ];

  const exceedsMaxLength = password.length > PASSWORD_MAX_LENGTH;
  const score = rules.filter((r) => r.met).length;
  const isValid = score === rules.length && !exceedsMaxLength;

  const strength: PasswordEvaluation["strength"] =
    password.length === 0
      ? "empty"
      : score <= 2
        ? "weak"
        : score === 3
          ? "fair"
          : score === 4
            ? "good"
            : "strong";

  let firstError: string | null = null;
  if (exceedsMaxLength) {
    firstError = `Password cannot exceed ${PASSWORD_MAX_LENGTH} characters.`;
  } else if (!isValid) {
    const unmet = rules.filter((r) => !r.met).map((r) => r.label.toLowerCase());
    firstError = `Password needs: ${unmet.join(", ")}.`;
  }

  return {
    rules,
    isValid,
    exceedsMaxLength,
    score,
    strength,
    firstError,
  };
}
