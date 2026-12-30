/*
Purpose: Self-contained ambient typings for window.orca inside Orca isolated editor frames so CI runners without Orca.app installed can typecheck cleanly.
*/
export {};

declare global {
  interface Window {
    orca: {
      readonly locale?: string;
      readonly host?: { readonly theme?: { readonly colorScheme: 'light' | 'dark' } };
      on(event: 'theme', handler: (theme: { colorScheme: 'light' | 'dark' }) => void): { dispose(): void };
      on(event: 'editor.flush', handler: () => unknown): { dispose(): void };
      readonly storage?: {
        get(key: string): Promise<unknown>;
        set(key: string, value: unknown): Promise<void>;
      };
      readonly files?: {
        saveAs(options: { suggestedName?: string; mimeType?: string; data: string | ArrayBuffer | ArrayBufferView }): Promise<{ status: 'saved' | 'cancelled' }>;
      };
      readonly document?: {
        get(): Promise<{ version: number; readOnly: boolean; content: { kind: 'text'; text: string } | { kind: 'bytes'; bytes: ArrayBuffer } }>;
        onDidChange(handler: (doc: { version: number; readOnly: boolean; content: { kind: 'text'; text: string } | { kind: 'bytes'; bytes: ArrayBuffer } }) => void): { dispose(): void };
        applyEdit(edit: { baseVersion: number; content: { kind: 'text'; text: string } | { kind: 'bytes'; bytes: ArrayBuffer } }): Promise<null>;
        getViewState(): unknown;
        setViewState(state: unknown): void;
      };
    };
  }
}
