import type Tile from './Tile';

export const TILE_SHORTCUT_DIGITS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 0] as const;

interface RowItem {
    x: number;
    y: number;
    height: number;
}

interface MonitorTiles extends RowItem {
    index: number;
    tiles: readonly Tile[];
}

/**
 * Read each row from left to right. A row contains the rectangles crossed
 * by a horizontal line through the highest remaining rectangle center.
 */
export function getReadingOrder<T extends RowItem>(items: readonly T[]): T[] {
    const byTop = [...items].sort((a, b) => a.y - b.y);
    const ordered: T[] = [];
    let next = 0;
    while (next < byTop.length) {
        const row: T[] = [];
        let scanY = Infinity;
        // In top-edge order the line can only move up. Once the next top
        // falls below it, no later rectangle can intersect this row.
        do {
            const item = byTop[next++];
            row.push(item);
            scanY = Math.min(scanY, item.y + item.height / 2);
        } while (next < byTop.length && byTop[next].y <= scanY);
        ordered.push(...row.sort((a, b) => a.x - b.x));
    }
    return ordered;
}

/** Finish numbering one monitor before moving on to the next. */
export function getTilesAcrossMonitors(monitors: readonly MonitorTiles[]) {
    return getReadingOrder(monitors).flatMap(monitor =>
        getReadingOrder(monitor.tiles).map(tile => ({
            monitorIndex: monitor.index,
            tile,
        }))
    );
}
