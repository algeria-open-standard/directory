import { useId, type CSSProperties } from 'react'

import { useSeen } from './motion'

/*
 * The motifs of the identity, all drawn from one figure: the khatam, the
 * eight-pointed star made of two squares, which tiles the walls of the
 * country from Tlemcen to Constantine. It is the mark of the standard (two
 * squares: a document, and the format that frames it), the seal a company
 * sets on a file, the weave behind the pages (the zellige it comes from) and
 * the sign before the name of a part. Nothing here is a picture: it is
 * geometry, computed.
 */

// ---- the mark ------------------------------------------------------------------------------

/** A square of half-side `half` around the centre of a 256 canvas, upright or turned by 45°, its corners rounded. */
function squarePath(half: number, radius: number, turned = false): string {
  const c = 128
  const k = Math.SQRT1_2
  const corners = [
    [-half, -half],
    [half, -half],
    [half, half],
    [-half, half],
  ].map(([x, y]) => (turned ? [c + (x - y) * k, c + (x + y) * k] : [c + x, c + y]))
  const side = 2 * half
  const cut = Math.min(radius, half) / side
  let d = ''
  corners.forEach(([vx, vy], i) => {
    const [px, py] = corners[(i + 3) % 4]
    const [nx, ny] = corners[(i + 1) % 4]
    const a = [vx + (px - vx) * cut, vy + (py - vy) * cut]
    const b = [vx + (nx - vx) * cut, vy + (ny - vy) * cut]
    d += `${i === 0 ? 'M' : 'L'}${a[0].toFixed(2)} ${a[1].toFixed(2)}Q${vx.toFixed(2)} ${vy.toFixed(2)} ${b[0].toFixed(2)} ${b[1].toFixed(2)}`
  })
  return `${d}Z`
}

/**
 * The outline of the mark, to be filled with the even-odd rule: the upright
 * square, solid, and the turned square as a band. Where the band crosses the
 * solid square it is cut out of it; outside, it draws the four points. Small,
 * the band is wider and the heart is left whole, so that nothing closes up.
 */
export function markPath(small = false): string {
  const band = small ? 30 : 22
  const heart = small ? '' : 'M115 128a13 13 0 1 0 26 0a13 13 0 1 0 -26 0Z'
  return squarePath(79, 14) + squarePath(79, 14, true) + squarePath(79 - band, small ? 4 : 5, true) + heart
}

/**
 * The mark of the standard: the khatam as two squares. One is solid, a
 * document; the other is a line cut through it, the format that frames it;
 * the red point at their heart is what the old seal leaves to the new mark.
 * `forest` and `light` are its two looks in colour, on a light ground and on
 * a dark one; `plain` takes the colour of the text and has no red.
 */
export function Mark({ size = 40, tone = 'forest', className, title }: { size?: number; tone?: 'forest' | 'light' | 'plain'; className?: string; title?: string }) {
  const small = size < 28
  const fill = tone === 'forest' ? 'var(--color-forest)' : tone === 'light' ? 'var(--color-paper)' : 'currentColor'
  return (
    <svg width={size} height={size} viewBox="0 0 256 256" className={className} role={title ? 'img' : undefined} aria-hidden={title ? undefined : true} aria-label={title}>
      <path fill={fill} fillRule="evenodd" d={markPath(small)} />
      {!small && tone !== 'plain' && <circle cx="128" cy="128" r="13" fill="var(--color-wax)" />}
    </svg>
  )
}

// ---- the seal, and the motifs ----------------------------------------------------------------

/** The outline of a khatam of outer radius r centred on (cx, cy): sixteen points, alternately out and in. */
export function khatamPath(cx: number, cy: number, r: number, turn = 0): string {
  // where two squares cross: r · cos 45° / cos 22.5°
  const inner = r * 0.7654
  const points: string[] = []
  for (let i = 0; i < 16; i++) {
    const angle = (Math.PI / 8) * i + turn
    const radius = i % 2 === 0 ? r : inner
    points.push(`${(cx + radius * Math.sin(angle)).toFixed(2)} ${(cy - radius * Math.cos(angle)).toFixed(2)}`)
  }
  return `M${points.join('L')}Z`
}

/** A seal, as a company sets one on a file: a disc, the khatam cut in it, a point at its heart. With `drawn`, the star is traced when the seal appears. */
export function Seal({ size = 40, tone = 'forest', className, title, drawn }: { size?: number; tone?: 'forest' | 'wax' | 'light'; className?: string; title?: string; drawn?: boolean }) {
  const fill = tone === 'forest' ? 'var(--color-forest)' : tone === 'wax' ? 'var(--color-wax)' : 'var(--color-paper)'
  const ink = tone === 'light' ? 'var(--color-forest)' : 'var(--color-paper)'
  const heart = tone === 'wax' ? 'var(--color-paper)' : 'var(--color-wax)'
  const trace: CSSProperties | undefined = drawn ? { strokeDasharray: 140, ['--length' as string]: 140, animation: 'draw 1.4s var(--ease-settle) 0.2s both' } : undefined
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" className={className} role={title ? 'img' : undefined} aria-hidden={title ? undefined : true} aria-label={title}>
      <circle cx="32" cy="32" r="31" fill={fill} />
      <circle cx="32" cy="32" r="26.5" fill="none" stroke={ink} strokeOpacity="0.45" strokeWidth="1" />
      <path d={khatamPath(32, 32, 21)} fill="none" stroke={ink} strokeWidth="2.4" strokeLinejoin="round" style={trace} />
      <path d={khatamPath(32, 32, 11.5, Math.PI / 8)} fill={ink} fillOpacity="0.16" stroke={ink} strokeWidth="1.2" strokeLinejoin="round" />
      <circle cx="32" cy="32" r="3.4" fill={heart} />
    </svg>
  )
}

/** A khatam on its own. Filled, it must be large enough to read as a star and not as a dot; in outline, it carries a second star within. */
export function Star({ size = 24, className, outline }: { size?: number; className?: string; outline?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" className={className} aria-hidden="true">
      {outline ? (
        <>
          <path d={khatamPath(16, 16, 14.5)} fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
          <path d={khatamPath(16, 16, 6.5, Math.PI / 8)} fill="currentColor" />
        </>
      ) : (
        <path d={khatamPath(16, 16, 15)} fill="currentColor" />
      )}
    </svg>
  )
}

/**
 * The weave: stars and crosses, the oldest zellige there is. Stars sit on a
 * square grid and touch by their points; what is left between four of them is
 * a cross. Drawn in hairlines, faded towards the text by a mask, and sliding
 * very slowly by one tile, so that it never jumps.
 */
export function Weave({ className, cell = 96, color = 'var(--color-brass)', opacity = 0.5, fade = 'radial-gradient(ellipse at 70% 40%, black 10%, transparent 72%)', still }: { className?: string; cell?: number; color?: string; opacity?: number; fade?: string; still?: boolean }) {
  const id = useId()
  const half = cell / 2
  const frame: CSSProperties = { maskImage: fade, WebkitMaskImage: fade, opacity, overflow: 'hidden' }
  const slide: CSSProperties = { position: 'absolute', inset: -cell, ['--tile' as string]: `${cell}px`, animation: still ? undefined : 'drift 48s linear infinite' }
  return (
    <div className={className} style={frame} aria-hidden="true">
      <div style={slide}>
        <svg width="100%" height="100%">
          <defs>
            <pattern id={id} width={cell} height={cell} patternUnits="userSpaceOnUse">
              <path d={khatamPath(half, half, half)} fill="none" stroke={color} strokeWidth="1" />
              <path d={khatamPath(half, half, half * 0.46, Math.PI / 8)} fill="none" stroke={color} strokeWidth="0.75" />
              <circle cx={half} cy={half} r="1.6" fill={color} />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill={`url(#${id})`} />
        </svg>
      </div>
    </div>
  )
}

/** A rule between two parts of a page: two hairlines that grow away from a star at their middle. */
export function Rule({ className, light }: { className?: string; light?: boolean }) {
  const [ref, seen] = useSeen<HTMLDivElement>('0px')
  const line = light ? 'bg-brass-light/40' : 'bg-brass/55'
  return (
    <div ref={ref} className={`flex items-center gap-4 ${seen ? 'seen' : ''} ${className ?? ''}`} aria-hidden="true">
      <span className={`reveal-line from-end h-px flex-1 ${line}`} />
      <Star size={30} outline className={`mark ${light ? 'text-brass-light' : 'text-brass'}`} />
      <span className={`reveal-line h-px flex-1 ${line}`} />
    </div>
  )
}

/** A large khatam turning very slowly, for a dark ground. */
export function Rosette({ className, size = 520 }: { className?: string; size?: number }) {
  const c = size / 2
  const rings = [0.98, 0.8, 0.62, 0.44, 0.26]
  return (
    <svg className={className} width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
      <g style={{ transformOrigin: 'center', animation: 'turn 240s linear infinite' }}>
        {rings.map((k, i) => (
          <path key={k} d={khatamPath(c, c, c * k, i % 2 ? Math.PI / 8 : 0)} fill="none" stroke="currentColor" strokeWidth={i === 0 ? 1.6 : 1.1} strokeOpacity={0.9 - i * 0.1} />
        ))}
        {Array.from({ length: 16 }, (_, i) => {
          const a = (Math.PI / 8) * i
          return <line key={i} x1={c} y1={c} x2={c + c * 0.98 * Math.sin(a)} y2={c - c * 0.98 * Math.cos(a)} stroke="currentColor" strokeOpacity="0.22" />
        })}
      </g>
    </svg>
  )
}

/*
 * Guilloché: the engraving of security printing, the fine interlaced lines a
 * cheque, a banknote or a diploma carries so that it cannot be redrawn by
 * hand. Here it says "a document that matters", around a seal and along the
 * head of a sheet. Like the khatam it is geometry, computed: the same wave,
 * laid over itself with its phase shifted.
 */

/** A closed wave around a circle: the radius swings by `depth` about `r`, `lobes` times in a turn. */
export function guillochePath(cx: number, cy: number, r: number, depth: number, lobes: number, phase = 0): string {
  const steps = lobes * 24
  const points: string[] = []
  for (let i = 0; i < steps; i++) {
    const angle = (2 * Math.PI * i) / steps
    const radius = r + depth * Math.sin(lobes * angle + phase)
    points.push(`${(cx + radius * Math.cos(angle)).toFixed(2)} ${(cy + radius * Math.sin(angle)).toFixed(2)}`)
  }
  return `M${points.join('L')}Z`
}

/** A ring of guilloché: `strands` waves of the same shape, each a step further in its swing, so that they braid. */
export function GuillocheRing({ cx, cy, r, depth, lobes = 16, strands = 6, stroke = 'currentColor', width = 0.5 }: { cx: number; cy: number; r: number; depth: number; lobes?: number; strands?: number; stroke?: string; width?: number }) {
  return (
    <g fill="none" stroke={stroke} strokeWidth={width}>
      {Array.from({ length: strands }, (_, i) => (
        <path key={i} d={guillochePath(cx, cy, r, depth, lobes, (2 * Math.PI * i) / strands)} />
      ))}
    </g>
  )
}

/** A band of guilloché along the head of a sheet: one period of the braid, repeated over the whole width. It takes its colour from the text colour. */
export function GuillocheBand({ className, height = 28, period = 56, strands = 8 }: { className?: string; height?: number; period?: number; strands?: number }) {
  const id = useId()
  const mid = height / 2
  const swing = mid - 2.5
  const wave = (phase: number, k: number) => {
    const points: string[] = []
    for (let i = 0; i <= 48; i++) {
      const x = (period * i) / 48
      points.push(`${x.toFixed(2)} ${(mid + swing * Math.sin((2 * Math.PI * k * x) / period + phase)).toFixed(2)}`)
    }
    return `M${points.join('L')}`
  }
  return (
    <svg className={className} height={height} width="100%" aria-hidden="true">
      <defs>
        <pattern id={id} width={period} height={height} patternUnits="userSpaceOnUse">
          <g fill="none" stroke="currentColor" strokeWidth="0.55">
            {Array.from({ length: strands }, (_, i) => (
              <path key={i} d={wave((2 * Math.PI * i) / strands, 1)} />
            ))}
            {/* a tighter wave over the first, at half its height: the second voice of the braid */}
            {Array.from({ length: 4 }, (_, i) => (
              <path key={`b${i}`} d={wave((Math.PI * i) / 2, 2)} strokeOpacity="0.55" transform={`translate(0 ${mid / 2}) scale(1 0.5)`} />
            ))}
          </g>
        </pattern>
      </defs>
      <rect width="100%" height={height} fill={`url(#${id})`} />
      <line x1="0" x2="100%" y1="0.5" y2="0.5" stroke="currentColor" strokeWidth="1" />
      <line x1="0" x2="100%" y1={height - 0.5} y2={height - 0.5} stroke="currentColor" strokeWidth="1" />
    </svg>
  )
}
