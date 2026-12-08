import type { CaptureMessage, CaptureStatus } from '../shared/types/messages'

let status: CaptureStatus = 'idle'
let statusMessage = ''
let capturedTabId: number | null = null
let previousMutedState: boolean | null = null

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
     await chrome.runtime.sendMessage({ type: 'CAPTURE_STOP', tabId: capturedTabId ?? -1 } satisfies CaptureMessage)
     await restoreCapturedTab()

     capturedTabId = null
     previousMutedState = null
     status = 'idle'
     statusMessage = ''
}

chrome.runtime.onMessage.addListener((message: CaptureMessage, _sender, sendResponse) => {
     if (message.type === 'GET_CAPTURE_STATUS') {
          sendResponse({ status, message: statusMessage })
     }

     if (message.type === 'CAPTURE_START') {
          void startCapture(message.tabId, message.streamId)
          sendResponse({ ok: true })
     }

     if (message.type === 'CAPTURE_STOP') {
          void stopCapture().then(() => sendResponse({ ok: true }))
     }

     if (message.type === 'CAPTURE_STATUS') {
          status = message.status
          statusMessage = message.message ?? ''

          if (message.status === 'error' || message.status === 'idle') {
               void restoreCapturedTab()
          }
     }

     if (message.type === 'YOUTUBE_TRACK_CHANGE') {
          void chrome.storage.local.set({ youtubeTrack: message })
     }

     return true
})

chrome.runtime.onMessageExternal.addListener((_message, _sender, sendResponse) => {
     sendResponse({ status, message: statusMessage })
})
