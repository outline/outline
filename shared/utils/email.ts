/**
 * Parse an email address into its local and domain parts.
 *
 * @param email The email address to parse
 * @returns The local and domain parts of the email address, in lowercase
 */
export function parseEmail(email: string): { local: string; domain: string } {
  const normalized = email.toLowerCase();

  // Account for quoted local part containing "@".
  const atIndex = normalized.lastIndexOf("@");
  const domain = normalized.slice(atIndex + 1);

  if (atIndex === -1 || !domain) {
    throw new Error("Invalid email address");
  }

  return { local: normalized.slice(0, atIndex), domain };
}
