// Run inside an isolated GNOME Shell with `npm run test:gnome`.
/* eslint-disable no-await-in-loop -- input and window operations must run sequentially */
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as Scripting from 'resource:///org/gnome/shell/ui/scripting.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

export const METRICS = {};
const UUID = 'tilingshell@ferrarodomenico.com';

function assert(condition, message) {
    if (!condition) throw new Error(message);
}

async function waitFor(condition, message) {
    const deadline = GLib.get_monotonic_time() + 10 * GLib.USEC_PER_SEC;
    while (true) {
        const result = condition();
        if (result) return result;
        if (GLib.get_monotonic_time() > deadline) throw new Error(message);
        await Scripting.sleep(50);
    }
}

async function focusWindow(window) {
    global.stage.set_key_focus(null);
    window.activate(global.get_current_time());
    await waitFor(() => global.display.get_focus_window() === window,
        'Test window did not receive keyboard focus');
}

export async function run() {
    await waitFor(() => Main.extensionManager.lookup(UUID)?.stateObj?._keybindings,
        'Tiling Shell did not finish enabling');
    const extension = Main.extensionManager.lookup(UUID);
    Main.overview.hide();
    await Scripting.waitLeisure();
    const ext = extension.stateObj;
    const settings = ext.getSettings();
    assert(Meta.prefs_get_keybinding_action('move-window-to-tile-1') === 0,
        'Numbered shortcuts claimed a key before opt-in');
    settings.set_boolean('enable-numbered-tiling', true);
    settings.set_uint('inner-gaps', 0);
    settings.set_uint('outer-gaps', 0);
    const tiles = [
        {x: 0.75, y: 0, width: 0.25, height: 1, groups: [2]},
        {x: 0, y: 0, width: 0.25, height: 1, groups: [1]},
        {x: 0.25, y: 0, width: 0.5, height: 1, groups: [1, 2]},
    ];
    settings.set_string('layouts-json', JSON.stringify([
        {id: 'columns', tiles},
        {id: 'portrait', tiles: [
            {x: 0, y: 0, width: 1, height: 1 / 3, groups: [1]},
            {x: 0, y: 1 / 3, width: 1, height: 2 / 3, groups: [1]},
        ]},
        {id: 'wide', tiles: [
            {x: 0, y: 0, width: 2 / 3, height: 1, groups: [1]},
            {x: 2 / 3, y: 0, width: 1 / 3, height: 1, groups: [1]},
        ]},
        {id: 'five', tiles: Array.from({length: 5}, (_, i) => ({
            x: i / 5, y: 0, width: 1 / 5, height: 1,
            groups: [i, i + 1].filter(edge => edge > 0 && edge < 5),
        }))},
    ]));
    const selected = settings.get_value('selected-layouts').deepUnpack();
    selected.forEach(row => row.fill('columns'));
    settings.set_value('selected-layouts', new GLib.Variant('aas', selected));

    await Scripting.createTestWindow({width: 200, height: 200});
    await Scripting.waitTestWindows();
    // The helper can reply before the compositor maps its actor.
    const window = await waitFor(() => global.get_window_actors().find(
        a => a.mapped && a.meta_window.get_wm_class() === 'org.gnome.Shell.PerfHelper',
    )?.meta_window, 'Test window did not map');
    await focusWindow(window);
    const seat = global.stage.get_context().get_backend().get_default_seat();
    const keyboard = seat.create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);

    async function press(number) {
        // Mutter rebuilds the active keymap asynchronously after a settings change.
        await Scripting.waitLeisure();
        const keys = [Clutter.KEY_Control_L, Clutter.KEY_Shift_L, Clutter.KEY_0 + number];
        keys.forEach(key => keyboard.notify_keyval(
            GLib.get_monotonic_time(), key, Clutter.KeyState.PRESSED,
        ));
        keys.reverse().forEach(key => keyboard.notify_keyval(
            GLib.get_monotonic_time(), key, Clutter.KeyState.RELEASED,
        ));
        await Scripting.sleep(200);
    }
    for (let index = 0; index < 3; index++) {
        await press(index + 1);
        assert(window.assignedTile.x === [0, 0.25, 0.75][index], `Shortcut ${index + 1} chose wrong tile`);
    }
    const before = window.get_frame_rect();
    await press(9);
    assert(window.get_frame_rect().equal(before), 'Missing tile changed window geometry');
    window.maximize();
    await Scripting.sleep(100);
    await press(2);
    assert(!window.is_maximized() && window.assignedTile.x === 0.25, 'Maximized window did not tile');
    const area = Main.layoutManager.getWorkAreaForMonitor(window.get_monitor());
    const rect = window.get_frame_rect();
    assert(rect.x === area.x + Math.round(area.width * 0.25), 'Wrong tile position');
    assert(rect.width === Math.round(area.width * 0.5), 'Wrong tile width');
    settings.set_boolean('enable-autotiling', true);
    window.maximize();
    await Scripting.sleep(100);
    await press(3);
    assert(window.assignedTile.x === 0.75, 'Automatic tiling overrode direct placement');
    settings.set_boolean('enable-autotiling', false);
    settings.set_uint('inner-gaps', 16);
    settings.set_uint('outer-gaps', 8);
    await press(2);
    const gapped = window.get_frame_rect();
    assert(gapped.x === rect.x + 8 && gapped.width === rect.width - 16,
        'Direct placement did not apply inner gaps');
    assert(gapped.y === area.y + 8 && gapped.height === area.height - 16,
        'Direct placement did not apply outer gaps');
    settings.set_uint('inner-gaps', 0);
    settings.set_uint('outer-gaps', 0);
    print('PASS: real shortcuts, ordering, absent tile, maximized windows, auto-tiling and gaps');

    window.make_fullscreen();
    await Scripting.sleep(100);
    await press(1);
    assert(window.is_fullscreen(), 'Shortcut tiled a fullscreen window');
    window.unmake_fullscreen();
    await Scripting.sleep(100);

    settings.set_strv('move-window-to-tile-0', []);
    settings.set_strv('move-window-to-tile-2', ['<Control><Shift>0']);
    await press(1);
    await press(0);
    assert(window.assignedTile.x === 0.25, 'Customized shortcut did not apply');
    await press(1);
    await press(2);
    assert(window.assignedTile.x === 0, 'Old shortcut remained active');
    settings.set_boolean('enable-move-keybindings', false);
    await press(0);
    assert(window.assignedTile.x === 0, 'Disabled shortcut remained active');
    settings.set_boolean('enable-move-keybindings', true);
    await press(0);
    assert(window.assignedTile.x === 0.25, 'Reenabled shortcut did not work');
    settings.reset('move-window-to-tile-2');
    settings.reset('move-window-to-tile-0');
    print('PASS: fullscreen exclusion, shortcut customization and disable/reenable');

    const [left, right] = [...Main.layoutManager.monitors].sort(
        (a, b) => a.x - b.x || a.y - b.y,
    );
    const selection = settings.get_value('selected-layouts').deepUnpack();
    const current = selection[window.get_workspace().index()];
    current.fill('five');
    settings.set_value('selected-layouts', new GLib.Variant('aas', selection));
    settings.set_boolean('enable-numbered-tiling', false);
    const initial = window.get_frame_rect();
    await press(0);
    assert(window.get_frame_rect().equal(initial), 'Disabled number group still moved the window');
    settings.set_boolean('enable-numbered-tiling', true);
    await press(0);
    const tenthX = right.x + Math.round(right.width * 4 / 5);
    assert(window.get_monitor() === right.index && window.get_frame_rect().x === tenthX,
        'Ctrl+Shift+0 did not reach the tenth tile');
    print('PASS: numbered shortcut group and tenth tile across monitors');

    current[left.index] = 'portrait';
    current[right.index] = 'wide';
    settings.set_value('selected-layouts', new GLib.Variant('aas', selection));
    for (const [number, monitor, x, y] of [
        [1, left, 0, 0], [2, left, 0, 1 / 3],
        [3, right, 0, 0], [4, right, 2 / 3, 0], [2, left, 0, 1 / 3],
    ]) {
        await press(number);
        assert(window.get_monitor() === monitor.index, `Shortcut ${number} chose wrong monitor`);
        const workArea = Main.layoutManager.getWorkAreaForMonitor(monitor.index);
        const frame = window.get_frame_rect();
        assert(frame.x === workArea.x + Math.round(workArea.width * x) &&
            frame.y === workArea.y + Math.round(workArea.height * y),
        `Shortcut ${number} used wrong screen coordinates`);
    }
    const beforeMissing = window.get_frame_rect();
    await press(5);
    assert(window.get_frame_rect().equal(beforeMissing), 'Shortcut retained a removed global tile');
    await press(4);
    window.maximize();
    await Scripting.sleep(100);
    await press(1);
    assert(window.get_monitor() === left.index && !window.is_maximized(),
        'Maximized window did not move across monitors');
    const numberingSwitch = ext._indicator.menu._getMenuItems().find(
        item => item instanceof PopupMenu.PopupSwitchMenuItem,
    );
    assert(numberingSwitch.state, 'Global mode was not selected by default');
    await press(3);
    numberingSwitch.toggle();
    await Scripting.sleep(100);
    assert(!settings.get_boolean('global-tile-numbering'), 'Menu switch did not save local mode');
    await press(1);
    assert(window.get_monitor() === right.index && window.get_frame_rect().x === right.x,
        'Local shortcut crossed monitors');
    await press(2);
    assert(window.get_monitor() === right.index && window.get_frame_rect().x ===
        right.x + Math.round(right.width * 2 / 3), 'Local shortcut chose wrong tile');
    const localFrame = window.get_frame_rect();
    await press(3);
    assert(window.get_frame_rect().equal(localFrame), 'Local mode resolved a tile on another monitor');
    const localPreview = ext._tilingManagers[right.index]._workspaceTilingLayout.get(window.get_workspace());
    assert(localPreview._previews.map(p => p.get_first_child().text).join() === '1,2',
        'Preview did not switch to local numbering');
    numberingSwitch.toggle();
    await Scripting.sleep(100);
    assert(settings.get_boolean('global-tile-numbering'), 'Menu switch did not restore global mode');
    assert(localPreview._previews.map(p => p.get_first_child().text).join() === '3,4',
        'Preview did not restore global numbering');
    settings.set_boolean('global-tile-numbering', false);
    await Scripting.sleep(100);
    assert(!numberingSwitch.state, 'External setting change did not update the menu switch');
    settings.set_boolean('global-tile-numbering', true);
    await Scripting.sleep(100);
    print('PASS: mode switch, local shortcut routing and synchronized preview numbers');

    const ws = global.workspace_manager.get_workspace_by_index(1);
    ws.activate_with_focus(window, global.get_current_time());
    window.change_workspace(ws);
    await Scripting.sleep(200);
    await press(5);
    assert(window.get_monitor() === right.index && window.assignedTile.x === 0.25,
        'Global shortcut did not follow workspace layouts');
    print('PASS: global numbering, bidirectional monitor movement and workspace layouts');

    const layout = ext._tilingManagers[window.get_monitor()]._workspaceTilingLayout.get(ws);
    assert(layout._previews.map(p => p.get_first_child().text).join() === '4,5,6', 'Missing global preview numbers');
    assert(layout._previews.map(p => p.tile.x).join() === '0,0.25,0.75', 'Preview order differs from shortcuts');
    const snapAssist = ext._tilingManagers[right.index]._snapAssist._content;
    snapAssist.open();
    assert(snapAssist._snapAssistLayouts[0]._previews.map(
        p => p.get_first_child().text,
    ).join() === '4,5,6', 'Snap Assistant numbers differ from shortcuts');
    snapAssist.close();
    const snapLayout = snapAssist._snapAssistLayouts[0];
    snapAssist._hoveredInfo = [snapLayout._previews[0], snapLayout];
    const renumbered = settings.get_value('selected-layouts').deepUnpack();
    renumbered[ws.index()][left.index] = 'portrait';
    settings.set_value('selected-layouts', new GLib.Variant('aas', renumbered));
    snapAssist.open();
    assert(snapAssist._hoveredInfo === undefined, 'Renumbering retained a stale hovered tile');
    assert(snapLayout._previews.map(p => p.get_first_child().text).join() === '3,4,5',
        'Snap Assistant did not refresh global numbers');
    snapAssist.close();
    renumbered[ws.index()][left.index] = 'columns';
    settings.set_value('selected-layouts', new GLib.Variant('aas', renumbered));
    const {default: LayoutEditor} = await import(`file://${extension.path}/components/editor/layoutEditor.js`);
    const editor = new LayoutEditor(
        {id: 'editor-test', tiles: JSON.parse(JSON.stringify(tiles))},
        Main.layoutManager.monitors[window.get_monitor()], false,
    );

    function checkEditorNumbers(offset = 3) {
        const previews = editor.get_children().filter(child => child._btn);
        previews.sort((a, b) => a.tile.y - b.tile.y || a.tile.x - b.tile.x);
        previews.forEach((preview, index) => {
            assert(preview._btn.label.startsWith(`${index + offset + 1}\n`), 'Incorrect editor number');
        });
        return previews;
    }
    settings.set_boolean('global-tile-numbering', false);
    await Scripting.sleep(100);
    checkEditorNumbers(0);
    settings.set_boolean('global-tile-numbering', true);
    await Scripting.sleep(100);
    let previews = checkEditorNumbers();
    // Supply a split position without depending on virtual-pointer scaling.
    const getPointer = global.get_pointer;
    global.get_pointer = () => [
        editor.x + editor.width * 0.125, editor.y + editor.height * 0.5, 0,
    ];
    editor.splitTile(previews[0]);
    global.get_pointer = getPointer;
    previews = checkEditorNumbers();
    assert(previews.length === 4, 'Editor did not split tile');
    editor.deleteTile(previews[0]);
    assert(checkEditorNumbers().length === 3, 'Editor did not delete tile');
    editor.destroy();
    print('PASS: preview labels and editor numbering after mode changes and split/delete');

    settings.set_boolean('global-tile-numbering', false);
    await Scripting.sleep(100);
    Main.extensionManager.disableExtension(UUID);
    await Scripting.sleep(200);
    for (let i = 0; i <= 9; i++) {
        assert(Meta.prefs_get_keybinding_action(`move-window-to-tile-${i}`) === 0,
            'Extension left a numbered shortcut registered');
    }
    Main.extensionManager.enableExtension(UUID);
    await waitFor(() => extension.stateObj?._keybindings, 'Tiling Shell did not reenable');
    Main.overview.hide();
    await focusWindow(window);
    await press(1);
    assert(window.assignedTile.x === 0 && window.get_monitor() === right.index,
        'Extension did not restore local numbered shortcuts');
    const restoredSwitch = ext._indicator.menu._getMenuItems().find(
        item => item instanceof PopupMenu.PopupSwitchMenuItem,
    );
    assert(!restoredSwitch.state, 'Extension did not restore the selected mode');
    print('PASS: extension disable/reenable restores shortcuts and selected mode');
    Main.extensionManager.disableExtension(UUID);
    await Scripting.sleep(100);
    await Scripting.destroyTestWindows();
}
