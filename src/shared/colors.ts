export const PROJECT_COLOR_PALETTE = [
  '#2563EB', // 钴蓝
  '#0D9488', // 青绿
  '#D97706', // 琥珀
  '#E11D48', // 玫红
  '#7C3AED', // 紫罗兰
  '#059669', // 翡翠
  '#EA580C', // 橘橙
  '#0284C7', // 天蓝
  '#C026D3', // 品红
  '#4F46E5', // 靛蓝
  '#65A30D', // 橄榄绿
  '#B45309'  // 赭石
] as const

export function pickStableColor(indexOrSeed: number | string): string {
  if (typeof indexOrSeed === 'number') {
    const idx = Math.abs(Math.floor(indexOrSeed)) % PROJECT_COLOR_PALETTE.length
    return PROJECT_COLOR_PALETTE[idx]
  }
  let hash = 0
  for (let i = 0; i < indexOrSeed.length; i++) {
    hash = (hash * 31 + indexOrSeed.charCodeAt(i)) >>> 0
  }
  return PROJECT_COLOR_PALETTE[hash % PROJECT_COLOR_PALETTE.length]
}

export function isValidHexColor(color: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(color)
}
