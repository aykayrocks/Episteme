// The demo website. It shows the app's own pages, so it never looks different from the app.
// Only the backend is missing: backend.ts answers the pages from recorded samples instead.
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from '../src/App.tsx'
import '../src/index.css'
import { openRealPdfs, startBackend } from './backend.ts'
import './demo.css'
import { DemoNote, SampleList } from './DemoNote.tsx'

startBackend()
openRealPdfs()
// The app asks before it deletes something. Here nothing is lost, because a reload brings it back.
window.confirm = () => true

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <DemoNote />
    <App />
    <SampleList />
  </StrictMode>,
)
