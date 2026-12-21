import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import { GObject, Meta, Gio, Shell, GLib, Clutter } from './gi/ext';
import Settings from './settings/settings';
import SettingsOverride from './settings/settingsOverride';
import SignalHandling from './utils/signalHandling';
import { registerGObjectClass } from './utils/gjs';
import { logger } from './utils/logger';

const debug = logger('KeyBindings');

export enum KeyBindingsDirection {
    NODIRECTION = 1,
    UP,
    DOWN,
    LEFT,
    RIGHT,
}

export enum FocusSwitchDirection {
    NEXT = 1,
    PREV,
}

export default class KeyBindings extends GObject.Object {
    static { registerGObjectClass(this, {
        GTypeName: 'KeyBindings',
        Signals: {
            'move-window': {
                param_types: [Meta.Display.$gtype, GObject.TYPE_INT], // Meta.Display, KeyBindingsDirection
            },
            'move-window-to-tile': {
                param_types: [Meta.Display.$gtype, GObject.TYPE_INT], // display, tile index
            },
            'span-window': {
                param_types: [Meta.Display.$gtype, GObject.TYPE_INT], // Meta.Display, KeyBindingsDirection
            },
            'span-window-all-tiles': {
                param_types: [Meta.Display.$gtype], // Meta.Display
            },
            'untile-window': {
                param_types: [Meta.Display.$gtype], // Meta.Display
            },
            'untile-all-windows': {
                param_types: [Meta.Display.$gtype], // Meta.Display
            },
            'move-window-center': {
                param_types: [Meta.Display.$gtype], // Meta.Display
            },
            'focus-window-direction': {
                param_types: [Meta.Display.$gtype, GObject.TYPE_INT], // Meta.Display, KeyBindingsDirection
            },
            'focus-window': {
                param_types: [Meta.Display.$gtype, GObject.TYPE_INT], // Meta.Display, FocusSwitchDirection
            },
            'highlight-current-window': {
                param_types: [Meta.Display.$gtype], // Meta.Display
            },
            'cycle-layouts': {
                param_types: [
                    Meta.Display.$gtype,
                    GObject.TYPE_INT,
                    GObject.TYPE_INT
                ], // Meta.Display, action number, mask number
            },
        },
    })};

    private _signals: SignalHandling;
    private _numberedShortcutsEnabled = false;
    private _cycleLayoutsAction?: number;
    private _cycleLayoutsBackwardAction?: number;
    private _nativeOverrideSignals: { obj: Gio.Settings; id: number }[] = [];

    constructor(extensionSettings: Gio.Settings) {
        super();

        this._signals = new SignalHandling();

        this._signals.connect(
            Settings,
            Settings.KEY_ENABLE_MOVE_KEYBINDINGS,
            () => {
                this._setupKeyBindings(extensionSettings);
            },
        );
        this._signals.connect(
            Settings,
            Settings.KEY_ENABLE_NUMBERED_TILING,
            () => this._setNumberedShortcuts(Settings.NUMBERED_TILING_ACTIVE),
        );
        if (Settings.ENABLE_MOVE_KEYBINDINGS)
            this._setupKeyBindings(extensionSettings);
    }

    public get cycleLayoutsAction(){
        return this._cycleLayoutsAction;
    }

    public get cycleLayoutsBackwardAction(){
        return this._cycleLayoutsBackwardAction;
    }

    private _setupKeyBindings(extensionSettings: Gio.Settings) {
        if (Settings.ENABLE_MOVE_KEYBINDINGS)
            this._applyKeybindings(extensionSettings);
        else this._removeKeybindings();
    }

    private _setNumberedShortcuts(enabled: boolean) {
        if (this._numberedShortcutsEnabled === enabled) return;
        this._numberedShortcutsEnabled = enabled;
        Settings.NUMBERED_TILE_SHORTCUTS.forEach(({ key }, index) => {
            if (!enabled) {
                Main.wm.removeKeybinding(key);
                return;
            }
            Main.wm.addKeybinding(
                key,
                Settings.gioSetting,
                Meta.KeyBindingFlags.IGNORE_AUTOREPEAT,
                Shell.ActionMode.NORMAL,
                (display: Meta.Display) => {
                    this.emit('move-window-to-tile', display, index);
                },
            );
        });
    }

    private _applyKeybindings(extensionSettings: Gio.Settings) {
        this._overrideNatives(extensionSettings);
        this._setNumberedShortcuts(Settings.NUMBERED_TILING_ACTIVE);

        Main.wm.addKeybinding(
            Settings.SETTING_SPAN_WINDOW_RIGHT,
            extensionSettings,
            Meta.KeyBindingFlags.NONE,
            Shell.ActionMode.NORMAL,
            (display: Meta.Display) => {
                this.emit('span-window', display, KeyBindingsDirection.RIGHT);
            },
        );

        Main.wm.addKeybinding(
            Settings.SETTING_SPAN_WINDOW_LEFT,
            extensionSettings,
            Meta.KeyBindingFlags.NONE,
            Shell.ActionMode.NORMAL,
            (display: Meta.Display) => {
                this.emit('span-window', display, KeyBindingsDirection.LEFT);
            },
        );

        Main.wm.addKeybinding(
            Settings.SETTING_SPAN_WINDOW_UP,
            extensionSettings,
            Meta.KeyBindingFlags.NONE,
            Shell.ActionMode.NORMAL,
            (display: Meta.Display) => {
                this.emit('span-window', display, KeyBindingsDirection.UP);
            },
        );

        Main.wm.addKeybinding(
            Settings.SETTING_SPAN_WINDOW_DOWN,
            extensionSettings,
            Meta.KeyBindingFlags.NONE,
            Shell.ActionMode.NORMAL,
            (display: Meta.Display) => {
                this.emit('span-window', display, KeyBindingsDirection.DOWN);
            },
        );

        Main.wm.addKeybinding(
            Settings.SETTING_SPAN_WINDOW_ALL_TILES,
            extensionSettings,
            Meta.KeyBindingFlags.NONE,
            Shell.ActionMode.NORMAL,
            (display: Meta.Display) => {
                this.emit('span-window-all-tiles', display);
            },
        );

        // untile window with keybinding
        Main.wm.addKeybinding(
            Settings.SETTING_UNTILE_WINDOW,
            extensionSettings,
            Meta.KeyBindingFlags.NONE,
            Shell.ActionMode.NORMAL,
            (dp: Meta.Display) => this.emit('untile-window', dp),
        );
        
        // untile all windows with keybinding
        Main.wm.addKeybinding(
            Settings.SETTING_UNTILE_ALL_WINDOWS,
            extensionSettings,
            Meta.KeyBindingFlags.NONE,
            Shell.ActionMode.NORMAL,
            (dp: Meta.Display) => this.emit('untile-all-windows', dp),
        );

        // center the window with keybinding
        Main.wm.addKeybinding(
            Settings.SETTING_MOVE_WINDOW_CENTER,
            extensionSettings,
            Meta.KeyBindingFlags.NONE,
            Shell.ActionMode.NORMAL,
            (dp: Meta.Display) => this.emit('move-window-center', dp),
        );

        Main.wm.addKeybinding(
            Settings.SETTING_FOCUS_WINDOW_RIGHT,
            extensionSettings,
            Meta.KeyBindingFlags.NONE,
            Shell.ActionMode.NORMAL,
            (display: Meta.Display) => {
                this.emit(
                    'focus-window-direction',
                    display,
                    KeyBindingsDirection.RIGHT,
                );
            },
        );

        Main.wm.addKeybinding(
            Settings.SETTING_FOCUS_WINDOW_LEFT,
            extensionSettings,
            Meta.KeyBindingFlags.NONE,
            Shell.ActionMode.NORMAL,
            (display: Meta.Display) => {
                this.emit(
                    'focus-window-direction',
                    display,
                    KeyBindingsDirection.LEFT,
                );
            },
        );

        Main.wm.addKeybinding(
            Settings.SETTING_FOCUS_WINDOW_UP,
            extensionSettings,
            Meta.KeyBindingFlags.NONE,
            Shell.ActionMode.NORMAL,
            (display: Meta.Display) => {
                this.emit(
                    'focus-window-direction',
                    display,
                    KeyBindingsDirection.UP,
                );
            },
        );

        Main.wm.addKeybinding(
            Settings.SETTING_FOCUS_WINDOW_DOWN,
            extensionSettings,
            Meta.KeyBindingFlags.NONE,
            Shell.ActionMode.NORMAL,
            (display: Meta.Display) => {
                this.emit(
                    'focus-window-direction',
                    display,
                    KeyBindingsDirection.DOWN,
                );
            },
        );

        Main.wm.addKeybinding(
            Settings.SETTING_FOCUS_WINDOW_NEXT,
            extensionSettings,
            Meta.KeyBindingFlags.NONE,
            Shell.ActionMode.NORMAL,
            (display: Meta.Display) => {
                this.emit('focus-window', display, FocusSwitchDirection.NEXT);
            },
        );

        Main.wm.addKeybinding(
            Settings.SETTING_FOCUS_WINDOW_PREV,
            extensionSettings,
            Meta.KeyBindingFlags.NONE,
            Shell.ActionMode.NORMAL,
            (display: Meta.Display) => {
                this.emit('focus-window', display, FocusSwitchDirection.PREV);
            },
        );

        Main.wm.addKeybinding(
            Settings.SETTING_HIGHLIGHT_CURRENT_WINDOW,
            extensionSettings,
            Meta.KeyBindingFlags.NONE,
            Shell.ActionMode.NORMAL,
            (display: Meta.Display) => {
                this.emit('highlight-current-window', display);
            },
        );

        this._cycleLayoutsAction = Main.wm.addKeybinding(
            Settings.SETTING_CYCLE_LAYOUTS,
            extensionSettings,
            Meta.KeyBindingFlags.NONE,
            Shell.ActionMode.NORMAL,
            (
                display: Meta.Display,
                _unused,
                event: Clutter.Event,
                binding: Meta.KeyBinding,
            ) => {
                this._onCycleLayouts(display, event, binding, this._cycleLayoutsAction!);
            },
        );

        this._cycleLayoutsBackwardAction = Main.wm.addKeybinding(
            Settings.SETTING_CYCLE_LAYOUTS_BACKWARD,
            extensionSettings,
            Meta.KeyBindingFlags.IS_REVERSED,
            Shell.ActionMode.NORMAL,
            (
                display: Meta.Display,
                _unused,
                event: Clutter.Event,
                binding: Meta.KeyBinding,
            ) => {
                this._onCycleLayouts(display, event, binding, this._cycleLayoutsBackwardAction!);
            },
        );
    }

    private _onCycleLayouts(display: Meta.Display, event: Clutter.Event, binding: Meta.KeyBinding, action: number) {
        const mask = event.get_mask ? event.get_mask() : binding.get_mask();
        this.emit('cycle-layouts', display, action, mask);
    }

    private _overrideNatives(extensionSettings: Gio.Settings) {
        // Disable native keybindings for Super + Left/Right
        const mutterKeybindings = new Gio.Settings({
            schema_id: 'org.gnome.mutter.keybindings',
        });
        this._overrideKeyBinding(
            Settings.SETTING_MOVE_WINDOW_RIGHT,
            (display: Meta.Display) => {
                this.emit('move-window', display, KeyBindingsDirection.RIGHT);
            },
            extensionSettings,
            mutterKeybindings,
            'toggle-tiled-right',
        );
        this._overrideKeyBinding(
            Settings.SETTING_MOVE_WINDOW_LEFT,
            (display: Meta.Display) => {
                this.emit('move-window', display, KeyBindingsDirection.LEFT);
            },
            extensionSettings,
            mutterKeybindings,
            'toggle-tiled-left',
        );

        // Disable native keybindings for Super + Up/Down
        const desktopWm = new Gio.Settings({
            schema_id: 'org.gnome.desktop.wm.keybindings',
        });
        this._overrideKeyBinding(
            Settings.SETTING_MOVE_WINDOW_UP,
            (display: Meta.Display) => {
                this.emit('move-window', display, KeyBindingsDirection.UP);
            },
            extensionSettings,
            desktopWm,
            'maximize',
        );
        this._overrideKeyBinding(
            Settings.SETTING_MOVE_WINDOW_DOWN,
            (display: Meta.Display) => {
                this.emit('move-window', display, KeyBindingsDirection.DOWN);
            },
            extensionSettings,
            desktopWm,
            'unmaximize',
        );
    }

    private _overrideKeyBinding(
        name: string,
        handler: Meta.KeyHandlerFunc,
        extensionSettings: Gio.Settings,
        nativeSettings: Gio.Settings,
        nativeKeyName: string,
    ) {
        Main.wm.addKeybinding(
            name,
            extensionSettings,
            Meta.KeyBindingFlags.NONE,
            Shell.ActionMode.NORMAL,
            handler,
        );

        // override the native keybinding only while this keybinding has
        // a shortcut, otherwise leave (or give back) the native one
        const sync = () => {
            const hasShortcut = extensionSettings
                .get_strv(name)
                .some((accel) => accel !== '');
            if (!hasShortcut) {
                SettingsOverride.get().restoreKey(
                    nativeSettings,
                    nativeKeyName,
                );
                return;
            }
            const done = SettingsOverride.get().override(
                nativeSettings,
                nativeKeyName,
                new GLib.Variant('as', []),
            );
            if (!done) debug(`failed to override ${nativeKeyName}`);
        };
        this._nativeOverrideSignals.push({
            obj: extensionSettings,
            id: extensionSettings.connect(`changed::${name}`, sync),
        });
        sync();
    }

    private _removeKeybindings() {
        this._nativeOverrideSignals.forEach(({ obj, id }) =>
            obj.disconnect(id),
        );
        this._nativeOverrideSignals = [];
        this._restoreNatives();
        this._setNumberedShortcuts(false);
        Main.wm.removeKeybinding(Settings.SETTING_MOVE_WINDOW_RIGHT);
        Main.wm.removeKeybinding(Settings.SETTING_MOVE_WINDOW_LEFT);
        Main.wm.removeKeybinding(Settings.SETTING_MOVE_WINDOW_UP);
        Main.wm.removeKeybinding(Settings.SETTING_MOVE_WINDOW_DOWN);
        Main.wm.removeKeybinding(Settings.SETTING_SPAN_WINDOW_RIGHT);
        Main.wm.removeKeybinding(Settings.SETTING_SPAN_WINDOW_LEFT);
        Main.wm.removeKeybinding(Settings.SETTING_SPAN_WINDOW_UP);
        Main.wm.removeKeybinding(Settings.SETTING_SPAN_WINDOW_DOWN);
        Main.wm.removeKeybinding(Settings.SETTING_SPAN_WINDOW_ALL_TILES);
        Main.wm.removeKeybinding(Settings.SETTING_UNTILE_WINDOW);
        Main.wm.removeKeybinding(Settings.SETTING_UNTILE_ALL_WINDOWS);
        Main.wm.removeKeybinding(Settings.SETTING_MOVE_WINDOW_CENTER);
        Main.wm.removeKeybinding(Settings.SETTING_FOCUS_WINDOW_UP);
        Main.wm.removeKeybinding(Settings.SETTING_FOCUS_WINDOW_DOWN);
        Main.wm.removeKeybinding(Settings.SETTING_FOCUS_WINDOW_LEFT);
        Main.wm.removeKeybinding(Settings.SETTING_FOCUS_WINDOW_RIGHT);
        Main.wm.removeKeybinding(Settings.SETTING_FOCUS_WINDOW_NEXT);
        Main.wm.removeKeybinding(Settings.SETTING_FOCUS_WINDOW_PREV);
        Main.wm.removeKeybinding(Settings.SETTING_HIGHLIGHT_CURRENT_WINDOW);
        Main.wm.removeKeybinding(Settings.SETTING_CYCLE_LAYOUTS);
        Main.wm.removeKeybinding(Settings.SETTING_CYCLE_LAYOUTS_BACKWARD);
    }

    private _restoreNatives() {
        // Disable native keybindings for Super + Left/Right
        const mutterKeybindings = new Gio.Settings({
            schema_id: 'org.gnome.mutter.keybindings',
        });
        SettingsOverride.get().restoreKey(
            mutterKeybindings,
            'toggle-tiled-right',
        );
        SettingsOverride.get().restoreKey(
            mutterKeybindings,
            'toggle-tiled-left',
        );

        // Disable native keybindings for Super + Up/Down
        const desktopWm = new Gio.Settings({
            schema_id: 'org.gnome.desktop.wm.keybindings',
        });
        SettingsOverride.get().restoreKey(desktopWm, 'maximize');
        SettingsOverride.get().restoreKey(desktopWm, 'unmaximize');
    }

    public destroy() {
        this._signals.disconnect();
        this._removeKeybindings();
    }
}
