import * as Y from "yjs";

/**
 * A contiguous range of Yjs clocks belonging to a single client.
 */
export interface YjsClockRange {
  /** The Yjs clientID the range belongs to. */
  client: number;
  /** The first clock in the range. */
  clock: number;
  /** The number of clocks covered by the range. */
  length: number;
}

/**
 * Structural metadata extracted from a Yjs update, describing which items the
 * update introduces and which existing items it references.
 */
export interface YjsUpdateMeta {
  /** Clock ranges of the items the update creates. */
  introduced: YjsClockRange[];
  /** Clock ranges of items outside the update that it depends upon. */
  references: YjsClockRange[];
}

/**
 * Helpers for reasoning about dependencies between Yjs update buffers, used to
 * determine which pending proposal patches become unusable when a patch they
 * build upon is rejected.
 */
export class YjsDependencyHelper {
  /**
   * Extracts the introduced clock ranges and referenced item IDs from an
   * encoded Yjs update.
   *
   * References include each item's left/right origins, ID parents, deleted
   * ranges, and the implicit same-client predecessor required by Yjs clock
   * continuity.
   *
   * @param update - the encoded Yjs update (v1 format).
   * @returns the extracted metadata.
   */
  public static extractMeta(update: Uint8Array): YjsUpdateMeta {
    const { structs, ds } = Y.decodeUpdate(update);
    const introduced: YjsClockRange[] = [];
    const references: YjsClockRange[] = [];

    for (const struct of structs) {
      if (struct instanceof Y.Skip) {
        continue;
      }

      introduced.push({
        client: struct.id.client,
        clock: struct.id.clock,
        length: struct.length,
      });

      // Yjs requires each client's clocks to be integrated contiguously, so a
      // struct implicitly depends on the item immediately preceding it.
      if (struct.id.clock > 0) {
        references.push({
          client: struct.id.client,
          clock: struct.id.clock - 1,
          length: 1,
        });
      }

      if (struct instanceof Y.Item) {
        if (struct.origin) {
          references.push({
            client: struct.origin.client,
            clock: struct.origin.clock,
            length: 1,
          });
        }
        if (struct.rightOrigin) {
          references.push({
            client: struct.rightOrigin.client,
            clock: struct.rightOrigin.clock,
            length: 1,
          });
        }
        if (struct.parent instanceof Y.ID) {
          references.push({
            client: struct.parent.client,
            clock: struct.parent.clock,
            length: 1,
          });
        }
      }
    }

    ds.clients.forEach((deleteItems, client) => {
      for (const item of deleteItems) {
        references.push({ client, clock: item.clock, length: item.len });
      }
    });

    return { introduced, references };
  }

  /**
   * Determines whether one update depends on another, i.e. whether it
   * references any item the other update introduces.
   *
   * @param meta - metadata of the potentially dependent update.
   * @param other - metadata of the update being depended upon.
   * @returns true when `meta` references content introduced by `other`.
   */
  public static dependsOn(meta: YjsUpdateMeta, other: YjsUpdateMeta): boolean {
    return meta.references.some((reference) =>
      other.introduced.some(
        (range) =>
          range.client === reference.client &&
          reference.clock < range.clock + range.length &&
          range.clock < reference.clock + reference.length
      )
    );
  }

  /**
   * Computes the transitive closure of updates that depend on any of the given
   * rejected updates.
   *
   * @param updates - all updates under consideration, in application order.
   * @param rejectedIds - identifiers of the updates being rejected.
   * @returns identifiers of updates that transitively depend on a rejected one.
   */
  public static computeDependents(
    updates: { id: string; update: Uint8Array }[],
    rejectedIds: Set<string>
  ): Set<string> {
    const metas = updates.map(({ id, update }) => ({
      id,
      meta: YjsDependencyHelper.extractMeta(update),
    }));

    const unusable = metas.filter(({ id }) => rejectedIds.has(id));
    const dependents = new Set<string>();

    let changed = true;
    while (changed) {
      changed = false;
      for (const { id, meta } of metas) {
        if (rejectedIds.has(id) || dependents.has(id)) {
          continue;
        }
        if (
          unusable.some((entry) =>
            YjsDependencyHelper.dependsOn(meta, entry.meta)
          )
        ) {
          dependents.add(id);
          unusable.push({ id, meta });
          changed = true;
        }
      }
    }

    return dependents;
  }
}
