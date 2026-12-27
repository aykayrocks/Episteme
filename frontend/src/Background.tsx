import { useEffect, useRef } from 'react'
import { useLook } from './look.ts'

// Few points and few pictures a second, because this runs all the time, also on old laptops.
const WIDTH = 80
const HEIGHT = 45
const PAUSE = 100

type Colour = [number, number, number]
type Colours = { page: Colour; first: Colour; second: Colour; strength: number }

// The page colours must match --page in index.css.
const LIGHT: Colours = {
  page: [244, 246, 247],
  first: [176, 220, 236],
  second: [190, 232, 220],
  strength: 0.6,
}
const DARK: Colours = {
  page: [20, 24, 26],
  first: [18, 74, 98],
  second: [20, 72, 70],
  strength: 0.55,
}

/** Slow ribbons of light behind every page. Drawn small and stretched, so they are soft and cheap. */
export function Background() {
  const canvas = useRef<HTMLCanvasElement>(null)
  const look = useLook()

  useEffect(() => {
    const context = canvas.current?.getContext('2d')
    if (!context) return
    const isStill = window.matchMedia('(prefers-reduced-motion: reduce)')
    const isDark = window.matchMedia('(prefers-color-scheme: dark)')
    const image = context.createImageData(WIDTH, HEIGHT)
    let time = 20
    let timer = 0

    function draw() {
      const dark = look === 'device' ? isDark.matches : look === 'dark'
      paint(image.data, time, dark ? DARK : LIGHT)
      context!.putImageData(image, 0, 0)
    }

    function move() {
      time += (PAUSE / 1000) * 0.35
      draw()
    }

    /** Stands still while the user looks at another tab. */
    function start() {
      clearInterval(timer)
      draw()
      if (!isStill.matches && !document.hidden) timer = window.setInterval(move, PAUSE)
    }

    start()
    isStill.addEventListener('change', start)
    isDark.addEventListener('change', start)
    document.addEventListener('visibilitychange', start)
    return () => {
      clearInterval(timer)
      isStill.removeEventListener('change', start)
      isDark.removeEventListener('change', start)
      document.removeEventListener('visibilitychange', start)
    }
  }, [look])

  return <canvas ref={canvas} className="background" width={WIDTH} height={HEIGHT} aria-hidden="true" />
}

function paint(pixels: Uint8ClampedArray, time: number, { page, first, second, strength }: Colours) {
  const { sin } = Math
  let at = 0
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      const u = (x / WIDTH) * 3.2
      const v = (y / HEIGHT) * 1.8
      // Waves that bend other waves look like cloth in slow wind.
      const a = u + 0.7 * sin(v * 2.1 + time * 0.5) + 0.3 * sin(u * 2.3 - time * 0.35)
      const b = v + 0.45 * sin(u * 1.4 - time * 0.4) + 0.25 * sin(a * 2 + time * 0.3)
      const one = (sin(b * 3.1 + a * 0.6) * 0.5 + 0.5) ** 3 * strength
      const two = (sin(b * 2.3 - a * 0.9 + 2) * 0.5 + 0.5) ** 3 * strength * 0.8
      // A little noise hides the steps between two nearly equal colours.
      const noise = Math.random() - 0.5
      for (let part = 0; part < 3; part++) {
        const base = page[part]
        pixels[at++] =
          base + (first[part] - base) * one + (second[part] - base) * two * (1 - one) + noise
      }
      pixels[at++] = 255
    }
  }
}
