import React from 'react';
import { Box, Text } from 'ink';
import stringWidth from 'string-width';

import { useCopy } from './copy.ts';
import { Mark, tone } from '../src/tui/design.tsx';
export * from '../src/tui/design.tsx';
export function Brand({ compact }: { compact: boolean }) {
  return <Mark compact={compact} tag={useCopy().tag} />;
}
export function Header({ path, section, w }: { path: string; section: string; w: number }) {
  const c = useCopy();
  const suffix = c.demo + '  E ' + c.switchLanguage;
  const room = w - stringWidth(suffix) - stringWidth(section ? ' › ' + section : '') - 12;
  const shortPath = '~/' + path.split('/').at(-1);
  const shownPath = room >= stringWidth(path) ? path : room >= stringWidth(shortPath) ? shortPath : '';
  const showBranch = room >= stringWidth(path) + 6;
  const version = room >= stringWidth(path) + 13;
  return (
    <Box justifyContent="space-between" flexShrink={0}>
      <Text wrap="truncate-end">
        <Text color={tone.mint} bold>
          {shownPath}
        </Text>
        {showBranch && <Text color={tone.dim}>{'  main'}</Text>}
        {shownPath && (
          <Text color={tone.orange} bold>
            {' ❯ '}
          </Text>
        )}
        <Text color={tone.ink} bold>
          wombat
        </Text>
        {section && <Text color={tone.dim}> › {section}</Text>}
      </Text>
      <Text color={tone.dim}>
        {version ? 'v2.8 · ' : ''}
        {c.demo}
        {'  '}
        <Text bold color={tone.ink}>
          E
        </Text>{' '}
        {c.switchLanguage}
      </Text>
    </Box>
  );
}
