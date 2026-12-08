import { SoundTouchNode } from '@soundtouchjs/audio-worklet'
import type { CaptureMessage } from '../shared/types/messages'

let audioContext: AudioContext | null = null
let source: MediaStreamAudioSourceNode | null = null
let stream: MediaStream | null = null
let pitchNode: SoundTouchNode | null = null
let pitchEnabled = true
let semitones = 0
let operationQueue: Promise<void> = Promise.resolve()

function resolveProcessorUrl() {
     return chrome.runtime.getURL('soundtouch-processor.js')
}

function enqueueOperation(operation: () => Promise<void>): Promise<void> {
     operationQueue = operationQueue
          .catch(() => undefined)
          .then(operation)
     return operationQueue
}

function applyPitch() {
     if (!source || !audioContext) return

     source.disconnect()

     if (pitchEnabled && pitchNode) {
          pitchNode.pitchSemitones.setValueAtTime(semitones, audioContext.currentTime)
          pitchNode.playbackRate.setValueAtTime(1, audioContext.currentTime)
          source.connect(pitchNode)
     } else {
          source.connect(audioContext.destination)
     }
}

function setPitch(nextSemitones: number, enabled: boolean) {
     semitones = Math.min(12, Math.max(-12, nextSemitones))
     pitchEnabled = enabled
     applyPitch()
}

function sendStatus(status: 'starting' | 'capturing' | 'idle' | 'error', message?: string) {
     void chrome.runtime.sendMessage({ type: 'CAPTURE_STATUS', status, message } satisfies CaptureMessage)
}

async function startCapture(streamId: string) {
     await releaseStream()
     sendStatus('starting')

     try {
          const captureConstraints = {
               audio: {
                    mandatory: {
                         chromeMediaSource: 'tab',
                         chromeMediaSourceId: streamId,
                    },
               },
               video: false,
          } as MediaStreamConstraints

          stream = await navigator.mediaDevices.getUserMedia(captureConstraints)
          stream.getTracks().forEach((track) => {
               track.addEventListener('ended', () => {
                    if (stream !== null) {
                         void stopCapture()
                    }
               }, { once: true })
          })

          if (!audioContext) {
               audioContext = new AudioContext()
               await SoundTouchNode.register(audioContext, resolveProcessorUrl())
          }

          source = audioContext.createMediaStreamSource(stream)
          pitchNode ??= new SoundTouchNode({ context: audioContext, outputChannelCount: 2 })
          pitchNode.connect(audioContext.destination)
          applyPitch()

          await audioContext.resume()
          await chrome.runtime.sendMessage({
               type: 'CAPTURE_STATUS',
               status: 'capturing',
          } satisfies CaptureMessage)
     } catch (error) {
          await releaseStream()
          const message = error instanceof Error ? error.message : 'Unable to capture tab audio.'
          sendStatus('error', message)
     }
}

async function releaseStream() {
     source?.disconnect()
     pitchNode?.disconnect()
     source = null

     const tracks = stream?.getTracks() ?? []
     stream = null
     tracks.forEach((track) => {
          if (track.readyState !== 'ended') track.stop()
     })

     if (audioContext) {
          const contextToClose = audioContext
          audioContext = null
          pitchNode = null
          semitones = 0
          pitchEnabled = true
          await contextToClose.close().catch(() => undefined)
     }
}

async function stopCapture() {
     await releaseStream()
     sendStatus('idle')
}

chrome.runtime.onMessage.addListener((message: CaptureMessage, _sender, sendResponse) => {
     if (message.type === 'PITCH_SET') {
          if (source && stream?.active) {
               setPitch(message.semitones, message.enabled)
          }
     }

     if (message.type === 'CAPTURE_START') {
          enqueueOperation(() => startCapture(message.streamId))
          return false
     }

     if (message.type === 'CAPTURE_STOP') {
          enqueueOperation(async () => {
               await stopCapture()
               sendResponse({ ok: true })
          }).catch(() => sendResponse({ ok: false }))
          return true
     }

     return false
})
