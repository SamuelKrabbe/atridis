import type { JSX } from 'react';
import { Box, chakra } from '@chakra-ui/react';
import { FONT_SIZE, semesterColor } from '@/components/edit/style';
import { useElementWidth } from '@/hooks/useElementWidth';
import type { ModelProfessor } from '@/utils/edit/model';
import type { ProfStats } from '@/utils/edit/stats';
import { placeTickLabels } from '@/utils/edit/tickLabels';

/** Room past the longest of the bar, the limit and the preview, as a share */
const HEADROOM = 1.08;

let measuring: CanvasRenderingContext2D | null | undefined;

/** Width in px of a caption set in the bar's label type */
function textWidth(text: string): number {
  if (measuring === undefined) {
    measuring = document.createElement('canvas').getContext('2d');
    if (measuring) measuring.font = `${FONT_SIZE.xs} "IBM Plex Sans", sans-serif`;
  }
  // A canvas the browser refuses leaves a rough width: captions may then sit a
  // few px off their ticks, never lose their text.
  return measuring ? measuring.measureText(text).width : text.length * 6;
}

/** Stripes in a semester's color, for the preview bar */
function hatch(semester: number): string {
  const color = `var(--chakra-colors-semester-s${semester})`;
  return `repeating-linear-gradient(135deg, ${color} 0 4px, transparent 4px 7px)`;
}

const MOTION_SAFE = { '@media (prefers-reduced-motion: no-preference)': { transition: 'width 0.18s ease' } };

interface SegmentsProps {
  semesters: number[];
  stats: ProfStats;
  toPercent: (hours: number) => string;
  ghost?: boolean;
}

function Segments({ semesters, stats, toPercent, ghost = false }: SegmentsProps): JSX.Element {
  return (
    <>
      {semesters.filter(semester => stats.load[semester] > 0).map((semester, index) => (
        <Box
          key={semester}
          h="100%"
          w={toPercent(stats.load[semester])}
          bg={ghost ? undefined : semesterColor(semester)}
          backgroundImage={ghost ? hatch(semester) : undefined}
          borderLeft={index > 0 ? '2px solid' : undefined}
          borderColor="bg.panel"
          borderLeftRadius={index === 0 ? '4px' : undefined}
          css={MOTION_SAFE}
        />
      ))}
    </>
  );
}

interface LoadBarProps {
  professor: ModelProfessor;
  stats: ProfStats;
  /** Where a hovered move would leave the load. Drawn thinner, under the bar. */
  preview: ProfStats | null;
  semesters: number[];
}

/**
 * A professor's annual load as one bar, a segment per semester, with ticks at
 * the minimum and at the maximum. The preview, when there is one, is a hatched
 * bar beneath it on the same scale.
 */
export function LoadBar({ professor, stats, preview, semesters }: LoadBarProps): JSX.Element {
  const [barRef, width] = useElementWidth();
  const { annualMin, maxLoad, max_overload: overload } = professor;
  const end = preview ?? stats;
  const scale = Math.max(maxLoad, stats.total, end.total, 1) * HEADROOM;
  const toPercent = (hours: number): string => `${((hours / scale) * 100).toFixed(2)}%`;

  const status = stats.total < annualMin
    ? `, faltam ${annualMin - stats.total} h para o mínimo`
    : stats.total > maxLoad ? `, ${stats.total - maxLoad} h acima do máximo` : '';
  const summary = `Carga anual ${stats.total} h`;

  const labels = width > 0
    ? placeTickLabels(
      width,
      (annualMin / scale) * width,
      overload ? (maxLoad / scale) * width : null,
      `mín ${annualMin} h`,
      overload ? `máx ${maxLoad} h` : `mín = máx ${annualMin} h`,
      textWidth,
    )
    : [];

  return (
    <Box display="grid" gap="5px">
      <Box ref={barRef} position="relative" display="grid" gap="4px">
        <Box
          role="img"
          title={`${summary}${status}`}
          aria-label={`${summary}, S1 ${stats.load[semesters[0]]} h, S2 ${stats.load[semesters[1]]} h${status}`}
          position="relative" display="flex" h="14px" bg="bg.muted" borderRadius="4px"
        >
          <Segments semesters={semesters} stats={stats} toPercent={toPercent} />
        </Box>
        {preview && (
          <Box
            role="img" aria-label={`Prévia ${preview.total} h`}
            display="flex" h="8px" bg="bg.muted" borderRadius="4px"
          >
            <Segments semesters={semesters} stats={preview} toPercent={toPercent} ghost />
          </Box>
        )}
        <Tick left={toPercent(annualMin)} title={`Mínimo anual: ${annualMin} h`} />
        {overload > 0 && (
          <Tick left={toPercent(maxLoad)} title={`Máximo (mínimo + TO): ${maxLoad} h`} />
        )}
      </Box>
      <Box position="relative" h="14px" mt="-1px" fontSize={FONT_SIZE.xs} color="fg.muted">
        {labels.map(label => (
          <chakra.span
            key={label.text}
            position="absolute" top={0} lineHeight="14px" whiteSpace="nowrap"
            style={{
              left: label.x,
              transform: label.side === 'before' ? 'translateX(calc(-100% - 4px))' : 'translateX(4px)',
            }}
          >
            {label.text}
          </chakra.span>
        ))}
      </Box>
    </Box>
  );
}

function Tick({ left, title }: { left: string; title: string }): JSX.Element {
  return (
    <Box
      position="absolute" top="-4px" bottom="-4px" w="2px" bg="fg" borderRadius="1px"
      style={{ left }} title={title}
    />
  );
}
