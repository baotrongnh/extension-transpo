import { Minus, Plus, RotateCcw, Settings, SlidersHorizontal } from 'lucide-react'
import { useState } from 'react'
import './popup.css'
import { clampSemitone, formatSemitone } from './shared/utils/pitch'

function App() {
  const [semitones, setSemitones] = useState(0)

  const changePitch = (delta: number) => {
    setSemitones((current) => clampSemitone(current + delta))
  }

  return (
    <main className="popup-shell">
      <header className="app-header">
        <div className="brand">
          <div className="brand-mark"><SlidersHorizontal size={18} /></div>
          <div>
            <h1>Transpo</h1>
            <p>Your Music, Your Key.</p>
          </div>
        </div>
        <button className="icon-button" type="button" aria-label="Open settings">
          <Settings size={17} />
        </button>
      </header>

      <section className="status-row" aria-label="Playback status">
        <span className="status-dot" />
        <span>Waiting for YouTube</span>
      </section>

      <section className="panel key-panel">
        <div className="section-heading">
          <span>Original Key</span>
          <span className="confidence">Not analyzed</span>
        </div>
        <div className="key-result">
          <strong>--</strong>
          <span>Awaiting audio</span>
        </div>
        <button className="analyze-button" type="button" disabled>
          Analyze key
        </button>
      </section>

      <section className="panel transpose-panel">
        <div className="section-heading">
          <span>Transpose</span>
          <button className="reset-button" type="button" onClick={() => setSemitones(0)}>
            <RotateCcw size={13} /> Reset
          </button>
        </div>

        <div className="semitone-controls">
          <button type="button" aria-label="Decrease pitch" onClick={() => changePitch(-1)}>
            <Minus size={18} />
          </button>
          <output>{formatSemitone(semitones)}</output>
          <button type="button" aria-label="Increase pitch" onClick={() => changePitch(1)}>
            <Plus size={18} />
          </button>
        </div>

        <input
          className="pitch-slider"
          type="range"
          min="-12"
          max="12"
          value={semitones}
          onChange={(event) => setSemitones(Number(event.target.value))}
          aria-label="Pitch adjustment"
        />
        <div className="range-labels"><span>-12</span><span>0</span><span>+12</span></div>

        <div className="key-change">
          <div><span>From</span><strong>--</strong></div>
          <div className="key-arrow">→</div>
          <div><span>To</span><strong>--</strong></div>
        </div>
      </section>

      <footer>
        <span>YouTube tab not detected</span>
        <span>v0.1.0</span>
      </footer>
    </main>
  )
}

export default App
