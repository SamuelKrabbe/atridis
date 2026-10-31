import { useEffect, useMemo, useState, useTransition, type JSX } from 'react';
import { Box, Button, HStack, VStack, Text, Heading, Separator, Icon, chakra } from '@chakra-ui/react';
import {
  Users, BookOpen, CalendarDays, Star, Grid3X3,
  Settings2, ChartCandlestick, Scale, type LucideIcon,
} from 'lucide-react';
import '@/index.css';
import { DataProvider } from '@/DataContext';
import { useData } from '@/hooks/useData';
import { watchSolve } from '@/api/client';
import { AboutDialog } from '@/components/AboutDialog';
import { Logo } from '@/components/Logo';
import { BulkImportModal } from '@/components/BulkImportModal';
import { SettingsDialog, type SettingsTab } from '@/components/SettingsDialog';
import { ThemeMenu } from '@/components/ui/color-mode';
import { Tooltip } from '@/components/ui/tooltip';
import type { GotoRequest } from '@/components/DataTable';
import type { EligibilityGotoRequest } from '@/pages/EligibilityPage';
import { datasetCounts } from '@/utils/dataReadiness';
import type { DataTabId, ErrorLocation } from '@/utils/errorLocation';
import { 
  ProfessorsPage, DisciplinesPage, ClassesPage, PreferencesPage,
  EligibilityPage, SolverSetupPage, EvaluationPage, ComparisonPage
} from '@/pages';

const INPUT_TABS = [
  { id: 'professors', label: 'Professores', icon: Users, countKey: 'professors' as const },
  { id: 'disciplines', label: 'Disciplinas', icon: BookOpen, countKey: 'disciplines' as const },
  { id: 'classes', label: 'Turmas', icon: CalendarDays, countKey: 'classes' as const },
  { id: 'preferences', label: 'Preferências', icon: Star, countKey: 'preferences' as const },
  { id: 'eligibility', label: 'Elegibilidade', icon: Grid3X3, countKey: 'eligibility' as const },
] as const;

const ENGINE_TABS = [
  { id: 'solverSetup', label: 'Configuração do otimizador', icon: Settings2 },
  { id: 'evaluation', label: 'Avaliação de solução', icon: ChartCandlestick },
  { id: 'comparison', label: 'Comparação de soluções', icon: Scale },
] as const;

type TabId = typeof INPUT_TABS[number]['id'] | typeof ENGINE_TABS[number]['id'];

const HEALTH_POLL_MS = 10_000;

// Well inside the API's two-minute lease, so one lost renewal does not end a
// run.
const SOLVE_LEASE_MS = 30_000;

interface JumpRequest {
  tab: DataTabId;
  location: ErrorLocation;
}

/**
 * Keeps a running solve alive while its page is not the one on screen.
 *
 * The API aborts a run nobody is waiting on, and the Solver Setup page stops
 * polling the moment another tab is opened.
 */
function useSolveLease(): void {
  useEffect(() => {
    const renew = (): void => {
      // Written by usePersistentState, so it is JSON and a live id is a string.
      let jobId: unknown;
      try {
        jobId = JSON.parse(sessionStorage.getItem('solver_job_id') ?? 'null');
      } catch {
        return;
      }
      if (typeof jobId === 'string') void watchSolve(jobId);
    };

    const timer = window.setInterval(renew, SOLVE_LEASE_MS);
    return () => window.clearInterval(timer);
  }, []);
}

interface NavItemProps {
  icon: LucideIcon;
  label: string;
  active: boolean;
  /** Rows loaded in the sheet the entry opens; omitted on pages with no sheet */
  count?: number;
  onSelect: () => void;
}

/**
 * A navigation drawer entry. The active pill stays neutral, with only its icon
 * in the accent, so it never competes with the drawer's one action.
 */
function NavItem({ icon, label, active, count, onSelect }: NavItemProps): JSX.Element {
  return (
    <chakra.button
      type="button" aria-current={active ? 'page' : undefined} onClick={onSelect}
      aria-label={count === undefined ? undefined : `${label}, ${count > 0 ? count : 'vazio'}`}
      display="flex" alignItems="center" gap={3} w="100%" textAlign="start"
      px={4} h={10} borderRadius="full" whiteSpace="nowrap"
      fontSize="sm" fontWeight={active ? '600' : '500'} transition="background 0.15s, color 0.15s"
      color={active ? 'fg' : 'fg.muted'}
      bg={active ? 'bg.emphasized' : 'transparent'}
      _hover={{ bg: active ? 'bg.emphasized' : 'bg.muted', color: 'fg' }}
      _focusVisible={{ outline: '2px solid', outlineColor: 'brand.solid', outlineOffset: '-2px' }}
    >
      <Icon as={icon} boxSize={4} strokeWidth={active ? 2.5 : 2} color={active ? 'brand.fg' : undefined} />
      {label}
      {count !== undefined && (
        <chakra.span
          ml="auto" fontFamily="mono" fontSize="xs" fontWeight="400"
          color={count > 0 ? 'fg.muted' : 'fg.subtle'}
        >
          {count > 0 ? count.toLocaleString('pt-BR') : '—'}
        </chakra.span>
      )}
    </chakra.button>
  );
}

function Inner(): JSX.Element {
  const [active, setActive] = useState<TabId>('solverSetup');
  const [settingsTab, setSettingsTab] = useState<SettingsTab | null>(null);
  const [healthStatus, setHealthStatus] = useState<'connecting' | 'on' | 'off'>('connecting');
  // A fresh object every time, so re-clicking the same row jumps again.
  const [jump, setJump] = useState<JumpRequest | null>(null);
  const [requested, setRequested] = useState<JumpRequest | null>(null);
  const [jumping, startJump] = useTransition();

  useSolveLease();
  const counts = datasetCounts(useData());

  const requestJump = (location: ErrorLocation): void => {
    const next: JumpRequest = { tab: location.tab, location };
    // Urgent: Preferences takes a visible moment to render, the button says busy first.
    setRequested(next);
    startJump(() => {
      setJump(next);
      setActive(location.tab);
    });
  };

  // A new object every render would jump again.
  const rowGoto: GotoRequest | null = useMemo(
    () => (jump && jump.location.line !== null ? { line: jump.location.line } : null),
    [jump]
  );

  const eligibilityGoto: EligibilityGotoRequest | null = useMemo(
    () => (
      jump && jump.tab === 'eligibility'
        ? { rowKey: jump.location.rowKey, colKey: jump.location.colKey }
        : null
    ),
    [jump]
  );

  const rowJumpFor = (tab: DataTabId): GotoRequest | null =>
    jump && jump.tab === tab ? rowGoto : null;

  useEffect(() => {
    let cancelled = false;

    async function checkAPIHealth(): Promise<void> {
      try {
        const resp = await fetch("/api/health", { method: 'GET', cache: 'no-store' });
        if (!cancelled) setHealthStatus(resp.ok ? 'on' : 'off');
      } catch {
        if (!cancelled) setHealthStatus('off');
      }
    }

    checkAPIHealth();
    const timer = window.setInterval(checkAPIHealth, HEALTH_POLL_MS);
    window.addEventListener('focus', checkAPIHealth);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener('focus', checkAPIHealth);
    };
  }, []);

  const statusConfig = {
    connecting: { label: 'Conectando...', color: 'yellow.500' },
    on: { label: 'API disponível', color: 'green.500' },
    off: { label: 'API indisponível', color: 'red.500' },
  };

  const currentStatus = statusConfig[healthStatus];

  const statusBadgeContent = (
    <>
      <Box w="8px" h="8px" borderRadius="full" bg={currentStatus.color} flexShrink={0} />
      <Text as="span" fontSize="xs" fontWeight="500" color="fg.muted">
        {currentStatus.label}
      </Text>
    </>
  );

  return (
    <Box h="100vh" bg="bg.panel" display="grid" gridTemplateRows="60px minmax(0, 1fr)">
      <Box
        as="header" bg="bg.subtle" borderBottom="1px solid" borderColor="border"
        px={6} h="60px" display="flex" alignItems="center" justifyContent="space-between"
        position="sticky" top={0} zIndex={100}
      >
        <HStack gap={3}>
          <Logo size={40} alt="Atridis" />
          <VStack align="start" gap={0}>
            <Heading size="sm" fontWeight="700" letterSpacing="-0.01em">
              Atridis
            </Heading>
            <Text fontSize="10px" fontFamily="mono" color="fg.label" fontWeight="label" textTransform="uppercase">
              UFMS · Sistema de Atribuição de Disciplinas
            </Text>
          </VStack>
        </HStack>

        <HStack gap={3}>
          {healthStatus === 'on' ? (
            <Tooltip content="Abrir a documentação da API" contentProps={{ fontSize: 'xs' }}>
              <Button asChild size="sm" variant="ghost" gap={2}>
                <a
                  href="/api/docs" target="_blank" rel="noopener noreferrer"
                  aria-label={`${currentStatus.label}: abrir a documentação em nova aba`}
                >
                  {statusBadgeContent}
                </a>
              </Button>
            </Tooltip>
          ) : (
            <HStack gap={2} px={3} h={8}>{statusBadgeContent}</HStack>
          )}

          <HStack gap={1}>
            <AboutDialog />
            <SettingsDialog openTab={settingsTab} onOpenTabChange={setSettingsTab} />
            <ThemeMenu />
          </HStack>
        </HStack>
      </Box>

      <Box display="grid" gridTemplateColumns="280px minmax(0, 1fr)" minH={0}>
        <Box
          as="nav" bg="bg.subtle" borderRight="1px solid" borderColor="border"
          p={4} display="flex" flexDir="column" gap={1.5} overflowY="auto"
        >
          <Box mb={4}>
            <BulkImportModal />
          </Box>

          <Text
            fontSize="10px" fontFamily="mono" textTransform="uppercase"
            letterSpacing="widest" color="fg.label" fontWeight="label" px={2} pt={1} pb={2}
          >
            Dados de entrada
          </Text>

          {INPUT_TABS.map(tab => (
            <NavItem
              key={tab.id} icon={tab.icon} label={tab.label} active={active === tab.id}
              count={counts[tab.countKey]}
              onSelect={() => { setJump(null); setActive(tab.id); }}
            />
          ))}

          <Separator my={4} />

          <Text
            fontSize="10px" fontFamily="mono" textTransform="uppercase"
            letterSpacing="widest" color="fg.label" fontWeight="label" px={2} pb={2}
          >
            Otimização
          </Text>

          {ENGINE_TABS.map(tab => (
            <NavItem
              key={tab.id} icon={tab.icon} label={tab.label} active={active === tab.id}
              onSelect={() => { setJump(null); setActive(tab.id); }}
            />
          ))}

          {/* Attribution, not a third nav section: no overline, and one
              low-emphasis line rather than a list the eye reads as items */}
          <Box mt="auto" pt={4} px={2}>
            <Separator mb={3} />
            <Text fontSize="xs" color="fg.subtle" mb={0.5}>Desenvolvido por</Text>
            {/* The drawer is too narrow for one line, so break where the phrase
                does and never inside a name. */}
            <Text fontSize="xs" color="fg.muted" lineHeight="1.6">
              <chakra.span whiteSpace="nowrap">Samuel Krabbe</chakra.span>
              {' e '}
              <chakra.span whiteSpace="nowrap">Nahri Moreano</chakra.span>
            </Text>
          </Box>
        </Box>

        <Box overflowY="auto" minH={0} bg="bg.panel">
          {active === 'professors'  && <ProfessorsPage goto={rowJumpFor('professors')} />}
          {active === 'disciplines' && <DisciplinesPage goto={rowJumpFor('disciplines')} />}
          {active === 'classes'     && <ClassesPage goto={rowJumpFor('classes')} />}
          {active === 'preferences' && <PreferencesPage goto={rowJumpFor('preferences')} />}
          {active === 'eligibility' && <EligibilityPage goto={eligibilityGoto} />}
          {active === 'solverSetup' && (
            <SolverSetupPage
              onGoTo={requestJump}
              pendingJump={jumping && requested ? requested.location : null}
              onEditDefaults={setSettingsTab}
            />
          )}
          {active === 'evaluation'  && (
            <EvaluationPage
              onGoTo={requestJump}
              pendingJump={jumping && requested ? requested.location : null}
            />
          )}
          {active === 'comparison'  && (
            <ComparisonPage
              onGoTo={requestJump}
              pendingJump={jumping && requested ? requested.location : null}
            />
          )}
        </Box>
      </Box>
    </Box>
  );
}

export default function App(): JSX.Element {
  return (
    <DataProvider>
      <Inner />
    </DataProvider>
  );
}
