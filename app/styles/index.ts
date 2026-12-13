import Desktop from "~/utils/Desktop";

/**
 * Mixin to make an element drag the window when rendered in the desktop app.
 *
 * @returns string of CSS
 */
export const draggableOnDesktop = () =>
  Desktop.isElectron() ? "-webkit-app-region: drag;" : "";

/**
 * Mixin to make an element not drag the window when rendered in the desktop app.
 *
 * @returns string of CSS
 */
export const undraggableOnDesktop = () =>
  Desktop.isElectron() ? "-webkit-app-region: no-drag;" : "";

/**
 * The width of the sidebar on mobile. It leaves a strip of the page visible to tap and close.
 */
export const mobileSidebarWidth = "min(100vw - 56px, 360px)";

/**
 * Mixin to make an element fade when the desktop app is backgrounded.
 *
 * @returns string of CSS
 */
export const fadeOnDesktopBackgrounded = () => {
  if (!Desktop.isElectron()) {
    return "";
  }

  return `
    body.backgrounded & { opacity: 0.75; }
  `;
};
