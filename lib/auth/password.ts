export function validateNewPassword(
  password: string,
  confirmation: string,
): string | null {
  if (password.length < 12) {
    return "Password must be at least 12 characters.";
  }
  if (!/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/[0-9]/.test(password)) {
    return "Password must include lowercase, uppercase, and a number.";
  }
  if (password !== confirmation) {
    return "Passwords do not match.";
  }
  return null;
}
