import { useEffect } from "react";
import { useTheme } from "styled-components";

/**
 * Synchronizes browser page colors with the active application theme.
 *
 * @returns null.
 */
export default function PageTheme() {
  const theme = useTheme();
  const { background, isDark } = theme;

  useEffect(() => {
    // theme-color adjusts the browser chrome for installed PWAs
    const themeElements = document.querySelectorAll('meta[name="theme-color"]');

    // color-scheme controls user-agent controls, scrollbars and the page canvas
    const colorSchemeElement = document.querySelector(
      'meta[name="color-scheme"]'
    );

    // wider page background beyond the React root
    if (document.body) {
      document.body.style.background = background;
    }
    themeElements.forEach((element) => {
      element.setAttribute("content", background);
    });
    colorSchemeElement?.setAttribute("content", isDark ? "dark" : "light");
  }, [background, isDark]);

  return null;
}
