import { registerGObjectClass } from '../../utils/gjs';
import { Clutter, GLib, Mtk, Meta } from '../../gi/ext';
import Layout from '../layout/Layout';
import { buildRectangle, isPointInsideRect } from '../../utils/ui';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import GlobalState from '../../utils/globalState';
import ExtendedWindow from '../tilingsystem/extendedWindow';
import SuggestedWindowPreview from './suggestedWindowPreview';
import Tile from '../../components/layout/Tile';
import LayoutWidget from '../../components/layout/LayoutWidget';
import SignalHandling from '../../utils/signalHandling';
import SuggestionsTilePreview from '../../components/windowsSuggestions/suggestionsTilePreview';
import TilingShellWindowManager from '../../components/windowManager/tilingShellWindowManager';
import { getEventCoords, unmaximizeWindow } from '../../utils/gnomesupport';
import TouchEventHelper from '../../utils/touch';

const ANIMATION_SPEED = 200;
const MASONRY_LAYOUT_ROW_HEIGHT = 0.31;

export default class TilingLayoutWithSuggestions extends LayoutWidget<SuggestionsTilePreview> {
    static { registerGObjectClass(this) }

    private _signals: SignalHandling;
    private _lastTiledWindow: Meta.Window | null;
    private _showing: boolean;
    private _oldPreviews: SuggestionsTilePreview[];
    private _touchHelper: TouchEventHelper;
    private _currentSuggestions: { window: Meta.Window; clone: SuggestedWindowPreview }[];
    private _selectedIndex: number;
    private _currentPreview: SuggestionsTilePreview | null;
    private _currentNontiledWindows: Meta.Window[];
    private _currentMonitorIndex: number;
    private _initialHighlightId: number;

    constructor(
        innerGaps: Clutter.Margin,
        outerGaps: Clutter.Margin,
        containerRect: Mtk.Rectangle,
        scalingFactor?: number,
    ) {
        super({
            containerRect,
            parent: global.windowGroup,
            layout: new Layout([], ''),
            innerGaps,
            outerGaps,
            scalingFactor,
        });
        this.canFocus = true;
        this.reactive = true;
        this._signals = new SignalHandling();
        this._lastTiledWindow = null;
        this._showing = false;
        this._oldPreviews = [];
        this._currentSuggestions = [];
        this._selectedIndex = -1;
        this._currentPreview = null;
        this._currentNontiledWindows = [];
        this._currentMonitorIndex = 0;
        this._initialHighlightId = 0;
        this.connect('destroy', () => {
            if (this._initialHighlightId) {
                GLib.Source.remove(this._initialHighlightId);
                this._initialHighlightId = 0;
            }
            this._signals.disconnect();
        });
        this._touchHelper = new TouchEventHelper();
    }

    protected override buildTile(
        parent: Clutter.Actor,
        rect: Mtk.Rectangle,
        gaps: Clutter.Margin,
        tile: Tile,
    ): SuggestionsTilePreview {
        return new SuggestionsTilePreview({
            parent,
            rect,
            gaps,
            tile,
        });
    }

    public get showing(): boolean {
        return this._showing;
    }

    public open(
        tiledWindows: ExtendedWindow[],
        nontiledWindows: Meta.Window[],
        window: Meta.Window,
        windowDesiredRect: Mtk.Rectangle,
        monitorIndex: number,
    ) {
        if (this._showing) return;
        this._showing = true;

        this._lastTiledWindow = window ?? global.display.focusWindow;
        this._showVacantPreviewsOnly(tiledWindows, windowDesiredRect, window);

        this.show();
        this._recursivelyShowPopup(nontiledWindows, monitorIndex);

        this._signals.disconnect();
        this._signals.connect(this, 'key-focus-out', () => this.close());
        this._signals.connect(
            this,
            'touch-event',
            (_, event: Clutter.Event) => {
                // if a window clone is touched, it will stop propagating the event
                // then if this is called it is not a window clone that was pressed
                if (event.type() === Clutter.EventType.TOUCH_END) {
                    this.close();
                    return Clutter.EVENT_STOP;
                }

                return Clutter.EVENT_PROPAGATE;
            },
        );
        this._signals.connect(this, 'button-release-event', () => {
            // if a window clone is pressed by a button, it will stop propagating the event
            // then if this is called it is not a window clone that was pressed
            this.close();
        });
        this._signals.connect(
            global.stage,
            'key-press-event',
            (_: Clutter.Actor, event: Clutter.Event) => {
                if (!this._showing) return Clutter.EVENT_PROPAGATE;
                const symbol = event.get_key_symbol();
                if (symbol === Clutter.KEY_Escape) {
                    this.close();
                    return Clutter.EVENT_STOP;
                }
                if (this._currentSuggestions.length === 0)
                    return Clutter.EVENT_PROPAGATE;
                if (
                    symbol === Clutter.KEY_Right ||
                    symbol === Clutter.KEY_Down ||
                    symbol === Clutter.KEY_Tab
                ) {
                    this._moveSelection(1);
                    return Clutter.EVENT_STOP;
                }
                if (
                    symbol === Clutter.KEY_Left ||
                    symbol === Clutter.KEY_Up ||
                    symbol === Clutter.KEY_ISO_Left_Tab
                ) {
                    this._moveSelection(-1);
                    return Clutter.EVENT_STOP;
                }
                if (
                    symbol === Clutter.KEY_Return ||
                    symbol === Clutter.KEY_KP_Enter ||
                    symbol === Clutter.KEY_space
                ) {
                    this._activateSelectedSuggestion();
                    return Clutter.EVENT_STOP;
                }

                return Clutter.EVENT_PROPAGATE;
            },
        );
    }

    private _showVacantPreviewsOnly(
        tiledWindows: ExtendedWindow[],
        windowDesiredRect: Mtk.Rectangle,
        window: Meta.Window,
    ) {
        const vacantPreviews = this._previews.map((prev) => {
            const previewRect = buildRectangle({
                x: prev.innerX,
                y: prev.innerY,
                width: prev.innerWidth,
                height: prev.innerHeight,
            });
            return !tiledWindows.find((win) =>
                previewRect.overlap(
                    win === window ? windowDesiredRect : win.get_frame_rect(),
                ),
            );
        });
        const newPreviews = [];
        for (let index = 0; index < this._previews.length; index++) {
            if (vacantPreviews[index]) {
                this._previews[index].open();
                newPreviews.push(this._previews[index]);
            } else {
                this._previews[index].close();
                this._oldPreviews.push(this._previews[index]);
            }
        }
        this._previews = newPreviews;
    }

    private _recursivelyShowPopup(
        nontiledWindows: Meta.Window[],
        monitorIndex: number,
    ): void {
        if (this._previews.length === 0 || nontiledWindows.length === 0) {
            this.close();
            return;
        }

        // find the leftmost preview
        let preview = this._previews[0];
        this._previews.forEach((prev) => {
            if (prev.x < preview.x) preview = prev;
        });

        const clones = nontiledWindows.map((nonTiledWin) => {
            const winClone = new SuggestedWindowPreview(nonTiledWin);
            const winActor =
                nonTiledWin.get_compositor_private() as Meta.WindowActor;

            // fade out and unscale by 10% the window actor
            winActor.set_pivot_point(0.5, 0.5);
            if (!nonTiledWin.minimized) {
                // we don't need to hide the actor if the window is minimized
                winActor.ease({
                    opacity: 0,
                    duration: ANIMATION_SPEED,
                    scaleX: 0.9,
                    scaleY: 0.9,
                    mode: Clutter.AnimationMode.EASE_OUT_QUAD,
                    onComplete: () => {
                        winActor.hide();
                        winActor.set_pivot_point(0, 0);
                    },
                });
            }

            // when the clone is destroyed, fade in the window actor
            winClone.connect('destroy', () => {
                if (nonTiledWin.minimized) {
                    // we don't need to show the actor if the window is minimized
                    winActor.set_pivot_point(0, 0);
                    return;
                }
                if (winActor.visible) return;

                // animate scale back (from the center of the actor)
                winActor.set_pivot_point(0.5, 0.5);
                winActor.show();
                winActor.ease({
                    opacity: 255,
                    duration: ANIMATION_SPEED,
                    scaleX: 1,
                    scaleY: 1,
                    mode: Clutter.AnimationMode.EASE_OUT_QUAD,
                    onStopped: () => winActor.set_pivot_point(0, 0),
                });
            });

            // when the clone is selected by the user
            winClone.connect(
                'button-release-event',
                (act: Clutter.Actor, event: Clutter.Event) => {
                    return this._onSuggestionPress(
                        nonTiledWin,
                        winClone,
                        event,
                        nontiledWindows,
                        monitorIndex,
                        preview,
                    );
                },
            );
            winClone.connect(
                'touch-event',
                (act: Clutter.Actor, event: Clutter.Event) => {
                    if (event.type() === Clutter.EventType.TOUCH_END) {
                        return this._onSuggestionPress(
                            nonTiledWin,
                            winClone,
                            event,
                            nontiledWindows,
                            monitorIndex,
                            preview,
                        );
                    }

                    return Clutter.EVENT_STOP;
                },
            );

            return winClone;
        });

        preview.addWindows(
            clones,
            this._containerRect.height * MASONRY_LAYOUT_ROW_HEIGHT,
        );

        this._currentSuggestions = nontiledWindows.map((win, idx) => ({
            window: win,
            clone: clones[idx],
        }));
        this._currentPreview = preview;
        this._currentNontiledWindows = nontiledWindows;
        this._currentMonitorIndex = monitorIndex;
        this._selectedIndex = this._currentSuggestions.length > 0 ? 0 : -1;
        clones.forEach((winClone, idx) => {
            winClone.connect('enter-event', () => {
                this._setSelectedIndex(idx);
                return Clutter.EVENT_PROPAGATE;
            });
        });
        if (this._initialHighlightId) {
            GLib.Source.remove(this._initialHighlightId);
            this._initialHighlightId = 0;
        }
        if (this._currentSuggestions.length > 0) {
            this._initialHighlightId = GLib.idle_add(
                GLib.PRIORITY_DEFAULT_IDLE,
                () => {
                    this._initialHighlightId = 0;
                    if (!this._showing || this._selectedIndex !== 0)
                        return GLib.SOURCE_REMOVE;
                    const first = this._currentSuggestions[0];
                    if (first && !first.clone.isDestroyed) {
                        const cloneActor = first.clone.get_window_clone();
                        if (cloneActor) {
                            const [w, h] = cloneActor.get_size();
                            if (w > 0 && h > 0) first.clone.showOverlay(true);
                        }
                    }
                    return GLib.SOURCE_REMOVE;
                },
            );
        }

        // show every clone with a fade in and scaling animation
        clones.forEach((winClone) => {
            // fade in and upscale by 3% the window preview (i.e. the clone)
            winClone.set_opacity(0);
            winClone.set_pivot_point(0.5, 0.5);
            winClone.set_scale(0.6, 0.6);
            winClone.ease({
                opacity: 255,
                duration: Math.floor(ANIMATION_SPEED * 1.8),
                scaleX: 1.03,
                scaleY: 1.03,
                mode: Clutter.AnimationMode.EASE_IN_OUT,
                onComplete: () => {
                    // scale back to 100% the window preview (i.e the clone)
                    winClone.ease({
                        delay: 60,
                        duration: Math.floor(ANIMATION_SPEED * 2.1),
                        scaleX: 1,
                        scaleY: 1,
                        mode: Clutter.AnimationMode.EASE_IN_OUT,
                    });
                },
            });
        });

        this.grab_key_focus();
    }

    private _setSelectedIndex(newIndex: number): void {
        if (this._currentSuggestions.length === 0) {
            this._selectedIndex = -1;
            return;
        }
        const len = this._currentSuggestions.length;
        const normalized = ((newIndex % len) + len) % len;
        if (this._selectedIndex === normalized) return;

        const prev = this._currentSuggestions[this._selectedIndex];
        if (prev && !prev.clone.isDestroyed) prev.clone.hideOverlay(true);

        this._selectedIndex = normalized;
        const next = this._currentSuggestions[this._selectedIndex];
        if (next && !next.clone.isDestroyed) next.clone.showOverlay(true);
    }

    private _moveSelection(delta: number): void {
        if (this._currentSuggestions.length === 0) return;
        if (this._selectedIndex < 0) {
            this._setSelectedIndex(0);
            return;
        }
        this._setSelectedIndex(this._selectedIndex + delta);
    }

    private _activateSelectedSuggestion(): void {
        if (!this._currentPreview || this._currentSuggestions.length === 0)
            return;
        const idx = this._selectedIndex >= 0 ? this._selectedIndex : 0;
        const item = this._currentSuggestions[idx];
        if (!item || item.clone.isDestroyed) return;

        const cl = item.clone.get_window_clone() ?? item.clone;
        const [x, y] = cl.get_transformed_position();
        const allocation = cl.get_allocation_box();
        const cloneRect = buildRectangle({
            x,
            y,
            width: allocation.x2 - allocation.x1,
            height: allocation.y2 - allocation.y1,
        });
        this._applySuggestion(
            item.window,
            item.clone,
            cloneRect,
            this._currentNontiledWindows,
            this._currentMonitorIndex,
            this._currentPreview,
        );
    }

    public close() {
        if (!this._showing) return;
        this._showing = false;
        if (this._initialHighlightId) {
            GLib.Source.remove(this._initialHighlightId);
            this._initialHighlightId = 0;
        }
        this._currentSuggestions = [];
        this._selectedIndex = -1;
        this._currentPreview = null;
        this._currentNontiledWindows = [];
        // we need to disconnect because we will lose focus and
        // the signal key-focus-out will be triggered
        this._signals.disconnect();

        if (this._lastTiledWindow) Main.activateWindow(this._lastTiledWindow);

        this._previews.push(...this._oldPreviews);
        this._oldPreviews = [];
        this._previews.forEach((prev) => prev.removeAllWindows());

        this.ease({
            opacity: 0,
            duration: GlobalState.get().tilePreviewAnimationTime,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            onStopped: () => {
                this.hide();
                this._previews.forEach((prev) => prev.open());
            },
        });
    }

    private _onSuggestionPress(
        nonTiledWin: Meta.Window,
        suggestedWin: SuggestedWindowPreview,
        event: Clutter.Event,
        nontiledWindows: Meta.Window[],
        monitorIndex: number,
        preview: SuggestionsTilePreview,
    ): boolean {
        const [eventX, eventY] = getEventCoords(event);
        const cl = suggestedWin.get_window_clone() ?? suggestedWin;
        const [x, y] = cl.get_transformed_position();
        const allocation = cl.get_allocation_box();
        const cloneRect = buildRectangle({
            x,
            y,
            width: allocation.x2 - allocation.x1,
            height: allocation.y2 - allocation.y1,
        });

        // check if it is a button release/touch end outside the window suggestion
        if (!isPointInsideRect({ x: eventX, y: eventY }, cloneRect))
            return Clutter.EVENT_STOP;

        this._applySuggestion(
            nonTiledWin,
            suggestedWin,
            cloneRect,
            nontiledWindows,
            monitorIndex,
            preview,
        );

        return Clutter.EVENT_STOP; // Do not propagate, we managed this event
    }

    private _applySuggestion(
        nonTiledWin: Meta.Window,
        suggestedWin: SuggestedWindowPreview,
        cloneRect: Mtk.Rectangle,
        nontiledWindows: Meta.Window[],
        monitorIndex: number,
        preview: SuggestionsTilePreview,
    ): void {
        // we will focus it later, after the animation and if any other window is tiled
        this._lastTiledWindow = nonTiledWin;
        // place this window on TOP of everyone ()
        if (
            nonTiledWin.maximizedHorizontally ||
            nonTiledWin.maximizedVertically
        ) {
            (nonTiledWin as ExtendedWindow).ignoreUnmaximizeUntil =
                GLib.get_monotonic_time() + 5e5;
            unmaximizeWindow(nonTiledWin);
        }

        if (nonTiledWin.is_fullscreen()) nonTiledWin.unmake_fullscreen();
        if (nonTiledWin.minimized) {
            const winActor =
                nonTiledWin.get_compositor_private() as Meta.WindowActor | null;
            if (winActor) {
                Main.wm.skipNextEffect(winActor);
                winActor.remove_all_transitions();
            }
            nonTiledWin.unminimize();
        }

        const winRect = nonTiledWin.get_frame_rect();
        (nonTiledWin as ExtendedWindow).originalSize = winRect.copy();

        // create a static clone and hide the live clone
        // then we can change the actual window size
        // without showing that to the user
        TilingShellWindowManager.easeMoveWindow({
            window: nonTiledWin,
            from: cloneRect,
            to: buildRectangle({
                x: preview.innerX,
                y: preview.innerY,
                width: preview.innerWidth,
                height: preview.innerHeight,
            }),
            duration: ANIMATION_SPEED * 1.8,
            monitorIndex,
        });
        // finally assign the tile to the window
        (nonTiledWin as ExtendedWindow).assignedTile = new Tile({
            ...preview.tile,
        });
        // hide the live clone, since we have a clone animating on top of it
        suggestedWin.opacity = 0;
        // begin hiding the preview. Destroy it when it is hidden
        // and recursively show popup on the next vacant tile
        const removed = this._previews.splice(
            this._previews.indexOf(preview),
            1,
        );
        this._oldPreviews.push(...removed);
        nontiledWindows.splice(nontiledWindows.indexOf(nonTiledWin), 1);
        preview.close(true);
        this._recursivelyShowPopup(nontiledWindows, monitorIndex);
    }
}
