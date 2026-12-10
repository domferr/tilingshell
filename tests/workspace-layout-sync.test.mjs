import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

// Exercise the real settings-change handler without requiring a GNOME session.
const source = readFileSync(
    new URL('../src/components/tilingsystem/tilingManager.ts', import.meta.url),
    'utf8'
);
const file = ts.createSourceFile(
    'tilingManager.ts',
    source,
    ts.ScriptTarget.Latest,
    true
);
let handler;
function visit(node) {
    if (
        ts.isCallExpression(node) &&
        node.arguments[1]?.getText(file) ===
            'Settings.KEY_SETTING_SELECTED_LAYOUTS'
    ) {
        handler = node.arguments[2].getText(file);
    }
    ts.forEachChild(node, visit);
}
visit(file);
assert.ok(handler, 'selected-layouts change handler exists');
const callback = ts.transpile(`(${handler})`, {
    target: ts.ScriptTarget.ES2022,
});

function refresh(saved, activeIndex, monitorIndex) {
    const workspaces = saved.map((_, index) => ({ index: () => index }));
    const caches = new Map(
        workspaces.map(ws => [
            ws,
            {
                layout: 'stale',
                relayout({ layout }) {
                    this.layout = layout;
                },
            },
        ])
    );
    const context = {
        _monitor: { index: monitorIndex },
        _workspaceTilingLayout: caches,
        global: {
            workspaceManager: {
                get_active_workspace: () => workspaces[activeIndex],
            },
        },
        GlobalState: {
            get: () => ({
                getSelectedLayoutOfMonitor: (monitor, workspace) =>
                    saved[workspace][monitor],
            }),
        },
    };
    vm.runInNewContext(callback, context)();
    return [...caches.values()].map(cache => cache.layout);
}

test('a synchronized selection refreshes inactive workspace caches too', () => {
    const saved = Array.from({ length: 4 }, () => ['new', 'other-monitor']);
    assert.deepEqual(refresh(saved, 0, 0), ['new', 'new', 'new', 'new']);
});

test('workspace-specific selections remain distinct when sync is disabled', () => {
    const saved = [['first'], ['second'], ['third']];
    assert.deepEqual(refresh(saved, 1, 0), ['first', 'second', 'third']);
});

test('each monitor uses its own selection for every workspace', () => {
    const saved = [
        ['left-a', 'right-a'],
        ['left-b', 'right-b'],
    ];
    assert.deepEqual(refresh(saved, 0, 1), ['right-a', 'right-b']);
    assert.deepEqual(refresh(saved, 0, 0), ['left-a', 'left-b']);
});
