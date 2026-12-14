import { wheelSoundOptions, type WheelSound } from './wheelSound'
import { useLayoutEffect, useRef, useSyncExternalStore } from 'react'

export const themeOptions = { light: '浅色', dark: '深色', system: '跟随系统' }
export const motionOptions = { full: '完整', subtle: '简洁', off: '关闭' }
export const accentOptions = { iris: '鸢尾蓝', lagoon: '湖水绿', violet: '紫罗兰', rose: '蔷薇红' }
type Appearance = {
  theme: keyof typeof themeOptions
  motion: keyof typeof motionOptions
  accent: keyof typeof accentOptions
  hover: boolean
  wheelSound: WheelSound
}
const defaults: Appearance = {
  theme: 'light',
  motion: 'full',
  accent: 'iris',
  hover: true,
  wheelSound: 'soft'
}
const key = 'studio.device.appearance.v1'
const listeners = new Set<() => void>()
const reduce = window.matchMedia('(prefers-reduced-motion: reduce)')
const dark = window.matchMedia('(prefers-color-scheme: dark)')
function load(): Appearance {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || '{}')
    return {
      theme: Object.hasOwn(themeOptions, parsed.theme) ? parsed.theme : defaults.theme,
      motion: Object.hasOwn(motionOptions, parsed.motion) ? parsed.motion : defaults.motion,
      accent: Object.hasOwn(accentOptions, parsed.accent) ? parsed.accent : defaults.accent,
      wheelSound: Object.hasOwn(wheelSoundOptions, parsed.wheelSound)
        ? parsed.wheelSound
        : defaults.wheelSound,
      hover: typeof parsed.hover === 'boolean' ? parsed.hover : defaults.hover
    }
  } catch {
    return defaults
  }
}
let appearance = load()
export function movement() {
  return reduce.matches ? 'off' : appearance.motion
}
function reflect() {
  const root = document.documentElement
  root.dataset.motion = movement()
  root.dataset.theme = appearance.theme === 'system' ? (dark.matches ? 'dark' : 'light') : appearance.theme
  window.studioApi?.setFrameTheme?.(root.dataset.theme === 'dark')
  root.dataset.accent = appearance.accent
  root.dataset.hover = String(appearance.hover)
  for (const listener of listeners) listener()
}
export function setAppearance(patch: Partial<Appearance>) {
  appearance = { ...appearance, ...patch }
  try {
    localStorage.setItem(key, JSON.stringify(appearance))
  } catch {}
  reflect()
}
const subscribe = (fn: () => void) => {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}
export function useAppearance() {
  return useSyncExternalStore(subscribe, () => appearance)
}
export function useReducedMotion() {
  return useSyncExternalStore(subscribe, () => reduce.matches)
}
export function installAppearance() {
  reflect()
  reduce.addEventListener('change', reflect)
  dark.addEventListener('change', reflect)
  return () => {
    reduce.removeEventListener('change', reflect)
    dark.removeEventListener('change', reflect)
  }
}

export const glide = 'cubic-bezier(.18,.8,.23,1)'
export const spring = 'cubic-bezier(.18,.84,.32,1.19)'
export function play(node: Element | null, frames: Keyframe[], ms = 220, easing = glide) {
  if (!node || movement() !== 'full' || !node.animate) return
  return node.animate(frames, { duration: ms, easing })
}

// Origin is the visible part of a card, even for a multi-month bar extending off screen.
let origin: HTMLElement | null = null
export function rememberOrigin(target: EventTarget | null) {
  origin = target instanceof Element ? target.closest<HTMLElement>('[data-project], [data-launch]') : null
}
function entryTransform(rect: DOMRect) {
  if (!origin?.isConnected) return 'translateY(10px) scale(.98)'
  const source = origin.getBoundingClientRect()
  const x = (Math.max(source.left, 0) + Math.min(source.right, innerWidth) - rect.width) / 2 - rect.left
  const y = (Math.max(source.top, 0) + Math.min(source.bottom, innerHeight) - rect.height) / 2 - rect.top
  return 'translate(' + x * 0.44 + 'px,' + y * 0.44 + 'px) scale(.78)'
}
export function useEditorTransition(onClose: () => void) {
  const editor = useRef<HTMLDivElement>(null)
  const leaving = useRef(false)
  useLayoutEffect(() => {
    const el = editor.current!
    const animation = play(
      el,
      [
        { opacity: 0, transform: entryTransform(el.getBoundingClientRect()) },
        { opacity: 1, transform: 'none' }
      ],
      265
    )
    return () => animation?.cancel()
  }, [])
  function leave() {
    if (leaving.current) return
    const el = editor.current
    if (!el || movement() !== 'full' || !origin?.isConnected) {
      onClose()
      return
    }
    leaving.current = true
    el.inert = true
    const end = entryTransform(el.getBoundingClientRect())
    play(
      el,
      [
        { opacity: 1, transform: 'none' },
        { opacity: 0, transform: end }
      ],
      165,
      'ease-in'
    )?.finished.then(
      () => {
        if (!el.isConnected) return
        onClose()
        play(origin, [{ scale: '1' }, { scale: '1.018', offset: 0.5 }, { scale: '1' }], 230)
      },
      () => {
        if (el.isConnected) onClose()
      }
    )
  }
  return { editor, leave }
}
