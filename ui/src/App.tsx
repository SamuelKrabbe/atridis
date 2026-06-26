import { useEffect, useState } from 'react';
import {
  Box, HStack, VStack, Text, Heading, Badge,
} from '@chakra-ui/react';
import { Users, BookOpen, CalendarDays, Star, Grid3X3, Blocks, Play } from 'lucide-react';
import '@/index.css';
import { DataProvider } from '@/DataContext';
import { useData } from '@/hooks/useData';
import ProfessorsPage from '@/pages/ProfessorsPage';
import DisciplinesPage from '@/pages/DisciplinesPage';
import SectionsPage from '@/pages/SectionsPage';
import PreferencesPage from '@/pages/PreferencesPage';
import EligibilityPage from '@/pages/EligibilityPage';
import SubmitPage from '@/pages/SubmitPage';

// const API_URL = import.meta.env.VITE_API_URL;

const TABS = [
  { id: 'professors', label: 'Professors', icon: Users, countKey: 'professors' as const },
  { id: 'disciplines', label: 'Disciplines', icon: BookOpen, countKey: 'disciplines' as const },
  { id: 'sections', label: 'Sections', icon: CalendarDays, countKey: 'sections' as const },
  { id: 'preferences', label: 'Preferences', icon: Star, countKey: 'preferences' as const },
  { id: 'eligibility', label: 'Eligibility', icon: Grid3X3, countKey: null },
  { id: 'submit', label: 'Generate', icon: Play, countKey: null },
] as const;

type TabId = typeof TABS[number]['id'];

function Inner() {
  const [active, setActive] = useState<TabId>('professors');
  const [healthStatus, setHealthStatus] = useState<'connecting' | 'on' | 'off'>('connecting');
  const data = useData();

  useEffect(() => {
    async function checkAPIHealth() {
      // const url = `${API_URL}/health`;
      const url = "/api/health";
      try {
        const resp = await fetch(url, { method: 'GET' });
        if (resp.ok) {
          setHealthStatus('on');
        } else {
          setHealthStatus('off');
        }
      } catch (error) {
        console.log(error);
        setHealthStatus('off');
      }
    }

    checkAPIHealth();
  }, []);

  const statusConfig = {
    connecting: { label: 'Connecting...', color: 'yellow.400' },
    on: { label: 'API on', color: 'green.400' },
    off: { label: 'API off', color: 'red.400' },
  };

  const currentStatus = statusConfig[healthStatus];

  return (
    <Box
      h="100vh"
      bg="bg"
      display="grid"
      gridTemplateRows="60px minmax(0, 1fr)"
    >
      {/* Header */}
      <Box
        as="header"
        bg="bg.subtle" borderBottom="1px solid" borderColor="border"
        px={5} h="60px" display="flex" alignItems="center" justifyContent="space-between"
        position="sticky" top={0} zIndex={100}
      >
        <HStack gap={3}>
          <Box
            display="flex"
            alignItems="center"
            justifyContent="center"
          >
            <Blocks size={24} />
          </Box>
          <VStack align="start" gap={0}>
            <Heading size="sm" letterSpacing="-0.02em">
              TCC Assignment Solver
            </Heading>

            <Text fontSize="xs" color="fg.muted">
              UFMS · Professor Allocation System
            </Text>
          </VStack>
        </HStack>
        <HStack gap={2}>
          <Box 
            w="7px" 
            h="7px" 
            borderRadius="full" 
            bg={currentStatus.color} 
            boxShadow={`0 0 6px var(--chakra-colors-${currentStatus.color.replace('.', '-')})`} 
          />
          <Text fontSize="xs" fontWeight="500" color="fg.muted">
            {currentStatus.label}
          </Text>
        </HStack>
      </Box>

      {/* Main layout */}
      <Box
        display="grid"
        gridTemplateColumns="200px minmax(0, 1fr)"
        minH={0}
      >
        {/* Sidebar */}
        <Box
          as="nav"
          bg="bg.subtle"
          borderRight="1px solid"
          borderColor="border"
          p={3}
          display="flex"
          flexDir="column"
          gap={1}
          overflowY="auto"
        >
          <Text
            fontSize="xs" fontFamily="mono" textTransform="uppercase"
            letterSpacing="wider" color="fg.muted" px={2} pb={1} pt={1}
          >
            Data Input
          </Text>

          {TABS.filter(t => t.id !== 'submit').map(tab => {
            const Icon = tab.icon;
            const count = tab.countKey ? data[tab.countKey].length : null;
            const isActive = active === tab.id;
            return (
              <Box
                key={tab.id}
                display="flex" alignItems="center" gap={2}
                px={2} py="7px" borderRadius="md" cursor="pointer"
                fontSize="sm" transition="all 0.15s"
                color={isActive ? 'blue.500' : 'fg.muted'}
                bg={isActive ? 'blue.subtle' : 'transparent'}
                border="1px solid"
                borderColor={isActive ? 'blue.200' : 'transparent'}
                _hover={{ bg: isActive ? 'blue.subtle' : 'bg.muted', color: isActive ? 'blue.500' : 'fg' }}
                onClick={() => setActive(tab.id as TabId)}
              >
                <Icon size={14} />
                <Text flex={1}>{tab.label}</Text>
                {count !== null && (
                  <Badge
                    size="sm" variant="subtle"
                    colorPalette={isActive ? 'blue' : 'gray'}
                    fontFamily="mono"
                  >
                    {count}
                  </Badge>
                )}
              </Box>
            );
          })}

          <Box flex={1} />

          <Box
            display="flex" alignItems="center" gap={2}
            px={2} py="9px" borderRadius="md" cursor="pointer"
            fontSize="sm" fontWeight="600" transition="all 0.15s"
            bg="blue.500"
            color="bg"
            _hover={{ opacity: 0.9, transform: 'translateY(-1px)', boxShadow: 'md' }}
            _active={{ transform: 'translateY(0)' }}
            onClick={() => setActive('submit')}
          >
            <Play size={14} />
            Generate
          </Box>
        </Box>

        {/* Content */}
        <Box
          overflowY="auto"
          minH={0}
        >
          {active === 'professors'  && <ProfessorsPage />}
          {active === 'disciplines' && <DisciplinesPage />}
          {active === 'sections'     && <SectionsPage />}
          {active === 'preferences' && <PreferencesPage />}
          {active === 'eligibility'    && <EligibilityPage />}
          {active === 'submit'      && <SubmitPage />}
        </Box>
      </Box>
    </Box>
  );
}

export default function App() {
  return (
    <DataProvider>
      <Inner />
    </DataProvider>
  );
}
