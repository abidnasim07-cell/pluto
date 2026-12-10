export const MIN_PASSWORD = 8;

/** What is wrong with the typed passwords, or null when they can be saved. */
export function passwordProblem(current: string, next: string, confirm: string): string | null {
  if (!current) return "Enter your current password";
  if (next.length < MIN_PASSWORD)
    return `The new password needs at least ${MIN_PASSWORD} characters`;
  if (next !== confirm) return "The new passwords do not match";
  if (next === current) return "The new password must be different from the current one";
  return null;
}
