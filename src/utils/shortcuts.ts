// GTK accepts both <Shift> and <Shft>, case-insensitively
const SHIFT_MODIFIER = /<(shift|shft)>/i;

/**
 * Build the backward shortcut by adding <Shift> to the forward one.
 * If the forward shortcut is empty or already uses Shift, adding <Shift>
 * would give an invalid or identical key combination, so the backward
 * shortcut is left unset instead.
 */
export function buildBackwardShortcut(forward: string | undefined): string {
    if (!forward || SHIFT_MODIFIER.test(forward)) return '';

    return `<Shift>${forward}`;
}
