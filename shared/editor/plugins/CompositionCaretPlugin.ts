import { Plugin } from "prosemirror-state";
import { isFirefox, isSafari } from "../../utils/browser";

/**
 * Sets the caret again when an IME composition starts. When a button is the
 * first element in the editor, Chromium can report the correct caret position
 * but still drop the composition after the first character. This happens with
 * a caret that the browser placed itself, such as on focus.
 */
export class CompositionCaretPlugin extends Plugin {
  constructor() {
    super({
      props: {
        handleDOMEvents: {
          compositionstart: (view, event) => {
            // Inputs and captions inside of the editor have their own caret.
            if (isSafari || isFirefox || event.target !== view.dom) {
              return false;
            }

            const selection = view.dom.ownerDocument.getSelection();
            if (selection?.isCollapsed) {
              selection.collapse(selection.anchorNode, selection.anchorOffset);
            }
            return false;
          },
        },
      },
    });
  }
}
