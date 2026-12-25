import React from 'react';
import { Box, Text } from 'ink';
import stringWidth from 'string-width';

const palette = (rgb: string, index: number) =>
  process.stdout.getColorDepth?.() === 24 ? rgb : 'ansi256(' + index + ')';
export const tone = {
  canvas: palette('#191c20', 234),
  active: palette('#382e25', 236),
  ink: palette('#f2f1ec', 255),
  dim: palette('#adb4bd', 249),
  thin: palette('#46494e', 239),
  orange: palette('#ffb46d', 215),
  pale: palette('#ecdcce', 224),
  mint: palette('#98d69e', 151),
  amber: palette('#985f32', 137),
  added: palette('#203429', 235),
};
export type Size = { columns: number; rows: number };
export const fits = ({ columns, rows }: Size) => columns >= 41 && rows >= 16;
export function layout({ columns, rows }: Size) {
  const inset = columns >= 94 ? 4 : columns >= 72 ? 3 : columns >= 52 ? 2 : 1;
  // Keep related columns together at the left, even in a full-screen terminal.
  // Reserve one line for Ink so a full frame never scrolls the terminal.
  return { w: Math.min(88, columns - inset * 2), h: rows - 1, inset };
}
export function Rule({ w }: { w: number }) {
  return <Text color={tone.thin}>{'─'.repeat(w)}</Text>;
}
export type Shortcut = readonly [string, string];
export function keyRows(items: readonly Shortcut[], w: number) {
  const rows: Shortcut[][] = [[]];
  let used = 0;
  for (const item of items) {
    const span = stringWidth(item.join(' '));
    if (used && used + 2 + span > w) {
      rows.push([]);
      used = 0;
    }
    rows[rows.length - 1].push(item);
    used += span + (used ? 2 : 0);
  }
  if (rows.length === 2 && rows[1].length === 1 && rows[0].length > 2) {
    rows[1].unshift(rows[0].pop()!);
  }
  return rows;
}
export function Keys({ groups, primary = false }: { groups: Shortcut[][]; primary?: boolean }) {
  return (
    <Box flexDirection="column" flexShrink={0}>
      {groups.map((items, i) => (
        <Box columnGap={2} key={i}>
          {items.map(([key, label], j) => {
            const hot = primary && i === 0 && j === 0;
            return (
              <Text key={key} color={hot ? tone.orange : tone.dim} bold={hot}>
                <Text bold color={hot ? tone.orange : tone.ink}>
                  {key}
                </Text>{' '}
                {label}
              </Text>
            );
          })}
        </Box>
      ))}
    </Box>
  );
}

// Each glyph is drawn as two vertically stacked pixels. Keep the lower
// pixel independent of the upper one, including at transparent edges.
const bear = [
  ' oo     oo ',
  'obofffffobo',
  ' ftttttttf ',
  ' ftdtttdtf ',
  ' fttpppttf ',
  ' ftpdddptf ',
  '  fppdppf  ',
  '   offfo   ',
];
// Hand-set at terminal resolution. An occupied cell is twice as tall as it is wide.
const wordmark = ['█   █           █   ▄▄▄ ▄ ', '█ ▄ █ █▀█ █▀█▀█ █▀█ ▄▄█ █▀', '▀█▀█▀ █▄█ █ █ █ █▄█ █▄█ █▄'];
const colors: Record<string, string> = {
  o: palette('#ac6d43', 130),
  b: palette('#79452f', 94),
  f: palette('#da9558', 173),
  t: palette('#f9bd78', 215),
  p: palette('#ffe1af', 223),
  d: tone.canvas,
};
const PixelArt = React.memo(function PixelArt({ pattern }: { pattern: string[] }) {
  return (
    <Box flexDirection="column" flexShrink={0}>
      {pattern
        .filter((_, i) => i % 2 === 0)
        .map((_, y) => (
          <Text key={y}>
            {Array.from(pattern[2 * y], (ch, x) => {
              const a = colors[ch],
                b = colors[pattern[2 * y + 1][x]];
              if (!a && !b) return ' ';
              if (!b)
                return (
                  <Text key={x} color={a}>
                    ▀
                  </Text>
                );
              if (a === b)
                return (
                  <Text key={x} backgroundColor={a} color={a}>
                    █
                  </Text>
                );
              return (
                <Text key={x} color={b} backgroundColor={a ?? tone.canvas}>
                  ▄
                </Text>
              );
            })}
          </Text>
        ))}
    </Box>
  );
});
// Draw the W's lower edge in reverse video: the top must join the row
// above even in fonts that leave leading between adjacent half blocks.
export function Mark({ compact, tag }: { compact: boolean; tag: string }) {
  if (compact || process.env.NO_COLOR !== undefined || process.stdout.getColorDepth?.() === 1)
    return (
      <Text color={tone.orange} bold>
        Wombat <Text color={tone.dim}>{tag}</Text>
      </Text>
    );
  return (
    <Box columnGap={3}>
      <PixelArt pattern={bear} />
      <Box flexDirection="column">
        {wordmark.map((row) => (
          <Text key={row} color={tone.orange}>
            {Array.from(row, (c, i) =>
              c === '█' ? (
                <Text key={i} backgroundColor={tone.orange}>
                  █
                </Text>
              ) : c === '▀' && i < 5 ? (
                <Text key={i} backgroundColor={tone.orange} color={tone.canvas}>
                  ▄
                </Text>
              ) : (
                c
              ),
            )}
          </Text>
        ))}
        <Text color={tone.dim}>{tag}</Text>
      </Box>
    </Box>
  );
}

export function Menu({
  menu,
  w,
  nameWidth,
  rowHeight,
  rowGap,
  spare,
  selected,
}: {
  menu: string[][];
  w: number;
  nameWidth: number;
  rowHeight: number;
  rowGap: number;
  spare: number;
  selected: number;
}) {
  return (
    <Box flexDirection="column" marginTop={spare >= 3 ? 2 : 1} gap={rowGap}>
      {menu.map(([name, description], i) => {
        const on = i === selected;
        return (
          <Box
            key={name}
            backgroundColor={on ? tone.active : undefined}
            height={rowHeight}
            alignItems="center"
          >
            <Box width={w >= 56 ? 9 : 6} alignItems="center">
              <Box width={1} height={rowHeight}>
                <Text color={tone.orange}>{on ? (rowHeight === 3 ? '▎\n▎\n▎' : '▎') : ' '}</Text>
              </Box>
              <Text color={on ? tone.orange : tone.dim} bold={on}>
                {w >= 56 ? ' ' : ''}
                {on ? '❯ ' : '  '}
                {i + 1}
              </Text>
            </Box>
            <Box width={nameWidth}>
              <Text bold color={on ? tone.orange : tone.ink}>
                {name}
              </Text>
            </Box>
            <Text bold={on} color={on ? tone.pale : tone.dim}>
              {description}
            </Text>
          </Box>
        );
      })}
    </Box>
  );
}
