import { registerGObjectClass } from '../../utils/gjs';
import { GObject, St, Clutter, Gio, Mtk } from '../../gi/ext';
import TilePreview from './tilePreview';
import Settings from '../../settings/settings';
import { buildBlurEffect } from '../../utils/gnomesupport';
import Tile from '../../components/layout/Tile';

export default class SelectionTilePreview extends TilePreview {
    static { registerGObjectClass(this, {
        GTypeName: 'SelectionTilePreview',
        Properties: {
            blur: GObject.ParamSpec.boolean(
                'blur',
                'blur',
                'Enable or disable the blur effect',
                GObject.ParamFlags.READWRITE,
                false,
            ),
        },
    })};

    private _blur: boolean;
    private _destroyed: boolean;
    private _themeContext: St.ThemeContext | null;
    private _styleChangedSignalID: number;

    constructor(params: {
        parent: Clutter.Actor;
        tile?: Tile;
        rect?: Mtk.Rectangle;
        gaps?: Clutter.Margin;
    }) {
        super(params);

        this._blur = false;
        this._destroyed = false;
        this._themeContext = null;
        this._styleChangedSignalID = 0;

        Settings.bind(
            Settings.KEY_ENABLE_BLUR_SELECTED_TILEPREVIEW,
            this,
            'blur',
            Gio.SettingsBindFlags.GET,
        );

        this._recolor();
        this._themeContext = St.ThemeContext.get_for_stage(global.get_stage());
        this._styleChangedSignalID = this._themeContext.connect('changed', () =>
            this._recolor(),
        );
        this.connect('destroy', () => this._disconnectThemeContext());
        this._rect.width = this.gaps.left + this.gaps.right;
        this._rect.height = this.gaps.top + this.gaps.bottom;
    }

    vfunc_dispose() {
        // The 'destroy' signal is not emitted when another extension reloads a
        // stylesheet during session teardown and the actor is disposed from C:
        // without this the ThemeContext connection outlives the actor and the
        // next theme change reaches _recolor() on a disposed object.
        this._destroyed = true;
        this._disconnectThemeContext();
        super.vfunc_dispose();
    }

    private _disconnectThemeContext() {
        if (this._styleChangedSignalID === 0 || !this._themeContext) return;

        const themeContext = this._themeContext;
        const signalID = this._styleChangedSignalID;
        this._styleChangedSignalID = 0;
        try {
            themeContext.disconnect(signalID);
        } catch {
            // The theme context is already gone: nothing left to disconnect.
        }
    }

    set blur(value: boolean) {
        if (this._blur === value) return;

        this._blur = value;
        this.get_effect('blur')?.set_enabled(value);
        if (this._blur) this.add_style_class_name('blur-tile-preview');
        else this.remove_style_class_name('blur-tile-preview');

        this._recolor();
    }

    _init() {
        super._init();

        const effect = buildBlurEffect(48);
        effect.set_name('blur');
        effect.set_enabled(this._blur);
        this.add_effect(effect);

        this.add_style_class_name('selection-tile-preview');
    }

    _recolor() {
        if (this._destroyed) return;

        this.set_style(null);

        const backgroundColor = this.get_theme_node()
            .get_background_color()
            .copy();
        // since an alpha value lower than 160 is not so much visible, enforce a minimum value of 160
        const newAlpha = Math.max(
            Math.min(backgroundColor.alpha + 35, 255),
            160,
        );
        // The final alpha value is divided by 255 since CSS needs a value from 0 to 1, but ClutterColor expresses alpha from 0 to 255
        this.set_style(`
            background-color: rgba(${backgroundColor.red}, ${backgroundColor.green}, ${backgroundColor.blue}, ${newAlpha / 255}) !important;
        `);
    }

    close(ease: boolean = false) {
        if (!this._showing) return;

        this._rect.width = this.gaps.left + this.gaps.right;
        this._rect.height = this.gaps.top + this.gaps.bottom;
        super.close(ease);
    }
}
