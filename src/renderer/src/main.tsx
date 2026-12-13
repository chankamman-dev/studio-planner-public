import { installAppearance } from './utils/motion'
import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import './styles.css'
import './studio.css'
import './workspace.css'
import './components/settings.css'
import './components/editor.css'
import './design.css'

const disposeAppearance=installAppearance()
if(import.meta.hot)import.meta.hot.dispose(disposeAppearance)

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)
