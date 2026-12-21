import TilePreview from '../tilepreview/tilePreview';
import { St, Clutter, Mtk } from '../../gi/ext';
import Tile from '../layout/Tile';
import Slider from './slider';
import TileUtils from '../layout/TileUtils';
import { registerGObjectClass } from '../../utils/gjs';
import { buildTileGaps } from '../../utils/ui';

export default class EditableTilePreview extends TilePreview {
    static { registerGObjectClass(this, {
        Signals: {
            'size-changed': {
                param_types: [Mtk.Rectangle.$gtype, Mtk.Rectangle.$gtype], // oldSize, newSize
            },
        },
        GTypeName: 'EditableTilePreview',
    })};

    public static MIN_TILE_SIZE: number = 140;

    private readonly _btn: St.Button;
    private readonly _containerRect: Mtk.Rectangle;
    private _tileNumber?: number;

    private _sliders: (Slider | null)[];
    private _signals: (number | null)[];

    constructor(params: {
        tile: Tile;
        containerRect: Mtk.Rectangle;
        parent?: Clutter.Actor;
        rect?: Mtk.Rectangle;
        gaps?: Clutter.Margin;
    }) {
        super(params);
        this.add_style_class_name('editable-tile-preview');
        this._tile = params.tile;
        this._containerRect = params.containerRect;
        this._sliders = [null, null, null, null];
        this._signals = [null, null, null, null];
        this._btn = new St.Button({
            styleClass: 'editable-tile-preview-button',
            xExpand: true,
            trackHover: true,
        });
        this.add_child(this._btn);
        this._btn.set_size(this.innerWidth, this.innerHeight);
        // handle both left and right clicks
        this._btn.set_button_mask(St.ButtonMask.ONE | St.ButtonMask.THREE);
        this._updateLabelText();

        this.connect('destroy', this._onDestroy.bind(this));
    }

    public override set gaps(newGaps: Clutter.Margin) {
        super.gaps = newGaps;
        this.updateBorderRadius(
            this._gaps.top > 0,
            this._gaps.right > 0,
            this._gaps.bottom > 0,
            this._gaps.left > 0,
        );
    }

    public getSlider(side: St.Side): Slider | null {
        return this._sliders[side];
    }

    public getAllSliders(): (Slider | null)[] {
        return [...this._sliders];
    }

    public get hover(): boolean {
        return this._btn.hover;
    }

    public addSlider(slider: Slider, side: St.Side) {
        // if there were another slider on that side, disconnect the signal
        const sig = this._signals[side];
        if (sig) this._sliders[side]?.disconnect(sig);

        // add this slider
        this._sliders[side] = slider;
        this._signals[side] = slider.connect('slide', () =>
            this._onSliderMove(side),
        );

        // update tile's groups
        this._tile.groups = [];
        this._sliders.forEach((sl) => sl && this._tile.groups.push(sl.groupId));
    }

    public removeSlider(side: St.Side) {
        if (this._sliders[side] === null) return;

        // disconnect signals
        const sig = this._signals[side];
        if (sig) this._sliders[side]?.disconnect(sig);

        // remove slider
        this._sliders[side] = null;

        // update tile's groups
        this._tile.groups = [];
        this._sliders.forEach((sl) => sl && this._tile.groups.push(sl.groupId));
    }

    public updateTile({
        x,
        y,
        width,
        height,
        innerGaps,
        outerGaps,
    }: {
        x: number;
        y: number;
        width: number;
        height: number;
        innerGaps?: Clutter.Margin;
        outerGaps?: Clutter.Margin;
    }) {
        const oldSize = this._rect.copy();
        this._tile.x = x;
        this._tile.y = y;
        this._tile.width = width;
        this._tile.height = height;
        this._rect = TileUtils.apply_props(this._tile, this._containerRect);
        if (innerGaps && outerGaps) {
            this.gaps = buildTileGaps(
                this._rect,
                innerGaps,
                outerGaps,
                this._containerRect,
            ).gaps;
        }

        this.set_size(this.innerWidth, this.innerHeight);
        this.set_position(this.innerX, this.innerY);

        this._btn.set_size(this.width, this.height);
        this._updateLabelText();

        const newSize = this._rect.copy();
        this.emit('size-changed', oldSize, newSize);
    }

    public connect(_id: string, _callback: (..._args: any[]) => any): number;
    public connect(_signal: 'size-changed', _callback: (_source: this, _oldSize: Mtk.Rectangle, _newSize: Mtk.Rectangle) => void): number;
    public connect(_signal: 'notify::hover', _callback: (_source: this) => void): number;
    public connect(_signal: 'clicked', _callback: (_source: this, _clicked_button: number) => void): number;
    public connect(signal: string, callback: never): number {
        if (
            signal === 'clicked' ||
            signal === 'notify::hover' ||
            signal === 'motion-event'
        )
            return this._btn.connect(signal, callback);

        return super.connect(signal, callback);
    }

    public setTileNumber(number?: number) {
        if (number === this._tileNumber) return;
        this._tileNumber = number;
        this._updateLabelText();
    }

    private _updateLabelText() {
        const size = `${this.innerWidth}x${this.innerHeight}`;
        this._btn.label = this._tileNumber === undefined ? size : `${this._tileNumber}\n${size}`;
    }

    private _onSliderMove(side: St.Side) {
        const slider = this._sliders[side];
        if (slider === null) return;

        const posHoriz =
            (slider.x + slider.width / 2 - this._containerRect.x) /
            this._containerRect.width;
        const posVert =
            (slider.y + slider.height / 2 - this._containerRect.y) /
            this._containerRect.height;
        switch (side) {
            case St.Side.TOP:
                this._tile.height += this._tile.y - posVert;
                this._tile.y = posVert;
                break;
            case St.Side.RIGHT:
                this._tile.width = posHoriz - this._tile.x;
                break;
            case St.Side.BOTTOM:
                this._tile.height = posVert - this._tile.y;
                break;
            case St.Side.LEFT:
                this._tile.width += this._tile.x - posHoriz;
                this._tile.x = posHoriz;
                break;
        }

        this.updateTile({ ...this._tile });
    }

    private _onDestroy(): void {
        this._signals.forEach(
            (id, side) => id && this._sliders[side]?.disconnect(id),
        );
    }
}
