/**
 * Parse an email address into its local and domain parts.
 *
 * @param email The email address to parse
 * @returns The local and domain parts of the email address, in lowercase
 */
export function parseEmail(email: string): { local: string; domain: string } {
  const lowered = email.toLowerCase();
  const atIndex = lowered.lastIndexOf("@");
  const local = atIndex === -1 ? "" : lowered.slice(0, atIndex);
  const domain = atIndex === -1 ? "" : lowered.slice(atIndex + 1);

  if (!local || !domain) {
    throw new Error("Invalid email address");
  }

  return { local, domain };
}
