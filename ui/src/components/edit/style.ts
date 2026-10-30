/** The editor's type scale: denser than the rest of the app, which it shares a screen with */
export const FONT_SIZE = { xs: '11px', sm: '12.5px', md: '14px', lg: '16px' } as const;

/** Width of the draggable gutters between the panes, in px */
export const GUTTER = 9;

/** Below this width the three panes stack and the gutters go away */
export const STACK_BELOW = 960;

/** Media query of the stacked layout, for a `css` prop key */
export const STACKED = `@media (max-width: ${STACK_BELOW - 0.02}px)`;

/** Media query of the three-pane layout, for a `css` prop key */
export const SPLIT = `@media (min-width: ${STACK_BELOW}px)`;

/** Focus ring of the editor's hand-built buttons, which Chakra's recipes do not cover */
export const FOCUS_RING = {
  outline: '2px solid',
  outlineColor: 'blue.focusRing',
  outlineOffset: '1px',
  borderRadius: '4px',
} as const;

/** Token of the color a semester is drawn in */
export function semesterColor(semester: number): string {
  return semester === 1 ? 'semester.s1' : 'semester.s2';
}
