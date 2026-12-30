type Rect = { x: number; y: number; width: number; height: number };
type Bounds = {
    left: number;
    right: number;
    top: number;
    bottom: number;
    groups: number[];
};

function largestArrangement(windows: Bounds[], distance: number) {
    const areas = windows.map(w => (w.right - w.left) * (w.bottom - w.top));
    const chosen: Bounds[] = [];
    let best: Bounds[] = [];
    let bestArea = 0;

    function search(index: number, area: number, remaining: number) {
        if (area + remaining <= bestArea) return;
        if (index === windows.length) {
            best = chosen.slice();
            bestArea = area;
            return;
        }
        const next = windows[index];
        remaining -= areas[index];
        // Include topmost windows first so equal-area branches lose ties.
        if (
            !chosen.some(
                w =>
                    Math.min(w.right, next.right) -
                        Math.max(w.left, next.left) >
                        distance &&
                    Math.min(w.bottom, next.bottom) -
                        Math.max(w.top, next.top) >
                        distance
            )
        ) {
            chosen.push(next);
            search(index + 1, area + areas[index], remaining);
            chosen.pop();
        }
        search(index + 1, area, remaining);
    }

    search(
        0,
        0,
        areas.reduce((sum, area) => sum + area, 0)
    );
    return best;
}

function snapEdges(edges: number[], size: number, distance: number) {
    edges.push(0, size);
    edges.sort((a, b) => a - b);
    const snapped = new Map<number, number>();
    let start = 0;
    for (let i = 1; i <= edges.length; i++) {
        if (i < edges.length && edges[i] - edges[i - 1] <= distance) continue;
        const min = edges[start];
        const max = edges[i - 1];
        const value =
            min === 0 ? 0 : max === size ? size : Math.round((min + max) / 2);
        while (start < i) snapped.set(edges[start++], value);
    }
    return snapped;
}

function assignGroups(tiles: Bounds[]) {
    let group = 0;
    for (const vertical of [true, false]) {
        const start = vertical ? 'left' : 'top';
        const end = vertical ? 'right' : 'bottom';
        for (const line of new Set(tiles.map(tile => tile[end]))) {
            const pending = new Set(
                tiles.filter(tile => tile[start] === line || tile[end] === line)
            );
            for (const first of pending) {
                pending.delete(first);
                const component = [first];
                for (const tile of component) {
                    for (const other of pending) {
                        if ((tile[start] === line) === (other[start] === line))
                            continue;
                        // At grid crossings keep one vertical slider but let each column resize independently.
                        const linked = vertical
                            ? Math.max(tile.top, other.top) <=
                              Math.min(tile.bottom, other.bottom)
                            : Math.max(tile.left, other.left) <
                              Math.min(tile.right, other.right);
                        if (linked) {
                            pending.delete(other);
                            component.push(other);
                        }
                    }
                }
                if (component.length < 2) continue;
                group++;
                for (const tile of component) tile.groups.push(group);
            }
        }
    }
}

export function tilesFromWindows(
    windows: Rect[],
    workArea: Rect,
    distance: number
) {
    const { x, y, width, height } = workArea;
    const clamped = windows
        .map(win => ({
            left: Math.max(0, win.x - x),
            right: Math.min(width, win.x + win.width - x),
            top: Math.max(0, win.y - y),
            bottom: Math.min(height, win.y + win.height - y),
            groups: [],
        }))
        .filter(
            w => w.right - w.left > distance && w.bottom - w.top > distance
        );
    const chosen = largestArrangement(clamped, distance);
    const horizontal = snapEdges(
        chosen.flatMap(w => [w.left, w.right]),
        width,
        distance
    );
    const vertical = snapEdges(
        chosen.flatMap(w => [w.top, w.bottom]),
        height,
        distance
    );
    const tiles = chosen
        .map(w => ({
            left: horizontal.get(w.left)!,
            right: horizontal.get(w.right)!,
            top: vertical.get(w.top)!,
            bottom: vertical.get(w.bottom)!,
            groups: w.groups,
        }))
        .filter(w => w.left < w.right && w.top < w.bottom);
    assignGroups(tiles);
    return tiles.map(tile => ({
        x: tile.left / width,
        y: tile.top / height,
        width: (tile.right - tile.left) / width,
        height: (tile.bottom - tile.top) / height,
        groups: tile.groups,
    }));
}
