// @ts-expect-error "windowMenu exists"
import * as windowMenu from 'resource:///org/gnome/shell/ui/windowMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import { Clutter, Meta, Mtk, Pango, Shell, St } from '../../gi/ext';
import GlobalState from '../../utils/globalState';
import { getWindows } from '../../utils/ui';
import ExtendedWindow from '../../components/tilingsystem/extendedWindow';
import TileUtils from '../../components/layout/TileUtils';

const TITLE_MAX_WIDTH_PX = 240;
const FULLY_INSIDE_AREA_RATIO = 0.98;
const ICON_SIZE = 16;

export default class RaiseWindowMenu {
    private static _instance: RaiseWindowMenu | null = null;
    private static _old_buildMenu: ((_window: Meta.Window) => void) | null;
    private static _enabled: boolean = false;

    static get(): RaiseWindowMenu {
        if (this._instance === null)
            this._instance = new RaiseWindowMenu();
        return this._instance;
    }

    static enable() {
        if (this._enabled) return;

        const menu = this.get();

        RaiseWindowMenu._old_buildMenu =
            windowMenu.WindowMenu.prototype._buildMenu;
        windowMenu.WindowMenu.prototype._buildMenu = menu.newBuildMenu;

        this._enabled = true;
    }

    static disable() {
        if (!this._enabled) return;

        windowMenu.WindowMenu.prototype._buildMenu =
            RaiseWindowMenu._old_buildMenu;
        this._old_buildMenu = null;

        this._enabled = false;
    }

    static destroy() {
        this.disable();
        this._instance = null;
    }

    // the function will be treated as a method of class WindowMenu
    private newBuildMenu(window: Meta.Window) {
        const oldFunction = RaiseWindowMenu._old_buildMenu?.bind(this);
        if (oldFunction) oldFunction(window);

        if (
            window.maximizedHorizontally ||
            window.maximizedVertically ||
            window.is_fullscreen()
        )
            return;

        const stackedWindows =
            RaiseWindowMenu._collectStackedTileWindows(window);
        if (stackedWindows.length === 0) return;

        // @ts-expect-error "this is not an instance of RaiseWindowMenu, but it is the WindowMenu itself"
        this.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        stackedWindows.forEach(stackedWindow => {
            const item =
                RaiseWindowMenu._buildWindowMenuItem(stackedWindow);
            // @ts-expect-error "this is not an instance of RaiseWindowMenu, but it is the WindowMenu itself"
            this.addMenuItem(item);
            item.connect('activate', () => {
                Main.activateWindow(stackedWindow, global.get_current_time());
            });
        });
    }

    private static _collectStackedTileWindows(
        window: Meta.Window
    ): Meta.Window[] {
        const tileRect = RaiseWindowMenu._resolveCurrentTileRect(window);
        const workspace = window.get_workspace();
        const monitorIndex = window.get_monitor();
        const focusableWindows = new Set(
            getWindows(workspace).filter(
                win =>
                    win !== window &&
                    !win.minimized &&
                    win.get_monitor() === monitorIndex
            )
        );

        const stackedWindows = global
            .get_window_actors()
            .map(actor => actor.metaWindow)
            .filter((win): win is Meta.Window => win !== null);

        const currentIndex = stackedWindows.indexOf(window);
        if (currentIndex < 0) return [];

        const fullyInside: Meta.Window[] = [];
        const partiallyInside: Meta.Window[] = [];

        // Walk from the window immediately below the current one toward the bottom.
        for (let index = currentIndex - 1; index >= 0; index--) {
            const otherWindow = stackedWindows[index];
            if (!focusableWindows.has(otherWindow)) continue;

            const otherRect = otherWindow.get_frame_rect();
            if (!tileRect.overlap(otherRect)) continue;

            if (RaiseWindowMenu._isFullyInsideTile(tileRect, otherRect))
                fullyInside.push(otherWindow);
            else partiallyInside.push(otherWindow);
        }

        return [...fullyInside, ...partiallyInside];
    }

    private static _resolveCurrentTileRect(window: Meta.Window): Mtk.Rectangle {
        const windowRect = window.get_frame_rect();
        const workArea = Main.layoutManager.getWorkAreaForMonitor(
            window.get_monitor()
        );
        const assignedTile = (window as ExtendedWindow).assignedTile;
        if (assignedTile) return TileUtils.apply_props(assignedTile, workArea);

        const layouts = GlobalState.get().layouts;
        if (layouts.length === 0) return windowRect.copy();

        const tiles = GlobalState.get().getSelectedLayoutOfMonitor(
            window.get_monitor(),
            window.get_workspace().index()
        ).tiles;

        let bestTileRect: Mtk.Rectangle | undefined;
        let bestArea = 0;
        tiles.forEach(tile => {
            const tileRect = TileUtils.apply_props(tile, workArea);
            const [hasIntersection, intersection] =
                tileRect.intersect(windowRect);
            if (!hasIntersection) return;

            const area = intersection.area();
            if (area > bestArea) {
                bestArea = area;
                bestTileRect = tileRect;
            }
        });

        return bestTileRect ?? windowRect.copy();
    }

    private static _isFullyInsideTile(
        tileRect: Mtk.Rectangle,
        windowRect: Mtk.Rectangle
    ): boolean {
        const [hasIntersection, intersection] = tileRect.intersect(windowRect);
        if (!hasIntersection) return false;

        const windowArea = windowRect.area();
        if (windowArea <= 0) return false;

        return intersection.area() >= windowArea * FULLY_INSIDE_AREA_RATIO;
    }

    private static _buildWindowMenuItem(
        window: Meta.Window
    ): PopupMenu.PopupBaseMenuItem {
        const item = new PopupMenu.PopupBaseMenuItem();
        item.add_child(RaiseWindowMenu._createWindowIcon(window));

        const title = new St.Label({
            text: window.get_title() || '',
            yAlign: Clutter.ActorAlign.CENTER,
            xExpand: true,
        });
        title.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        title.set_style(`max-width: ${TITLE_MAX_WIDTH_PX}px;`);
        item.add_child(title);

        return item;
    }

    private static _createWindowIcon(window: Meta.Window): Clutter.Actor {
        const app = Shell.WindowTracker.get_default().get_window_app(window);
        if (app) return app.create_icon_texture(ICON_SIZE);

        return new St.Icon({
            iconName: 'application-x-executable',
            iconSize: ICON_SIZE,
        });
    }
}
