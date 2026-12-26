import { createRoot } from 'react-dom/client'
import App from './App'
import './styles/index.css'

const container = document.getElementById('root')
if (!container) {
  throw new Error('No se encontró el contenedor raíz de MOYA.')
}

createRoot(container).render(<App />)
