import { SoundTouchNode } from '@soundtouchjs/audio-worklet'
import processorUrl from '@soundtouchjs/audio-worklet/processor?url'
import type { CaptureMessage } from '../shared/types/messages'

let audioContext: AudioContext | null = null
let source: MediaStreamAudioSourceNode | null = null
let stream: MediaStream | null = null
let pitchNode: SoundTouchNode | null = null
let pitchEnabled = true
let semitones = 0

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
  await cleanupCapture()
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
    audioContext = new AudioContext()
    await SoundTouchNode.register(audioContext, processorUrl)

    source = audioContext.createMediaStreamSource(stream)
    pitchNode = new SoundTouchNode({ context: audioContext, outputChannelCount: 2 })
    pitchNode.connect(audioContext.destination)
    applyPitch()

    await audioContext.resume()
    await chrome.runtime.sendMessage({
      type: 'CAPTURE_STATUS',
      status: 'capturing',
    } satisfies CaptureMessage)
  } catch (error) {
    await cleanupCapture()
    const message = error instanceof Error ? error.message : 'Unable to capture tab audio.'
    sendStatus('error', message)
  }
}

async function cleanupCapture() {
  source?.disconnect()
  pitchNode?.disconnect()
  pitchNode = null
  source = null
  stream?.getTracks().forEach((track) => track.stop())
  stream = null

  if (audioContext) {
    await audioContext.close()
    audioContext = null
  }
}

async function stopCapture() {
  await cleanupCapture()
  sendStatus('idle')
}

chrome.runtime.onMessage.addListener((message: CaptureMessage) => {
  if (message.type === 'PITCH_SET') {
    setPitch(message.semitones, message.enabled)
  }

  if (message.type === 'CAPTURE_START') {
    void startCapture(message.streamId)
  }

  if (message.type === 'CAPTURE_STOP') {
    void stopCapture()
  }

  return false
})
