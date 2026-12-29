declare module "@shared/types" {
  interface EmbedIntegrationSettings {
    asana?: {
      /** The Asana user that authorized the connection. */
      user: { id: string; name: string };
      /** The workspaces that the connected user has access to. */
      workspaces: { id: string; name: string }[];
    };
  }
}

export {};
