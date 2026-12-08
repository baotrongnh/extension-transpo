import { Minus, Plus, RotateCcw, Settings, SlidersHorizontal } from 'lucide-react'
import { useEffect, useState } from 'react'
import './popup.css'
import { clampSemitone, formatSemitone } from './shared/utils/pitch'
import type { CaptureMessage, CaptureStatus } from './shared/types/messages'

function App() {
  const [semitones, setSemitones] = useState(0)
  const [captureStatus, setCaptureStatus] = useState<CaptureStatus>('idle')
  const [captureMessage, setCaptureMessage] = useState('Waiting for YouTube')
  const [pitchEnabled, setPitchEnabled] = useState(true)

  const changePitch = (delta: number) => {
    setSemitones((current) => {
      const next = clampSemitone(current + delta)
      void sendPitch(next, pitchEnabled)
      return next
    })
  }

  const sendPitch = async (nextSemitones: number, enabled: boolean) => {
    await chrome.storage.local.set({ pitch: { semitones: nextSemitones, enabled } })
    if (captureStatus !== 'capturing') return
    await chrome.runtime.sendMessage({
      type: 'PITCH_SET',
      semitones: nextSemitones,
      enabled,
    } satisfies CaptureMessage)
  }

  useEffect(() => {
    const handleMessage = (message: CaptureMessage) => {
      if (message.type !== 'CAPTURE_STATUS') return

      setCaptureStatus(message.status)
      if (message.status === 'capturing') setCaptureMessage('Capturing YouTube audio')
      if (message.status === 'starting') setCaptureMessage('Starting audio capture')
      if (message.status === 'idle') setCaptureMessage('Waiting for YouTube')
      if (message.status === 'error') setCaptureMessage(message.message || 'Capture unavailable')
    }

    chrome.runtime.onMessage.addListener(handleMessage)
    void chrome.storage.local.get(['youtubeTrack', 'pitch']).then((result) => {
      const track = result.youtubeTrack as { title?: string } | undefined
      const pitch = result.pitch as { semitones?: number; enabled?: boolean } | undefined
      if (track?.title) setCaptureMessage(track.title)
      if (pitch) {
        const savedSemitones = clampSemitone(pitch.semitones ?? 0)
        const savedEnabled = pitch.enabled ?? true
        setSemitones(savedSemitones)
        setPitchEnabled(savedEnabled)
      }
    })

    void chrome.runtime.sendMessage({ type: 'GET_CAPTURE_STATUS' } satisfies CaptureMessage)
      .then((result: { status?: CaptureStatus; message?: string } | undefined) => {
        if (!result?.status) return
        setCaptureStatus(result.status)
        if (result.status === 'capturing') setCaptureMessage(result.message || 'Capturing YouTube audio')
        if (result.status === 'starting') setCaptureMessage(result.message || 'Starting audio capture')
        if (result.status === 'idle') setCaptureMessage('Waiting for YouTube')
        if (result.status === 'error') setCaptureMessage(result.message || 'Capture unavailable')
      })

    return () => chrome.runtime.onMessage.removeListener(handleMessage)
  }, [])

  const startCapture = async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
    if (!tab?.id || !tab.url?.startsWith('https://www.youtube.com/watch')) {
      setCaptureStatus('error')
      setCaptureMessage('Open a YouTube watch page first')
      return
    }

    setCaptureStatus('starting')
    setCaptureMessage('Stopping previous capture')

    await chrome.runtime.sendMessage({
      type: 'CAPTURE_STOP',
      tabId: tab.id,
    } satisfies CaptureMessage).catch(() => undefined)

    setCaptureMessage('Starting audio capture')

    await new Promise<void>((resolve) => window.setTimeout(resolve, 500))

    const requestStreamId = async (attempt: number): Promise<string> => {
      return new Promise<string>((resolve, reject) => {
        chrome.tabCapture.getMediaStreamId({ targetTabId: tab.id! }, (streamId) => {
          const error = chrome.runtime.lastError
          if (error || !streamId) {
            const message = error?.message || 'Unable to obtain a tab audio stream.'
            if (attempt < 8 && message.toLowerCase().includes('active stream')) {
              window.setTimeout(() => {
                void requestStreamId(attempt + 1).then(resolve, reject)
              }, 250)
              return
            }
            reject(new Error(message))
            return
          }
          resolve(streamId)
        })
      })
    }

    await requestStreamId(1).then(async (streamId) => {
      await chrome.runtime.sendMessage({
        type: 'CAPTURE_START',
        tabId: tab.id!,
        streamId,
      } satisfies CaptureMessage)
    }).catch((error: unknown) => {
      setCaptureStatus('error')
      setCaptureMessage(error instanceof Error ? error.message : 'Capture unavailable')
    })
  }

  const stopCapture = async () => {
    setCaptureStatus('starting')
    setCaptureMessage('Stopping audio capture')

    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
    if (tab?.id) {
      const stopRequest = chrome.runtime.sendMessage({
        type: 'CAPTURE_STOP',
        tabId: tab.id,
      } satisfies CaptureMessage)

      await stopRequest.catch(() => undefined)
    }

    setCaptureStatus('idle')
    setCaptureMessage('Capture stopped')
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
        <span className={`status-dot status-${captureStatus}`} />
        <span title={captureMessage}>{captureMessage}</span>
      </section>

      <button
        className="capture-button"
        type="button"
        onClick={captureStatus === 'capturing' ? () => void stopCapture() : () => void startCapture()}
        disabled={captureStatus === 'starting'}
      >
        {captureStatus === 'capturing' ? 'Stop capture' : 'Enable YouTube audio'}
      </button>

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
          <label className="pitch-toggle">
            <input
              type="checkbox"
              checked={pitchEnabled}
              disabled={captureStatus !== 'capturing'}
              onChange={(event) => {
                const enabled = event.target.checked
                setPitchEnabled(enabled)
                void sendPitch(semitones, enabled)
              }}
            />
            <span>{pitchEnabled ? 'On' : 'Off'}</span>
          </label>
          <button className="reset-button" type="button" disabled={captureStatus !== 'capturing'} onClick={() => {
            setSemitones(0)
            void sendPitch(0, pitchEnabled)
          }}>
            <RotateCcw size={13} /> Reset
          </button>
        </div>

        <div className="semitone-controls">
          <button type="button" aria-label="Decrease pitch" disabled={captureStatus !== 'capturing'} onClick={() => changePitch(-1)}>
            <Minus size={18} />
          </button>
          <output>{formatSemitone(semitones)}</output>
          <button type="button" aria-label="Increase pitch" disabled={captureStatus !== 'capturing'} onClick={() => changePitch(1)}>
            <Plus size={18} />
          </button>
        </div>

        <input
          className="pitch-slider"
          type="range"
          min="-12"
          max="12"
          value={semitones}
          disabled={captureStatus !== 'capturing'}
          onChange={(event) => {
            const next = clampSemitone(Number(event.target.value))
            setSemitones(next)
            void sendPitch(next, pitchEnabled)
          }}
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
