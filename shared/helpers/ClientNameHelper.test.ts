import { ClientNameHelper } from "./ClientNameHelper";

describe("ClientNameHelper", () => {
  describe("canonicalName", () => {
    it.each([
      ["Claude Code (outline)", "Claude Code"],
      ["Claude Code", "Claude Code"],
      ["claude code (outline-local)", "Claude Code"],
      ["Claude", "Claude"],
      ["Claude Desktop", "Claude"],
      ["ChatGPT", "ChatGPT"],
      ["Cursor (Outline)", "Cursor"],
      ["Visual Studio Code - Insiders", "VS Code"],
      ["Perplexity", "Perplexity"],
      ["Gemini CLI MCP Client", "Gemini CLI"],
      ["Gemini (Outline)", "Gemini"],
      ["GitHub Copilot (VS Code)", "GitHub Copilot"],
      ["Copilot Studio", "Microsoft Copilot"],
      ["Mistral Le Chat", "Le Chat"],
    ])("maps %s to %s", (name, expected) => {
      expect(ClientNameHelper.canonicalName(name)).toEqual(expected);
    });

    it("returns unknown names unchanged", () => {
      expect(ClientNameHelper.canonicalName(" My Agent (prod) ")).toEqual(
        "My Agent (prod)"
      );
    });

    it("does not match a name that only starts with a known name", () => {
      expect(ClientNameHelper.canonicalName("Claudette")).toEqual("Claudette");
    });
  });
});
