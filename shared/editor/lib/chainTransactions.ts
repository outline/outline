import type { Command, Transaction } from "prosemirror-state";

/**
 * Chain multiple commands into a single command and collects state as it goes.
 *
 * When a view is available the state for the next command is read from the
 * view after each dispatch, as the view may have applied further transactions
 * (e.g. from plugin views) that a locally derived state would not include.
 *
 * @param commands The commands to chain
 * @returns The chained command
 */
export function chainTransactions(
  ...commands: (Command | undefined)[]
): Command {
  return (state, dispatch, view): boolean => {
    const dispatcher = (tr: Transaction): void => {
      const before = view?.state;
      dispatch?.(tr);
      state = view && view.state !== before ? view.state : state.apply(tr);
    };
    const list = [...commands];
    const last = list.pop();
    list.forEach((command) => command?.(state, dispatcher, view));
    return last !== undefined && last(state, dispatch, view);
  };
}
