import { Clutter, Mtk, Meta, GLib } from '../../gi/ext';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import { logger } from '../../utils/logger';
import {
    buildMargin,
    buildRectangle,
    buildTileGaps,
    getMonitorScalingFactor,
    getScalingFactorOf,
    getWindows,
    isPointInsideRect,
    isTileOnContainerBorder,
    isWindowAlive,
    squaredEuclideanDistance,
} from '../../utils/ui';
import TilingLayout from '../../components/tilingsystem/tilingLayout';
import SnapAssist from '../snapassist/snapAssist';
import SelectionTilePreview from '../tilepreview/selectionTilePreview';
import { ActivationKey, EdgeTilingMode } from '../../settings/settings';
import Settings from '../../settings/settings';
import SignalHandling from '../../utils/signalHandling';
import Layout from '../layout/Layout';
import Tile from '../layout/Tile';
import TileUtils from '../layout/TileUtils';
import {
    buildLayoutTree,
    leafCount,
    SplitTree,
} from '../layout/dynamic/layoutTree';
import { assign, neighbourIndex, slotUnderPoint } from '../layout/dynamic/reflow';
import {
    arrangementKeys,
    arrangementRectOf,
    buildArrangement,
    insertIntoArrangement,
    swapInArrangement,
} from '../layout/dynamic/arrangement';
import type { Arrangement } from '../layout/dynamic/arrangement';
import { applyPins } from '../layout/dynamic/pins';
import type { SlotPin } from '../layout/dynamic/pins';
import type { Direction } from '../layout/dynamic/reflow';
import { pickLayoutIndex, pickLayoutIndexAt } from '../layout/dynamic/pickLayout';
import GlobalState from '../../utils/globalState';
import { Monitor } from 'resource:///org/gnome/shell/ui/layout.js';
import ExtendedWindow from './extendedWindow';
import EdgeTilingManager from './edgeTilingManager';
import TouchPointer from './touchPointer';
import { KeyBindingsDirection } from '../../keybindings';
import TilingShellWindowManager from '../../components/windowManager/tilingShellWindowManager';
import TilingLayoutWithSuggestions from '../windowsSuggestions/tilingLayoutWithSuggestions';
import { WindowPlacer } from './windowPlacer';
import { ReflowScheduler } from './reflowScheduler';
import {
    gjsPlacerClock,
    placementTargetFor,
    toRect,
} from './metaPlacementTarget';
import {
    getDefaultSeat,
    maximizeWindow,
    unmaximizeWindow,
} from '../../utils/gnomesupport';

const MINIMUM_DISTANCE_TO_RESTORE_ORIGINAL_SIZE = 90;

const DYNAMIC_DIRECTION: Partial<Record<KeyBindingsDirection, Direction>> = {
    [KeyBindingsDirection.LEFT]: 'left',
    [KeyBindingsDirection.RIGHT]: 'right',
    [KeyBindingsDirection.UP]: 'up',
    [KeyBindingsDirection.DOWN]: 'down',
};

class SnapAssistingInfo {
    private _snapAssistantLayoutId: string | undefined;

    constructor() {
        this._snapAssistantLayoutId = undefined;
    }

    public get layoutId(): string {
        return this._snapAssistantLayoutId ?? '';
    }

    public get isSnapAssisting(): boolean {
        return this._snapAssistantLayoutId !== undefined;
    }

    public update(layoutId: string | undefined) {
        this._snapAssistantLayoutId =
            !layoutId || layoutId.length === 0 ? undefined : layoutId;
    }
}

export class TilingManager {
    private readonly _monitor: Monitor;

    private _selectedTilesPreview: SelectionTilePreview;
    private _snapAssist: SnapAssist;
    private _workspaceTilingLayout: Map<Meta.Workspace, TilingLayout>;
    private _edgeTilingManager: EdgeTilingManager;
    private _tilingSuggestionsLayout: TilingLayoutWithSuggestions;

    private _workArea: Mtk.Rectangle;
    private _enableScaling: boolean;

    private _isGrabbingWindow: boolean;
    private _rmbFilterId: number = 0;
    private _rmbFilterInstalled: boolean = false;
    private _movingWindowTimerDuration: number = 15;
    private _lastCursorPos: { x: number; y: number } | null = null;
    private _grabStartPosition: { x: number; y: number } | null = null;
    private _wasSpanMultipleTilesActivated: boolean;
    private _wasTilingSystemActivated: boolean;
    private _snapAssistingInfo: SnapAssistingInfo;

    private _movingWindowTimerId: number | null = null;
    // Windows placed by dynamic tiling, in the order they claim slots.
    private _dynamicWindows: Meta.Window[] = [];
    // Per-window handlers, kept here because SignalHandling is keyed by signal
    // name and so cannot hold one entry per window.
    private _dynamicWindowSignals: Map<Meta.Window, number[]> = new Map();
    // The window whose region overflow should halve, on the workspace it is
    // actually on. Held as a window rather than a slot index so it survives
    // windows ahead of it closing, and resolved to an index per workspace at
    // reflow time so it cannot be misapplied to an unrelated workspace.
    private _splitTarget: Meta.Window | null = null;
    // Once there are more windows than the template layout has tiles, the
    // arrangement is kept per workspace and only evolved on a fresh open
    // (the focused window's leaf is halved); anything else rebuilds it.
    private _dynamicArrangements: Map<
        Meta.Workspace,
        { layoutId: string; tree: Arrangement<Meta.Window> }
    > = new Map();

    // Windows _dynamicAdd tracked that no reflow has placed yet: the only
    // ones an existing arrangement grows by a cut instead of a rebuild.
    private _dynamicNewcomers: Set<Meta.Window> = new Set();
    private _dynamicReflowSourceId: number | null = null;
    // Cache of _dynamicLayoutCandidates(), rebuilt only when the saved
    // layouts change rather than on every reflow.
    private _dynamicLayoutCandidatesCache: {
        id: string;
        tileCount: number;
        tree: SplitTree | null;
    }[] | null = null;

    // How many layouts to step past the default pick, per workspace and per
    // tile-count group (outer key: workspace, inner key: the tile count of
    // the group's default pick), so an offset set while N windows are open
    // cannot leak into the group that applies once the window count changes.
    // Set by cycleDynamicLayout.
    private _dynamicLayoutOffset: Map<
        Meta.Workspace,
        Map<number, number>
    > = new Map();

    // Places windows without freezing their actors, and remembers what each
    // client answered so a refused rect is not asked for again.
    private readonly _placer: WindowPlacer;
    // Defers a reflow requested from inside a running reflow.
    private readonly _reflow: ReflowScheduler;
    // While a dynamically managed window is dragged: the slot whose preview
    // is on screen (null when none), so the preview is only redrawn when the
    // pointer crosses into another slot.
    private _dynamicPreviewSlot: number | null = null;
    // Frame sizes (px) below which a window's client has refused to go, as
    // learnt from its final answers to placements. A pinned window's slot is
    // grown to fit and its neighbours shrink, so the gaps stay intact.
    private _pinnedWindows: Map<Meta.Window, { width?: number; height?: number }> =
        new Map();

    private readonly _signals: SignalHandling;
    private readonly _debug: (..._content: unknown[]) => void;

    /**
     * Constructs a new TilingManager instance.
     * @param monitor The monitor to manage tiling for.
     */
    constructor(monitor: Monitor, enableScaling: boolean) {
        this._isGrabbingWindow = false;
        this._wasSpanMultipleTilesActivated = false;
        this._wasTilingSystemActivated = false;
        this._snapAssistingInfo = new SnapAssistingInfo();
        this._enableScaling = enableScaling;
        this._monitor = monitor;
        this._signals = new SignalHandling();
        this._placer = new WindowPlacer(gjsPlacerClock, {
            monitorIndex: monitor.index,
        });
        this._reflow = new ReflowScheduler(() => this._queueDynamicReflow());

        this._debug = logger(`TilingManager ${monitor.index}`);

        // get the monitor's workarea
        this._workArea = Main.layoutManager.getWorkAreaForMonitor(
            this._monitor.index,
        );
        this._debug(
            `Work area for monitor ${this._monitor.index}: ${this._workArea.x} ${this._workArea.y} ${this._workArea.width}x${this._workArea.height}`,
        );
        this._edgeTilingManager = new EdgeTilingManager(this._workArea);
        this._edgeTilingManager.monitorIndex = this._monitor.index;

        // handle scale factor of the monitor
        const monitorScalingFactor = this._enableScaling
            ? getMonitorScalingFactor(monitor.index)
            : undefined;

        // build a tiling layout for each workspace
        this._workspaceTilingLayout = new Map();
        for (let i = 0; i < global.workspaceManager.get_n_workspaces(); i++) {
            const ws = global.workspaceManager.get_workspace_by_index(i);
            if (!ws) continue;

            const innerGaps = buildMargin(Settings.get_inner_gaps());
            const outerGaps = buildMargin(Settings.get_outer_gaps());
            const layout = GlobalState.get().getSelectedLayoutOfMonitor(
                monitor.index,
                ws.index(),
            );
            this._workspaceTilingLayout.set(
                ws,
                new TilingLayout(
                    layout,
                    innerGaps,
                    outerGaps,
                    this._workArea,
                    monitorScalingFactor,
                ),
            );
        }

        this._tilingSuggestionsLayout = new TilingLayoutWithSuggestions(
            buildMargin(Settings.get_inner_gaps()),
            buildMargin(Settings.get_outer_gaps()),
            this._workArea,
            monitorScalingFactor,
        );

        // build the selection tile
        this._selectedTilesPreview = new SelectionTilePreview({
            parent: global.windowGroup,
        });

        // build the snap assistant
        this._snapAssist = new SnapAssist(
            Main.uiGroup,
            this._workArea,
            monitorScalingFactor,
        );
    }

    /**
     * Enables tiling manager by setting up event listeners:
     *  - handle any window's grab begin.
     *  - handle any window's grab end.
     *  - handle grabbed window's movement.
     */
    public enable() {
        this._signals.connect(
            Settings,
            Settings.KEY_SETTING_SELECTED_LAYOUTS,
            () => {
                const ws = global.workspaceManager.get_active_workspace();
                if (!ws) return;

                const layout = GlobalState.get().getSelectedLayoutOfMonitor(
                    this._monitor.index,
                    ws.index(),
                );
                this._workspaceTilingLayout.get(ws)?.relayout({ layout });
            },
        );
        this._signals.connect(
            GlobalState.get(),
            GlobalState.SIGNAL_LAYOUTS_CHANGED,
            () => {
                this._dynamicLayoutCandidatesCache = null;
                // an edited layout keeps its id, so the remembered
                // arrangements cannot tell they are stale
                this._dynamicArrangements.clear();

                const ws = global.workspaceManager.get_active_workspace();
                if (!ws) return;

                const layout = GlobalState.get().getSelectedLayoutOfMonitor(
                    this._monitor.index,
                    ws.index(),
                );
                this._workspaceTilingLayout.get(ws)?.relayout({ layout });
                this._queueDynamicReflow();
            },
        );

        this._signals.connect(Settings, Settings.KEY_INNER_GAPS, () => {
            const innerGaps = buildMargin(Settings.get_inner_gaps());
            this._workspaceTilingLayout.forEach((tilingLayout) =>
                tilingLayout.relayout({ innerGaps }),
            );
        });
        this._signals.connect(Settings, Settings.KEY_OUTER_GAPS, () => {
            const outerGaps = buildMargin(Settings.get_outer_gaps());
            this._workspaceTilingLayout.forEach((tilingLayout) =>
                tilingLayout.relayout({ outerGaps }),
            );
        });

        this._signals.connect(
            global.display,
            'grab-op-begin',
            (
                _display: Meta.Display,
                window: Meta.Window,
                grabOp: Meta.GrabOp,
            ) => {
                const moving = (grabOp & ~1024) === 1;
                if (!moving) return;

                this._onWindowGrabBegin(window, grabOp);
            },
        );

        this._signals.connect(
            global.display,
            'grab-op-end',
            (_display: Meta.Display, window: Meta.Window) => {
                if (!this._isGrabbingWindow) return;

                this._onWindowGrabEnd(window);
            },
        );

        this._signals.connect(
            this._snapAssist,
            'snap-assist',
            this._onSnapAssist.bind(this),
        );

        // A minimized window gives up its slot to the windows behind it and
        // reclaims it when restored, since it keeps its place in the slot
        // list, and moving a window to another workspace must recompute both
        // ends. All three are deferred through the same coalescer so several
        // firing together — e.g. a workspace being torn down and reassigning
        // every window on it — produce one reflow, not one each.
        this._signals.connect(
            global.windowManager,
            'minimize',
            () => this._queueDynamicReflow(),
        );
        this._signals.connect(
            global.windowManager,
            'unminimize',
            () => this._queueDynamicReflow(),
        );

        // Turning the mode on mid-session must adopt what is already open,
        // otherwise nothing happens until the next window is created.
        this._signals.connect(
            Settings,
            Settings.KEY_ENABLE_DYNAMIC_TILING,
            () => this._adoptOpenWindows(),
        );
        this._adoptOpenWindows();

        this._signals.connect(
            global.workspaceManager,
            'active-workspace-changed',
            () => {
                const ws = global.workspaceManager.get_active_workspace();
                if (this._workspaceTilingLayout.has(ws)) return;

                const monitorScalingFactor = this._enableScaling
                    ? getMonitorScalingFactor(this._monitor.index)
                    : undefined;
                const layout: Layout =
                    GlobalState.get().getSelectedLayoutOfMonitor(
                        this._monitor.index,
                        ws.index(),
                    );
                const innerGaps = buildMargin(Settings.get_inner_gaps());
                const outerGaps = buildMargin(Settings.get_outer_gaps());

                this._debug('created new tiling layout for active workspace');
                this._workspaceTilingLayout.set(
                    ws,
                    new TilingLayout(
                        layout,
                        innerGaps,
                        outerGaps,
                        this._workArea,
                        monitorScalingFactor,
                    ),
                );
            },
        );

        this._signals.connect(
            global.workspaceManager,
            'workspace-removed',
            (_) => {
                const newMap: Map<Meta.Workspace, TilingLayout> = new Map();
                const n_workspaces = global.workspaceManager.get_n_workspaces();
                for (let i = 0; i < n_workspaces; i++) {
                    const ws =
                        global.workspaceManager.get_workspace_by_index(i);
                    if (!ws) continue;
                    const tl = this._workspaceTilingLayout.get(ws);
                    if (!tl) continue;

                    this._workspaceTilingLayout.delete(ws);
                    newMap.set(ws, tl);
                }

                [...this._workspaceTilingLayout.values()].forEach((tl) =>
                    tl.destroy(),
                );
                this._workspaceTilingLayout.clear();
                this._workspaceTilingLayout = newMap;

                // drop the cycle offset of whichever workspace was removed,
                // rather than hold a reference to a dead one forever
                const liveWorkspaces = new Set(newMap.keys());
                [...this._dynamicLayoutOffset.keys()]
                    .filter((ws) => !liveWorkspaces.has(ws))
                    .forEach((ws) => this._dynamicLayoutOffset.delete(ws));
                [...this._dynamicArrangements.keys()]
                    .filter((ws) => !liveWorkspaces.has(ws))
                    .forEach((ws) => this._dynamicArrangements.delete(ws));

                this._debug('deleted workspace');
            },
        );

        this._signals.connect(
            global.display,
            'window-created',
            (_display: Meta.Display, window: Meta.Window) => {
                if (Settings.ENABLE_DYNAMIC_TILING) this._dynamicAdd(window);
                else if (Settings.ENABLE_AUTO_TILING)
                    this._autoTile(window, true);
            },
        );
        this._signals.connect(
            TilingShellWindowManager.get(),
            'unmaximized',
            (_, window: Meta.Window) => {
                // dynamic tiling unmaximizes windows on purpose; without this
                // guard auto-tiling would grab each one a frame later
                if (Settings.ENABLE_DYNAMIC_TILING) return;
                if (Settings.ENABLE_AUTO_TILING) this._autoTile(window, false);
            },
        );

        // forget assigned tile when window is maximized
        this._signals.connect(
            TilingShellWindowManager.get(),
            'maximized',
            (_, window: Meta.Window) => {
                delete (window as ExtendedWindow).assignedTile;
            },
        );
    }

    public onUntileWindow(window: Meta.Window, force: boolean): void {
        const destination = (window as ExtendedWindow).originalSize;
        if (!destination) return;

        this._easeWindowRect(window, destination, false, force);

        (window as ExtendedWindow).assignedTile = undefined;
    }

    public onKeyboardMoveWindow(
        window: Meta.Window,
        direction: KeyBindingsDirection,
        force: boolean,
        spanFlag: boolean,
        clamp: boolean,
    ): boolean {
        // Dynamic tiling owns the arrow keys for windows it manages. Falling
        // through would move the window into a tile of the static layout,
        // which the next reflow would immediately undo.
        if (Settings.ENABLE_DYNAMIC_TILING && !spanFlag) {
            if (this._dynamicMoveByKeyboard(window, direction)) return true;
        }

        let destination: { rect: Mtk.Rectangle; tile: Tile } | undefined;
        const isMaximized =
            window.maximizedHorizontally || window.maximizedVertically;
        if (spanFlag && isMaximized) return false;

        const currentWs = window.get_workspace();
        const tilingLayout = this._workspaceTilingLayout.get(currentWs);
        if (!tilingLayout) return false;
        const windowRectCopy = window.get_frame_rect().copy();
        const extWin = window as ExtendedWindow;

        if (isMaximized) {
            switch (direction) {
                case KeyBindingsDirection.NODIRECTION:
                case KeyBindingsDirection.LEFT:
                case KeyBindingsDirection.RIGHT:
                    break;
                case KeyBindingsDirection.DOWN:
                    unmaximizeWindow(window);
                    return true;
                case KeyBindingsDirection.UP:
                    return false;
            }
        }

        // maximize the window using keybindings
        if (
            direction === KeyBindingsDirection.UP &&
            extWin.assignedTile &&
            extWin.assignedTile?.y === 0
        ) {
            maximizeWindow(window);
            return true;
        }

        // find the nearest tile
        // direction is NODIRECTION -> move to the center of the screen
        if (direction === KeyBindingsDirection.NODIRECTION) {
            const rect = buildRectangle({
                x:
                    this._workArea.x +
                    this._workArea.width / 2 -
                    windowRectCopy.width / 2,
                y:
                    this._workArea.y +
                    this._workArea.height / 2 -
                    windowRectCopy.height / 2,
                width: windowRectCopy.width,
                height: windowRectCopy.height,
            });
            destination = {
                rect,
                tile: TileUtils.build_tile(rect, this._workArea),
            };
        } else if (window.get_monitor() === this._monitor.index) {
            const enlargeFactor = Math.max(
                64, // if the gaps are all 0 we choose 64 instead
                tilingLayout.innerGaps.right,
                tilingLayout.innerGaps.left,
                tilingLayout.innerGaps.top,
                tilingLayout.innerGaps.bottom,
            );
            destination = tilingLayout.findNearestTileDirection(
                windowRectCopy,
                direction,
                clamp,
                enlargeFactor,
            );
        } else {
            destination = tilingLayout.findNearestTile(windowRectCopy);
        }

        // if the window is already on the desired tile
        if (
            window.get_monitor() === this._monitor.index &&
            destination &&
            !window.maximizedHorizontally &&
            !window.maximizedVertically &&
            (window as ExtendedWindow).assignedTile &&
            (window as ExtendedWindow).assignedTile?.x === destination.tile.x &&
            (window as ExtendedWindow).assignedTile?.y === destination.tile.y &&
            (window as ExtendedWindow).assignedTile?.width ===
                destination.tile.width &&
            (window as ExtendedWindow).assignedTile?.height ===
                destination.tile.height
        )
            return true;

        // there isn't a tile near the window
        if (!destination) {
            if (spanFlag) return false;

            // handle maximize of window
            if (
                direction === KeyBindingsDirection.UP &&
                window.can_maximize()
            ) {
                maximizeWindow(window);
                return true;
            }
            return false;
        }

        if (!(window as ExtendedWindow).assignedTile && !isMaximized)
            (window as ExtendedWindow).originalSize = windowRectCopy;

        if (spanFlag) {
            destination.rect = destination.rect.union(windowRectCopy);
            destination.tile = TileUtils.build_tile(
                destination.rect,
                this._workArea,
            );
        }

        if (isMaximized) this._unmaximizeForPlacement(window);

        this._easeWindowRect(window, destination.rect, false, force);

        if (direction !== KeyBindingsDirection.NODIRECTION) {
            // ensure the assigned tile is a COPY
            (window as ExtendedWindow).assignedTile = new Tile({
                ...destination.tile,
            });
        }
        return true;
    }

    /**
     * Destroys the tiling manager and cleans up resources.
     */
    public destroy() {
        this._placer.destroy();
        if (this._movingWindowTimerId) {
            GLib.Source.remove(this._movingWindowTimerId);
            this._movingWindowTimerId = null;
        }
        if (this._dynamicReflowSourceId !== null) {
            GLib.Source.remove(this._dynamicReflowSourceId);
            this._dynamicReflowSourceId = null;
        }
        this._dynamicWindowSignals.forEach((ids, window) =>
            ids.forEach((id) => window.disconnect(id)),
        );
        this._dynamicWindowSignals.clear();
        this._dynamicWindows.length = 0;
        this._dynamicLayoutOffset.clear();
        this._pinnedWindows.clear();
        this._splitTarget = null;
        this._dynamicArrangements.clear();
        this._dynamicNewcomers.clear();
        this._signals.disconnect();
        this._isGrabbingWindow = false;
        this._removeRmbFilterIfInstalled();
        this._snapAssistingInfo.update(undefined);
        this._edgeTilingManager.abortEdgeTiling();
        this._workspaceTilingLayout.forEach((tl) => tl.destroy());
        this._workspaceTilingLayout.clear();
        this._snapAssist.destroy();
        this._selectedTilesPreview.destroy();
        this._tilingSuggestionsLayout.destroy();
    }

    public set workArea(newWorkArea: Mtk.Rectangle) {
        if (newWorkArea.equal(this._workArea)) return;

        this._workArea = newWorkArea;
        this._debug(
            `new work area for monitor ${this._monitor.index}: ${newWorkArea.x} ${newWorkArea.y} ${newWorkArea.width}x${newWorkArea.height}`,
        );

        // notify the tiling layout that the workarea changed and trigger a new relayout
        // so we will have the layout already computed to be shown quickly when needed
        this._workspaceTilingLayout.forEach((tl) =>
            tl.relayout({ containerRect: this._workArea }),
        );
        this._snapAssist.workArea = this._workArea;
        this._edgeTilingManager.workarea = this._workArea;
        this._queueDynamicReflow();
    }

    private _onWindowGrabBegin(window: Meta.Window, grabOp: number) {
        if (this._isGrabbingWindow) return;

        TouchPointer.get().updateWindowPosition(window.get_frame_rect());
        this._signals.connect(
            global.stage,
            'touch-event',
            (_source, event: Clutter.Event) => {
                const [x, y] = event.get_coords();
                TouchPointer.get().onTouchEvent(x, y);
            },
        );
        // Add Wacom tablet support, listen to tablet events
        this._signals.connect(
            global.stage,
            'captured-event',
            (_source, event: Clutter.Event) => {
                const device = event.get_source_device();
                if (!device) return;

                const deviceType = device.get_device_type();

                // Check for tablet device types
                if (deviceType === Clutter.InputDeviceType.TABLET_DEVICE ||
                    deviceType === Clutter.InputDeviceType.PEN_DEVICE) {

                    const eventType = event.type();
                    // Capture motion events from tablet
                    if (eventType === Clutter.EventType.MOTION) {
                        const [x, y] = event.get_coords();
                        TouchPointer.get().onTouchEvent(x, y);
                        // Move the actual mouse cursor to match tablet position
                        getDefaultSeat().warp_pointer(x, y);
                    }
                }
            },
        );

        // workaround for gnome-shell bug https://gitlab.gnome.org/GNOME/gnome-shell/-/issues/2857
        if (
            Settings.ENABLE_BLUR_SNAP_ASSISTANT ||
            Settings.ENABLE_BLUR_SELECTED_TILEPREVIEW
        ) {
            this._signals.connect(window, 'position-changed', () => {
                if (Settings.ENABLE_BLUR_SELECTED_TILEPREVIEW) {
                    this._selectedTilesPreview
                        .get_effect('blur')
                        ?.queue_repaint();
                }
                if (Settings.ENABLE_BLUR_SNAP_ASSISTANT) {
                    this._snapAssist
                        .get_first_child()
                        ?.get_effect('blur')
                        ?.queue_repaint();
                }
            });
        }

        this._isGrabbingWindow = true;
        this._installRmbFilterIfNeeded();
        this._movingWindowTimerId = GLib.timeout_add(
            GLib.PRIORITY_DEFAULT_IDLE,
            this._movingWindowTimerDuration,
            this._onMovingWindow.bind(this, window, grabOp),
        );

        this._onMovingWindow(window, grabOp);
    }

    private _anyActivationKeyIsRmb(): boolean {
        return (
            Settings.TILING_SYSTEM_ACTIVATION_KEY === ActivationKey.RIGHT_BUTTON ||
            Settings.TILING_SYSTEM_DEACTIVATION_KEY === ActivationKey.RIGHT_BUTTON ||
            Settings.SPAN_MULTIPLE_TILES_ACTIVATION_KEY === ActivationKey.RIGHT_BUTTON
        );
    }

    private _rmbEventFilter(event: Clutter.Event, _actor: Clutter.Actor): boolean {
        // Fast path: only act on button press/release.
        const t = event.type();
        if (
            t !== Clutter.EventType.BUTTON_PRESS &&
            t !== Clutter.EventType.BUTTON_RELEASE
        ) {
            return Clutter.EVENT_PROPAGATE;
        }
        // Swallow RMB press/release so Mutter's MOVING grab doesn't see them.
        // CLUTTER_BUTTON_SECONDARY === 3.
        if (event.get_button() === Clutter.BUTTON_SECONDARY) {
            return Clutter.EVENT_STOP;
        }
        return Clutter.EVENT_PROPAGATE;
    }

    private _installRmbFilterIfNeeded(): void {
        if (this._rmbFilterInstalled) return;
        if (!this._anyActivationKeyIsRmb()) return;
        // `Clutter.event_add_filter` / `event_remove_filter` are not always
        // present in @girs/clutter type stubs. Cast to `any` to access them
        // and runtime-check for availability below.
        const addFilter = (Clutter as any).event_add_filter;
        if (typeof addFilter !== 'function') {
            console.error(
                'tilingshell: Clutter.event_add_filter unavailable; ' +
                'RIGHT_BUTTON activation key will not work on this version.',
            );
            return;
        }
        try {
            this._rmbFilterId = addFilter(
                global.stage,
                this._rmbEventFilter.bind(this),
            );
            this._rmbFilterInstalled = this._rmbFilterId !== 0;
            if (!this._rmbFilterInstalled) {
                console.error(
                    'tilingshell: Clutter.event_add_filter returned 0; ' +
                    'RIGHT_BUTTON activation key will not work this drag.',
                );
            }
        } catch (e) {
            console.error('tilingshell: failed to install RMB filter: ' + e);
            this._rmbFilterInstalled = false;
            this._rmbFilterId = 0;
        }
    }

    private _removeRmbFilterIfInstalled(): void {
        if (!this._rmbFilterInstalled || this._rmbFilterId === 0) return;
        const removeFilter = (Clutter as any).event_remove_filter;
        if (typeof removeFilter !== 'function') {
            // Defensive: should not happen if install succeeded.
            this._rmbFilterInstalled = false;
            this._rmbFilterId = 0;
            return;
        }
        try {
            removeFilter(this._rmbFilterId);
        } catch (e) {
            console.error('tilingshell: failed to remove RMB filter: ' + e);
        }
        this._rmbFilterInstalled = false;
        this._rmbFilterId = 0;
    }

    private _activationKeyStatus(
        modifier: number,
        key: ActivationKey,
    ): boolean {
        if (key === ActivationKey.NONE) return true;

        let mask = Clutter.ModifierType.CONTROL_MASK;
        switch (key) {
            case ActivationKey.CTRL:
                mask = Clutter.ModifierType.CONTROL_MASK;
                break;
            case ActivationKey.ALT:
                mask = Clutter.ModifierType.MOD1_MASK;
                break;
            case ActivationKey.SUPER:
                // global.get_pointer() returns MOD4_MASK for the Super key,
                // not SUPER_MASK (which has a different bit position).
                mask = Clutter.ModifierType.MOD4_MASK;
                break;
            case ActivationKey.RIGHT_BUTTON:
                // Clutter's native backend maps clutter_button=3 (RMB) to
                // BUTTON2_MASK (see mutter src/backends/native/meta-seat-impl.c
                // maskmap). BUTTON3_MASK is the middle button — do not use it.
                mask = Clutter.ModifierType.BUTTON2_MASK;
                break;
        }
        return (modifier & mask) !== 0;
    }

    private _onMovingWindow(window: Meta.Window, grabOp: number) {
        // if the window is no longer grabbed, disable handler
        if (!this._isGrabbingWindow) {
            this._movingWindowTimerId = null;
            return GLib.SOURCE_REMOVE;
        }

        const currentWs = window.get_workspace();
        const tilingLayout = this._workspaceTilingLayout.get(currentWs);
        if (!tilingLayout) return GLib.SOURCE_REMOVE;

        this._edgeTilingManager.workspaceIndex = currentWs.index();

        // if the window was moved into another monitor and it is still grabbed
        if (
            !window.allows_resize() ||
            !window.allows_move() ||
            !this._isPointerInsideThisMonitor(window)
        ) {
            tilingLayout.close();
            this._selectedTilesPreview.close(true);
            this._snapAssist.close(true);
            this._snapAssistingInfo.update(undefined);
            this._edgeTilingManager.abortEdgeTiling();

            return GLib.SOURCE_CONTINUE;
        }

        const [x, y, modifier] = TouchPointer.get().isTouchDeviceActive()
            ? TouchPointer.get().get_pointer(window)
            : global.get_pointer();
        const extWin = window as ExtendedWindow;
        extWin.assignedTile = undefined;
        const currPointerPos = { x, y };
        if (this._grabStartPosition === null)
            this._grabStartPosition = { x, y };

        // if there is "originalSize" attached, it means the window were tiled and
        // it is the first time the window is moved. If that's the case, change
        // window's size to the size it had before it were tiled (the originalSize)
        if (
            extWin.originalSize &&
            squaredEuclideanDistance(currPointerPos, this._grabStartPosition) >
                MINIMUM_DISTANCE_TO_RESTORE_ORIGINAL_SIZE
        ) {
            if (Settings.RESTORE_WINDOW_ORIGINAL_SIZE) {
                const windowRect = window.get_frame_rect();
                const offsetX = (x - windowRect.x) / windowRect.width;
                const offsetY = (y - windowRect.y) / windowRect.height;

                const newSize = buildRectangle({
                    x: x - extWin.originalSize.width * offsetX,
                    y: y - extWin.originalSize.height * offsetY,
                    width: extWin.originalSize.width,
                    height: extWin.originalSize.height,
                });

                // restart grab for GNOME 42
                const restartGrab =
                    // @ts-expect-error "grab is available on GNOME 42"
                    global.display.end_grab_op && global.display.begin_grab_op;
                if (restartGrab) {
                    // @ts-expect-error "grab is available on GNOME 42"
                    global.display.end_grab_op(global.get_current_time());
                }
                // if we restarted the grab, we need to force window movement and to
                // perform user operation
                this._easeWindowRect(window, newSize, restartGrab, restartGrab);
                TouchPointer.get().updateWindowPosition(newSize);

                if (restartGrab) {
                    // must be done now, before begin_grab_op, because begin_grab_op will trigger
                    // _onMovingWindow again, so we will go into infinite loop on restoring the window size
                    extWin.originalSize = undefined;
                    // @ts-expect-error "grab is available on GNOME 42"
                    global.display.begin_grab_op(
                        window,
                        grabOp,
                        true, // pointer already grabbed
                        true, // frame action
                        -1, // Button
                        modifier,
                        global.get_current_time(),
                        x,
                        y,
                    );
                }
            }
            extWin.originalSize = undefined;
            this._grabStartPosition = null;
        }

        const isSpanMultiTilesActivated = this._activationKeyStatus(
            modifier,
            Settings.SPAN_MULTIPLE_TILES_ACTIVATION_KEY,
        );
        const isTilingSystemActivated = this._activationKeyStatus(
            modifier,
            Settings.TILING_SYSTEM_ACTIVATION_KEY,
        );
        const deactivationKey = Settings.TILING_SYSTEM_DEACTIVATION_KEY;
        const isTilingSystemDeactivated =
            deactivationKey === ActivationKey.NONE
                ? false
                : this._activationKeyStatus(modifier, deactivationKey);
        const allowSpanMultipleTiles =
            Settings.SPAN_MULTIPLE_TILES && isSpanMultiTilesActivated;
        const showTilingSystem =
            Settings.TILING_SYSTEM &&
            isTilingSystemActivated &&
            !isTilingSystemDeactivated;
        // ensure we handle window movement only when needed
        // if the snap assistant activation key status is not changed and the mouse is on the same position as before
        // and the tiling system activation key status is not changed, we have nothing to do
        const changedSpanMultipleTiles =
            Settings.SPAN_MULTIPLE_TILES &&
            isSpanMultiTilesActivated !== this._wasSpanMultipleTilesActivated;
        const changedShowTilingSystem =
            Settings.TILING_SYSTEM &&
            isTilingSystemActivated !== this._wasTilingSystemActivated;
        if (
            !changedSpanMultipleTiles &&
            !changedShowTilingSystem &&
            currPointerPos.x === this._lastCursorPos?.x &&
            currPointerPos.y === this._lastCursorPos?.y
        )
            return GLib.SOURCE_CONTINUE;

        this._lastCursorPos = currPointerPos;
        this._wasTilingSystemActivated = isTilingSystemActivated;
        this._wasSpanMultipleTilesActivated = isSpanMultiTilesActivated;

        // a dynamically managed window is dropped into the slot under the
        // pointer, whatever the static layout or the snap assistant would
        // suggest, so that slot is what gets previewed
        if (
            Settings.ENABLE_DYNAMIC_TILING &&
            this._previewDynamicSlot(
                window,
                currentWs,
                currPointerPos,
                tilingLayout,
            )
        )
            return GLib.SOURCE_CONTINUE;

        // layout must not be shown if it was disabled or if it is enabled but tiling system activation key is not pressed
        // then close it and open snap assist (if enabled)
        if (!showTilingSystem) {
            if (tilingLayout.showing) {
                tilingLayout.close();
                this._selectedTilesPreview.close(true);
            }

            if (
                Settings.ACTIVE_SCREEN_EDGES &&
                !this._snapAssistingInfo.isSnapAssisting &&
                this._edgeTilingManager.canActivateEdgeTiling(currPointerPos)
            ) {
                const { changed, rect } =
                    this._edgeTilingManager.startEdgeTiling(currPointerPos);
                if (changed)
                    this._showEdgeTiling(window, rect, x, y, tilingLayout);
                this._snapAssist.close(true);
            } else {
                if (this._edgeTilingManager.isPerformingEdgeTiling()) {
                    this._selectedTilesPreview.close(true);
                    this._edgeTilingManager.abortEdgeTiling();
                }

                if (Settings.SNAP_ASSIST) {
                    // reflect whichever saved layout dynamic tiling is
                    // actually using right now, rather than the static
                    // per-monitor selection, so the popup doesn't offer a
                    // layout unrelated to the arrangement already on screen
                    const dynamicWs = Settings.ENABLE_DYNAMIC_TILING
                        ? window.get_workspace()
                        : null;
                    this._snapAssist.setDynamicLayoutId(
                        dynamicWs
                            ? this.getCurrentDynamicLayoutId(dynamicWs)
                            : undefined,
                    );
                    this._snapAssist.onMovingWindow(
                        window,
                        currPointerPos,
                        true,
                    );
                }
            }

            return GLib.SOURCE_CONTINUE;
        }

        // we know that the layout must be shown, snap assistant must be closed
        if (!tilingLayout.showing) {
            // this._debug("open layout below grabbed window");
            tilingLayout.openAbove(window);
            this._snapAssist.close(true);
            // close selection tile if we were performing edge-tiling
            if (this._edgeTilingManager.isPerformingEdgeTiling()) {
                this._selectedTilesPreview.close(true);
                this._edgeTilingManager.abortEdgeTiling();
            }
        }
        // if it was snap assisting then close the selection tile preview. We may reopen it if that's the case
        if (this._snapAssistingInfo.isSnapAssisting) {
            this._selectedTilesPreview.close(true);
            this._snapAssistingInfo.update(undefined);
        }

        // if the pointer is inside the current selection and ALT key status is not changed, then there is nothing to do
        if (
            !changedSpanMultipleTiles &&
            isPointInsideRect(currPointerPos, this._selectedTilesPreview.rect)
        )
            return GLib.SOURCE_CONTINUE;

        let selectionRect = tilingLayout.getTileBelow(
            currPointerPos,
            changedSpanMultipleTiles && !allowSpanMultipleTiles,
        );
        if (!selectionRect) return GLib.SOURCE_CONTINUE;

        selectionRect = selectionRect.copy();
        if (allowSpanMultipleTiles && this._selectedTilesPreview.showing) {
            selectionRect = selectionRect.union(
                this._selectedTilesPreview.rect,
            );
        }
        tilingLayout.hoverTilesInRect(selectionRect, !allowSpanMultipleTiles);

        this.openSelectionTilePreview(selectionRect, true, true, window);

        return GLib.SOURCE_CONTINUE;
    }

    private _onWindowGrabEnd(window: Meta.Window) {
        this._isGrabbingWindow = false;
        this._removeRmbFilterIfInstalled();
        this._grabStartPosition = null;

        this._signals.disconnect(window);
        TouchPointer.get().reset();

        const currentWs = window.get_workspace();
        const tilingLayout = this._workspaceTilingLayout.get(currentWs);
        if (tilingLayout) tilingLayout.close();
        const desiredWindowRect = buildRectangle({
            x: this._selectedTilesPreview.innerX,
            y: this._selectedTilesPreview.innerY,
            width: this._selectedTilesPreview.innerWidth,
            height: this._selectedTilesPreview.innerHeight,
        });
        const selectedTilesRect = this._selectedTilesPreview.rect.copy();
        this._selectedTilesPreview.close(true);
        this._snapAssist.close(true);
        this._lastCursorPos = null;
        this._dynamicPreviewSlot = null;

        // mutter ends the grab of a window that is being closed; its actor is
        // already gone by then, and there is nothing left to place
        if (!isWindowAlive(window)) {
            this._snapAssistingInfo.update(undefined);
            this._edgeTilingManager.abortEdgeTiling();
            return;
        }

        // Dynamic tiling owns every drop of a window it manages: the window
        // trades places with whatever occupies the slot under the pointer.
        if (Settings.ENABLE_DYNAMIC_TILING && this._dynamicSwapOnDrop(window)) {
            // returning early must still leave the drag state clean, or edge
            // tiling stays blocked for every later drag
            this._snapAssistingInfo.update(undefined);
            this._edgeTilingManager.abortEdgeTiling();
            return;
        }

        const isTilingSystemActivated = this._activationKeyStatus(
            global.get_pointer()[2],
            Settings.TILING_SYSTEM_ACTIVATION_KEY,
        );
        if (
            !isTilingSystemActivated &&
            !this._snapAssistingInfo.isSnapAssisting &&
            !this._edgeTilingManager.isPerformingEdgeTiling()
        )
            return;

        const wasSnapAssistingLayout = this._snapAssistingInfo.isSnapAssisting
            ? GlobalState.get().layouts.find(
                  (lay) => lay.id === this._snapAssistingInfo.layoutId,
              )
            : undefined;

        // disable snap assistance
        this._snapAssistingInfo.update(undefined);

        if (
            this._edgeTilingManager.isPerformingEdgeTiling() &&
            this._edgeTilingManager.needMaximize() &&
            window.can_maximize()
        )
            maximizeWindow(window);

        // disable edge-tiling
        const wasEdgeTiling = this._edgeTilingManager.isPerformingEdgeTiling();
        this._edgeTilingManager.abortEdgeTiling();

        const canShowTilingSuggestions =
            (wasSnapAssistingLayout &&
                Settings.ENABLE_SNAP_ASSISTANT_WINDOWS_SUGGESTIONS) ||
            (wasEdgeTiling &&
                Settings.ENABLE_SCREEN_EDGES_WINDOWS_SUGGESTIONS) ||
            (isTilingSystemActivated &&
                Settings.ENABLE_TILING_SYSTEM_WINDOWS_SUGGESTIONS);

        // abort if the pointer is moving on another monitor: the user moved
        // the window to another monitor not handled by this tiling manager
        if (!this._isPointerInsideThisMonitor(window)) return;

        // abort if there is an invalid selection
        if (desiredWindowRect.width <= 0 || desiredWindowRect.height <= 0)
            return;

        if (window.maximizedHorizontally || window.maximizedVertically) return;

        (window as ExtendedWindow).originalSize = window
            .get_frame_rect()
            .copy();
        (window as ExtendedWindow).assignedTile = new Tile({
            ...TileUtils.build_tile(selectedTilesRect, this._workArea),
        });
        this._easeWindowRect(window, desiredWindowRect);

        // Sync the desktop layout to match the snap-assisted layout if enabled
        if (wasSnapAssistingLayout && Settings.SNAP_ASSIST_SYNC_LAYOUT) {
            GlobalState.get().setSelectedLayoutOfMonitor(
                wasSnapAssistingLayout.id,
                this._monitor.index,
            );
        }

        if (!tilingLayout || !canShowTilingSuggestions) return;

        // retrieve the current layout for the monitor and workspace
        // were the window was tiled
        const layout = wasEdgeTiling
            ? (Settings.EDGE_TILING_MODE === EdgeTilingMode.DEFAULT
                ? new Layout([
                    new Tile({ x: 0, y: 0, height: 0.5, width: 0.5, groups: []}),
                    new Tile({ x: 0.5, y: 0, height: 0.5, width: 0.5, groups: []}),
                    new Tile({ x: 0, y: 0.5, height: 0.5, width: 0.5, groups: []}),
                    new Tile({ x: 0.5, y: 0.5, height: 0.5, width: 0.5, groups: []})],
                    "quarters"
                )
                : GlobalState.get().getSelectedLayoutOfMonitor(
                  this._monitor.index,
                  window.get_workspace().index())
            ): (wasSnapAssistingLayout
              ? wasSnapAssistingLayout
              : GlobalState.get().getSelectedLayoutOfMonitor(
                    this._monitor.index,
                    window.get_workspace().index(),
                ));
        this._openWindowsSuggestions(
            window,
            desiredWindowRect,
            window.get_monitor(),
            layout,
            tilingLayout.innerGaps,
            tilingLayout.outerGaps,
            tilingLayout.scalingFactor,
        );
    }

    private _openWindowsSuggestions(
        window: Meta.Window,
        windowDesiredRect: Mtk.Rectangle,
        monitorIndex: number,
        layout: Layout,
        innerGaps: Clutter.Margin,
        outerGaps: Clutter.Margin,
        scalingFactor: number,
    ): void {
        const tiledWindows: ExtendedWindow[] = [];
        const nontiledWindows: Meta.Window[] = [];
        getWindows().forEach((extWin) => {
            if (
                extWin &&
                !extWin.minimized &&
                (extWin as ExtendedWindow).assignedTile
            )
                tiledWindows.push(extWin as ExtendedWindow);
            else nontiledWindows.push(extWin);
        });

        if (nontiledWindows.length === 0) return;

        this._tilingSuggestionsLayout.destroy();
        this._tilingSuggestionsLayout = new TilingLayoutWithSuggestions(
            innerGaps,
            outerGaps,
            this._workArea,
            scalingFactor,
        );
        this._tilingSuggestionsLayout.relayout({ layout });
        /* this._tilingSuggestionsLayout.relayout({
            containerRect: this._workArea,
            innerGaps,
            outerGaps,
            layout,
        });*/
        this._tilingSuggestionsLayout.open(
            tiledWindows,
            nontiledWindows,
            window,
            windowDesiredRect,
            monitorIndex,
        );
    }

    /**
     * Unmaximizes a window that is about to be placed. mutter would animate
     * the unmaximize on its own and the placement would then animate again on
     * top of it, so mutter's effect is skipped; the placer's animation covers
     * the whole way from the maximized rect to the tile.
     */
    private _unmaximizeForPlacement(window: Meta.Window) {
        const actor =
            window.get_compositor_private() as Meta.WindowActor | null;
        if (actor) Main.wm.skipNextEffect(actor);
        unmaximizeWindow(window);
    }

    private _easeWindowRect(
        window: Meta.Window,
        destRect: Mtk.Rectangle,
        user_op: boolean = false,
        force: boolean = false,
    ) {
        // Never freeze the actor or touch Main.wm's size-change bookkeeping:
        // on Wayland the resize is a request the client answers (or does
        // not), and the placer animates only once mutter reports the result.
        this._placer.place(placementTargetFor(window), toRect(destRect), {
            userOp: user_op,
            forceMove: force,
            animate: true,
        });
    }

    private _onSnapAssist(_: SnapAssist, tile: Tile, layoutId: string) {
        // during a dynamic drag the popup only shows which layout is in use;
        // its tiles say nothing about where the drop lands (see
        // _previewDynamicSlot), so they must not drive the preview
        if (this._dynamicPreviewSlot !== null) return;

        // if there isn't a tile hovered, then close selection
        if (tile.width === 0 || tile.height === 0) {
            this._selectedTilesPreview.close(true);
            this._snapAssistingInfo.update(undefined);
            return;
        }

        // We apply the proportions to get tile size and position relative to the work area
        const scaledRect = TileUtils.apply_props(tile, this._workArea);
        // ensure the rect doesn't go horizontally beyond the workarea
        if (
            scaledRect.x + scaledRect.width >
            this._workArea.x + this._workArea.width
        ) {
            scaledRect.width -=
                scaledRect.x +
                scaledRect.width -
                this._workArea.x -
                this._workArea.width;
        }
        // ensure the rect doesn't go vertically beyond the workarea
        if (
            scaledRect.y + scaledRect.height >
            this._workArea.y + this._workArea.height
        ) {
            scaledRect.height -=
                scaledRect.y +
                scaledRect.height -
                this._workArea.y -
                this._workArea.height;
        }

        const currentWs = global.workspaceManager.get_active_workspace();
        const tilingLayout = this._workspaceTilingLayout.get(currentWs);
        if (!tilingLayout) return;

        this._selectedTilesPreview
            .get_parent()
            ?.set_child_above_sibling(this._selectedTilesPreview, null);

        this.openSelectionTilePreview(scaledRect, false, true, undefined);
        this._snapAssistingInfo.update(layoutId);
    }

    private openSelectionTilePreview(
        position: Mtk.Rectangle,
        isAboveLayout: boolean,
        ease: boolean,
        window?: Meta.Window,
    ) {
        const currentWs = global.workspaceManager.get_active_workspace();
        const tilingLayout = this._workspaceTilingLayout.get(currentWs);
        if (!tilingLayout) return;

        this._selectedTilesPreview.gaps = buildTileGaps(
            position,
            tilingLayout.innerGaps,
            tilingLayout.outerGaps,
            this._workArea,
            this._enableScaling
                ? getScalingFactorOf(tilingLayout)[1]
                : undefined,
        ).gaps;
        this._selectedTilesPreview
            .get_parent()
            ?.set_child_above_sibling(this._selectedTilesPreview, null);

        const gaps = this._selectedTilesPreview.gaps;
        if (isAboveLayout) {
            this._selectedTilesPreview.updateBorderRadius(
                gaps.top > 0,
                gaps.right > 0,
                gaps.bottom > 0,
                gaps.left > 0,
            );
        } else {
            const { isTop, isRight, isBottom, isLeft } =
                isTileOnContainerBorder(
                    buildRectangle({
                        x: position.x + gaps.left,
                        y: position.y + gaps.top,
                        width: position.width - gaps.left - gaps.right,
                        height: position.height - gaps.top - gaps.bottom,
                    }),
                    this._workArea,
                );
            this._selectedTilesPreview.updateBorderRadius(
                !isTop,
                !isRight,
                !isBottom,
                !isLeft,
            );
        }
        if (window)
            this._selectedTilesPreview.openAbove(window, position, ease);
        else this._selectedTilesPreview.open(position, ease);
    }

    /**
     * Checks if pointer is inside the current monitor
     * @returns true if the pointer is inside the current monitor, false otherwise
     */
    private _isPointerInsideThisMonitor(window: Meta.Window): boolean {
        const [x, y] = TouchPointer.get().isTouchDeviceActive()
            ? TouchPointer.get().get_pointer(window)
            : global.get_pointer();

        const pointerMonitorIndex = global.display.get_monitor_index_for_rect(
            buildRectangle({
                x,
                y,
                width: 1,
                height: 1,
            }),
        );
        return this._monitor.index === pointerMonitorIndex;
    }

    private _showEdgeTiling(
        window: Meta.Window,
        edgeTile: Mtk.Rectangle,
        pointerX: number,
        pointerY: number,
        tilingLayout: TilingLayout,
    ) {
        this._selectedTilesPreview.gaps = buildTileGaps(
            edgeTile,
            tilingLayout.innerGaps,
            tilingLayout.outerGaps,
            this._workArea,
            this._enableScaling
                ? getScalingFactorOf(tilingLayout)[1]
                : undefined,
        ).gaps;

        if (!this._selectedTilesPreview.showing) {
            const { left, right, top, bottom } =
                this._selectedTilesPreview.gaps;
            const initialRect = buildRectangle({
                x: pointerX,
                y: pointerY,
                width: left + right + 8, // width without gaps will be 8
                height: top + bottom + 8, // height without gaps will be 8
            });
            initialRect.x -= initialRect.width / 2;
            initialRect.y -= initialRect.height / 2;
            this._selectedTilesPreview.open(initialRect, false);
        }

        this.openSelectionTilePreview(edgeTile, false, true, window);
    }

    /**
     * The rectangle a window gets for a tile: the tile scaled to the work
     * area, clamped to it, minus the configured gaps. Null when nothing is
     * left after the gaps.
     */
    private _windowRectForTile(
        tile: Tile,
        tilingLayout: TilingLayout,
    ): Mtk.Rectangle | null {
        // We apply the proportions to get tile size and position relative to the work area
        const scaledRect = TileUtils.apply_props(tile, this._workArea);
        // ensure the rect doesn't go horizontally beyond the workarea
        if (
            scaledRect.x + scaledRect.width >
            this._workArea.x + this._workArea.width
        ) {
            scaledRect.width -=
                scaledRect.x +
                scaledRect.width -
                this._workArea.x -
                this._workArea.width;
        }
        // ensure the rect doesn't go vertically beyond the workarea
        if (
            scaledRect.y + scaledRect.height >
            this._workArea.y + this._workArea.height
        ) {
            scaledRect.height -=
                scaledRect.y +
                scaledRect.height -
                this._workArea.y -
                this._workArea.height;
        }

        const gaps = buildTileGaps(
            scaledRect,
            tilingLayout.innerGaps,
            tilingLayout.outerGaps,
            this._workArea,
            this._enableScaling
                ? getScalingFactorOf(tilingLayout)[1]
                : undefined,
        ).gaps;

        const rect = buildRectangle({
            x: scaledRect.x + gaps.left,
            y: scaledRect.y + gaps.top,
            width: scaledRect.width - gaps.left - gaps.right,
            height: scaledRect.height - gaps.top - gaps.bottom,
        });
        return rect.width <= 0 || rect.height <= 0 ? null : rect;
    }

    /**
     * The managed windows of a workspace and the slot rectangles dynamic
     * tiling gives them, or null when there is nothing to place.
     *
     * While the template layout has a tile per window the rects are a pure
     * function of the window count. Past that, this is where the remembered
     * arrangement advances: a window `_dynamicAdd` just tracked halves the
     * focused window's leaf and nothing else moves; any other difference
     * from what was remembered — a window closed, minimised or moved, the
     * layout cycled — rebuilds from the layout in creation order, so the
     * oldest windows get the roomiest tiles again. Calling this twice
     * without a change in between returns the same rects.
     */
    private _dynamicSlots(
        ws: Meta.Workspace,
    ): { windows: Meta.Window[]; rects: ReturnType<typeof assign> } | null {
        const windows = this._dynamicManagedWindows(ws);
        if (windows.length === 0) {
            this._dynamicArrangements.delete(ws);
            return null;
        }
        const tree = this._dynamicTree(windows.length, ws);
        if (!tree) return null;
        const rects = this._dynamicRects(ws, tree, windows);
        // placed once, a window is no longer a newcomer anywhere: if it
        // later turns up on another workspace that is a move, not an open
        windows.forEach((w) => this._dynamicNewcomers.delete(w));
        return { windows, rects: this._applyWindowPins(ws, windows, rects) };
    }

    private _dynamicRects(
        ws: Meta.Workspace,
        tree: SplitTree,
        windows: Meta.Window[],
    ): ReturnType<typeof assign> {
        if (windows.length <= leafCount(tree)) {
            this._dynamicArrangements.delete(ws);
            return assign(tree, windows.length);
        }

        const focused =
            this._splitTarget && windows.includes(this._splitTarget)
                ? this._splitTarget
                : undefined;
        const layoutId = this.getCurrentDynamicLayoutId(ws) ?? '';
        const previous = this._dynamicArrangements.get(ws);

        let arrangement: Arrangement<Meta.Window> | null = null;
        if (previous && previous.layoutId === layoutId) {
            const known = new Set(arrangementKeys(previous.tree));
            const newcomers = windows.filter((w) => !known.has(w));
            const onlyGrew =
                known.size + newcomers.length === windows.length &&
                [...known].every((w) => windows.includes(w)) &&
                newcomers.every((w) => this._dynamicNewcomers.has(w));
            if (onlyGrew) {
                arrangement = newcomers.reduce(
                    (t, w) => insertIntoArrangement(t, focused, w),
                    previous.tree,
                );
            }
        }
        if (!arrangement)
            arrangement = buildArrangement(tree, windows, focused);

        if (!arrangement) {
            // the geometry could not be read back as a tree: place without
            // memory rather than not at all
            this._dynamicArrangements.delete(ws);
            const splitSlot = focused ? windows.indexOf(focused) : -1;
            return assign(
                tree,
                windows.length,
                splitSlot >= 0 ? splitSlot : undefined,
            );
        }
        this._dynamicArrangements.set(ws, { layoutId, tree: arrangement });
        const final = arrangement;
        return windows.map((w) => arrangementRectOf(final, w)!);
    }

    /**
     * Trades the places of two managed windows: their creation-order slots
     * (what a rebuild hands out) and, when an arrangement is remembered for
     * the workspace, their leaves in it.
     */
    private _dynamicSwap(ws: Meta.Workspace, a: Meta.Window, b: Meta.Window) {
        const i = this._dynamicWindows.indexOf(a);
        const j = this._dynamicWindows.indexOf(b);
        if (i < 0 || j < 0) return;
        [this._dynamicWindows[i], this._dynamicWindows[j]] = [
            this._dynamicWindows[j],
            this._dynamicWindows[i],
        ];
        const remembered = this._dynamicArrangements.get(ws);
        if (remembered)
            remembered.tree = swapInArrangement(remembered.tree, a, b);
    }

    /**
     * Grows the slots of pinned windows so the frame the client insists on
     * fits inside them together with the gaps; the neighbours give way.
     */
    private _applyWindowPins(
        ws: Meta.Workspace,
        windows: Meta.Window[],
        rects: ReturnType<typeof assign>,
    ): ReturnType<typeof assign> {
        if (this._pinnedWindows.size === 0) return rects;
        const tilingLayout = this._workspaceTilingLayout.get(ws);
        if (!tilingLayout) return rects;

        const pins: SlotPin[] = [];
        windows.forEach((window, slot) => {
            const pin = this._pinnedWindows.get(window);
            if (!pin) return;
            const tile = this._tileOf(rects[slot]);
            const tilePx = TileUtils.apply_props(tile, this._workArea);
            const framePx = this._windowRectForTile(tile, tilingLayout);
            if (!framePx) return;
            // the gaps this slot loses to the frame stay the same once it
            // grows, so the slot has to hold the frame plus those gaps
            const entry: SlotPin = { slot };
            if (pin.width !== undefined)
                entry.minWidth =
                    (pin.width + tilePx.width - framePx.width) /
                    this._workArea.width;
            if (pin.height !== undefined)
                entry.minHeight =
                    (pin.height + tilePx.height - framePx.height) /
                    this._workArea.height;
            pins.push(entry);
        });
        return pins.length === 0 ? rects : applyPins(rects, pins);
    }

    /**
     * Previews, for a dragged window dynamic tiling manages, the slot it
     * would be dropped into: the one under the pointer, or its own when the
     * pointer is outside every slot. Returns false when the window is not
     * managed, leaving the static previews to their usual logic.
     */
    private _previewDynamicSlot(
        window: Meta.Window,
        ws: Meta.Workspace,
        pointer: { x: number; y: number },
        tilingLayout: TilingLayout,
    ): boolean {
        const slots = this._dynamicSlots(ws);
        const from = slots ? slots.windows.indexOf(window) : -1;
        if (!slots || from < 0) return false;

        // none of the static machinery applies to this drop
        if (tilingLayout.showing) tilingLayout.close();
        if (this._edgeTilingManager.isPerformingEdgeTiling())
            this._edgeTilingManager.abortEdgeTiling();
        this._snapAssistingInfo.update(undefined);

        // the popup stays: it shows (and highlights) the layout in use
        if (Settings.SNAP_ASSIST) {
            this._snapAssist.setDynamicLayoutId(
                this.getCurrentDynamicLayoutId(ws),
            );
            this._snapAssist.onMovingWindow(window, pointer, true);
        } else {
            this._snapAssist.close(true);
        }

        const under = slotUnderPoint(slots.rects, this._workArea, pointer);
        const to = under >= 0 ? under : from;
        if (to === this._dynamicPreviewSlot) return true;

        const rect = this._windowRectForTile(
            this._tileOf(slots.rects[to]),
            tilingLayout,
        );
        if (rect) {
            this._selectedTilesPreview.open(
                rect,
                this._dynamicPreviewSlot !== null,
            );
            this._dynamicPreviewSlot = to;
        }
        return true;
    }

    private _easeWindowRectFromTile(
        tile: Tile,
        window: Meta.Window,
        skipAnimation: boolean = false,
    ) {
        const currentWs = window.get_workspace();
        const tilingLayout = this._workspaceTilingLayout.get(currentWs);
        if (!tilingLayout) return;

        const scaledRect = TileUtils.apply_props(tile, this._workArea);
        const destinationRect = this._windowRectForTile(tile, tilingLayout);
        // abort if there is an invalid selection
        if (!destinationRect) return;

        const isMaximized =
            window.maximizedHorizontally || window.maximizedVertically;
        const rememberOriginalSize = !isMaximized;
        if (isMaximized) this._unmaximizeForPlacement(window);

        if (rememberOriginalSize && !(window as ExtendedWindow).assignedTile) {
            (window as ExtendedWindow).originalSize = window
                .get_frame_rect()
                .copy();
        }
        (window as ExtendedWindow).assignedTile = TileUtils.build_tile(
            buildRectangle({
                x: scaledRect.x,
                y: scaledRect.y,
                width: scaledRect.width,
                height: scaledRect.height,
            }),
            this._workArea,
        );
        this._placer.place(placementTargetFor(window), toRect(destinationRect), {
            animate: !skipAnimation,
            onSettled: (requested, actual, final) =>
                this._onPlacementSettled(window, requested, actual, final),
        });
    }

    /**
     * Learns from the client's final answer to a placement. A window that
     * ends up larger than asked cannot be made that small, so its slot must
     * grow (pin); one that accepted a size below its pin has proven the pin
     * wrong. Either change means a reflow.
     */
    private _onPlacementSettled(
        window: Meta.Window,
        requested: { width: number; height: number },
        actual: { width: number; height: number },
        final: boolean,
    ) {
        if (!final || !Settings.ENABLE_DYNAMIC_TILING) return;
        if (!this._dynamicWindowSignals.has(window)) return;

        const pin = { ...(this._pinnedWindows.get(window) ?? {}) };
        const update = (axis: 'width' | 'height') => {
            if (actual[axis] > requested[axis]) pin[axis] = actual[axis];
            else if (pin[axis] !== undefined && requested[axis] < pin[axis])
                delete pin[axis];
        };
        update('width');
        update('height');

        const before = this._pinnedWindows.get(window);
        const changed =
            (before?.width ?? null) !== (pin.width ?? null) ||
            (before?.height ?? null) !== (pin.height ?? null);
        if (!changed) return;

        if (pin.width === undefined && pin.height === undefined)
            this._pinnedWindows.delete(window);
        else this._pinnedWindows.set(window, pin);
        this._queueDynamicReflow();
    }

    public onTileFromWindowMenu(tile: Tile, window: Meta.Window) {
        this._easeWindowRectFromTile(tile, window);
    }

    public onSpanAllTiles(window: Meta.Window) {
        this._easeWindowRectFromTile(
            new Tile({
                x: 0,
                y: 0,
                width: 1,
                height: 1,
                groups: [],
            }),
            window,
        );
    }

    /**
     * Swaps the focused window with the region beside it. Returns true when
     * dynamic tiling has taken responsibility for the keypress, including when
     * there is nothing in that direction — reaching the edge of the screen
     * should do nothing, rather than fall through to the static layout.
     */
    private _dynamicMoveByKeyboard(
        window: Meta.Window,
        direction: KeyBindingsDirection,
    ): boolean {
        const towards = DYNAMIC_DIRECTION[direction];
        if (!towards) return false;

        const ws = global.workspaceManager.get_active_workspace();
        if (!ws) return false;

        const slots = this._dynamicSlots(ws);
        const from = slots ? slots.windows.indexOf(window) : -1;
        if (!slots || from < 0) return false; // not ours: let the static path have it
        const { windows, rects } = slots;
        if (windows.length < 2) return true;

        const to = neighbourIndex(rects, from, towards);
        if (to < 0) return true; // at the edge of the screen

        this._dynamicSwap(ws, windows[from], windows[to]);

        this._applyDynamicTiling();
        return true;
    }

    /**
     * Windows dynamic tiling is willing to keep track of at all — including
     * ones it cannot place right now, such as a minimized window, so that
     * tracking survives a minimize/restore or a lock/unlock cycle rather than
     * losing the window entirely.
     *
     * Being maximized is deliberately not disqualifying either. Plenty of
     * applications maximize themselves the moment they are mapped, and in a
     * mode whose whole premise is that windows fill the screen according to a
     * layout, refusing them would mean refusing almost everything. They are
     * unmaximized on placement instead, by `_easeWindowRectFromTile`.
     */
    private _isDynamicTrackable(window: Meta.Window): boolean {
        return (
            window !== null &&
            window.windowType === Meta.WindowType.NORMAL &&
            window.get_transient_for() === null &&
            !window.is_attached_dialog()
        );
    }

    /** Trackable windows that additionally have a rectangle to be placed in. */
    private _isDynamicEligible(window: Meta.Window): boolean {
        return (
            this._isDynamicTrackable(window) &&
            isWindowAlive(window) &&
            !window.minimized
        );
    }

    /**
     * Starts managing a window: gives it a slot and listens for the events
     * that must reflow. Returns false when the window is not ours to place.
     */
    private _trackDynamicWindow(window: Meta.Window): boolean {
        if (window.get_monitor() !== this._monitor.index) return false;
        if (!this._isDynamicTrackable(window)) return false;
        if (this._dynamicWindowSignals.has(window)) return false;

        this._dynamicWindows.push(window);
        this._dynamicWindowSignals.set(window, [
            window.connect('unmanaged', () =>
                this._untrackDynamicWindow(window),
            ),
            // moving to another workspace leaves a hole behind and crowds the
            // destination, so both ends need recomputing
            window.connect('workspace-changed', () =>
                this._queueDynamicReflow(),
            ),
            // dragging a window onto another monitor is the one way a
            // tracked window can leave this manager's domain without being
            // destroyed, so it is caught by polling get_monitor() on move
            // rather than a notify::monitor signal (which windowBorder.ts
            // does not rely on existing either)
            window.connect('position-changed', () => {
                if (window.get_monitor() !== this._monitor.index)
                    this._releaseDynamicWindow(window);
            }),
        ]);
        return true;
    }

    /**
     * Stops managing a window. The handlers are dropped rather than
     * disconnected because this runs while the window is being destroyed.
     */
    private _untrackDynamicWindow(window: Meta.Window) {
        this._dynamicWindowSignals.delete(window);
        this._dynamicNewcomers.delete(window);
        // an arrangement holding this window is stale (the next reflow of
        // that workspace rebuilds anyway) and must not keep a dead window
        [...this._dynamicArrangements.entries()]
            .filter(([, { tree }]) => arrangementKeys(tree).includes(window))
            .forEach(([ws]) => this._dynamicArrangements.delete(ws));
        if (this._splitTarget === window) this._splitTarget = null;
        this._placer.forget(placementTargetFor(window));
        this._pinnedWindows.delete(window);

        const slot = this._dynamicWindows.indexOf(window);
        if (slot < 0) return;
        this._dynamicWindows.splice(slot, 1);
        // this runs from inside mutter's unmanage (and from a position-changed
        // handler when a window leaves the monitor), so the reflow is queued
        // rather than run on the spot; several windows closing at once then
        // produce one reflow instead of one each
        this._queueDynamicReflow();
    }

    /**
     * Stops managing a window that is still alive, e.g. one dragged onto
     * another monitor. Unlike `_untrackDynamicWindow`, this disconnects the
     * window's handlers first, since the window survives and would
     * otherwise keep firing reflows into a manager that no longer owns it
     * — and, if dragged back later, `_trackDynamicWindow` would refuse to
     * re-track it while a stale entry lingers.
     *
     * The window is only dropped here, not adopted by the destination
     * monitor's manager; it is picked back up the next time dynamic tiling
     * is toggled or that manager re-adopts open windows.
     */
    private _releaseDynamicWindow(window: Meta.Window) {
        this._dynamicWindowSignals
            .get(window)
            ?.forEach((id) => window.disconnect(id));
        this._untrackDynamicWindow(window);
    }

    /**
     * Takes on every window already open, on every workspace. Needed because
     * windows are otherwise only picked up as they are created, and the
     * extension is disabled and re-enabled on lock, unlock and monitor
     * changes — after which nothing already on screen would be managed at
     * all. Ordered by creation rather than by recency, so an unlock or a
     * toggle does not promote whichever window was last focused into the
     * master slot.
     */
    private _adoptOpenWindows() {
        if (!Settings.ENABLE_DYNAMIC_TILING) return;

        const byWorkspace: Meta.Window[] = [];
        for (let i = 0; i < global.workspaceManager.get_n_workspaces(); i++) {
            const ws = global.workspaceManager.get_workspace_by_index(i);
            if (ws) byWorkspace.push(...getWindows(ws));
        }
        const inCreationOrder = [...new Set(byWorkspace)].sort(
            (a, b) => a.get_stable_sequence() - b.get_stable_sequence(),
        );

        let adopted = false;
        inCreationOrder.forEach((window) => {
            if (this._trackDynamicWindow(window)) adopted = true;
        });
        if (adopted) this._queueDynamicReflow();
    }

    /**
     * Gives a newly created window a slot and reflows everything else to make
     * room for it. Closing is the mirror image: the window gives its slot back
     * and the survivors reflow into the space.
     */
    private _dynamicAdd(window: Meta.Window) {
        // Whatever the user was looking at is the window whose region the
        // newcomer should take half of, once the layout runs out of tiles.
        // Recorded before the newcomer is tracked so the lookup only sees
        // windows already on screen, and kept as a window reference — not a
        // slot index — so it resolves freshly, and only against the correct
        // workspace, at every later reflow.
        const ws = window.get_workspace();
        const focused = global.display.focus_window;
        const focusedIsManaged =
            focused && ws
                ? this._dynamicManagedWindows(ws).includes(focused)
                : false;

        if (!this._trackDynamicWindow(window)) return;
        this._dynamicNewcomers.add(window);
        this._splitTarget = focusedIsManaged ? focused : null;

        const windowActor =
            window.get_compositor_private() as Meta.WindowActor | null;
        if (!windowActor) {
            // no actor yet: placing it now would fail, so let the idle reflow
            // pick it up once it has one (a dying window is filtered out by
            // _isDynamicEligible)
            this._queueDynamicReflow();
            return;
        }

        // wait for the window to be drawn, exactly as auto-tiling does, so it
        // does not visibly jump from its default position
        const id = windowActor.connect('first-frame', () => {
            this._applyDynamicTiling();
            windowActor.disconnect(id);
        });
    }

    /**
     * The split tree dynamic tiling should follow for a given number of
     * windows on a given workspace. Layout order is preference: a layout with
     * exactly as many tiles as there are windows is used as drawn, otherwise
     * the leftmost roomier one is collapsed to fit, otherwise the roomiest is
     * subdivided. Layouts with no guillotine decomposition are not candidates
     * at all.
     *
     * That default pick can be stepped away from with cycleDynamicLayout,
     * which moves within the group of layouts sharing the same tile count —
     * the offset is per workspace and per tile-count group, and read here.
     */
    private _dynamicTree(windowCount: number, ws: Meta.Workspace) {
        const candidates = this._dynamicLayoutCandidates();
        const tileCounts = candidates.map((candidate) => candidate.tileCount);

        // The offset only ever applies within the tile-count group of the
        // *default* (offset-0) pick for this window count, so find that
        // group before looking the offset up — otherwise an offset set while
        // a different window count was current would be misapplied here.
        const defaultIndex = pickLayoutIndex(tileCounts, windowCount);
        const offset =
            defaultIndex < 0
                ? 0
                : (this._dynamicLayoutOffset
                      .get(ws)
                      ?.get(tileCounts[defaultIndex]) ?? 0);

        const index = pickLayoutIndexAt(tileCounts, windowCount, offset);
        return index < 0 ? null : candidates[index].tree;
    }

    /**
     * Every layout with a valid guillotine decomposition, paired with its
     * tile count, in the user's preferred order. Shared by `_dynamicTree`
     * and `cycleDynamicLayout` so both agree on what the tile-count groups
     * are.
     */
    private _dynamicLayoutCandidates() {
        if (this._dynamicLayoutCandidatesCache !== null)
            return this._dynamicLayoutCandidatesCache;

        const candidates = GlobalState.get()
            .layouts.map((layout) => ({
                id: layout.id,
                tileCount: layout.tiles.length,
                tree: buildLayoutTree(
                    layout.tiles.map((t) => ({
                        x: t.x,
                        y: t.y,
                        width: t.width,
                        height: t.height,
                    })),
                ),
            }))
            .filter((candidate) => candidate.tree !== null);

        this._dynamicLayoutCandidatesCache = candidates;
        return candidates;
    }

    /**
     * Steps to the next (or, with a negative direction, previous) layout that
     * shares the tile count currently in use on the active workspace, and
     * reflows immediately. A group of one layout — nothing else the same
     * size — is a harmless no-op.
     */
    public cycleDynamicLayout(direction: 1 | -1) {
        if (!Settings.ENABLE_DYNAMIC_TILING) return;

        const ws = global.workspaceManager.get_active_workspace();
        if (!ws) return;
        const windowCount = this._dynamicManagedWindows(ws).length;
        if (windowCount === 0) return;

        // The offset being stepped belongs to whichever tile-count group the
        // default (offset-0) pick falls into for the window count currently
        // on this workspace, not to the workspace as a whole.
        const tileCounts = this._dynamicLayoutCandidates().map(
            (candidate) => candidate.tileCount,
        );
        const defaultIndex = pickLayoutIndex(tileCounts, windowCount);
        if (defaultIndex < 0) return;
        const tileCount = tileCounts[defaultIndex];

        const groupOffsets = this._dynamicLayoutOffset.get(ws) ?? new Map();
        groupOffsets.set(
            tileCount,
            (groupOffsets.get(tileCount) ?? 0) + direction,
        );
        this._dynamicLayoutOffset.set(ws, groupOffsets);

        this._applyDynamicTiling();
    }

    /**
     * The saved layout currently acting as dynamic tiling's template on this
     * workspace — the same one `_dynamicTree` resolves to, including any
     * `cycleDynamicLayout` offset, whether or not the window count matches
     * its tile count exactly. `undefined` when there is nothing to place
     * (no windows, or no decomposable layout at all).
     */
    public getCurrentDynamicLayoutId(ws: Meta.Workspace): string | undefined {
        const windowCount = this._dynamicManagedWindows(ws).length;
        if (windowCount === 0) return undefined;

        const candidates = this._dynamicLayoutCandidates();
        const tileCounts = candidates.map((candidate) => candidate.tileCount);
        const defaultIndex = pickLayoutIndex(tileCounts, windowCount);
        if (defaultIndex < 0) return undefined;

        const offset =
            this._dynamicLayoutOffset.get(ws)?.get(tileCounts[defaultIndex]) ??
            0;
        const index = pickLayoutIndexAt(tileCounts, windowCount, offset);
        return index < 0 ? undefined : candidates[index].id;
    }

    /**
     * Every saved layout `selectDynamicLayout` would actually accept right
     * now — the ones sharing the current tile-count group — so UI can grey
     * out the rest instead of offering a choice that silently does nothing.
     * `undefined` when there is nothing to place.
     */
    public getCurrentDynamicLayoutGroupIds(
        ws: Meta.Workspace,
    ): Set<string> | undefined {
        const windowCount = this._dynamicManagedWindows(ws).length;
        if (windowCount === 0) return undefined;

        const candidates = this._dynamicLayoutCandidates();
        const tileCounts = candidates.map((candidate) => candidate.tileCount);
        const defaultIndex = pickLayoutIndex(tileCounts, windowCount);
        if (defaultIndex < 0) return undefined;

        const tileCount = tileCounts[defaultIndex];
        return new Set(
            candidates
                .filter((candidate) => candidate.tileCount === tileCount)
                .map((candidate) => candidate.id),
        );
    }

    /**
     * Jumps directly to a specific saved layout, the same way
     * `cycleDynamicLayout` steps by one — this just computes the offset
     * needed to land on `layoutId` in a single move instead of stepping.
     * A no-op, returning false, when `layoutId` is not part of the
     * tile-count group currently in use (there is nothing sensible to
     * switch to outside that group: dynamic tiling picks the group from the
     * window count, not from what is clicked).
     */
    public selectDynamicLayout(ws: Meta.Workspace, layoutId: string): boolean {
        if (!Settings.ENABLE_DYNAMIC_TILING) return false;

        const windowCount = this._dynamicManagedWindows(ws).length;
        if (windowCount === 0) return false;

        const candidates = this._dynamicLayoutCandidates();
        const tileCounts = candidates.map((candidate) => candidate.tileCount);
        const defaultIndex = pickLayoutIndex(tileCounts, windowCount);
        if (defaultIndex < 0) return false;
        const tileCount = tileCounts[defaultIndex];

        const targetIndex = candidates.findIndex(
            (candidate) => candidate.id === layoutId,
        );
        if (targetIndex < 0 || candidates[targetIndex].tileCount !== tileCount)
            return false;

        // Same group-membership search pickLayoutIndexAt does internally,
        // reproduced here since it only accepts a numeric offset, not a
        // target index or id.
        const group = tileCounts
            .map((count, index) => ({ count, index }))
            .filter((entry) => entry.count === tileCount)
            .map((entry) => entry.index);
        const defaultPosition = group.indexOf(defaultIndex);
        const targetPosition = group.indexOf(targetIndex);

        const groupOffsets = this._dynamicLayoutOffset.get(ws) ?? new Map();
        groupOffsets.set(tileCount, targetPosition - defaultPosition);
        this._dynamicLayoutOffset.set(ws, groupOffsets);

        this._applyDynamicTiling();
        return true;
    }

    /**
     * Managed windows currently placeable on this monitor and workspace, in
     * slot order. Minimized windows stay tracked (see `_isDynamicTrackable`)
     * but are excluded here, since they have nothing on screen to place.
     */
    private _dynamicManagedWindows(ws: Meta.Workspace): Meta.Window[] {
        return this._dynamicWindows.filter(
            (w) =>
                this._isDynamicEligible(w) &&
                w.get_workspace() === ws &&
                w.get_monitor() === this._monitor.index,
        );
    }

    private _tileOf(rect: {
        x: number;
        y: number;
        width: number;
        height: number;
    }): Tile {
        return new Tile({ ...rect, groups: [] });
    }

    /**
     * Queues one reflow on the next idle, coalescing any further calls until
     * it runs — several windows minimizing, unminimizing or changing
     * workspace together must produce one reflow, not one each.
     */
    private _queueDynamicReflow() {
        if (!Settings.ENABLE_DYNAMIC_TILING) return;
        if (this._dynamicReflowSourceId !== null) return;
        this._dynamicReflowSourceId = GLib.idle_add(
            GLib.PRIORITY_DEFAULT_IDLE,
            () => {
                this._dynamicReflowSourceId = null;
                this._applyDynamicTiling();
                return GLib.SOURCE_REMOVE;
            },
        );
    }

    /**
     * Recomputes rectangles and eases every managed window into place, on
     * every workspace that holds one — a window closing on another workspace
     * must not leave a hole there.
     *
     * Two ways in: call this directly only when the caller is the last thing
     * before a frame the user is watching for (a drop, a keybinding, a
     * window's first frame); everything that is merely a consequence of
     * window state changing (open/close/minimize/workspace/layout/work area)
     * goes through `_queueDynamicReflow`, which coalesces bursts into one
     * idle reflow. A reflow requested from inside a running one is deferred
     * to that same idle by the scheduler.
     */
    private _applyDynamicTiling() {
        if (!Settings.ENABLE_DYNAMIC_TILING) return;
        this._reflow.run(() => this._reflowDynamicWindows());
    }

    private _reflowDynamicWindows() {
        const workspaces = new Set<Meta.Workspace>();
        this._dynamicWindows.forEach((window) => {
            const ws = window.get_workspace();
            if (ws) workspaces.add(ws);
        });

        workspaces.forEach((ws) => {
            // no decomposable layout at all keeps the static behaviour
            const slots = this._dynamicSlots(ws);
            if (!slots) return;
            const { windows, rects } = slots;
            windows.forEach((window, slot) => {
                // a window can be unmanaged by a placement earlier in this
                // very loop; skip it rather than abort the others
                if (!isWindowAlive(window)) return;
                this._easeWindowRectFromTile(this._tileOf(rects[slot]), window);
            });
        });
    }

    /**
     * Drops a dragged window into whichever slot the pointer is over,
     * exchanging places with the window already living there. Returns true
     * when dynamic tiling has taken responsibility for the drop.
     */
    private _dynamicSwapOnDrop(window: Meta.Window): boolean {
        const ws = global.workspaceManager.get_active_workspace();
        if (!ws) return false;

        const slots = this._dynamicSlots(ws);
        const from = slots ? slots.windows.indexOf(window) : -1;
        if (!slots || from < 0) return false;
        const { windows, rects } = slots;

        // nothing to exchange with, but the window still belongs in its slot
        if (windows.length < 2) {
            this._applyDynamicTiling();
            return true;
        }

        const [pointerX, pointerY] = global.get_pointer();
        const to = slotUnderPoint(rects, this._workArea, {
            x: pointerX,
            y: pointerY,
        });

        if (to >= 0 && to !== from)
            this._dynamicSwap(ws, windows[from], windows[to]);

        // dropped outside every slot, or back where it started: snap it home
        this._applyDynamicTiling();
        return true;
    }

    private _autoTile(window: Meta.Window, windowCreated: boolean) {
        // do not handle windows in monitors not managed by this manager
        if (window.get_monitor() !== this._monitor.index) return;

        if (
            window === null ||
            window.windowType !== Meta.WindowType.NORMAL ||
            window.get_transient_for() !== null ||
            window.is_attached_dialog() ||
            window.minimized ||
            window.maximizedHorizontally ||
            window.maximizedVertically
        )
            return;

        (window as ExtendedWindow).assignedTile = undefined;
        const vacantTile = this._findEmptyTile(window);
        if (!vacantTile) return;

        if (windowCreated) {
            const windowActor =
                window.get_compositor_private() as Meta.WindowActor | null;
            if (!windowActor) return;
            const id = windowActor.connect('first-frame', () => {
                // while we restore the opacity, making the window visible
                // again, we perform easing of movement too
                // if the window is no longer a good candidate for
                // autotiling, immediately restore its opacity
                if (
                    !window.minimized &&
                    !window.maximizedHorizontally &&
                    !window.maximizedVertically &&
                    window.get_transient_for() === null &&
                    !window.is_attached_dialog()
                )
                    this._easeWindowRectFromTile(vacantTile, window, true);

                windowActor.disconnect(id);
            });
        } else {
            this._easeWindowRectFromTile(vacantTile, window, true);
        }
    }

    private _findEmptyTile(window: Meta.Window): Tile | undefined {
        const tiledWindows: ExtendedWindow[] = getWindows()
            .filter((otherWindow) => {
                return (
                    otherWindow &&
                    (otherWindow as ExtendedWindow).assignedTile &&
                    !otherWindow.minimized &&
                    !otherWindow.maximizedVertically &&
                    !otherWindow.maximizedHorizontally
                );
            })
            .map((w) => w as ExtendedWindow);
        const tiles = GlobalState.get().getSelectedLayoutOfMonitor(
            window.get_monitor(),
            global.workspaceManager.get_active_workspace_index(),
        ).tiles;
        const workArea = Main.layoutManager.getWorkAreaForMonitor(
            window.get_monitor(),
        );
        const vacantTiles = tiles.filter((t) => {
            const tileRect = TileUtils.apply_props(t, workArea);
            return !tiledWindows.find((win) =>
                tileRect.overlap(win.get_frame_rect()),
            );
        });

        if (vacantTiles.length === 0) return undefined;

        // finally find the nearest tile to the center of the screen
        vacantTiles.sort((a, b) => a.x - b.x);

        let bestTileIndex = 0;
        let bestDistance = Number.MAX_VALUE;
        for (let index = 0; index < vacantTiles.length; index++) {
            const distance = Math.abs(
                0.5 - (vacantTiles[index].x + vacantTiles[index].width / 2),
            );
            if (bestDistance > distance) {
                bestTileIndex = index;
                bestDistance = distance;
            }
        }

        if (bestTileIndex < 0 || bestTileIndex >= vacantTiles.length)
            return undefined;
        return vacantTiles[bestTileIndex];
    }
}
