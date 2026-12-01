import stores from "~/stores";
import { client } from "~/utils/ApiClient";

describe("CollectionsStore", () => {
  describe("isLoaded", () => {
    it("should not be set by a filtered list", async () => {
      const post = vi.spyOn(client, "post").mockResolvedValue({
        data: [],
        policies: [],
        pagination: { limit: 25, offset: 0, total: 0 },
      });

      await stores.collections.fetchArchived();
      expect(stores.collections.isLoaded).toBe(false);

      await stores.collections.fetchPage();
      expect(stores.collections.isLoaded).toBe(true);

      post.mockRestore();
    });
  });
});
