import Star from "~/models/Star";
import IndexedStore from "./base/IndexedStore";
import type RootStore from "./RootStore";

export default class StarsStore extends IndexedStore<Star> {
  constructor(rootStore: RootStore) {
    super(rootStore, Star);
  }

  fetchPage = this.listFetch("/stars.list", {}, () => [
    this.rootStore.documents,
  ]);
}
