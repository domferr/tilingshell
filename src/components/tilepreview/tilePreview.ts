import { St, Clutter, Mtk, Meta } from '../../gi/ext';
import { buildRectangle, getScalingFactorOf } from '../../utils/ui';
import GlobalState from '../../utils/globalState';
import Tile from '../../components/layout/Tile';
import { registerGObjectClass } from '../../utils/gjs';

// export module TilePreview {
export interface TilePreviewConstructorProperties
    extends St.Widget.ConstructorProps {
    parent: Clutter.Actor;
    rect: Mtk.Rectangle;
    gaps: Clutter.Margin;
    tile: Tile;
}
// }

export default class TilePreview extends St.Widget {
    static { registerGObjectClass(this) }

    protected _rect: Mtk.Rectangle;
    protected _showing: boolean;
    protected _tile: Tile;
    protected _gaps: Clutter.Margin;

    constructor(params: Partial<TilePreviewConstructorProperties>) {
        super(params);
        if (params.parent) params.parent.add_child(this);

        this._showing = false;
        this._rect = params.rect || buildRectangle({});
        this._gaps = new Clutter.Margin();
        this.gaps = params.gaps || new Clutter.Margin();
        this._tile =
            params.tile ||
            new Tile({ x: 0, y: 0, width: 0, height: 0, groups: [] });
    }

    public addTileNumber(digit: number) {
        const label = new St.Label({
            text: String(digit),
            styleClass: 'tile-number',
            xAlign: Clutter.ActorAlign.CENTER,
            yAlign: Clutter.ActorAlign.CENTER,
        });
        this.layout_manager = new Clutter.BinLayout();
        this.add_child(label);
        // Miniatures can be smaller than a single glyph at large text scales.
        const [, , width, height] = label.get_preferred_size();
        if (width > this.innerWidth || height > this.innerHeight)
            label.destroy();
    }

    public set gaps(gaps: Clutter.Margin) {
        const [, scalingFactor] = getScalingFactorOf(this);
        this._gaps.top = gaps.top * scalingFactor;
        this._gaps.right = gaps.right * scalingFactor;
        this._gaps.bottom = gaps.bottom * scalingFactor;
        this._gaps.left = gaps.left * scalingFactor;
    }

    public updateBorderRadius(
        hasNeighborTop: boolean,
        hasNeighborRight: boolean,
        hasNeighborBottom: boolean,
        hasNeighborLeft: boolean,
    ) {
        this.remove_style_class_name('top-left-border-radius');
        this.remove_style_class_name('top-right-border-radius');
        this.remove_style_class_name('bottom-right-border-radius');
        this.remove_style_class_name('bottom-left-border-radius');
        this.remove_style_class_name('custom-tile-preview');

        const topLeft = hasNeighborTop && hasNeighborLeft;
        const topRight = hasNeighborTop && hasNeighborRight;
        const bottomRight = hasNeighborBottom && hasNeighborRight;
        const bottomLeft = hasNeighborBottom && hasNeighborLeft;

        if (topLeft) this.add_style_class_name('top-left-border-radius');
        if (topRight) this.add_style_class_name('top-right-border-radius');
        if (bottomRight)
            this.add_style_class_name('bottom-right-border-radius');
        if (bottomLeft) this.add_style_class_name('bottom-left-border-radius');
    }

    public get gaps(): Clutter.Margin {
        return this._gaps;
    }

    public get tile() {
        return this._tile;
    }

    _init() {
        super._init();
        this.set_style_class_name('tile-preview');
        this.hide();
    }

    public get innerX(): number {
        return this._rect.x + this._gaps.left;
    }

    public get innerY(): number {
        return this._rect.y + this._gaps.top;
    }

    public get innerWidth(): number {
        return this._rect.width - this._gaps.right - this._gaps.left;
    }

    public get innerHeight(): number {
        return this._rect.height - this._gaps.top - this._gaps.bottom;
    }

    public get rect(): Mtk.Rectangle {
        return this._rect;
    }

    public get showing(): boolean {
        return this._showing;
    }

    public open(position: Mtk.Rectangle | undefined = undefined, ease: boolean = false) {
        if (position) this._rect = position;

        const fadeInMove = this._showing;
        this._showing = true;
        this.show();
        if (fadeInMove) {
            this.ease({
                x: this.innerX,
                y: this.innerY,
                width: this.innerWidth,
                height: this.innerHeight,
                opacity: 255,
                duration: ease ? GlobalState.get().tilePreviewAnimationTime : 0,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            });
        } else {
            this.set_position(this.innerX, this.innerY);
            this.set_size(this.innerWidth, this.innerHeight);
            this.ease({
                opacity: 255,
                duration: ease ? GlobalState.get().tilePreviewAnimationTime : 0,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            });
        }
    }

    public openBelow(
        window: Meta.Window,
        position?: Mtk.Rectangle,
        ease: boolean = false,
    ) {
        if (this.get_parent() === global.windowGroup) {
            const windowActor =
                window.get_compositor_private() as Clutter.Actor;
            if (!windowActor) return;
            global.windowGroup.set_child_below_sibling(this, windowActor);
        }

        this.open(position, ease);
    }

    public openAbove(
        window: Meta.Window,
        position?: Mtk.Rectangle,
        ease: boolean = false,
    ) {
        if (this.get_parent() === global.windowGroup) {
            /* const windowActor =
                window.get_compositor_private() as Clutter.Actor;
            if (!windowActor) return;*/
            global.windowGroup.set_child_above_sibling(this, null);
        }

        this.open(position, ease);
    }

    public close(ease: boolean = false) {
        if (!this._showing) return;

        this._showing = false;
        this.ease({
            opacity: 0,
            duration: ease ? GlobalState.get().tilePreviewAnimationTime : 0,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            onComplete: () => this.hide(),
        });
    }
}
