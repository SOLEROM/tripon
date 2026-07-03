import { HashRouter, Link, NavLink, Route, Routes } from 'react-router-dom'
import { SyncChip } from './components/SyncChip'
import { TripProvider, useTrip } from './lib/TripContext'
import { StateProvider } from './state/StateContext'
import { S } from './strings'
import { Checklist } from './views/Checklist'
import { Dashboard } from './views/Dashboard'
import { DayView } from './views/DayView'
import { Documents } from './views/Documents'
import { DocumentViewer } from './views/DocumentViewer'
import { Itinerary } from './views/Itinerary'
import { ItemDetail } from './views/ItemDetail'
import { Links } from './views/Links'
import { SyncPanel } from './views/SyncPanel'
import { TicketViewer } from './views/TicketViewer'

function Shell() {
  const trip = useTrip()
  return (
    <HashRouter>
      <header className="app-header">
        <Link to="/" className="app-title" dir="auto">
          {trip.trip.name}
        </Link>
        <SyncChip />
      </header>
      <main className="app-main">
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/itinerary" element={<Itinerary />} />
          <Route path="/day/:date" element={<DayView />} />
          <Route path="/item/:id" element={<ItemDetail />} />
          <Route path="/documents" element={<Documents />} />
          <Route path="/documents/:id" element={<DocumentViewer />} />
          <Route path="/ticket/:id" element={<TicketViewer />} />
          <Route path="/checklist" element={<Checklist />} />
          <Route path="/links" element={<Links />} />
          <Route path="/sync" element={<SyncPanel />} />
          <Route path="*" element={<Dashboard />} />
        </Routes>
      </main>
      <nav className="bottom-nav">
        <NavLink to="/" end>
          <span className="nav-icon">🏠</span>
          {S.navHome}
        </NavLink>
        <NavLink to="/itinerary">
          <span className="nav-icon">🗓️</span>
          {S.navItinerary}
        </NavLink>
        <NavLink to="/documents">
          <span className="nav-icon">📄</span>
          {S.navDocuments}
        </NavLink>
        <NavLink to="/checklist">
          <span className="nav-icon">✅</span>
          {S.navChecklist}
        </NavLink>
        <NavLink to="/links">
          <span className="nav-icon">🔗</span>
          {S.navLinks}
        </NavLink>
      </nav>
    </HashRouter>
  )
}

export function App() {
  return (
    <TripProvider>
      <StateProvider>
        <Shell />
      </StateProvider>
    </TripProvider>
  )
}
