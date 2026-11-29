/**
 * WHAT THIS APPLICATION USES OF GRAPESJS, AS TYPES.
 *
 * The package's own declarations are half a megabyte that bring Backbone's, Underscore's and jQuery's with them, and
 * with those read the type check no longer fits the memory a build is given (CI and the image both stopped there). So
 * the library is imported by the path of its module file, which is the same file the bare name resolves to, and these
 * are the only types the compiler reads for it. A test holds every setting named here to the library's own list.
 */
declare module 'grapesjs/dist/grapes.mjs' {
  export interface Component {
    getAttributes: () => Record<string, unknown>;
    getStyle: () => Record<string, unknown>;
    setStyle: (style: Record<string, string>) => unknown;
    addAttributes: (attributes: Record<string, string>) => unknown;
    set: (props: Record<string, boolean>) => unknown;
    append: (definition: Record<string, unknown>) => Component[];
    remove: () => unknown;
    getEl: () => HTMLElement | undefined;
  }

  export interface Editor {
    Components: {
      addType: (
        name: string,
        definition: {
          model: { defaults: Record<string, unknown> };
          view: { onRender: (drawn: { el: HTMLElement; model: Component }) => void };
        },
      ) => unknown;
    };
    Keymaps: { removeAll: () => unknown };
    RichTextEditor: { getToolbarEl: () => HTMLElement | undefined };
    Canvas: { getDocument: () => Document | undefined };
    onReady: (done: () => void) => unknown;
    on: <T>(event: string, handler: (data: T) => void) => unknown;
    runCommand: (id: string, options: Record<string, unknown>) => unknown;
    getWrapper: () => Component | undefined;
    getSelected: () => Component | undefined;
    select: (component?: Component) => unknown;
    refresh: () => unknown;
    destroy: () => unknown;
  }

  export interface EditorConfig {
    container?: HTMLElement;
    height?: string;
    width?: string;
    fromElement?: boolean;
    telemetry?: boolean;
    cssIcons?: string;
    noticeOnUnload?: boolean;
    storageManager?: false;
    undoManager?: false;
    panels?: { defaults: never[] };
    keymaps?: { defaults: Record<string, never> };
    i18n?: { detectLocale: boolean; locale: string; localeFallback: string; messages: Record<string, unknown> };
    assetManager?: { upload: false; assets: never[] };
    blockManager?: { blocks: never[] };
    deviceManager?: { devices: never[] };
    richTextEditor?: { actions: never[] };
    canvas?: { styles: never[]; scripts: never[]; allowExternalDrop: boolean };
    showDevices?: boolean;
    showToolbar?: boolean;
    showOffsets?: boolean;
    multipleSelection?: boolean;
    nativeDnD?: boolean;
    jsInHtml?: boolean;
    dragMode?: 'absolute';
    log?: never[];
  }

  const grapesjs: { init: (config: EditorConfig) => Editor };
  export default grapesjs;
}
