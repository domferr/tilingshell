import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    getReadingOrder,
    getTilesAcrossMonitors,
} from '../src/components/layout/tileOrder.ts';

function tile(x, y, width, height) {
    return { x, y, width, height, groups: [] };
}

test('a grid reads across each row regardless of creation order', () => {
    const a = tile(0, 0, 0.5, 0.5);
    const b = tile(0.5, 0, 0.5, 0.5);
    const c = tile(0, 0.5, 0.5, 0.5);
    const d = tile(0.5, 0.5, 0.5, 0.5);
    const tiles = Object.freeze([d, b, c, a]);
    assert.deepEqual(getReadingOrder(tiles), [a, b, c, d]);
});

test('slightly uneven side splits keep the same order around a tall center tile', () => {
    const center = tile(0.25, 0, 0.5, 1);
    const topLeft = tile(0, 0, 0.25, 0.5);
    const bottomLeft = tile(0, 0.5, 0.25, 0.5);
    for (const split of [539 / 1080, 0.5, 541 / 1080]) {
        const topRight = tile(0.75, 0, 0.25, split);
        const bottomRight = tile(0.75, split, 0.25, 1 - split);
        const tiles = [center, topLeft, bottomLeft, topRight, bottomRight];
        assert.deepEqual(getReadingOrder(tiles), [
            topLeft,
            center,
            topRight,
            bottomLeft,
            bottomRight,
        ]);
    }
});

test('a sliver of overlap does not pull a lower tile into the row above', () => {
    const left = tile(0, 0, 0.5, 0.499);
    const lowerLeft = tile(0, 0.499, 0.5, 0.501);
    const right = tile(0.5, 0, 0.5, 0.25);
    const middleRight = tile(0.5, 0.25, 0.5, 0.25);
    const lowerRight = tile(0.5, 0.5, 0.5, 0.5);
    const tiles = [left, lowerLeft, right, middleRight, lowerRight];
    assert.deepEqual(getReadingOrder(tiles), [
        left,
        right,
        middleRight,
        lowerLeft,
        lowerRight,
    ]);
});

test('global numbering keeps each monitor together, preserving its index and tiles', () => {
    const top = tile(0, 0, 1, 1 / 3);
    const bottom = tile(0, 1 / 3, 1, 2 / 3);
    const main = tile(0, 0, 1 / 3, 1);
    const side = tile(1 / 3, 0, 2 / 3, 1);
    const monitors = Object.freeze([
        { index: 0, x: 1440, y: 577, height: 1440, tiles: [side, main] },
        { index: 1, x: 0, y: 0, height: 2560, tiles: [bottom, top] },
    ]);
    assert.deepEqual(getTilesAcrossMonitors(monitors), [
        { monitorIndex: 1, tile: top },
        { monitorIndex: 1, tile: bottom },
        { monitorIndex: 0, tile: main },
        { monitorIndex: 0, tile: side },
    ]);
});

test('an offset lower monitor follows both screens in the top row', () => {
    const left = { x: -1200, y: -900, height: 1920 };
    const above = { x: 0, y: -1080, height: 1080 };
    const below = { x: -50, y: 0, height: 1080 };
    assert.deepEqual(getReadingOrder([below, above, left]), [
        left,
        above,
        below,
    ]);
});

test('layout edits and monitor moves update targets without replacing tiles', () => {
    const a = tile(0, 0, 1, 1);
    const b = tile(0, 0.5, 1, 0.5);
    const c = tile(0, 0, 1, 1);
    const left = { index: 1, x: -1920, y: 0, height: 1080, tiles: [a] };
    const right = { index: 0, x: 0, y: 0, height: 1080, tiles: [c] };
    const numbered = () => getTilesAcrossMonitors([right, left]);
    assert.equal(numbered()[1].tile, c);
    a.height = 0.5;
    left.tiles.push(b);
    assert.equal(numbered()[1].tile, b);
    left.x = 1920;
    assert.equal(numbered()[1].tile, a);
});
