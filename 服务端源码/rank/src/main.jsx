import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Routes, Route } from 'react-router-dom'
import Layout from './components/Layout'
import Leaderboard from './pages/Leaderboard'
import PlayerProfile from './pages/PlayerProfile'
import Matchmaking from './pages/Matchmaking'
import BattleReport from './pages/BattleReport'
import AdminDashboard from './pages/AdminDashboard'
import './index.css'

function App() {
  return (
    <BrowserRouter>
      <Routes>
        {/* Main System Routes */}
        <Route path="/" element={<Layout />}>
          <Route index element={<Leaderboard />} />
          <Route path="players/:id" element={<PlayerProfile />} />
          <Route path="matchmaking" element={<Matchmaking />} />
          <Route path="battle-report" element={<BattleReport />} />
        </Route>

        {/* Admin System Routes - No authentication required */}
        <Route path="/admin" element={<AdminDashboard />} />
        <Route path="/admin/dashboard" element={<AdminDashboard />} />
      </Routes>
    </BrowserRouter>
  )
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
