export function clampSemitone(value: number): number {
     return Math.min(12, Math.max(-12, value))
}

export function formatSemitone(value: number): string {
     const normalized = clampSemitone(value)
     return normalized > 0 ? `+${normalized}` : String(normalized)
}
