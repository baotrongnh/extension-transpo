import { describe, expect, it } from 'vitest'
import { clampSemitone, formatSemitone } from './pitch'

describe('pitch utilities', () => {
     it('clamps transpose values to the supported range', () => {
          expect(clampSemitone(-20)).toBe(-12)
          expect(clampSemitone(5)).toBe(5)
          expect(clampSemitone(20)).toBe(12)
     })

     it('formats positive semitones with a plus sign', () => {
          expect(formatSemitone(-2)).toBe('-2')
          expect(formatSemitone(0)).toBe('0')
          expect(formatSemitone(3)).toBe('+3')
     })
})
