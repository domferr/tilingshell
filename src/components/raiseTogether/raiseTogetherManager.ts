import { Meta } from '../../gi/ext';
import SignalHandling from '../../utils/signalHandling';
import Settings from '../../settings/settings';
import { getWindows } from '../../utils/ui';
import ExtendedWindow from '../tilingsystem/extendedWindow';

export class RaiseTogetherManager {
    private readonly _signals: SignalHandling;
    private readonly _raiseId: { [windowId: string]: { id: number, unmanagedId: number, win: Meta.Window } }; // map window id to its signal ids

    constructor() {
        this._signals = new SignalHandling();
        this._raiseId = {};
    }

    public enable(): void {
        if (Settings.RAISE_TOGETHER) this._turnOn();

        // enable/disable based on user preferences
        this._signals.connect(Settings, Settings.KEY_RAISE_TOGETHER, () => {
            if (Settings.RAISE_TOGETHER) this._turnOn();
            else this._turnOff();
        });
    }

    public destroy() {
        this._signals.disconnect();

        const toDelete: string[] = [];
        Object.keys(this._raiseId).forEach((key) => {
            const { id, unmanagedId, win } = this._raiseId[key];
            win.disconnect(id);
            win.disconnect(unmanagedId);
            toDelete.push(key);
        });
        toDelete.forEach((key) => delete this._raiseId[key]);
    }

    public _turnOn() {
        getWindows().forEach((win) => this._connectRaisedSignal(win));

        this._signals.connect(
            global.display,
            'window-created',
            (_display: Meta.Display, window: Meta.Window) => {
                this._connectRaisedSignal(window);
            },
        );
    }

    private _turnOff() {
        this.destroy();
        this.enable();
    }

    private _connectRaisedSignal(window: Meta.Window) {
        // Not connected through SignalHandling: it keeps one handler per signal
        // name, so destroy() would disconnect the last window's handler twice
        const raisedId = window.connect("raised", () => {
            if (!(window as ExtendedWindow).assignedTile) return; // window not tiled

            this._onTiledWindowRaised(window);
        });
        const windowId = window.get_id();
        const unmanagedId = window.connect("unmanaged", () => {
            delete this._raiseId[windowId];
        });
        this._raiseId[windowId] = { id: raisedId, unmanagedId, win: window };
    }

    private _onTiledWindowRaised(tiledWindow: Meta.Window) {
        const workspace = tiledWindow.get_workspace();
        const monitorIndex = tiledWindow.get_monitor();
        getWindows(workspace).forEach(winSameWorkspace => {
            if (!(winSameWorkspace as ExtendedWindow).assignedTile) return; // window not tiled
            if (
                Settings.RAISE_TOGETHER_CURRENT_MONITOR_ONLY &&
                winSameWorkspace.get_monitor() !== monitorIndex
            )
                return;

            this._stopRaiseSignalHandling(winSameWorkspace);
            winSameWorkspace.raise();
            this._restartRaiseSignalHandling(winSameWorkspace);
        });

        this._stopRaiseSignalHandling(tiledWindow);
        tiledWindow.raise();
        this._restartRaiseSignalHandling(tiledWindow);
    }

    private _stopRaiseSignalHandling(window: Meta.Window) {
        const data = this._raiseId[window.get_id()];
        if (!data) return;

        window.block_signal_handler(data.id);
    }

    private _restartRaiseSignalHandling(window: Meta.Window) {
        const data = this._raiseId[window.get_id()];
        if (!data) return;

        window.unblock_signal_handler(data.id);
    }
}
