import { CircleAlert, Code2, MessageCircle, Minus, Plus, RotateCcw, Settings } from 'lucide-react'
import { useEffect, useState } from 'react'
import './popup.css'
import contactLinks from './contact-links.json'
import { clampSemitone, formatSemitone } from './shared/utils/pitch'
import type { CaptureMessage, CaptureStatus, DetectedKey, KeyAnalysisStatus, KeyCheckpoint } from './shared/types/messages'
import { transposeKey } from './shared/utils/key'

function App() {
  const [semitones, setSemitones] = useState(0)
  const [captureStatus, setCaptureStatus] = useState<CaptureStatus>('idle')
  const [captureMessage, setCaptureMessage] = useState('Waiting for YouTube')
  const [pitchEnabled, setPitchEnabled] = useState(true)
  const [detectedKey, setDetectedKey] = useState<DetectedKey | null>(null)
  const [keyAnalysisStatus, setKeyAnalysisStatus] = useState<KeyAnalysisStatus>('idle')
  const [keyProgress, setKeyProgress] = useState(0)
  const [showCandidates, setShowCandidates] = useState(false)
  const [keyCheckpoint, setKeyCheckpoint] = useState<KeyCheckpoint | null>(null)
  const [youtubeVideoId, setYoutubeVideoId] = useState<string | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)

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
      if (message.type === 'KEY_RESULT') {
        setDetectedKey(message.result)
        setShowCandidates(false)
        setKeyCheckpoint(message.result.checkpoint ?? null)
        setKeyAnalysisStatus(message.result.checkpoint === 'final' ? 'complete' : 'analyzing')
        setKeyProgress(message.result.checkpoint === 'preliminary'
          ? 20
          : message.result.checkpoint === 'stable'
            ? 45
            : 90)
        return
      }

      if (message.type === 'YOUTUBE_TRACK_CHANGE') {
        setYoutubeVideoId(message.videoId)
        setDetectedKey(null)
        setShowCandidates(false)
        setKeyCheckpoint(null)
        setKeyAnalysisStatus('idle')
        setKeyProgress(0)
        setCaptureMessage(message.title || 'YouTube video detected')
        return
      }

      if (message.type === 'KEY_ANALYSIS_STATUS') {
        setKeyAnalysisStatus(message.status)
        setKeyProgress(message.progress)
        return
      }

      if (message.type !== 'CAPTURE_STATUS') return

      setCaptureStatus(message.status)
      if (message.status === 'capturing') setCaptureMessage('Capturing YouTube audio')
      if (message.status === 'starting') setCaptureMessage('Starting audio capture')
      if (message.status === 'idle') setCaptureMessage('Waiting for YouTube')
      if (message.status === 'error') setCaptureMessage(message.message || 'Capture unavailable')
    }

    chrome.runtime.onMessage.addListener(handleMessage)
    void chrome.tabs.query({ active: true, currentWindow: true }).then(([tab]) => {
      if (tab?.id && tab.url?.startsWith('https://www.youtube.com/watch')) {
        const videoId = new URL(tab.url).searchParams.get('v')
        setYoutubeVideoId(videoId)
        setCaptureMessage('YouTube video detected')
      } else {
        setYoutubeVideoId(null)
      }
    })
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
    setSemitones(0)
    void chrome.storage.local.set({ pitch: { semitones: 0, enabled: pitchEnabled } })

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

  const cancelKeyAnalysis = async () => {
    setKeyAnalysisStatus('idle')
    setKeyProgress(0)
    setKeyCheckpoint(null)
    setDetectedKey(null)
    await chrome.runtime.sendMessage({ type: 'KEY_ANALYSIS_CANCEL' } satisfies CaptureMessage)
  }

  const analyzeKey = async () => {
    if (captureStatus !== 'capturing') return
    setKeyAnalysisStatus('analyzing')
    setKeyProgress(0)
    setShowCandidates(false)
    setKeyCheckpoint(null)
    setDetectedKey(null)
    await chrome.runtime.sendMessage({ type: 'KEY_ANALYZE' } satisfies CaptureMessage)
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
    setSemitones(0)
    void chrome.storage.local.set({ pitch: { semitones: 0, enabled: pitchEnabled } })
    setDetectedKey(null)
    setShowCandidates(false)
    setKeyCheckpoint(null)
    setKeyAnalysisStatus('idle')
    setKeyProgress(0)
    setShowCandidates(false)
  }

  return (
    <main className="popup-shell">
      <header className="app-header">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none">
              <path d="M8 3v7.5a4 4 0 0 0 8 0V3M12 14.5V20" />
              <circle cx="12" cy="21" r="1" />
              <path d="M5.5 6v4.5a6.5 6.5 0 0 0 1.1 3.6M18.5 6v4.5a6.5 6.5 0 0 1-1.1 3.6" />
            </svg>
          </div>
          <div className="brand-copy">
            <div className="brand-name-row">
              <h1>Transpo</h1>
              <span className="brand-credit"><span>by</span><strong>NHBT</strong></span>
            </div>
            <p>YOUR MUSIC, YOUR KEY.</p>
          </div>
        </div>
        <button
          className="icon-button"
          type="button"
          aria-label={settingsOpen ? 'Close settings' : 'Open settings'}
          aria-expanded={settingsOpen}
          onClick={() => setSettingsOpen((open) => !open)}
        >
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

      {settingsOpen ? (
        <section className="panel settings-panel">
          <div className="settings-heading">
            <h2>Contact</h2>
            <span>Transpo</span>
          </div>
          <div className="contact-links">
            {[
              { label: 'GitHub', href: contactLinks.github, Icon: Code2 },
              { label: 'Facebook', href: contactLinks.facebook, Icon: MessageCircle },
            ].map(({ label, href, Icon }) => href ? (
              <a className="contact-link" href={href} key={label} target="_blank" rel="noreferrer">
                <Icon size={16} />
                <span>{label}</span>
                <span className="contact-link-action">Open</span>
              </a>
            ) : (
              <div className="contact-link contact-link-disabled" key={label} aria-disabled="true">
                <Icon size={16} />
                <span>{label}</span>
                <span className="contact-link-action">Not set</span>
              </div>
            ))}
          </div>
        </section>
      ) : (
        <>
          <section className="panel key-panel">
            <div className="section-heading">
              <span>Original Key</span>
              {keyAnalysisStatus !== 'analyzing' && (
                <span className="confidence">
                  {detectedKey
                    ? `${detectedKey.confidence.level} · ${detectedKey.confidence.score}% · ${keyCheckpoint === 'final' ? 'final' : keyCheckpoint === 'stable' ? 'stable 45s' : 'update 20s'}`
                    : 'Not analyzed'}
                </span>
              )}
            </div>
            <div className="key-result">
              <strong>{detectedKey?.root ?? '--'}</strong>
              <span>{detectedKey?.mode ? `${detectedKey.mode[0].toUpperCase()}${detectedKey.mode.slice(1)} key` : 'Awaiting audio'}</span>
            </div>
            {detectedKey?.detectedKey && detectedKey.candidates.length > 1 && (
              <button
                className="show-candidates-button"
                type="button"
                onClick={() => setShowCandidates((visible) => !visible)}
              >
                {showCandidates ? 'Show less' : 'Show more'}
              </button>
            )}
            {showCandidates && detectedKey?.detectedKey && detectedKey.candidates.length > 0 && (
              <div className="candidate-list">
                {detectedKey.candidates.slice(0, 5).map((candidate) => (
                  <div className="candidate-row" key={candidate.key}>
                    <span>{candidate.key}</span>
                    <span>{Math.round(candidate.profileScore * 100)}%</span>
                  </div>
                ))}
              </div>
            )}
            {keyAnalysisStatus === 'analyzing' ? (
              <div className="analysis-progress">
                <div className="analysis-progress-row">
                  <span>Listening for key</span>
                  <strong>{Math.max(0, 45 - Math.round(keyProgress * 45 / 100))}s</strong>
                </div>
                <div className="analysis-progress-track">
                  <span style={{ width: `${Math.min(100, keyProgress)}%` }} />
                </div>
                <button className="cancel-analysis-button" type="button" onClick={() => void cancelKeyAnalysis()}>
                  Stop analysis
                </button>
              </div>
            ) : (
              <div className="analyze-action">
                <button
                  className="analyze-button"
                  type="button"
                  disabled={captureStatus !== 'capturing'}
                  onClick={() => void analyzeKey()}
                >
                  Analyze key again
                </button>
                <span
                  className="analysis-warning"
                  role="note"
                  tabIndex={0}
                  aria-label="This feature is in development. Results may be inaccurate depending on the complexity of the music."
                  data-tooltip="This feature is in development. Results may be inaccurate depending on the complexity of the music."
                >
                  <CircleAlert size={15} />
                </span>
              </div>
            )}
          </section>

          <section className="panel transpose-panel">
            <div className="section-heading transpose-heading">
              <div className="transpose-actions">
                <label className="pitch-toggle">
                  <span className="pitch-toggle-label">Transpose</span>
                  <input
                    type="checkbox"
                    role="switch"
                    aria-label="Enable transpose"
                    checked={pitchEnabled}
                    disabled={captureStatus !== 'capturing'}
                    onChange={(event) => {
                      const enabled = event.target.checked
                      setPitchEnabled(enabled)
                      void sendPitch(semitones, enabled)
                    }}
                  />
                  <span className="pitch-switch" aria-hidden="true" />
                </label>
              </div>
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
              <div><span>From</span><strong>{detectedKey?.detectedKey ?? '--'}</strong></div>
              <div className="key-arrow">→</div>
              <div><span>To</span><strong>{detectedKey?.root && detectedKey.mode ? transposeKey(detectedKey.root, detectedKey.mode, semitones) : '--'}</strong></div>
            </div>
          </section>
        </>
      )}

      <footer>
        <span>{youtubeVideoId ? 'YouTube tab detected' : 'YouTube tab not detected'}</span>
        <span>v0.1.0</span>
      </footer>
    </main>
  )
}

export default App
