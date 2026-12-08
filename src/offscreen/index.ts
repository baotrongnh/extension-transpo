import { SoundTouchNode } from '@soundtouchjs/audio-worklet'
import type { CaptureMessage } from '../shared/types/messages'
import { estimateKey } from '../shared/utils/key'

let audioContext: AudioContext | null = null
let source: MediaStreamAudioSourceNode | null = null
let stream: MediaStream | null = null
let pitchNode: SoundTouchNode | null = null
let pitchEnabled = true
let semitones = 0
let operationQueue: Promise<void> = Promise.resolve()
let analyser: AnalyserNode | null = null
let analysisTimer: number | null = null
let accumulatedChroma = Array.from({ length: 12 }, () => 0)
let analysisFrames = 0
let windowChromas: number[][] = []
let frameChromaHistory: number[][] = []
let accumulatedBassChroma = Array.from({ length: 12 }, () => 0)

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
     source.connect(analyser)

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
          analyser = audioContext.createAnalyser()
          analyser.fftSize = 8192
          analyser.smoothingTimeConstant = 0.25
          pitchNode ??= new SoundTouchNode({ context: audioContext, outputChannelCount: 2 })
          pitchNode.connect(audioContext.destination)
          applyPitch()

          await audioContext.resume()
          startKeyAnalysis()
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

     windowChromas = []
     frameChromaHistory = []
     accumulatedBassChroma = Array.from({ length: 12 }, () => 0)

     if (analysisTimer !== null) {
          window.clearInterval(analysisTimer)
          analysisTimer = null
     }

     analyser?.disconnect()
     analyser = null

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

function collectChromaFrame(): number[] {
     if (!analyser || !audioContext) return Array.from({ length: 12 }, () => 0)

     const frequencyData = new Float32Array(analyser.frequencyBinCount)
     analyser.getFloatFrequencyData(frequencyData)
     const frameChroma = Array.from({ length: 12 }, () => 0)

     for (let bin = 0; bin < frequencyData.length; bin += 1) {
          const frequency = bin * audioContext.sampleRate / analyser.fftSize
          if (frequency < 55 || frequency > 5000) continue

          const db = frequencyData[bin]
          if (!Number.isFinite(db) || db < -75) continue

          const midi = 69 + 12 * Math.log2(frequency / 440)
          const nearestMidi = Math.round(midi)
          const pitchClass = ((nearestMidi % 12) + 12) % 12
          const cents = (midi - nearestMidi) * 100
          const tuningWeight = Math.exp(-Math.pow(cents / 35, 2))
          const spectralWeight = 1 / Math.sqrt(1 + frequency / 1000)
          const energy = Math.pow(10, db / 20) * tuningWeight * spectralWeight
          frameChroma[pitchClass] += energy
          accumulatedChroma[pitchClass] += energy

          if (frequency >= 55 && frequency <= 250) {
               accumulatedBassChroma[pitchClass] += energy
          }
     }

     const peak = Math.max(...frameChroma, 0)
     if (peak > 0) {
          for (let pitchClass = 0; pitchClass < 12; pitchClass += 1) {
               frameChroma[pitchClass] = Math.pow(frameChroma[pitchClass] / peak, 0.75)
          }
     }

     return frameChroma
}

function startKeyAnalysis() {
     if (!analyser || !audioContext) {
          void chrome.runtime.sendMessage({
               type: 'KEY_ANALYSIS_STATUS',
               status: 'error',
               progress: 0,
          } satisfies CaptureMessage)
          return
     }

     if (analysisTimer !== null) window.clearInterval(analysisTimer)
     accumulatedChroma = Array.from({ length: 12 }, () => 0)
     accumulatedBassChroma = Array.from({ length: 12 }, () => 0)
     windowChromas = []
     frameChromaHistory = []
     analysisFrames = 0

     void chrome.runtime.sendMessage({
          type: 'KEY_ANALYSIS_STATUS',
          status: 'analyzing',
          progress: 0,
     } satisfies CaptureMessage)

     analysisTimer = window.setInterval(() => {
          const frameChroma = collectChromaFrame()
          analysisFrames += 1

          frameChromaHistory.push(frameChroma)
          if (frameChromaHistory.length > 4) frameChromaHistory.shift()

          if (frameChromaHistory.length === 4) {
               const windowChroma = Array.from({ length: 12 }, (_, pitchClass) =>
                    frameChromaHistory.reduce((sum, frame) => sum + frame[pitchClass], 0) / 4,
               )
               windowChromas.push(windowChroma)
               if (windowChromas.length > 16) windowChromas.shift()
          }

          const progress = Math.min(100, Math.round(analysisFrames / 45 * 100))
          void chrome.runtime.sendMessage({
               type: 'KEY_ANALYSIS_STATUS',
               status: 'analyzing',
               progress,
          } satisfies CaptureMessage)

          if (analysisFrames === 45) {
               const detection = estimateKey(accumulatedChroma, windowChromas, accumulatedBassChroma)
               void chrome.runtime.sendMessage({
                    type: 'KEY_RESULT',
                    result: {
                         ...detection,
                         key: detection.detectedKey ?? '--',
                         checkpoint: 'final',
                    },
               } satisfies CaptureMessage)

               void chrome.runtime.sendMessage({
                    type: 'KEY_ANALYSIS_STATUS',
                    status: 'complete',
                    progress: 100,
               } satisfies CaptureMessage)

               if (analysisTimer !== null) window.clearInterval(analysisTimer)
               analysisTimer = null
          }
     }, 1000)
}

chrome.runtime.onMessage.addListener((message: CaptureMessage, _sender, sendResponse) => {
     if (message.type === 'KEY_ANALYSIS_CANCEL') {
          if (analysisTimer !== null) window.clearInterval(analysisTimer)
          analysisTimer = null
          accumulatedChroma = Array.from({ length: 12 }, () => 0)
          accumulatedBassChroma = Array.from({ length: 12 }, () => 0)
          windowChromas = []
          frameChromaHistory = []
          return false
     }

     if (message.type === 'KEY_ANALYZE') {
          startKeyAnalysis()
          return false
     }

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
