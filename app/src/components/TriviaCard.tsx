import { useState } from 'react'
import { pickDifferent, pickTrivia } from '../logic/trivia'
import { S } from '../strings'

/**
 * The "Did you know?" box under the hero: one random fun fact about the day's
 * place. A fresh fact is picked each time the app opens and whenever the trip
 * day rolls over (a change of `poolKey`) — but it stays put across the 30 s
 * clock ticks that re-render the dashboard, so the fact does not flicker. Tap
 * the shuffle button for another fact from the same pool.
 *
 * `poolKey` identifies the active pool (the day's date, or `'debug'`); picking
 * derived from it during render is the React "adjust state on prop change"
 * pattern, which avoids an effect re-running on every tick.
 */
export function TriviaCard({
  facts,
  poolKey,
}: {
  facts: readonly string[]
  poolKey: string
}) {
  const [pick, setPick] = useState(() => ({
    key: poolKey,
    fact: pickTrivia(facts),
  }))

  if (pick.key !== poolKey) {
    setPick({ key: poolKey, fact: pickTrivia(facts) })
    return null
  }
  if (!pick.fact) return null

  return (
    <div className="card trivia-card" data-testid="trivia">
      <div className="card-kicker">{S.triviaKicker}</div>
      <div className="trivia-row">
        <p className="trivia-fact" dir="auto" data-testid="trivia-fact">
          {pick.fact}
        </p>
        {facts.length > 1 && (
          <button
            type="button"
            className="trivia-shuffle"
            aria-label={S.triviaShuffle}
            title={S.triviaShuffle}
            onClick={() =>
              setPick({ key: poolKey, fact: pickDifferent(facts, pick.fact) })
            }
          >
            🔀
          </button>
        )}
      </div>
    </div>
  )
}
