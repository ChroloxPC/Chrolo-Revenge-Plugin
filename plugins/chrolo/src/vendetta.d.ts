declare namespace JSX {
    interface IntrinsicAttributes {
        key?: any;
    }
    interface ElementChildrenAttribute {
        children: {};
    }
}

declare module "@vendetta/plugin" {
    export const id: string;
    export const manifest: {
        name: string;
        description: string;
        authors: Array<{ name: string; id?: string }>;
        main: string;
        hash?: string;
        vendetta?: { icon?: string };
    };
    export const storage: Record<string, any>;
}

declare module "@vendetta/metro" {
    export const modules: Record<string, any>;
    export function find(filter: (m: any) => boolean): any;
    export function findAll(filter: (m: any) => boolean): any[];
    export function findByProps(...props: string[]): any;
    export function findByPropsAll(...props: string[]): any[];
    export function findByName(name: string, defaultExp?: boolean): any;
    export function findByDisplayName(displayName: string, defaultExp?: boolean): any;
    export function findByTypeName(typeName: string, defaultExp?: boolean): any;
    export function findByStoreName(name: string): any;
}

declare module "@vendetta/metro/common" {
    export const constants: any;
    export const channels: any;
    export const i18n: any;
    export const url: any;
    export const toasts: any;
    export const clipboard: {
        setString(text: string): void;
        getString(): Promise<string>;
    };
    export const assets: any;
    export const commands: any;
    export const navigation: any;
    export const Flux: any;
    export const FluxDispatcher: {
        dispatch(action: Record<string, any>): void;
        subscribe(event: string, callback: (event: any) => void): void;
        unsubscribe(event: string, callback: (event: any) => void): void;
    };
    export const React: {
        createElement: (...args: any[]) => any;
        Fragment: any;
        useState<T>(initial: T | (() => T)): [T, (next: T | ((prev: T) => T)) => void];
        useEffect(effect: () => void | (() => void), deps?: any[]): void;
        useReducer<R>(reducer: (state: R, action?: any) => R, initialState: R): [R, (action?: any) => void];
        useRef<T>(initial: T): { current: T };
        useCallback<T extends (...args: any[]) => any>(fn: T, deps: any[]): T;
    };
    export const ReactNative: Record<string, any>;
    export const stylesheet: {
        createThemedStyleSheet<T extends Record<string, any>>(styles: T): T;
    };
}

declare module "@vendetta/commands" {
    export interface CommandOption {
        name: string;
        description: string;
        type: number;
        required?: boolean;
        displayName?: string;
        displayDescription?: string;
    }

    export interface CommandContext {
        channel: {
            id: string;
            guild_id?: string;
            type?: number;
            nsfw?: boolean;
            name?: string;
        };
        guild?: {
            id: string;
            name?: string;
        };
    }

    export interface CommandArgsItem {
        name: string;
        type: number;
        value: any;
    }

    export function registerCommand(command: {
        name: string;
        displayName?: string;
        description: string;
        displayDescription?: string;
        type?: number;
        options?: CommandOption[];
        shouldHide?: () => boolean;
        execute: (args: CommandArgsItem[], ctx: CommandContext) => any;
    }): () => void;
}

declare module "@vendetta/patcher" {
    export function before(func: string, parent: any, callback: (args: any[]) => any): () => void;
    export function after(func: string, parent: any, callback: (args: any[], res: any) => any): () => void;
    export function instead(func: string, parent: any, callback: (args: any[], orig: (...a: any[]) => any) => any): () => void;
}

declare module "@vendetta/storage" {
    export function useProxy<T extends Record<string, any>>(storage: T): T;
}

declare module "@vendetta/ui/components" {
    export const Forms: {
        FormRow: any;
        FormSwitchRow: any;
        FormInput: any;
        FormSection: any;
        FormDivider: any;
        FormText: any;
    };
    export const General: Record<string, any>;
    export const Button: any;
    export const HelpMessage: any;
    export const SafeAreaView: any;
    export const ErrorBoundary: any;
    export const Codeblock: any;
    export const Search: any;
}

declare module "@vendetta/ui/toasts" {
    export function showToast(content: string, asset?: number): void;
}

declare module "@vendetta/ui/assets" {
    export function getAssetIDByName(name: string): number;
}

declare module "@vendetta/ui/alerts" {
    export function showConfirmationAlert(options: {
        title: string;
        content?: string;
        confirmText?: string;
        cancelText?: string;
        confirmColor?: string;
        onConfirm: () => void;
        onCancel?: () => void;
    }): void;
}

declare module "@vendetta" {
    export const logger: {
        log(...args: any[]): void;
        info(...args: any[]): void;
        warn(...args: any[]): void;
        error(...args: any[]): void;
    };
}
