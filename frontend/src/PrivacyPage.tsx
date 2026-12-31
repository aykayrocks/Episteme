import type { ReactNode } from 'react'
import { useAccount } from './account.ts'

/** What the website knows about people, and who else gets something. Keep it true and short. */
export function PrivacyPage() {
  const { is_online, contact } = useAccount()
  if (!is_online) {
    return (
      <div className="privacy">
        <h2 className="page-title handwritten">Privacy</h2>
        <p>
          This copy of Episteme runs on your own computer, and nobody else has your library. Searches
          go to OpenAlex, and the text of a paper goes to Google or Groq only when you ask the AI.
        </p>
      </div>
    )
  }
  return (
    <div className="privacy">
      <h2 className="page-title handwritten">Privacy</h2>
      <p>
        Episteme is a free student project. It shows no adverts, sells nothing, and does not follow
        you around the web. This page says what it keeps, and who else gets something.
      </p>

      <h3>What Episteme keeps</h3>
      <ul>
        <li>
          <strong>From Google, when you sign in:</strong> your name, your email address, and Google’s
          number for your account. Never your password.
        </li>
        <li>
          <strong>Your library:</strong> the papers you save, compare or find in a search, your lists,
          notes, tags and questions, and the answers, comparisons and reports that Episteme makes for
          you. It keeps a second copy of each new one in case your connection breaks. After an hour, that
          copy goes the next time somebody asks the AI something.
        </li>
        <li>
          <strong>How many free AI tries you have used,</strong> and that you said you are 18 or older.
        </li>
        <li>
          <strong>Without an account:</strong> your searches and the papers you tick, under a random
          number and without a name. They are deleted after about two days, when somebody new comes to
          Episteme.
        </li>
      </ul>
      <p>
        The person who runs Episteme can see what is in the database, as with most websites. They use
        that only to keep Episteme working, or to look into a problem or misuse.
      </p>

      <h3>Your PDFs</h3>
      <p>
        Episteme reads a PDF that you add, and keeps its text in your library. It does not keep the file.
        It uses the text only to show it to you and to answer what you ask about it. When you remove the
        paper from Episteme, its text is deleted.
      </p>
      <p>
        A PDF larger than 4 MB arrives in pieces, which are deleted as soon as Episteme has read it. If your
        connection breaks halfway, the pieces go when somebody next adds a large PDF, after an hour at the earliest.
      </p>

      <h3>Your keys</h3>
      <p>
        A Gemini, OpenAlex or Groq key stays locked in your own browser. Episteme uses it when you ask
        for something, and does not store it.
      </p>

      <h3>Who else gets something</h3>
      <dl>
        <Other name="OpenAlex">
          Your searches go there straight from your browser. So OpenAlex sees the words and your
          internet address, but not your name. If you added an OpenAlex key, Episteme asks for you.
        </Other>
        <Other name="Google">
          Signing in. When you ask the AI, Gemini gets the text of the paper and your
          question. With a free key, and with the free tries, Google may use them to improve its
          products, and people at Google may read them.
        </Other>
        <Other name="Groq">
          Only if you added a Groq key. It gets short texts when Gemini is slow, and may keep them for up
          to 30 days.
        </Other>
        <Other name="Europe PMC, and websites with free papers">
          Episteme asks them for abstracts and free PDFs. They do not learn who wants them. If you open a
          link yourself, that website sees your visit.
        </Other>
        <Other name="Vercel and Neon">
          They run the website and its database, and so everything above that Episteme keeps is on their
          computers. Vercel also sees your internet address and each request, which can hold the words of a search.
        </Other>
      </dl>

      <h3>Cookies</h3>
      <p>
        Episteme uses cookies only to know that it is you, and to hold your locked keys. Your browser also
        remembers how you like the page to look. Nothing here is for adverts or for counting visitors.
      </p>

      <h3>Deleting everything</h3>
      <p>
        Press “Delete my account” in <a href="#settings">Settings</a>. Your account and everything in it is
        then deleted at once. The database can go back up to 6 hours after a mistake, so a last copy
        is gone after that. Google may still list Episteme among{' '}
        <a href="https://myaccount.google.com/connections" target="_blank" rel="noreferrer">
          your connected apps
        </a>
        , where you can remove it.
      </p>

      <h3>Which papers you may add</h3>
      <p>
        Add only papers that you have the right to use and to share with Google’s AI, such as open-access
        papers or your own work. Do not add papers that are secret, or full of other people’s personal
        details. The AI is only for people who are 18 or older.
      </p>

      {contact && (
        <>
          <h3>Questions and complaints</h3>
          <p>
            Write to <Contact place={contact} />. That is also the place to ask what Episteme knows about
            you, or to report a paper that should not be here.
          </p>
        </>
      )}
    </div>
  )
}

function Other({ name, children }: { name: string; children: ReactNode }) {
  return (
    <>
      <dt>{name}</dt>
      <dd>{children}</dd>
    </>
  )
}

function Contact({ place }: { place: string }) {
  const isPage = place.startsWith('https://')
  return <a href={isPage ? place : `mailto:${place}`}>{place}</a>
}
