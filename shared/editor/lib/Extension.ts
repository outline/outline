import type { PluginSimple } from "markdown-it";
import type { InputRule } from "prosemirror-inputrules";
import type { NodeType, MarkType, Schema } from "prosemirror-model";
import type { Command, Plugin } from "prosemirror-state";
import type { Editor } from "../../../app/editor";
import type { SelectionToolbarMenuDescriptor } from "../types";

export type CommandFactory = (attrs?: unknown, options?: unknown) => Command;

/** Props passed to the widget rendered by an extension. */
export type WidgetProps = {
  /** Whether the editor is displayed right-to-left */
  rtl: boolean;
  /** Whether the editor is read-only */
  readOnly: boolean | undefined;
  /** Whether the editor currently holds focus */
  isEditorFocused: boolean;
};

export default class Extension<TOptions extends object = object> {
  options: TOptions;
  editor: Editor;

  constructor(options: Partial<TOptions> = {}) {
    this.options = {
      ...this.defaultOptions,
      ...options,
    } as TOptions;
  }

  bindEditor(editor: Editor) {
    this.editor = editor;
  }

  get type() {
    return "extension";
  }

  get name() {
    return "";
  }

  /**
   * Prosemirror plugins for this extension. Plugins that repair the document
   * must use `RepairPlugin`. Other plugins that change the document in
   * `appendTransaction` must only respond to changes that pass
   * `isLocalDocChange`, otherwise each client is attributed as an editor.
   *
   * @returns the plugins.
   */
  get plugins(): Plugin[] {
    return [];
  }

  /**
   * Markdown-it rules for this extension. Token transforms must stay linear:
   * build an output array or use a stack pass, not repeated `splice` calls or
   * a scan of all tokens per item.
   *
   * @returns the rule plugins.
   */
  get rulePlugins(): PluginSimple[] {
    return [];
  }

  get defaultOptions(): Partial<TOptions> {
    return {};
  }

  /**
   * Whether this extension is needed in read-only mode. When false (default), pure Extension types
   * are not instantiated and their commands are blocked. Node and Mark extensions are always
   * instantiated for the schema regardless of this setting.
   */
  get allowInReadOnly(): boolean {
    return false;
  }

  /**
   * Whether a node's React component may be used to render it when generating static HTML on the
   * server. When false, the node renders from its `toDOM` spec instead — set this when the
   * component depends on browser behavior or app context unavailable outside the editor.
   */
  get allowComponentInStaticHTML(): boolean {
    return true;
  }

  get focusAfterExecution(): boolean {
    return true;
  }

  /**
   * A widget is a React component to be rendered in the editor's context, independent of any
   * specific node or mark. It can be used to render things like toolbars, menus, etc. Note that
   * all widgets are observed automatically, so you can use observable values.
   *
   * @returns A React component
   */
  widget(_props: WidgetProps): React.ReactElement | undefined {
    return undefined;
  }

  /**
   * A map of ProseMirror keymap bindings. It can be used to bind keyboard shortcuts to commands.
   *
   * @returns An object mapping key bindings to commands
   */
  keys(_options: {
    type?: NodeType | MarkType;
    schema: Schema;
  }): Record<string, Command | CommandFactory> {
    return {};
  }

  /**
   * A map of ProseMirror input rules. It can be used to automatically replace certain patterns
   * while typing.
   *
   * @returns An array of input rules
   */
  inputRules(_options: {
    type?: NodeType | MarkType;
    schema: Schema;
  }): InputRule[] {
    return [];
  }

  /**
   * A map of ProseMirror commands. It can be used to expose commands to the editor. If a single
   * command is returned, it will be available under the extension's name.
   *
   * @returns An object mapping command names to command factories, or a command factory
   */
  commands(_options: {
    type?: NodeType | MarkType;
    schema: Schema;
  }): Record<string, CommandFactory> | CommandFactory | undefined {
    return {};
  }

  /**
   * Declares selection toolbar menus contributed by this extension. When
   * the user selects content or clicks a node, the toolbar evaluates all
   * registered menus in priority order and displays the first match.
   *
   * @returns an array of menu descriptors, or an empty array if this extension does not contribute menus.
   */
  selectionToolbarMenus(): SelectionToolbarMenuDescriptor[] {
    return [];
  }
}
