import type { PanelId, PanelPlacement } from './logic/navPrefs'
import type { EditArea } from './schema/trip'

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
  stateBootError: 'Could not open local storage on this device.',

  panelName: {
    home: 'Home',
    itinerary: 'Days',
    documents: 'Docs',
    checklist: 'Tasks',
    links: 'Links',
    diary: 'Diary',
    hotels: 'Hotels',
    emergency: 'SOS',
    settings: 'Settings',
    tripConfig: 'Trip config',
  } as Record<PanelId, string>,

  // side menu (the ⋮ drawer)
  sideMenuOpen: 'Open menu',
  sideMenuClose: 'Close menu',
  sideMenuTitle: 'Panels',
  sideMenuEmpty: 'All panels are in the bottom bar.',
  themeDarkMode: 'Dark mode',
  lockMenuLabel: 'Parental lock',
  lockMenuLocked: 'Locked — tap to unlock',
  lockMenuUnlocked: 'Unlocked — tap to lock',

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
  dashOfflineStrip:
    'Everything here works in airplane mode — itinerary, documents and tickets are stored on this device.',

  // home-screen trivia box ("Did you know?"), under the hero
  triviaKicker: 'Did you know?',
  triviaShuffle: 'Show another fun fact',

  // favorites (documents + links): icon quick links under the trivia box
  dashFavorites: 'Favorites',
  favMark: (title: string) => `Pin “${title}” to the home screen`,
  favUnmark: (title: string) => `Unpin “${title}” from the home screen`,

  // destination map (dashboard card)
  mapTitle: 'Trip map',
  mapHint: 'Tap a marker to jump to that day.',
  mapMarkerAria: (days: string, n: number) =>
    n === 1 ? `Day ${days}: 1 activity` : `Days ${days}: ${n} activities`,
  mapRemovePin: 'Remove pin',
  mapUnplaced: (n: number) =>
    n === 1
      ? '1 activity is not on the map yet:'
      : `${n} activities are not on the map yet:`,
  mapPlace: 'Place',
  mapPlacingHint: (title: string) => `Tap the map to place “${title}”`,
  mapPlacingCancel: 'Cancel',
  // "Location on map" section on an activity's item view
  placeSectionTitle: 'Location on map',
  placeNotOnMap: 'This activity is not on the trip map yet.',
  placeOpen: 'Place on map',
  mapOffMap: (n: number) =>
    n === 1
      ? '1 placed activity is outside this map — rebuild the trip to widen it.'
      : `${n} placed activities are outside this map — rebuild the trip to widen it.`,

  // itinerary
  itineraryTitle: 'Day by day',
  itineraryViewList: 'List',
  itineraryViewCalendar: 'Calendar',
  itineraryWeekdays: ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'],
  itineraryPeekEmpty: 'Nothing scheduled this day.',
  itineraryPeekMore: (n: number) => `+${n} more`,
  itineraryPeekOpenLabel: (title: string) => `Open day: ${title}`,
  dayNotFound: 'No such day in this trip.',
  dayNavDay: (n: number) => `Day ${n}`,
  dayNavPrevLabel: 'Previous day',
  dayNavNextLabel: 'Next day',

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
  itemEdit: 'Edit',
  linkedDocuments: 'Documents',
  itemTasksTitle: 'Tasks',
  itemLinksTitle: 'Links',
  itemLinksChoose: 'Choose links',
  itemLinksDone: 'Done',
  itemLinksNone: 'No links in this trip yet — add some in the Links panel.',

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
  docDownloadHint:
    'This file type opens in another app on your phone. It is bundled with the trip, so this works offline too.',
  docDownload: 'Open file',
  ticketBrightnessHint: 'Turn screen brightness up before scanning',
  ticketTapToClose: 'Tap anywhere to close',
  docUploadTitle: 'Add files',
  docUploadButton: 'Upload files',
  docUploadBusy: 'Uploading…',
  docUploadDone: (n: number) =>
    n === 1 ? 'File uploaded.' : `${n} files uploaded.`,
  docUploadError: (name: string) => `Could not upload “${name}”.`,
  docUploadFolder: 'Uploaded files are saved on the trip server in:',
  docUploadExplain:
    'Files land next to the bundled trip documents; they show up inside the app after the trip admin rebuilds.',
  docUploadDisabled:
    'The trip server has uploads switched off (it is not pointed at a trip package folder).',
  docUploadUnreachable:
    'The trip server is not reachable right now — uploads need it (usually home Wi-Fi).',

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
  checklistAddPlaceholder: 'Add a task…',
  checklistAdd: 'Add',
  checklistRemove: 'Remove',
  checklistAddedBy: (name: string) => `added by ${name}`,

  // full new-task form (opened from the Tasks view)
  taskNewTitle: 'New task',
  taskNewWhat: 'What needs doing?',
  taskNewPhase: 'When',
  taskNewRelated: 'Related to',
  taskNewGeneral: 'General — the whole trip',
  taskNewDayOption: (n: number, date: string, title: string) =>
    `Day ${n} · ${date} — ${title}`,
  taskNewActivity: 'Activity',
  taskNewWholeDay: 'The whole day',
  taskNewDue: 'Due date (optional)',
  taskNewOwner: 'For (optional)',
  taskNewOwnerPlaceholder: 'Family member…',
  taskNewSubmit: 'Add task',
  taskNewCancel: 'Cancel',

  // links
  linksTitle: 'Important links',
  linksEmpty: 'No links in this trip package.',
  linksHint: 'External links need an internet connection.',
  linksAddTitle: 'Add a link',
  linksAddTitlePlaceholder: 'Title…',
  linksAddUrlPlaceholder: 'https://…',
  linksAdd: 'Add',
  linksRemove: 'Remove',
  linksAddedBy: (name: string) => `added by ${name}`,
  linksAddLocked: 'Adding links is for parents.',
  linksAddUnlock: 'Unlock parent mode',
  linksInvalidUrl:
    'That URL cannot be opened — links must be http(s) or a maps deep link.',

  // hotels (overnight stays)
  hotelsTitle: 'Hotels',
  hotelsEmpty:
    'No hotels in this trip yet — add them under Trip config → Hotels.',
  hotelsEdit: 'Edit',
  hotelsEditLabel: (name: string) => `Edit ${name}`,
  hotelsNights: (n: number) => (n === 1 ? '1 night' : `${n} nights`),
  hotelsDays: (first: number, last: number) =>
    first === last ? `Day ${first}` : `Days ${first}–${last}`,
  hotelsAddress: 'Address',
  hotelsPrice: 'Price',
  hotelsPriceUnset: 'not filled in yet',
  hotelsWebsite: 'Website',
  hotelsBookingDoc: 'Booking confirmation',
  hotelsConfirmationLabel: 'Confirmation',
  hotelsConfirmation: (code: string) => `Confirmation ${code}`,
  hotelsCancelBy: (date: string) => `Last day to cancel free: ${date}`,
  hotelsCancelDone: 'cancellation deadline handled',
  stayInLabel: 'Staying tonight',
  hotelCancelTaskTitle: (name: string) =>
    `Hotel “${name}” — last day to cancel free of charge`,

  // emergency pack (the 🆘 panel)
  emergencyTitle: 'Emergency pack',
  emergencyEdit: 'Edit',
  emergencyOffline: 'Everything on this screen is stored on this device and works offline.',
  emergencyEmpty:
    'No emergency info in this trip yet — tap Edit to add emergency numbers, insurance, embassy and medical notes.',
  emergencyNumbersTitle: 'Emergency numbers',
  emergencyCallLabel: (label: string) => `Call ${label}`,
  emergencyStayTonight: 'Where we sleep tonight',
  emergencyStayNext: (date: string) => `Next hotel — check-in ${date}`,
  emergencyAllHotels: 'All hotels',
  emergencyInsuranceTitle: 'Travel insurance',
  emergencyPolicyNumber: (n: string) => `Policy ${n}`,
  emergencyInsurancePhone: '24h assistance line',
  emergencyInsuranceDoc: 'Policy document',
  emergencyEmbassyTitle: 'Embassy',
  emergencyWebsite: 'Website',
  emergencyMedicalTitle: 'Medical notes',

  // personal diary (per-day scrapbook canvas)
  diaryTitle: 'Trip diary',
  diaryPrivateHint:
    'Your personal scrapbook — one page per trip day. It lives only on this device and never syncs to the family.',
  diaryPageOpenLabel: (title: string) => `Open diary page: ${title}`,
  diaryPageEmptyHint: 'Empty page',
  diaryDayLabel: (n: number, date: string) => `Day ${n} · ${date}`,
  diaryBack: 'Diary',
  diaryNoSuchDay: 'No such day in this trip.',
  diaryPrevDay: 'Previous day',
  diaryNextDay: 'Next day',
  // editor tools
  diaryToolSelect: 'Move & arrange',
  diaryToolPen: 'Draw',
  diaryToolErase: 'Erase strokes',
  diaryToolText: 'Add text',
  diaryInsertSummary: 'Insert day summary',
  diaryAddPhotos: 'Add photos',
  diarySaveError:
    'Could not save the page on this device — the latest change may be lost. Check free storage space.',
  diaryUndo: 'Undo',
  diaryRedo: 'Redo',
  diaryDeleteElement: 'Remove',
  diaryLayerUp: 'Bring forward',
  diaryLayerDown: 'Send backward',
  diaryEditText: 'Edit text',
  diaryPenColor: (color: string) => `Ink ${color}`,
  diaryPenSize: (size: number) => `Pen size ${size}`,
  diaryTextSize: (size: string) => `Text size ${size}`,
  diaryTextPlaceholder: 'Write a memory…',
  diaryTextDone: 'Done',
  diaryTextHint: 'Tap the page where the text should go.',
  diaryPhotoError: (name: string) => `Could not add “${name}”.`,
  diaryBackground: 'Page background',
  diaryBgChoose: 'Photo…',
  diaryBgReplace: 'Replace photo',
  diaryBgGrayscale: 'Grayscale',
  diaryBgRemove: 'Remove',
  diaryZoomIn: 'Zoom in',
  diaryZoomOut: 'Zoom out',
  diaryZoomFit: 'Show whole page',
  diaryGridToggle: 'Alignment grid',
  diarySharePage: 'Share this page as a photo',
  diaryShareError: 'Could not build the page photo on this device.',
  // PDF export
  diaryExportPdf: 'Export PDF',
  diaryExporting: (done: number, total: number) =>
    `Rendering page ${done} of ${total}…`,
  diaryExportEmpty:
    'The diary is still empty — draw or add a photo on any day first.',
  diaryExportError: 'Could not build the PDF on this device.',
  diaryPdfTitle: (tripName: string) => `${tripName} — Trip diary`,
  diaryPdfKicker: 'Trip diary',
  diaryPdfFooter: 'Made with TripOn',
  // backup file (insurance against browser-storage eviction, device moves)
  diaryBackupTitle: 'Backup',
  diaryBackupExplain:
    'The diary is stored by the browser on this phone. Export a backup file once in a while (or before switching phones) — importing it merges pages back, newest wins.',
  diaryBackupExport: 'Backup file',
  diaryBackupImport: 'Restore backup',
  diaryBackupDone: (pages: number, images: number) =>
    `Merged ${pages} ${pages === 1 ? 'page' : 'pages'} and ${images} ${images === 1 ? 'photo' : 'photos'} ✓`,
  diaryBackupNothing: 'Nothing new — this diary already has everything from that file.',
  diaryBackupFailed: (reason: string) => `Restore failed: ${reason}`,
  diaryBackupWrongTrip: 'that file belongs to a different trip',

  // notes
  notesTitle: 'Notes',
  notesPlaceholder: 'Write a note…',
  notesAdd: 'Add note',
  notesEmpty: 'No notes yet.',
  notesDelete: 'Delete',
  notesEdit: 'Edit',
  notesSave: 'Save',
  notesCancel: 'Cancel',

  // settings
  settingsTitle: 'Settings',
  settingsDeviceSection: 'This device',
  settingsAppTitle: 'App name',
  settingsAppTitleHint:
    'Shown in the header on this device. Leave empty to use the trip name.',
  settingsAppTitleSaveError:
    'Could not save the app name on this device — it will reset next launch.',
  settingsSyncSection: 'Family sync',
  settingsPanelsSection: 'Panels & menus',
  settingsPanelsHint:
    'Choose where each panel lives: the bottom bar, the ⋮ side menu, or both.',
  settingsPanelsSaveError:
    'Could not save the menu layout on this device — it will reset next launch.',
  placement: {
    bottom: 'Bottom',
    side: 'Side',
    both: 'Both',
  } as Record<PanelPlacement, string>,
  settingsSyncToken: 'Sync token (optional)',
  settingsSyncTokenHint:
    'Only needed when the relay requires a shared secret. Leave empty otherwise.',
  settingsLockSection: 'Parental lock',
  settingsAboutSection: 'About this app',
  settingsAboutTrip: 'Trip package',
  settingsAboutSchema: 'Config schema version',
  settingsAboutDeviceId: 'Device ID',
  settingsAboutSource: 'Active config',
  settingsSourceBundled: 'Bundled with this build',
  settingsSourceOverride: (when: string) => `Edited on this device (${when})`,

  // install-on-this-phone panel
  settingsInstallSection: 'Install on this phone',
  installExplain:
    'Installed, the trip opens full-screen from its own icon and works with no internet. If your icon only opens a browser tab, one of the checks below is red.',
  installCheckSecure: 'Secure connection (HTTPS)',
  installCheckCert: 'Family certificate trusted',
  installCheckPrompt: 'Browser offers the install',
  installButton: 'Install the app',
  installStateInstalled:
    'You are using the installed app — nothing to do here.',
  installStateInstalledNow:
    'Installed! Open the new icon on your home screen.',
  installStateReady:
    'This phone is ready. Tap the button and confirm — the icon lands on your home screen and opens full-screen.',
  installStateInsecure:
    'This page was opened over plain HTTP, so the browser can only make a shortcut. Open the https:// app address instead (the server prints it on start).',
  installStateCertUntrusted:
    'This phone does not trust the family server certificate yet, so the browser downgrades the install to a plain shortcut. Do step 1 on the setup page below, then come back here.',
  installStateManual:
    'The browser did not offer an install prompt here. In Chrome open the ⋮ menu → “Add to Home screen” → choose Install — not “Create shortcut”. On iPhone: Share → “Add to Home Screen”.',
  installStateChecking: 'Checking this phone…',
  installOnboardingPage: 'Open the setup page',
  installDevNote:
    'Dev server — installing only works from the built app (./run.sh).',
  installBanner: 'Get the real app on this phone',
  installBannerHint: 'Full-screen, works in airplane mode — tap to set up',
  installBannerDismiss: 'Dismiss install hint',

  // trip config editor
  configTitle: 'Trip config',
  configExplain:
    'This is the trip.yaml this app was compiled from. Edits apply on this device only — to make them permanent (and to add new files), copy your changes back into the trip package and rebuild.',
  configOverrideBanner: (when: string) =>
    `This device is running an edited config, saved ${when}. The bundled config from the build is kept untouched.`,
  configOverrideInvalid:
    'The config saved on this device is no longer valid (probably after an app update), so the bundled config is being used instead. Fix it below and apply again, or reset.',
  configLoading: 'Loading config…',
  configLoadError: 'Could not load the trip config source.',
  configValid: (name: string, days: number, docs: number, tasks: number) =>
    `Valid — “${name}”: ${days} days, ${docs} documents, ${tasks} checklist items.`,
  configChecking: 'Checking…',
  configIssues: (n: number) =>
    n === 1 ? '1 problem to fix' : `${n} problems to fix`,
  configIssueLine: (line: number) => `line ${line}`,
  configApply: 'Apply on this device',
  configApplying: 'Applying…',
  configApplyNote: 'Applying restarts the app with the new config.',
  configReset: 'Reset to bundled config',
  configResetConfirm:
    'Discard the edited config and go back to the bundled one?',
  configLoadBundled: 'Load bundled copy into the editor',
  configSaveError: 'Could not save the config on this device.',

  // trip config form view
  configModeForm: 'Form',
  configModeYaml: 'YAML',
  configModeHint: 'Both views edit the same config — switch any time.',
  configFormSyntaxError:
    'The YAML has a syntax error, so the form view can’t show it. Switch to YAML to fix it.',
  configEditError: 'Could not apply this change — edit it in YAML mode instead.',
  configNotAMap: 'The config root must be a YAML mapping — edit it in YAML mode.',
  configComplexValue: 'This value has an unexpected shape — edit it in YAML mode.',
  configSection: {
    trip: 'Trip',
    days: 'Days',
    documents: 'Documents',
    hotels: 'Hotels',
    emergency: 'Emergency',
    checklist: 'Checklist',
    links: 'Links',
  } as Record<string, string>,
  configMembers: 'Family members',
  configBlockFallback: (n: number) => `Block ${n}`,
  configItemFallback: (n: number) => `Item ${n}`,
  configDayCounts: (blocks: number, items: number) =>
    `${blocks} ${blocks === 1 ? 'block' : 'blocks'} · ${items} ${items === 1 ? 'item' : 'items'}`,
  configDayNode: 'Day details',
  configBackToDays: 'All days',
  configDayNotFound:
    'This day is no longer in the config. Go back to the day list.',
  configTreeIssue: 'Has a validation issue',
  configAdd: (what: string) => `+ Add ${what}`,
  configAddName: {
    member: 'member',
    day: 'day',
    block: 'block',
    activity: 'activity',
    transfer: 'transfer',
    milestone: 'milestone',
    document: 'document',
    hotel: 'hotel',
    number: 'emergency number',
    task: 'task',
    link: 'link',
  } as Record<string, string>,
  configDuplicate: 'Duplicate',
  configRemove: 'Remove',
  configField: {
    id: 'ID',
    name: 'Name',
    startDate: 'Start date',
    endDate: 'End date',
    date: 'Date',
    title: 'Title',
    start: 'Starts at',
    end: 'Ends at',
    location: 'Location',
    navUrl: 'Navigation link',
    description: 'Description',
    bookingRequired: 'Booking required',
    cost: 'Cost',
    openingHours: 'Opening hours',
    familyNotes: 'Family notes',
    backupPlan: 'Backup plan',
    tags: 'Tags (comma-separated)',
    mode: 'Mode',
    from: 'From',
    to: 'To',
    confirmation: 'Confirmation code',
    notes: 'Notes',
    time: 'Time',
    tz: 'Time zone label',
    label: 'Label',
    category: 'Category',
    file: 'File (in trip package)',
    isTicket: 'Opens as full-screen ticket',
    'links.days': 'Show on days (dates, comma-separated)',
    'links.items': 'Linked itinerary items (ids, comma-separated)',
    phase: 'Phase',
    due: 'Due date',
    owner: 'Owner',
    url: 'Link (URL)',
    documentId: 'Linked document ID',
    itemId: 'Linked itinerary item ID',
    address: 'Address',
    checkIn: 'Check-in date',
    checkOut: 'Check-out date',
    price: 'Price',
    cancelBy: 'Free cancellation until',
    phone: 'Phone number',
    provider: 'Insurance provider',
    policyNumber: 'Policy number',
    medicalNotes: 'Medical notes (allergies, medication, blood types)',
  } as Record<string, string>,
  configEmergencyNumbers: 'Emergency numbers',
  configEmergencyInsurance: 'Travel insurance',
  configEmergencyEmbassy: 'Embassy',
  configEmergencyMedical: 'Medical',

  // parental lock (child control for trip editing)
  lockExplain:
    'Locks trip editing — the Trip config panel and the edit buttons on day screens — behind a drawn pattern so the kids can’t change the trip. The first family member to define a pattern becomes the parent. What stays editable while locked is chosen under Editing permissions.',
  lockNoneYet: 'No pattern is set on this trip yet.',
  lockDrawNew: 'Draw a new pattern:',
  lockDrawAgain: 'Draw the same pattern again to confirm:',
  lockDotsHint: (n: number) =>
    `Connect at least ${n} dots — drag across them or tap them in order.`,
  lockMismatch: 'The two patterns didn’t match — start again.',
  lockActive: 'A pattern lock is set on this trip — editing is locked on this device.',
  lockVerifyToManage: 'Draw the pattern to unlock editing for this app session.',
  lockUnlockedStatus:
    'Parent mode is unlocked on this device — trip editing is enabled until you lock it again or restart the app.',
  lockRelock: 'Lock again',
  lockWrong: 'Wrong pattern — try again.',
  lockChange: 'Set a new pattern',
  lockRemove: 'Remove the lock',
  lockRemoveConfirm:
    'Remove the parental lock? Anyone will be able to edit the trip config again, on every family device.',
  lockCancel: 'Cancel',
  lockClear: 'Clear',
  lockConfirm: 'Confirm',
  lockUnlock: 'Unlock',
  lockGateTitle: 'Trip editing is locked',
  lockGateHint:
    'Draw the parent pattern to unlock editing for this app session.',
  lockChecking: 'Checking whether this trip has a parental lock…',
  dayEdit: (n: number) => `Edit day ${n}`,
  dayTasksTitle: 'Tasks for this day',
  lockDevBypass:
    'Dev server: the parental lock is bypassed here so the trip config stays editable. The installed app still enforces it.',
  lockSyncNote:
    'Only a fingerprint of the pattern is stored — on this device, on the family sync relay, and back into trip.yaml so the next build keeps it.',

  // per-tab editing permissions (Settings → Editing permissions)
  settingsPermissionsSection: 'Editing permissions',
  permExplain:
    'While the parental lock is on, these switches choose what family members can still edit without drawing the pattern. Parent mode always has full editing.',
  permNoLock:
    'No parental lock is set, so everything is editable on every device. Set a pattern under Parental lock to make these switches count.',
  permLockedHint: 'Unlock parent mode to change these switches.',
  permUnlockLink: 'Unlock parent mode',
  permArea: {
    plan: 'Trip plan & config',
    checklist: 'Tasks',
    documents: 'Documents',
    links: 'Links',
    map: 'Map pins',
  } as Record<EditArea, string>,
  permAreaHint: {
    plan: 'The edit buttons on day screens and the Trip config panel.',
    checklist: 'Adding and removing tasks. Ticking stays open to everyone.',
    documents: 'Uploading files to the trip server.',
    links: 'Adding and removing links in the Links panel.',
    map: 'Placing and removing activity pins on the trip map.',
  } as Record<EditArea, string>,
  checklistAddLocked: 'Adding tasks is for parents.',
  docUploadLocked: 'Uploading files is for parents.',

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

  // hotel-mode sync (device-to-device, no relay)
  settingsHotelSection: 'Hotel sync',
  hotelFileTitle: 'Easy sync — no camera, no typing',
  hotelFileExplain:
    'Send your updates as a small file over anything on the share screen — WhatsApp, AirDrop, Quick Share or a file app. The other phone receives it and sends its own file back. Two sends and both phones match.',
  hotelExport: 'Send my updates',
  hotelImport: 'Receive updates',
  hotelImported: (n: number) =>
    n === 1 ? 'Merged 1 change ✓' : `Merged ${n} changes ✓`,
  hotelImportNothing: 'Nothing new — already up to date ✓',
  hotelImportFailed: (reason: string) => `Import failed: ${reason}`,
  hotelImportWrongTrip: 'that file belongs to a different trip',
  hotelStorageFailed: 'could not save the changes on this phone — try again',
  hotelExportFailed: 'Could not prepare the file — try again.',
  hotelSendBackHint:
    'Now tap “Send my updates” and pass the file back, so the other phone gets your changes too.',
  hotelLiveTitle: 'Advanced: live sync session',
  hotelExplain:
    'For a longer evening: one phone becomes the sync hub and the others join it once — after that, every change flows between them instantly. Pairing codes travel by QR scan, by shared file, or by paste. Changes still reach the home relay from every phone later.',
  hotelHotspotTip:
    'Hotel Wi-Fi often blocks phone-to-phone traffic. If joining fails, turn on the hub phone’s personal hotspot and connect the other phones to it.',
  hotelBecomeHub: 'Become sync hub',
  hotelStopHub: 'Stop hub',
  hotelJoinHub: 'Join a hub',
  hotelLeave: 'Leave',
  hotelHubShowQr:
    'Next device: open Hotel sync → Advanced → Join a hub. Tap “Share code as file” here and load it there — or scan this code.',
  hotelHubScanAnswer: 'Enter their reply code',
  hotelHubPreparing: 'Preparing pairing code…',
  hotelShareCode: 'Share code as file',
  hotelShareReply: 'Share reply as file',
  hotelPeers: 'Connected devices',
  hotelPeerConnecting: 'connecting…',
  hotelNoPeersYet: 'No devices connected yet.',
  hotelJoinScanOffer: 'Scan the code shown on the hub phone — or load / paste it below.',
  hotelJoinShowAnswer:
    'Almost there — hand this reply code back to the hub phone (scan, file or paste).',
  hotelConnected: 'Connected to the hub — changes now flow both ways.',
  hotelSas: (code: string) => `Family check code: ${code}`,
  hotelSasExplain: 'Both phones should show the same 4 digits.',
  hotelLost: 'Connection lost. Leave and re-join with a fresh code.',
  hotelReceived: (n: number) =>
    n === 1 ? '1 change received' : `${n} changes received`,
  hotelErrorBadCode: 'That code didn’t work — make sure it’s a fresh TripOn pairing code.',
  hotelErrorWrongTrip: 'That code belongs to a different trip.',
  hotelErrorNotFamily:
    'That code didn’t come from this family’s app — the other phone needs this trip installed from your home server.',
  hotelErrorConnection:
    'Could not connect. Try again — or use the hub phone’s hotspot, or the file transfer above.',
  hotelChipHub: (n: number) => `Hub · ${n}`,
  hotelChipJoined: 'Hub sync',

  // QR pairing widgets
  qrScanHint: 'Point the camera at the code',
  qrCameraUnavailable: 'No camera here — load the code file or paste the code instead.',
  qrLoadFile: 'Load code file',
  qrPasteLabel: 'No camera? Load the code file, or paste the code:',
  qrPastePlaceholder: 'TRIPON1:…',
  qrPasteSubmit: 'Use code',
  qrShowText: 'Show as text (to copy)',
  qrCancel: 'Cancel',

  timeAgo: {
    justNow: 'just now',
    minutes: (n: number) => `${n}m ago`,
    hours: (n: number) => `${n}h ago`,
    days: (n: number) => `${n}d ago`,
  },
}
