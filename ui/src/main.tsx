import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { ChakraProvider } from '@chakra-ui/react'
import { Toaster } from "@/components/ui/toaster"
import { ColorModeProvider } from "@/components/ui/color-mode"
import { system } from "@/theme/system"

import App from './App'

// “Junto à cruz de Jesus estavam de pé sua mãe, a irmã de sua mãe, Maria,
// mulher de Cléofas, e Maria Madalena. Quando Jesus viu sua mãe e perto dela o
// discípulo que amava, disse à sua mãe: Mulher, eis aí teu filho. Depois disse
// ao discípulo: Eis aí tua mãe. E dessa hora em diante o discípulo a levou para
// a sua casa.”
// Jo 19,25-27

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ColorModeProvider>
      <ChakraProvider value={system}>
        <App />
        <Toaster />
      </ChakraProvider>
    </ColorModeProvider>
  </StrictMode>,
)
