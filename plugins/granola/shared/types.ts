/** A rule that sends Granola notes to a location in Outline. */
// A type alias, so rules are assignable to JSON values.
export type GranolaRule = {
  /** The Granola folder the rule matches, null matches notes that no other rule matches. */
  folderId: string | null;
  /** The name of the Granola folder, for display. */
  folderName?: string;
  /** The collection to create documents in. */
  collectionId?: string;
  /** The document to nest new documents under. */
  documentId?: string;
  /** The name of the location when the rule was saved, for display. */
  locationName?: string;
};

declare module "@shared/types" {
  interface LinkedAccountIntegrationSettings {
    granola?: {
      account?: { name: string | null; email: string };
      webhookEndpointId: string;
      rules: GranolaRule[];
    };
  }
}
