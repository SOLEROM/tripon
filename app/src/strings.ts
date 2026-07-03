/**
 * All UI strings live here (decision #7): English UI now, single file to swap
 * for Hebrew/RTL in stage 6+. Trip *content* is free-form and rendered with
 * dir="auto" wherever it appears.
 */
export const S = {
  appName: 'TripOn',
  loading: 'Loading trip…',
  loadError: 'Could not load the trip data.',
  loadErrorHint: 'If you are the trip admin: check the compile output for schema errors.',

  navHome: 'Home',
  navItinerary: 'Days',
  navDocuments: 'Docs',
  navChecklist: 'Tasks',
  navLinks: 'Links',

  // dashboard
  dashTripStartsIn: (n: number) =>
    n === 1 ? 'Trip starts tomorrow!' : `Trip starts in ${n} days`,
  dashTripStartsToday: 'The trip starts today!',
  dashTripOver: 'Trip completed — welcome home!',
  dashTripOverHint: 'The itinerary, documents and notes stay available offline.',
  dashDayOf: (n: number, total: number) => `Day ${n} of ${total}`,
  dashNextActivity: 'Next up',
  dashNextLeg: 'Next travel leg',
  dashLegInProgress: 'In progress',
  dashNothingLeftToday: 'Nothing else scheduled. Enjoy!',
  dashNoUpcoming: 'No upcoming scheduled items.',
  dashTodayDocs: 'Documents for today',
  dashChecklistOpen: (n: number) =>
    n === 1 ? '1 thing left to do' : `${n} things left to do`,
  dashChecklistDueToday: (n: number) => `${n} due by today`,
  dashChecklistAllDone: 'All tasks done',
  dashQuickActions: 'Quick actions',

  // itinerary
  itineraryTitle: 'Day by day',
  dayNotFound: 'No such day in this trip.',

  // item detail
  itemNotFound: 'No such itinerary item.',
  transferFrom: 'From',
  transferTo: 'To',
  transferDeparture: 'Departure',
  transferArrival: 'Arrival',
  transferArriveBy: 'Arrive by',
  transferConfirmation: 'Confirmation',
  transferTimeline: 'Time to leave',
  activityLocation: 'Location',
  activityOpeningHours: 'Opening hours',
  activityCost: 'Cost',
  activityBookingRequired: 'Booking required',
  activityFamilyNotes: 'Family notes',
  activityBackupPlan: 'Backup plan',
  openNavigation: 'Navigate',
  linkedDocuments: 'Documents',

  // documents
  documentsTitle: 'Documents',
  documentsEmpty: 'No documents bundled with this trip.',
  docOpenTicket: 'Open full-screen ticket',
  docCategory: {
    flights: 'Flights',
    transport: 'Transport',
    hotels: 'Hotels',
    'car-rental': 'Car rental',
    attractions: 'Attractions',
    restaurants: 'Restaurants',
    insurance: 'Insurance',
    medical: 'Medical & emergency',
    maps: 'Maps',
    tickets: 'Tickets & QR',
    general: 'General',
  } as Record<string, string>,
  docNotFound: 'No such document.',
  ticketBrightnessHint: 'Turn screen brightness up before scanning',
  ticketTapToClose: 'Tap anywhere to close',

  // checklist
  checklistTitle: 'Checklist',
  checklistBefore: 'Before the trip',
  checklistDuring: 'During the trip',
  checklistEmpty: 'No checklist in this trip package.',
  checklistDue: (d: string) => `due ${d}`,
  checklistOwner: (o: string) => `for ${o}`,
  checklistBlocked: 'Blocked',
  checklistBlock: 'Block',
  checklistUnblock: 'Unblock',
  checklistJumpToItem: 'Open itinerary item',
  checklistJumpToDoc: 'Open document',
  checklistOpenLink: 'Open link',

  // links
  linksTitle: 'Important links',
  linksEmpty: 'No links in this trip package.',
  linksHint: 'External links need an internet connection.',

  // notes
  notesTitle: 'Notes',
  notesPlaceholder: 'Write a note…',
  notesAdd: 'Add note',
  notesEmpty: 'No notes yet.',
  notesDelete: 'Delete',
  notesEdit: 'Edit',
  notesSave: 'Save',
  notesCancel: 'Cancel',

  // sync
  syncTitle: 'Sync',
  syncDeviceName: 'This device’s name',
  syncRelayUrl: 'Relay address',
  syncNow: 'Sync now',
  syncing: 'Syncing…',
  syncNever: 'Not synced yet',
  syncLast: (ago: string) => `Last synced ${ago}`,
  syncPending: (n: number) =>
    n === 1 ? '1 change pending' : `${n} changes pending`,
  syncUpToDate: 'All changes synced',
  syncError: 'Sync failed — will retry when the relay is reachable.',
  syncExplain:
    'Sync shares checklist ticks and notes between family devices through the home relay. Everything keeps working offline; changes queue up until the relay is reachable.',

  timeAgo: {
    justNow: 'just now',
    minutes: (n: number) => `${n}m ago`,
    hours: (n: number) => `${n}h ago`,
    days: (n: number) => `${n}d ago`,
  },
}
