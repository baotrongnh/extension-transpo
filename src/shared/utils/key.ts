export const SHARP_PITCH_CLASSES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const
export const FLAT_PITCH_CLASSES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'] as const

export type MusicalMode = 'major' | 'minor'
export type ConfidenceLevel = 'high' | 'medium' | 'low'

export interface KeyCandidate {
     key: string
     root: string
     mode: MusicalMode
     profileScore: number
     scaleMatch: number
}

export interface KeyDetectionDiagnostics {
     audioQuality: number
     chromaStability: number
     keyStability: number
     tonicEvidence: number
}

export interface KeyDetectionResult {
     detectedKey: string | null
     root: string | null
     mode: MusicalMode | null
     confidence: {
          level: ConfidenceLevel
          score: number
     }
     candidates: KeyCandidate[]
     diagnostics: KeyDetectionDiagnostics
}

const MAJOR_PROFILE = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88]
const MINOR_PROFILE = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17]

const MAJOR_INTERVALS = new Set([0, 2, 4, 5, 7, 9, 11])
const MINOR_INTERVALS = new Set([0, 2, 3, 5, 7, 8, 10])

function rotateProfile(profile: number[], root: number): number[] {
     return profile.map((_, index) => profile[(index - root + 12) % 12])
}

function mean(values: number[]): number {
     return values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length)
}

export function pearsonCorrelation(left: number[], right: number[]): number {
     if (left.length !== right.length || left.length === 0) return 0

     const leftMean = mean(left)
     const rightMean = mean(right)
     let numerator = 0
     let leftVariance = 0
     let rightVariance = 0

     for (let index = 0; index < left.length; index += 1) {
          const leftDelta = left[index] - leftMean
          const rightDelta = right[index] - rightMean
          numerator += leftDelta * rightDelta
          leftVariance += leftDelta * leftDelta
          rightVariance += rightDelta * rightDelta
     }

     const denominator = Math.sqrt(leftVariance * rightVariance)
     return denominator === 0 ? 0 : numerator / denominator
}

export function normalizeChroma(chroma: number[]): number[] {
     const finite = chroma.map((value) => Number.isFinite(value) ? Math.max(0, value) : 0)
     const total = finite.reduce((sum, value) => sum + value, 0)
     if (total === 0) return Array.from({ length: 12 }, () => 0)

     return finite.map((value) => Math.pow(value / total, 0.75))
}

function activePitchCount(chroma: number[]): number {
     const normalized = normalizeChroma(chroma)
     const peak = Math.max(...normalized, 0)
     if (peak === 0) return 0
     return normalized.filter((value) => value >= 0.35 * peak).length
}

function scaleMatch(chroma: number[], root: number, mode: MusicalMode): number {
     const normalized = normalizeChroma(chroma)
     const intervals = mode === 'major' ? MAJOR_INTERVALS : MINOR_INTERVALS
     let inScale = 0
     let outside = 0

     for (let pitchClass = 0; pitchClass < 12; pitchClass += 1) {
          const interval = (pitchClass - root + 12) % 12
          if (intervals.has(interval)) inScale += normalized[pitchClass]
          else outside += normalized[pitchClass]
     }

     const total = inScale + outside
     return total === 0 ? 0 : inScale / total
}

function chromaStability(windowChromas: number[][]): number {
     if (windowChromas.length < 2) return 0

     const correlations = windowChromas.slice(1).map((chroma, index) => {
          const previous = normalizeChroma(windowChromas[index])
          const current = normalizeChroma(chroma)
          return Math.max(0, pearsonCorrelation(previous, current))
     })

     return mean(correlations)
}

function isRelativePair(left: KeyCandidate, right: KeyCandidate): boolean {
     const relativeInterval = left.mode === 'major'
          ? (leftProfileIndex(left.root) - 3 + 12) % 12
          : (leftProfileIndex(left.root) + 3) % 12

     return left.mode !== right.mode && right.root === SHARP_PITCH_CLASSES[relativeInterval]
}

function leftProfileIndex(root: string): number {
     return SHARP_PITCH_CLASSES.findIndex((pitchClass) => pitchClass === root)
}

function keyStability(candidateResults: KeyCandidate[][]): number {
     if (candidateResults.length < 2) return 0
     const bestKeys = candidateResults
          .filter((candidates) => candidates.length > 0)
          .map((candidates) => `${candidates[0]?.root ?? '--'}-${candidates[0]?.mode ?? 'unknown'}`)
          .filter((key) => !key.startsWith('--'))
     const frequency = new Map<string, number>()
     for (const key of bestKeys) frequency.set(key, (frequency.get(key) ?? 0) + 1)
     if (frequency.size === 0) return 0
     return Math.max(...frequency.values()) / bestKeys.length
}

function chordMatch(chroma: number[], root: number, mode: MusicalMode): number {
     const normalized = normalizeChroma(chroma)
     const intervals = mode === 'major' ? [0, 4, 7] : [0, 3, 7]
     let matched = 0

     for (const interval of intervals) {
          const pitchClass = (root + interval) % 12
          matched += normalized[pitchClass]
     }

     return matched / 3
}

export function estimateKey(chroma: number[], windowChromas: number[][] = [], bassChroma: number[] = []): KeyDetectionResult {
     const normalized = normalizeChroma(chroma)
     const pitchCount = activePitchCount(chroma)
     const peak = Math.max(...normalized, 0)

     if (peak === 0) {
          return {
               detectedKey: null,
               root: null,
               mode: null,
               confidence: { level: 'low', score: 0 },
               candidates: [],
               diagnostics: { audioQuality: 0, chromaStability: 0, keyStability: 0, tonicEvidence: 0 },
          }
     }

     const candidates: KeyCandidate[] = []
     const normalizedBass = normalizeChroma(bassChroma)

     for (let root = 0; root < 12; root += 1) {
          for (const mode of ['major', 'minor'] as const) {
               const profile = mode === 'major'
                    ? rotateProfile(MAJOR_PROFILE, root)
                    : rotateProfile(MINOR_PROFILE, root)
               const centeredProfile = profile.map((value) => value - mean(profile))
               const profileCorrelation = pearsonCorrelation(normalized, centeredProfile)

               candidates.push({
                    key: `${SHARP_PITCH_CLASSES[root]} ${mode === 'major' ? 'Major' : 'Minor'}`,
                    root: SHARP_PITCH_CLASSES[root],
                    mode,
                    profileScore: profileCorrelation,
                    scaleMatch: scaleMatch(normalized, root, mode),
               })
          }
     }

     candidates.sort((left, right) => {
          const leftRoot = SHARP_PITCH_CLASSES.findIndex((pitchClass) => pitchClass === left.root)
          const rightRoot = SHARP_PITCH_CLASSES.findIndex((pitchClass) => pitchClass === right.root)
          const leftBass = normalizedBass[leftRoot] ?? 0
          const rightBass = normalizedBass[rightRoot] ?? 0
          const leftTriad = chordMatch(normalized, leftRoot, left.mode)
          const rightTriad = chordMatch(normalized, rightRoot, right.mode)
          const leftCombined = left.profileScore * 0.55 + left.scaleMatch * 0.12
               + leftBass * 0.27 + leftTriad * 0.06
          const rightCombined = right.profileScore * 0.55 + right.scaleMatch * 0.12
               + rightBass * 0.27 + rightTriad * 0.06
          return rightCombined - leftCombined
     })

     const top = candidates[0]
     const second = candidates[1]
     const scoreGap = Math.max(0, top.profileScore - second.profileScore)
     const stability = chromaStability(windowChromas)
     const sparsePenalty = pitchCount <= 2 ? 0.15 : pitchCount <= 4 ? 0.72 : 1
     const audioQuality = Math.min(1, peak * 0.25 + (pitchCount >= 5 ? 0.55 : 0.15))
     const correlationScore = Math.max(0, top.profileScore)
     const separationScore = Math.min(1, scoreGap / 0.12)

     const rawConfidence = (
          correlationScore * 0.42
          + separationScore * 0.24
          + stability * 0.22
          + audioQuality * 0.12
     ) * sparsePenalty
     const confidenceScore = Math.round(Math.max(0, Math.min(100, rawConfidence * 100)))

     const level: ConfidenceLevel = confidenceScore >= 72 && separationScore >= 0.55
          ? 'high'
          : confidenceScore >= 42
               ? 'medium'
               : 'low'

     const relativeRoot = isRelativePair(top, second)
          ? SHARP_PITCH_CLASSES.findIndex((pitchClass) => pitchClass === (top.mode === 'major'
               ? SHARP_PITCH_CLASSES[(SHARP_PITCH_CLASSES.findIndex((pitchClass) => pitchClass === top.root) - 3 + 12) % 12]
               : SHARP_PITCH_CLASSES[(SHARP_PITCH_CLASSES.findIndex((pitchClass) => pitchClass === top.root) + 3) % 12]))
          : -1
     const topRootIndex = SHARP_PITCH_CLASSES.findIndex((pitchClass) => pitchClass === top.root)
     const hasBassEvidence = bassChroma.length === 12
          && bassChroma.some((value) => Number.isFinite(value) && value > 0)
     const tonicEvidence = relativeRoot >= 0
          ? hasBassEvidence
               ? Math.abs(normalizedBass[topRootIndex] - normalizedBass[relativeRoot])
               : Math.abs(normalized[topRootIndex] - normalized[relativeRoot])
          : hasBassEvidence
               ? normalizedBass[topRootIndex]
               : 0
     const ambiguousRelativePair = isRelativePair(top, second) && tonicEvidence < 0.08
     const insufficientEvidence = pitchCount <= 2
     const insufficientConfidence = confidenceScore < 38
          || scoreGap < 0.025
          || ambiguousRelativePair

     const candidateResults = windowChromas.length > 0
          ? windowChromas.map((windowChroma) => estimateKey(windowChroma).candidates)
          : [candidates]
     const stabilityScore = keyStability(candidateResults)

     return {
          detectedKey: insufficientEvidence ? null : `${top.root} ${top.mode === 'major' ? 'Major' : 'Minor'}`,
          root: insufficientEvidence ? null : top.root,
          mode: insufficientEvidence ? null : top.mode,
          confidence: {
               level: insufficientEvidence || insufficientConfidence ? 'low' : level,
               score: insufficientConfidence ? Math.min(confidenceScore, 35) : confidenceScore,
          },
          candidates,
          diagnostics: {
               audioQuality: Math.round(audioQuality * 100) / 100,
               chromaStability: Math.round(stability * 100) / 100,
               keyStability: Math.round(stabilityScore * 100) / 100,
               tonicEvidence: Math.round(tonicEvidence * 100) / 100,
          },
     }
}

export function transposeKey(root: string, mode: MusicalMode | 'Major' | 'Minor', semitones: number, preferFlats = false): string {
     const pitchClasses = preferFlats ? FLAT_PITCH_CLASSES : SHARP_PITCH_CLASSES
     const sourceIndex = SHARP_PITCH_CLASSES.findIndex((value) => value === root)
     if (sourceIndex < 0) return '--'

     const targetIndex = (sourceIndex + semitones + 120) % 12
     const modeLabel = typeof mode === 'string' && mode.toLowerCase() === 'minor' ? 'Minor' : 'Major'
     return `${pitchClasses[targetIndex]} ${modeLabel}`
}

export function formatKeyCandidate(key: string): string {
     return key === '--' ? 'Not detected' : key
}
