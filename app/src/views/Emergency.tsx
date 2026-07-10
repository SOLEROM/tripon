import { Link } from 'react-router-dom'
import { useNow } from '../lib/now'
import { useTrip } from '../lib/TripContext'
import { formatDateShort, localDateOf } from '../logic/datetime'
import { emergencyStay, telHref } from '../logic/emergency'
import { useAppState } from '../state/StateContext'
import { S } from '../strings'

/** Emergency pack — the one screen for a bad moment, fully offline: dialable
 *  emergency numbers, where the family sleeps tonight (derived from hotels:),
 *  travel insurance with its policy document, the embassy and medical notes.
 *  Everything is package data (trip.emergency) edited like the rest of the
 *  plan through the trip-config editor (the ✏️ lands on its section). */
export function Emergency() {
  const trip = useTrip()
  const { canEditArea } = useAppState()
  const now = useNow()
  const info = trip.emergency
  const stay = emergencyStay(trip.hotels, localDateOf(now))
  const numbers = info?.numbers ?? []
  const insurance = info?.insurance
  const embassy = info?.embassy
  const insuranceDoc = insurance?.documentId
    ? trip.documents.find((d) => d.id === insurance.documentId)
    : undefined
  const empty =
    numbers.length === 0 && !insurance && !embassy && !info?.medicalNotes

  return (
    <div data-testid="emergency">
      <div className="view-head">
        <h1>{S.emergencyTitle}</h1>
        <Link
          to="/trip-config?section=emergency"
          className="list-toggle"
          data-testid="emergency-edit"
        >
          {canEditArea('plan') ? '✏️' : '🔒'} {S.emergencyEdit}
        </Link>
      </div>
      {empty && !stay && <p className="muted">{S.emergencyEmpty}</p>}

      {numbers.length > 0 && (
        <section className="card emergency-card">
          <h2>{S.emergencyNumbersTitle}</h2>
          {numbers.map((n, i) => (
            <PhoneRow
              key={`${n.label}-${i}`}
              label={n.label}
              phone={n.phone}
              notes={n.notes}
            />
          ))}
        </section>
      )}

      {stay && (
        <section className="card emergency-card" data-testid="emergency-stay">
          <h2>
            {stay.tonight
              ? S.emergencyStayTonight
              : S.emergencyStayNext(formatDateShort(stay.hotel.checkIn))}
          </h2>
          <p className="emergency-strong" dir="auto">
            🏨 {stay.hotel.name}
          </p>
          {stay.hotel.address && <p dir="auto">📍 {stay.hotel.address}</p>}
          {stay.hotel.confirmation && (
            <p className="muted" dir="auto">
              {S.hotelsConfirmation(stay.hotel.confirmation)}
            </p>
          )}
          <div className="check-links">
            <Link to="/hotels">{S.emergencyAllHotels}</Link>
          </div>
        </section>
      )}

      {insurance && (
        <section className="card emergency-card" data-testid="emergency-insurance">
          <h2>{S.emergencyInsuranceTitle}</h2>
          {insurance.provider && (
            <p className="emergency-strong" dir="auto">
              {insurance.provider}
            </p>
          )}
          {insurance.policyNumber && (
            <p dir="auto">{S.emergencyPolicyNumber(insurance.policyNumber)}</p>
          )}
          {insurance.phone && (
            <PhoneRow label={S.emergencyInsurancePhone} phone={insurance.phone} />
          )}
          {insurance.notes && <p dir="auto">{insurance.notes}</p>}
          {insuranceDoc && (
            <div className="check-links">
              <Link to={`/documents/${insuranceDoc.id}`}>
                {S.emergencyInsuranceDoc}
              </Link>
            </div>
          )}
        </section>
      )}

      {embassy && (
        <section className="card emergency-card" data-testid="emergency-embassy">
          <h2>{S.emergencyEmbassyTitle}</h2>
          {embassy.name && (
            <p className="emergency-strong" dir="auto">
              {embassy.name}
            </p>
          )}
          {embassy.address && <p dir="auto">📍 {embassy.address}</p>}
          {embassy.phone && <PhoneRow label={S.emergencyEmbassyTitle} phone={embassy.phone} />}
          {embassy.notes && <p dir="auto">{embassy.notes}</p>}
          {embassy.url && (
            <div className="check-links">
              <a href={embassy.url} target="_blank" rel="noopener noreferrer">
                {S.emergencyWebsite} ↗
              </a>
            </div>
          )}
        </section>
      )}

      {info?.medicalNotes && (
        <section className="card emergency-card" data-testid="emergency-medical">
          <h2>{S.emergencyMedicalTitle}</h2>
          <p className="emergency-medical" dir="auto">
            {info.medicalNotes}
          </p>
        </section>
      )}

      <p className="muted emergency-offline-note">{S.emergencyOffline}</p>
    </div>
  )
}

/** One number, as a big dialable button — or the same row unlinked when the
 *  text holds nothing dialable ("ask reception"). */
function PhoneRow({
  label,
  phone,
  notes,
}: {
  label: string
  phone: string
  notes?: string
}) {
  const href = telHref(phone)
  const body = (
    <>
      <span className="emergency-call-label" dir="auto">
        {label}
      </span>
      <span className="emergency-call-number" dir="ltr">
        {phone}
      </span>
    </>
  )
  return (
    <div className="emergency-number">
      {href ? (
        <a
          className="emergency-call"
          href={href}
          aria-label={S.emergencyCallLabel(label)}
        >
          📞 {body}
        </a>
      ) : (
        <div className="emergency-call static">{body}</div>
      )}
      {notes && (
        <p className="muted emergency-number-notes" dir="auto">
          {notes}
        </p>
      )}
    </div>
  )
}
