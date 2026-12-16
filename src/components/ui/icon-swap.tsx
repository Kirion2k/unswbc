import * as React from 'react';

// Keep both glyphs mounted so rapid toggles can reverse the exit transition.
export function IconSwap({ active, children }: {
  active: boolean;
  children: [React.ReactElement, React.ReactElement];
}) {
  return (
    <span className="club-icon-swap" aria-hidden="true">
      <span data-visible={!active}>{children[0]}</span>
      <span data-visible={active}>{children[1]}</span>
    </span>
  );
}
