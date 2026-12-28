import { useEffect, useRef, type ReactNode } from 'react'
import { useAccount } from './account.ts'
import { Screenshot, type ScreenshotName } from './Screenshot.tsx'

type Part = {
  number?: number
  name: string
  title: string
  text: ReactNode
  picture: ScreenshotName
  alt: string
}

const PARTS: Part[] = [
  {
    number: 1,
    name: 'Question',
    title: 'Ask, then pick your papers',
    text: (
      <>
        <p>Type a topic or a question. You get a list of papers.</p>
        <p>
          Click a title to see what that paper asked, did and found. Tick the ones that fit. You need
          at least two to compare.
        </p>
      </>
    ),
    picture: 'papers',
    alt: 'A list of papers about air pollution prediction, two of them ticked',
  },
  {
    number: 2,
    name: 'Compare',
    title: 'See your papers side by side',
    text: (
      <>
        <p>One table shows up to 15 papers, so you can read across.</p>
        <p>
          Below it, plain sentences say what is the same, what is different and what is missing.
        </p>
      </>
    ),
    picture: 'table',
    alt: 'Three papers in a table, with what each one found',
  },
  {
    number: 3,
    name: 'Gaps',
    title: 'Find what is still open',
    text: (
      <>
        <p>
          A research gap is something that studies have not answered yet. It can become the topic of
          your own project.
        </p>
        <p>
          Episteme shows what the authors say is still missing. Others may have studied it since, so
          search before you choose it.
        </p>
      </>
    ),
    picture: 'gaps',
    alt: 'What the authors of one paper suggest to study next, and what their study left out',
  },
  {
    name: 'My papers',
    title: 'Keep what you find',
    text: (
      <>
        <p>
          Press Save and choose a list, such as Thesis. In <strong>My papers</strong> you add notes and
          tags, and mark what you have read.
        </p>
        <p>
          When you write your own text, Episteme gives you the citations for Word, Zotero or LaTeX.
        </p>
      </>
    ),
    picture: 'mine',
    alt: 'My papers, with a list called Air quality project and the papers saved in it',
  },
]

/** Tells a newcomer what Episteme does, one step at a time, below the search on the first page. */
export function HomeStory({ onSearch }: { onSearch: () => void }) {
  const story = useRef<HTMLDivElement>(null)
  const { is_online, tries_left } = useAccount()
  useComeIn(story)

  return (
    <div ref={story}>
      <ol className="story">
        {PARTS.map(({ number, name, title, text, picture, alt }) => (
          <li key={name} className="comes-in">
            <div>
              <h3 className="story-name">
                {number && <span className="step-number">{number}</span>}
                <span className="handwritten">{name}</span>
              </h3>
              <p className="story-title">{title}</p>
              {text}
            </div>
            <Screenshot name={picture} alt={alt} />
          </li>
        ))}
      </ol>

      <section className="band comes-in" aria-labelledby="needs">
        <h3 id="needs" className="handwritten">
          What you need
        </h3>
        <div className="needs">
          {is_online ? (
            <>
              <div>
                <h4>Nothing, to search</h4>
                <p>Anyone can search for papers without signing in.</p>
              </div>
              <div>
                <h4>A Google account, to save</h4>
                <p>
                  Sign in with Google to save papers, notes and tags. They are there on all your
                  devices.
                </p>
              </div>
            </>
          ) : (
            <div>
              <h4>Nothing, to search and save</h4>
              <p>
                Search, save papers and take notes right away. What you save stays on this computer.
              </p>
            </div>
          )}
          <div>
            <h4>Your own free key, for the AI</h4>
            {tries_left > 0 && (
              <p>After you sign in, you can try the AI {tries_left} times without a key.</p>
            )}
            <p>
              {tries_left > 0 ? 'After that, when' : 'The first time'} you want a paper explained, or papers compared, Episteme asks for your
              key right there and shows you how to get one. It is like a password that Google gives
              you for its AI, Gemini. It needs no payment card.
            </p>
            <p>
              You can change it later in <a href="#settings">Settings</a>.
            </p>
          </div>
        </div>
        <details>
          <summary>Who can use the AI, and what Google sees</summary>
          <p>
            You must be 18 or older. Don’t use a free key with Episteme in the European Economic
            Area, Switzerland or the United Kingdom, because Google asks for its paid service there.
          </p>
          <p>
            Google gets the text of the papers you ask about. It may use the text to improve its
            products, and people may read it. Don’t send a paper that is secret or not published yet.
          </p>
        </details>
      </section>

      <section className="band comes-in" aria-labelledby="start">
        <h3 id="start" className="handwritten">
          Start with something you are curious about
        </h3>
        <button type="button" className="primary" onClick={onSearch}>
          Go to the search box
        </button>
      </section>
    </div>
  )
}

/** Each part comes in softly when the user scrolls to it. index.css has the movement. */
function useComeIn(story: { current: HTMLElement | null }) {
  useEffect(() => {
    const watcher = new IntersectionObserver(
      (parts) => {
        for (const { isIntersecting, target } of parts) {
          if (!isIntersecting) continue
          target.classList.add('is-in')
          watcher.unobserve(target)
        }
      },
      { rootMargin: '0px 0px -12% 0px' },
    )
    story.current?.querySelectorAll('.comes-in').forEach((part) => watcher.observe(part))
    return () => watcher.disconnect()
  }, [story])
}
