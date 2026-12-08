export type CaptureStatus = 'idle' | 'starting' | 'capturing' | 'error'
export type KeyAnalysisStatus = 'idle' | 'analyzing' | 'complete' | 'error'
export type MusicalMode = 'major' | 'minor'
export type ConfidenceLevel = 'high' | 'medium' | 'low'

export interface KeyCandidate {
     key: string
     root: string
     mode: MusicalMode
     profileScore: number
     scaleMatch: number
}

export type KeyCheckpoint = 'preliminary' | 'stable' | 'final'

export interface DetectedKey {
     detectedKey: string | null
     key: string
     root: string | null
     mode: MusicalMode | null
     confidence: {
          level: ConfidenceLevel
          score: number
     }
     candidates: KeyCandidate[]
     checkpoint?: KeyCheckpoint
     diagnostics: {
          audioQuality: number
          chromaStability: number
          keyStability: number
          tonicEvidence: number
     }
}

export type CaptureMessage =
     | { type: 'GET_CAPTURE_STATUS' }
     | { type: 'PITCH_SET'; semitones: number; enabled: boolean }
     | { type: 'KEY_ANALYZE' }
     | { type: 'KEY_ANALYSIS_CANCEL' }
     | { type: 'KEY_ANALYSIS_STATUS'; status: KeyAnalysisStatus; progress: number }
     | { type: 'KEY_RESULT'; result: DetectedKey }
     | { type: 'CAPTURE_START'; tabId: number; streamId: string }
     | { type: 'CAPTURE_STOP'; tabId: number }
     | { type: 'CAPTURE_STATUS'; status: CaptureStatus; message?: string }
     | { type: 'YOUTUBE_TRACK_CHANGE'; videoId: string | null; title: string }
