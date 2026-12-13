import { St, Clutter, Shell, Meta } from '../gi/ext';

// Compatibility for GNOME 48+ where 'vertical' was deprecated in favor of 'orientation'
export function widgetOrientation(vertical: boolean) {
    // if orientation is supported
    if (St.BoxLayout.prototype.get_orientation !== undefined) {
        return {
            orientation: vertical
                ? Clutter.Orientation.VERTICAL
                : Clutter.Orientation.HORIZONTAL,
        };
    }

    return { vertical };
}

export function buildBlurEffect(sigma: number): Shell.BlurEffect {
    // changes in GNOME 46+
    // The sigma in Shell.BlurEffect should be replaced by radius. Since the sigma value
    // is radius / 2.0, the radius value will be sigma * 2.0.

    const effect = new Shell.BlurEffect();
    effect.set_mode(Shell.BlurMode.BACKGROUND); // blur what is behind the widget
    effect.set_brightness(1);
    if (effect.set_radius) {
        effect.set_radius(sigma * 2);
    } else {
        // @ts-expect-error "set_sigma is available in old shell versions (<= 45)"
        effect.set_sigma(sigma);
    }
    return effect;
}

export function getEventCoords(event: any): number[] {
    return event.get_coords ? event.get_coords() : [event.x, event.y]; // GNOME 40-44
}

// A window that has no monitor and no workspace is being unmanaged: its
// application is closing it. This can happen while Tiling Shell still acts on
// the window, e.g. when the app destroys the window during a move grab (a
// browser merging a dragged-out tab back into another window does exactly
// this) and the grab ends inside the top-edge maximize zone.
// Maximizing or unmaximizing such a window crashes GNOME Shell with SIGSEGV
// inside meta_window_maximize(), which ends the whole session on Wayland.
export function isWindowBeingUnmanaged(window: Meta.Window): boolean {
    return window.get_monitor() < 0 || !window.get_workspace();
}

export function maximizeWindow(window: Meta.Window): void {
    // see isWindowBeingUnmanaged(): never maximize a window that is closing
    if (isWindowBeingUnmanaged(window)) return;

    window.get_maximized
        ? window.maximize(Meta.MaximizeFlags.BOTH)
        : window.maximize();
}

export function unmaximizeWindow(window: Meta.Window): void {
    // see isWindowBeingUnmanaged(): never unmaximize a window that is closing
    if (isWindowBeingUnmanaged(window)) return;

    window.get_maximized
        ? window.unmaximize(Meta.MaximizeFlags.BOTH)
        : window.unmaximize();
}

// GNOME 51 removed Clutter.get_default_backend(). The backend is now
// reached through the stage context (available since GNOME 47).
export function getDefaultSeat(): Clutter.Seat {
    const clutter = Clutter as any;
    const backend: Clutter.Backend = clutter.get_default_backend
        ? clutter.get_default_backend()
        : (global.stage as Clutter.Stage).get_context().get_backend();
    return backend.get_default_seat();
}
