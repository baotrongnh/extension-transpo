export type CaptureStatus = 'idle' | 'starting' | 'capturing' | 'error'

export type CaptureMessage =
     | { type: 'GET_CAPTURE_STATUS' }
     | { type: 'PITCH_SET'; semitones: number; enabled: boolean }
     | { type: 'CAPTURE_START'; tabId: number; streamId: string }
     | { type: 'CAPTURE_STOP'; tabId: number }
     | { type: 'CAPTURE_STATUS'; status: CaptureStatus; message?: string }
     | { type: 'YOUTUBE_TRACK_CHANGE'; videoId: string | null; title: string }
