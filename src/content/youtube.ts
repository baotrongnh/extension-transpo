import type { CaptureMessage } from '../shared/types/messages'

let lastVideoId: string | null = null

function getVideoId() {
     return new URLSearchParams(window.location.search).get('v')
}

function reportTrackChange() {
     const videoId = getVideoId()
     if (videoId === lastVideoId) return

     lastVideoId = videoId
     const title = document.querySelector<HTMLHeadingElement>('h1.ytd-watch-metadata')?.innerText
          ?? document.title.replace(/ - YouTube$/, '')

     void chrome.runtime.sendMessage({
          type: 'YOUTUBE_TRACK_CHANGE',
          videoId,
          title,
     } satisfies CaptureMessage)
}

reportTrackChange()
window.setInterval(reportTrackChange, 1000)
