import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { ChakraProvider } from '@chakra-ui/react'
import { Toaster } from "@/components/ui/toaster"
import { ColorModeProvider } from "@/components/ui/color-mode"
import { system } from "@/theme/system"

import App from './App'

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
