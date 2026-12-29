import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { AuthProviderBoundary, RequireAuth } from './lib/auth'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AuthProviderBoundary>
      <RequireAuth>
        <App />
      </RequireAuth>
    </AuthProviderBoundary>
  </StrictMode>,
)
