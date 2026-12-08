import { describe, expect, it } from 'vitest'
import { estimateKey, pearsonCorrelation, transposeKey } from './key'

describe('key utilities', () => {
     it('detects C major from a stable major-scale chroma profile', () => {
          const result = estimateKey([
               1, 0.05, 0.55, 0.05, 0.8, 0.65, 0.05,
               0.9, 0.05, 0.6, 0.05, 0.45,
          ], [
               [1, 0.05, 0.55, 0.05, 0.8, 0.65, 0.05, 0.9, 0.05, 0.6, 0.05, 0.45],
               [0.95, 0.05, 0.5, 0.05, 0.85, 0.6, 0.05, 0.95, 0.05, 0.55, 0.05, 0.4],
          ])
          expect(result.detectedKey).toBe('C Major')
          expect(result.candidates).toHaveLength(24)
     })

     it('returns low uncertainty when temporal windows are empty', () => {
          const result = estimateKey([1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], [[], [], []])
          expect(result.diagnostics.keyStability).toBe(0)
     })

     it('does not confidently classify a sparse A4-like chroma', () => {
          const result = estimateKey([0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0])
          expect(result.detectedKey).toBeNull()
          expect(result.confidence.level).toBe('low')
     })

     it('uses Pearson correlation for profile matching', () => {
          expect(pearsonCorrelation([1, 0, 1], [1, 0, 1])).toBeCloseTo(1, 4)
     })

     it('shows the strongest candidate without high-confidence labeling for low-evidence musical chroma', () => {
          const result = estimateKey([0.8, 0.1, 0.7, 0.1, 0.5, 0.1, 0.1, 0.6, 0.1, 0.5, 0.1, 0.1])
          expect(result.detectedKey).not.toBeNull()
          expect(result.confidence.level).not.toBe('high')
     })

     it('leaves a sparse A4 sine as uncertain', () => {
          const sineChroma = Array.from({ length: 12 }, (_, pitchClass) => pitchClass === 9 ? 1 : 0)
          const result = estimateKey(sineChroma)
          expect(result.detectedKey).toBeNull()
          expect(result.diagnostics.audioQuality).toBeLessThan(1)
     })

     it('does not force relative major/minor when evidence is ambiguous', () => {
          const cMajorChroma = [0.8, 0.1, 0.75, 0.1, 0.75, 0.7, 0.1, 0.75, 0.1, 0.75, 0.1, 0.7]
          const result = estimateKey(cMajorChroma, [cMajorChroma, cMajorChroma])
          expect(result.confidence.level).toBe('low')
     })

     it('uses a strong D bass root to favor D Major over A candidate evidence', () => {
          const dMajorChroma = [0.25, 0.05, 0.9, 0.05, 0.35, 0.45, 0.8, 0.65, 0.05, 0.7, 0.05, 0.4]
          const bassChroma = [0.05, 0.05, 0.9, 0.05, 0.05, 0.05, 0.05, 0.15, 0.05, 0.2, 0.05, 0.05]
          const result = estimateKey(dMajorChroma, [dMajorChroma, dMajorChroma], bassChroma)
          expect(result.candidates[0].key).toBe('D Major')
          expect(result.diagnostics.tonicEvidence).toBeGreaterThan(0)
     })

     it('provides relative-major and minor candidates with the same scale collection', () => {
          const cMajorChroma = [1, 0, 0.55, 0, 0.8, 0.65, 0, 0.9, 0, 0.6, 0, 0.45]
          const candidates = estimateKey(cMajorChroma).candidates
          expect(candidates.some((candidate) => candidate.key === 'C Major')).toBe(true)
          expect(candidates.some((candidate) => candidate.key === 'A Minor')).toBe(true)
     })

     it('transposes major and minor keys', () => {
          expect(transposeKey('C', 'major', 2)).toBe('D Major')
          expect(transposeKey('A', 'minor', -3)).toBe('F# Minor')
     })

     it('supports flat notation', () => {
          expect(transposeKey('C', 'major', 1, true)).toBe('Db Major')
     })
})
