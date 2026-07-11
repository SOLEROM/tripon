import {
  HashRouter,
  Link,
  Navigate,
  NavLink,
  Route,
  Routes,
} from 'react-router-dom'
import { useEffect } from 'react'
import { SideMenu } from './components/SideMenu'
import { SyncChip } from './components/SyncChip'
import { AppTitleProvider, useAppTitle } from './lib/AppTitleContext'
import { NavPrefsProvider, useNavPrefs } from './lib/NavPrefsContext'
import { ThemeProvider } from './lib/ThemeContext'
import { TripProvider, useTrip } from './lib/TripContext'
import { panelsFor } from './logic/navPrefs'
import { PeerSyncProvider } from './state/PeerSyncContext'
import { StateProvider } from './state/StateContext'
import { S } from './strings'
import { Checklist } from './views/Checklist'
import { Dashboard } from './views/Dashboard'
import { DayView } from './views/DayView'
import { Diary } from './views/Diary'
import { DiaryDay } from './views/DiaryDay'
import { Documents } from './views/Documents'
import { DocumentViewer } from './views/DocumentViewer'
import { Emergency } from './views/Emergency'
import { Hotels } from './views/Hotels'
import { Itinerary } from './views/Itinerary'
import { ItemDetail } from './views/ItemDetail'
import { Links } from './views/Links'
import { Settings } from './views/Settings'
import { TaskNew } from './views/TaskNew'
import { TicketViewer } from './views/TicketViewer'
import { TripConfigPage } from './views/TripConfigPage'

function Shell() {
  const trip = useTrip()
  const { prefs } = useNavPrefs()
  const { title } = useAppTitle()
  const bottomPanels = panelsFor(prefs, 'bottom')
  // the header name is a device setting; empty means "use the trip name"
  const appName = title.trim() || trip.trip.name

  useEffect(() => {
    document.title = appName
  }, [appName])

  return (
    <HashRouter>
      <header className="app-header">
        <Link to="/" className="app-title" dir="auto">
          {appName}
        </Link>
        <div className="header-actions">
          <SyncChip />
          <SideMenu />
        </div>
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
          <Route path="/checklist/new" element={<TaskNew />} />
          <Route path="/links" element={<Links />} />
          <Route path="/diary" element={<Diary />} />
          <Route path="/diary/:date" element={<DiaryDay />} />
          <Route path="/hotels" element={<Hotels />} />
          <Route path="/emergency" element={<Emergency />} />
          <Route path="/settings" element={<Settings />} />
          <Route
            path="/settings/install"
            element={<Settings openTopic="install" />}
          />
          <Route path="/settings/sync" element={<Settings openTopic="sync" />} />
          <Route path="/settings/hotel" element={<Settings openTopic="hotel" />} />
          <Route path="/settings/lock" element={<Settings openTopic="lock" />} />
          <Route
            path="/settings/permissions"
            element={<Settings openTopic="permissions" />}
          />
          {/* splat route: the per-day editor lives at /trip-config/day/<date>
              and must not remount the page (it holds unsaved edits) */}
          <Route path="/trip-config/*" element={<TripConfigPage />} />
          {/* pre-split bookmarks: trip config was a settings sub-tab, and
              the sync panel predates settings entirely */}
          <Route path="/settings/trip" element={<Navigate to="/trip-config" replace />} />
          <Route path="/sync" element={<Navigate to="/settings/sync" replace />} />
          <Route path="*" element={<Dashboard />} />
        </Routes>
      </main>
      {bottomPanels.length > 0 && (
        <nav className="bottom-nav">
          {bottomPanels.map((panel) => (
            <NavLink key={panel.id} to={panel.path} end={panel.path === '/'}>
              <span className="nav-icon">{panel.icon}</span>
              {S.panelName[panel.id]}
            </NavLink>
          ))}
        </nav>
      )}
    </HashRouter>
  )
}

export function App() {
  return (
    // theme is outermost so the loading/error screens are themed too
    <ThemeProvider>
      <TripProvider>
        <StateProvider>
          {/* above the router: a hotel-sync session must survive navigation */}
          <PeerSyncProvider>
            <NavPrefsProvider>
              <AppTitleProvider>
                <Shell />
              </AppTitleProvider>
            </NavPrefsProvider>
          </PeerSyncProvider>
        </StateProvider>
      </TripProvider>
    </ThemeProvider>
  )
}
