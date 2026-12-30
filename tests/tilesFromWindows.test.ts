import assert from 'node:assert/strict';
import test from 'node:test';
import { tilesFromWindows } from '../src/components/layout/tilesFromWindows.ts';

function rect(x: number, y: number, width: number, height: number) {
    return { x, y, width, height };
}

const workArea = rect(0, 0, 1200, 800);
const halves = [rect(0, 0, 600, 800), rect(600, 0, 600, 800)];
const tolerance = 1e-9;

function checkGeometry(
    tiles: ReturnType<typeof tilesFromWindows>,
    expected: number[][]
) {
    assert.equal(tiles.length, expected.length);
    tiles.forEach(({ x, y, width, height }, index) => {
        [x, y, width, height].forEach((value, axis) => {
            assert.ok(
                Math.abs(value - expected[index][axis]) < tolerance,
                `${value} != ${expected[index][axis]}`
            );
        });
    });
}

const split = [
    [0, 0, 0.5, 1],
    [0.5, 0, 0.5, 1],
];

test('closes 16px inner and 8px outer gaps', () => {
    const tiles = tilesFromWindows(
        [rect(8, 8, 584, 784), rect(608, 8, 584, 784)],
        workArea,
        16
    );
    checkGeometry(tiles, split);
    assert.deepEqual(
        tiles.map(t => t.groups),
        [[1], [1]]
    );
});

test('uses the work area origin on a second monitor below a panel', () => {
    checkGeometry(
        tilesFromWindows(
            [rect(-900, 232, 600, 400)],
            rect(-1200, 32, 1200, 800),
            16
        ),
        [[0.25, 0.25, 0.5, 0.5]]
    );
});

test('grid has one vertical slider and independent horizontal sliders', () => {
    const tiles = tilesFromWindows(
        [
            rect(0, 0, 600, 400),
            rect(600, 0, 600, 400),
            rect(0, 400, 600, 400),
            rect(600, 400, 600, 400),
        ],
        workArea,
        16
    );
    assert.deepEqual(
        tiles.map(t => t.groups),
        [
            [1, 2],
            [1, 3],
            [1, 2],
            [1, 3],
        ]
    );
});

test('drops a floating window across the split', () => {
    checkGeometry(
        tilesFromWindows([rect(500, 300, 200, 200), ...halves], workArea, 16),
        split
    );
});

test('equal area favours the two topmost halves over a large window behind', () => {
    checkGeometry(tilesFromWindows([...halves, workArea], workArea, 16), split);
});

test('identical stacked windows give a single tile', () => {
    checkGeometry(tilesFromWindows([halves[0], halves[0]], workArea, 16), [
        split[0],
    ]);
});

test('small overlaps snap to the middle of the shared edge', () => {
    checkGeometry(
        tilesFromWindows(
            [rect(0, 0, 605, 800), rect(595, 0, 605, 800)],
            workArea,
            16
        ),
        split
    );
});

test('clamps offscreen windows and discards narrow remnants', () => {
    checkGeometry(
        tilesFromWindows(
            [rect(-100, -100, 700, 900), rect(1184, 0, 500, 800)],
            workArea,
            16
        ),
        [split[0]]
    );
});

test('keeps an empty third between windows', () => {
    const tiles = tilesFromWindows(
        [rect(0, 0, 400, 800), rect(800, 0, 400, 800)],
        workArea,
        16
    );
    checkGeometry(tiles, [
        [0, 0, 1 / 3, 1],
        [2 / 3, 0, 1 / 3, 1],
    ]);
    assert.deepEqual(
        tiles.map(t => t.groups),
        [[], []]
    );
});

test('no windows gives no tiles', () => {
    assert.deepEqual(tilesFromWindows([], workArea, 16), []);
});

test('25 overlapping windows produce disjoint tiles in under 50ms', () => {
    let seed = 181;
    function random(limit: number) {
        seed = (seed * 16807) % 2147483647;
        return seed % limit;
    }
    const windows = Array.from({ length: 25 }, () =>
        rect(random(950), random(600), 200 + random(400), 150 + random(300))
    );
    const start = performance.now();
    const tiles = tilesFromWindows(windows, workArea, 16);
    assert.ok(performance.now() - start < 50);
    assert.ok(tiles.length > 1);
    for (const [index, a] of tiles.entries()) {
        for (const b of tiles.slice(index + 1)) {
            assert.ok(
                a.x + a.width <= b.x + tolerance ||
                    b.x + b.width <= a.x + tolerance ||
                    a.y + a.height <= b.y + tolerance ||
                    b.y + b.height <= a.y + tolerance
            );
        }
    }
});

test('chains nearby edges but keeps sliders separated across empty space', () => {
    const tiles = tilesFromWindows(
        [
            rect(0, 0, 584, 300),
            rect(600, 0, 600, 300),
            rect(0, 500, 600, 300),
            rect(616, 500, 584, 300),
        ],
        workArea,
        16
    );
    checkGeometry(tiles, [
        [0, 0, 0.5, 0.375],
        [0.5, 0, 0.5, 0.375],
        [0, 0.625, 0.5, 0.375],
        [0.5, 0.625, 0.5, 0.375],
    ]);
    assert.deepEqual(
        tiles.map(t => t.groups),
        [[1], [1], [2], [2]]
    );
});
