export class ClientNameHelper {
  /**
   * Returns the canonical display name for a client application. Clients often
   * register a name with extra detail, such as "Claude Code (outline)". Names
   * of unknown clients are returned unchanged.
   *
   * @param name the name that the client registered.
   * @returns the canonical display name.
   */
  public static canonicalName(name: string): string {
    const trimmed = name.trim();
    return (
      knownClients.find((client) => client.pattern.test(trimmed))?.name ??
      trimmed
    );
  }
}

/** A known client application and the pattern that matches its registered name. */
interface KnownClient {
  /** Matches the name that the client registers. */
  pattern: RegExp;
  /** The canonical display name. */
  name: string;
}

/**
 * Known client applications, in alphabetical order. The first match wins, so a
 * more specific name must come before a name that it starts with, e.g.
 * "Claude Code" before "Claude".
 */
const knownClients: KnownClient[] = [
  { pattern: /^amazon q\b/i, name: "Amazon Q" },
  { pattern: /^chatgpt\b/i, name: "ChatGPT" },
  { pattern: /^claude code\b/i, name: "Claude Code" },
  { pattern: /^claude\b/i, name: "Claude" },
  { pattern: /^cline\b/i, name: "Cline" },
  { pattern: /^codex\b/i, name: "Codex" },
  { pattern: /^continue\b/i, name: "Continue" },
  { pattern: /^copilot studio\b/i, name: "Microsoft Copilot" },
  { pattern: /^cursor\b/i, name: "Cursor" },
  { pattern: /^gemini cli\b/i, name: "Gemini CLI" },
  { pattern: /^gemini\b/i, name: "Gemini" },
  { pattern: /^github copilot\b/i, name: "GitHub Copilot" },
  { pattern: /^goose\b/i, name: "Goose" },
  { pattern: /^jetbrains\b/i, name: "JetBrains" },
  { pattern: /^junie\b/i, name: "Junie" },
  { pattern: /^kiro\b/i, name: "Kiro" },
  { pattern: /^(le chat|mistral)\b/i, name: "Le Chat" },
  { pattern: /^lovable\b/i, name: "Lovable" },
  { pattern: /^manus\b/i, name: "Manus" },
  { pattern: /^microsoft copilot\b/i, name: "Microsoft Copilot" },
  { pattern: /^n8n\b/i, name: "n8n" },
  { pattern: /^perplexity\b/i, name: "Perplexity" },
  { pattern: /^raycast\b/i, name: "Raycast" },
  { pattern: /^replit\b/i, name: "Replit" },
  { pattern: /^roo code\b/i, name: "Roo Code" },
  { pattern: /^(visual studio code|vs ?code)\b/i, name: "VS Code" },
  { pattern: /^warp\b/i, name: "Warp" },
  { pattern: /^windsurf\b/i, name: "Windsurf" },
  { pattern: /^zapier\b/i, name: "Zapier" },
  { pattern: /^zed\b/i, name: "Zed" },
];
