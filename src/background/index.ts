import type { CaptureMessage, CaptureStatus } from '../shared/types/messages'

let status: CaptureStatus = 'idle'
let statusMessage = ''
let capturedTabId: number | null = null
let previousMutedState: boolean | null = null
let stopPromise: Promise<void> = Promise.resolve()

async function saveSession() {
     await chrome.storage.session.set({
          transpoCapture: {
               status,
               statusMessage,
               capturedTabId,
               previousMutedState,
          },
     })
}

const sessionReady = chrome.storage.session.get('transpoCapture').then((result) => {
     const session = result.transpoCapture as {
          status?: CaptureStatus
          statusMessage?: string
          capturedTabId?: number | null
          previousMutedState?: boolean | null
     } | undefined

     if (!session) return
     status = session.status ?? 'idle'
     statusMessage = session.statusMessage ?? ''
     capturedTabId = session.capturedTabId ?? null
     previousMutedState = session.previousMutedState ?? null
}).catch(() => undefined)

async function ensureOffscreenDocument() {
     const existing = await chrome.offscreen.hasDocument()
     if (existing) return

     await chrome.offscreen.createDocument({
          url: 'src/offscreen/index.html',
          reasons: ['AUDIO_PLAYBACK'],
          justification: 'Capture and process YouTube tab audio through a persistent Web Audio pipeline.',
     })
}

async function startCapture(tabId: number, streamId: string) {
     status = 'starting'
     statusMessage = ''

     if (capturedTabId !== null && capturedTabId !== tabId) {
          await stopCapture()
     }

     await ensureOffscreenDocument()

     if (capturedTabId !== tabId) {
          const tab = await chrome.tabs.get(tabId)
          previousMutedState = tab.mutedInfo?.muted ?? false
     }

     capturedTabId = tabId
     await chrome.tabs.update(tabId, { muted: true })
     await saveSession()

     await chrome.runtime.sendMessage({
          type: 'CAPTURE_START',
          tabId,
          streamId,
     } satisfies CaptureMessage)
}

async function restoreCapturedTab() {
     if (capturedTabId === null) return

     await chrome.tabs.update(capturedTabId, { muted: previousMutedState ?? false })
     capturedTabId = null
     previousMutedState = null
}

async function stopCapture() {
     await chrome.runtime.sendMessage({ type: 'CAPTURE_STOP', tabId: capturedTabId ?? -1 } satisfies CaptureMessage).catch(() => undefined)
     await restoreCapturedTab()

     if (await chrome.offscreen.hasDocument()) {
          await chrome.offscreen.closeDocument()
     }

     for (let attempt = 0; attempt < 10 && await chrome.offscreen.hasDocument(); attempt += 1) {
          await new Promise<void>((resolve) => window.setTimeout(resolve, 50))
     }

     capturedTabId = null
     previousMutedState = null
     status = 'idle'
     statusMessage = ''
     await saveSession()
}

chrome.runtime.onMessage.addListener((message: CaptureMessage, _sender, sendResponse) => {
     if (message.type === 'GET_CAPTURE_STATUS') {
          void sessionReady.then(() => sendResponse({ status, message: statusMessage }))
          return true
     }

     if (message.type === 'CAPTURE_START') {
          void startCapture(message.tabId, message.streamId).catch(async (error: unknown) => {
               status = 'error'
               statusMessage = error instanceof Error ? error.message : 'Capture unavailable'
               await restoreCapturedTab()
               await saveSession()
          })
          sendResponse({ ok: true })
          return false
     }

     if (message.type === 'CAPTURE_STOP') {
          stopPromise = stopPromise.catch(() => undefined).then(() => stopCapture())
          void stopPromise
               .then(() => sendResponse({ ok: true }))
               .catch(() => sendResponse({ ok: false }))
          return true
     }

     if (message.type === 'CAPTURE_STATUS') {
          status = message.status
          statusMessage = message.message ?? ''
          void saveSession()

          if (message.status === 'error') {
               void restoreCapturedTab()
          }
          return false
     }

     if (message.type === 'YOUTUBE_TRACK_CHANGE') {
          void chrome.storage.local.set({ youtubeTrack: message })
          void chrome.runtime.sendMessage({
               type: 'KEY_ANALYSIS_CANCEL',
          } satisfies CaptureMessage).catch(() => undefined)
     }

     return false
})

chrome.runtime.onMessageExternal.addListener((_message, _sender, sendResponse) => {
     sendResponse({ status, message: statusMessage })
})
