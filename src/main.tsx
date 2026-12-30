import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { loadRuntimeConfig } from './api/config'

const root = document.getElementById('root')
if (!root) throw new Error('index.html has no #root element')

// The client key may come from config.json at runtime, so it is loaded before the first request.
loadRuntimeConfig().then(() =>
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  ),
)
