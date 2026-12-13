/**
 * Calls preventDefault on the event. Useful as a stable callback reference.
 *
 * @param event the event to prevent default on.
 */
export const preventDefault = (event: { preventDefault: () => void }) => {
  event.preventDefault();
};

/**
 * Calls stopPropagation on the event. Useful as a stable callback reference.
 *
 * @param event the event to stop propagating.
 */
export const stopPropagation = (event: { stopPropagation: () => void }) => {
  event.stopPropagation();
};
