import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Plugin } from 'vite'
import type { Licences, Notice } from './src/licences.ts'

const HERE = import.meta.dirname
const NAME = 'virtual:licences'

/** What the pages need to know about one entry of package-lock.json. */
type Locked = { version: string; license: string; dev?: boolean; optional?: boolean }

const MIT = readFileSync(join(HERE, '../LICENSE'), 'utf8').replace(/^[^]*?(?=Permission)/, '').trim()
const mit = (copyright: string) => `${copyright}\n\n${MIT}`

// These two say that they use the MIT licence, but their packages do not contain its text.
const WITHOUT_FILE: Record<string, string> = {
  brotli: mit('Copyright (c) Devon Govett'),
  dfa: mit('Copyright (c) Devon Govett'),
}

// Code that other packages carry inside them, so package-lock.json does not name it.
const INSIDE_OTHERS: Notice[] = [
  {
    names: ['core-js'],
    licence: 'MIT',
    text: mit(
      'Copyright (c) 2013–2025 Denis Pushkarev (zloirock.ru)\nCopyright (c) 2025–2026 CoreJS Company (core-js.io)',
    ),
  },
  { names: ['file-saver'], licence: 'MIT', text: mit('Copyright © 2016 Eli Grey (http://eligrey.com)') },
  {
    names: ['stream-browserify'],
    licence: 'MIT',
    text: mit('Copyright (c) James Halliday\nCopyright Joyent, Inc. and other Node contributors.'),
  },
  {
    names: ['String.fromCodePoint'],
    licence: 'MIT',
    text: mit('Copyright Mathias Bynens <https://mathiasbynens.be/>'),
  },
]

const FONTS: Record<string, string> = {
  '@fontsource-variable/caveat': 'Caveat',
  '@fontsource-variable/hanken-grotesk': 'Hanken Grotesk',
  '@fontsource-variable/literata': 'Literata',
  'dejavu-fonts-ttf': 'DejaVu Sans',
}

/** The licence that a package carries, with its NOTICE if it has one. */
function readText(folder: string, name: string): string {
  const files = readdirSync(folder).filter((file) => /^(licen[cs]e|copying|notice)/i.test(file))
  const text = files.sort().map((file) => readFileSync(join(folder, file), 'utf8').trim())
  if (text.length > 0) return text.join('\n\n')
  if (WITHOUT_FILE[name]) return WITHOUT_FILE[name]
  // Stopping here means that a new package cannot reach the website without its notice.
  throw new Error(`${name} has no licence file. Add its notice to WITHOUT_FILE in licences.ts.`)
}

/** Collect the licences of every package and font that the pages are made with. */
export function readLicences(): Licences {
  const lock = JSON.parse(readFileSync(join(HERE, 'package-lock.json'), 'utf8')) as {
    packages: Record<string, Locked>
  }
  const fonts: Notice[] = []
  const code = [...INSIDE_OTHERS]
  for (const [place, { license, dev, optional }] of Object.entries(lock.packages)) {
    const folder = join(HERE, place)
    // Tools that only we use never reach a visitor. The empty place is Episteme itself.
    if (!place || dev || (optional && !existsSync(folder))) continue
    const name = place.split('node_modules/').at(-1)!
    const text = readText(folder, name)
    if (FONTS[name]) {
      const licence = license === 'OFL-1.1' ? license : 'Bitstream Vera'
      fonts.push({ names: [FONTS[name]], licence, text })
    } else {
      code.push({ names: [name], licence: license, text })
    }
  }
  // pdfmake contains Roboto without the licence. It is the same one as for our other fonts.
  const caveat = fonts.find(({ names }) => names[0] === 'Caveat')!
  fonts.push({
    ...caveat,
    names: ['Roboto'],
    text: caveat.text.replace(
      /^Copyright .*/,
      'Copyright 2011 The Roboto Project Authors (https://github.com/googlefonts/roboto-classic)',
    ),
  })
  return {
    own: readFileSync(join(HERE, '../LICENSE'), 'utf8').trim(),
    fonts: joinSame(fonts),
    code: joinSame(code),
  }
}

/** Many packages have the same author and the same text. Show that text once. */
function joinSame(notices: Notice[]): Notice[] {
  const groups = new Map<string, Notice>()
  for (const one of notices) {
    const key = one.licence + one.text.replace(/\s+/g, ' ')
    const names = [...(groups.get(key)?.names ?? []), ...one.names]
    groups.set(key, { ...one, names: [...new Set(names)].sort((a, b) => a.localeCompare(b)) })
  }
  return [...groups.values()].sort((a, b) => a.names[0].localeCompare(b.names[0]))
}

/** Lets a page import the licences. Vite collects them again each time it builds the website. */
export function licences(): Plugin {
  return {
    name: 'episteme-licences',
    resolveId: (id) => (id === NAME ? `\0${NAME}` : undefined),
    load: (id) =>
      id === `\0${NAME}` ? `export default ${JSON.stringify(readLicences())}` : undefined,
  }
}
