import { useEffect, useState, type FormEvent } from 'react'
import { AddPdfButton } from './AddPdfButton.tsx'
import { AnswerText } from './AnswerText.tsx'
import { BackupAI } from './BackupAI.tsx'
import {
  addPdf,
  addToComparison,
  askQuestion,
  forgetMethod,
  forgetQuestion,
  getProfile,
  makeProfile,
  makerOf,
  Problem,
  saveMethod,
  writeNote,
  type Paper,
  type Profile,
  type ProfileReply,
} from './api.ts'
import { hasFullText } from './comparisonList.ts'
import { hasWord } from './words.ts'
import { KeyForm } from './KeyForm.tsx'
import { useLibrary } from './library.ts'
import { MorePapers } from './MorePapers.tsx'
import { PaperCard } from './PaperCard.tsx'
import { PART_TITLES } from './profileParts.ts'
import { QuickLook } from './QuickLook.tsx'
import { scholarLink } from './scholar.ts'

// Notes that are not saved yet, by paper, so that visiting another page does not lose them.
const unsavedNotes = new Map<number, string>()

const explain = (error: unknown) =>
  error instanceof Problem ? error.message : 'Something went wrong.'

/** Everything about one paper: its profile, the user's questions, note and saved methodology. */
export function PaperPage({ paperId }: { paperId: number }) {
  const { reload } = useLibrary()
  const [reply, setReply] = useState<ProfileReply | null>(null)
  const [problem, setProblem] = useState('')
  const [waitingFor, setWaitingFor] = useState('')
  // What has just finished, for people who cannot see it appear.
  const [done, setDone] = useState('')
  const [wantsNew, setWantsNew] = useState(false)
  // What to do again as soon as the user has saved a key. A function in an object, because React
  // would call a bare function.
  const [needsKey, setNeedsKey] = useState<{ retry: () => void } | null>(null)
  // A PDF that looks like another paper. The user decides whether it goes to this one.
  const [doubtful, setDoubtful] = useState<File | null>(null)
  // Goes up when the user removes the paper, to start again with an empty page.
  const [removals, setRemovals] = useState(0)
  // Goes up when the user adds a PDF.
  const [newPdfs, setNewPdfs] = useState(0)

  useEffect(() => {
    let isOpen = true
    getProfile(paperId)
      .then((first) => isOpen && setReply(first))
      .catch((error: unknown) => isOpen && setProblem(explain(error)))
    return () => {
      isOpen = false
    }
  }, [paperId, removals])

  function forgetEverything() {
    unsavedNotes.delete(paperId)
    setReply(null)
    setDoubtful(null)
    setRemovals((before) => before + 1)
  }

  /** Do something that takes a while, and show the new state. Returns whether it worked. */
  async function run(
    what: string,
    work: () => Promise<ProfileReply>,
    whenDone = '',
  ): Promise<boolean> {
    let worked = false
    setWaitingFor(what)
    setDone('')
    setProblem('')
    setNeedsKey(null)
    setDoubtful(null)
    setWantsNew(false)
    try {
      setReply(await work())
      worked = true
      setDone(whenDone)
      await reload()
    } catch (error) {
      const code = error instanceof Problem ? error.code : ''
      // A missing key is not a mistake of the user. The form explains enough.
      if (code !== 'key_missing') setProblem(explain(error))
      if (code === 'key_missing' || code === 'key_refused') {
        setNeedsKey({ retry: () => void run(what, work, whenDone) })
      }
    }
    setWaitingFor('')
    return worked
  }

  function givePdf(file: File, isSure = false) {
    const work = async () => {
      try {
        await addPdf(paperId, file, isSure)
      } catch (error) {
        if (error instanceof Problem && error.code === 'unsure') setDoubtful(file)
        throw error
      }
      setNewPdfs((before) => before + 1)
      return getProfile(paperId)
    }
    void run('Reading your PDF…', work, 'Your PDF is added. This paper is in My papers now.')
  }

  /** Put this paper on the comparison list, and let the user pick from the papers it cites. */
  async function compareWithCited() {
    // If the list is full, the next page shows that too.
    await addToComparison(paperId).then(reload, () => undefined)
    window.location.assign(`#cited-by/${paperId}`)
  }

  if (!reply) return problem ? <p className="problem">{problem}</p> : <p role="status">Loading…</p>

  const { paper, profile, questions } = reply
  const ask = (text: string) =>
    run(
      'Gemini is looking for the answer…',
      () => askQuestion(paperId, text),
      'Gemini has answered. You find it under your question.',
    )
  return (
    <>
      <PaperCard paper={paper} isOpen onRemoved={forgetEverything} />
      {/* Only a paper that OpenAlex knows has a citation count, and only such a paper has a list
          of references. */}
      {paper.cited_by_count !== null && (
        <p>
          <button type="button" className="link" onClick={() => void compareWithCited()}>
            Compare it with the papers it cites
          </button>
        </p>
      )}

      {/* Without the full text, the steps below have this button. */}
      {hasFullText(paper) && !waitingFor && (
        <p className="row">
          <AddPdfButton
            name={paper.full_text === 'yours' ? 'Replace your PDF' : 'Add your own PDF'}
            className="link"
            onChoose={givePdf}
          />
        </p>
      )}

      {(!profile || reply.is_outdated || wantsNew) && !waitingFor && !needsKey && (
        <MakeProfile
          paper={paper}
          isOutdated={reply.is_outdated}
          onChoosePdf={givePdf}
          onMake={() =>
            void run(
              'Gemini is reading the paper. This can take two minutes…',
              () => makeProfile(paperId),
              'The profile is ready.',
            )
          }
        />
      )}
      {!waitingFor && !needsKey && (
        <MorePapers
          papers={[paper]}
          onSaved={() => void run('Looking again…', () => getProfile(paperId))}
        />
      )}
      {/* Always on the page, because a screen reader only speaks up when its text changes. */}
      <div role="status">{(waitingFor || done) && <p>{waitingFor || done}</p>}</div>
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
      {doubtful && (
        <p className="row">
          <button type="button" onClick={() => givePdf(doubtful, true)}>
            Add “{doubtful.name}” anyway
          </button>
          <button
            type="button"
            onClick={() => {
              setDoubtful(null)
              setProblem('')
            }}
          >
            Don’t add it
          </button>
        </p>
      )}
      {needsKey && <KeyForm service="gemini" takesFocus onSaved={needsKey.retry} />}
      {!profile && (hasFullText(paper) || paper.abstract) && (
        <QuickLook
          // A new PDF has more to say than what was read before it.
          key={newPdfs}
          paper={paper}
          onRead={() => void getProfile(paperId).then(setReply, () => undefined)}
        />
      )}

      {profile && (
        <ProfileParts
          paper={paper}
          profile={profile}
          onRemake={() => setWantsNew(true)}
          onChoosePdf={givePdf}
        />
      )}
      {profile && (
        <section aria-labelledby="questions">
          <h2 id="questions">Good questions to ask about this paper</h2>
          <div className="row">
            {profile.suggestions
              .filter((text) => !questions.some((one) => one.text === text))
              .map((text) => (
                <button
                  key={text}
                  type="button"
                  className="chip"
                  disabled={waitingFor !== ''}
                  onClick={() => void ask(text)}
                >
                  {text}
                </button>
              ))}
          </div>
          <QuestionForm isBusy={waitingFor !== ''} onAsk={ask} />
          <p className="facts">
            Each question sends the text that Episteme has of this paper to Google again. If you added a
            Groq key and the text is short, it may go to Groq too.
          </p>
          {questions.map((question) => (
            <article key={question.text} className="answer">
              <h3>{question.text}</h3>
              <AnswerText
                answer={question.answer}
                paper={paper}
                isAbstract={question.source.kind === 'abstract'}
              />
              <button
                type="button"
                className="link"
                onClick={() => void run('Removing…', () => forgetQuestion(paperId, question.text))}
              >
                Remove question
              </button>
            </article>
          ))}
        </section>
      )}
      <NoteForm paper={paper} />
    </>
  )
}

type MakeProps = {
  paper: Paper
  isOutdated: boolean
  onMake: () => void
  onChoosePdf: (file: File) => void
}

/** Says what goes to Google before anything is sent. */
function MakeProfile({ paper, isOutdated, onMake, onChoosePdf }: MakeProps) {
  if (!hasFullText(paper) && !paper.abstract) {
    return (
      <section className="panel" aria-labelledby="make">
        <h2 id="make">Episteme cannot read this paper yet</h2>
        <p>
          <WhyNoPdf paper={paper} /> There is no abstract to read either.
        </p>
        <HowToAddPdf paper={paper} onChoose={onChoosePdf} />
      </section>
    )
  }
  return (
    <section className="panel" aria-labelledby="make">
      <h2 id="make">
        {isOutdated
          ? 'There is more to read now, so make the profile again'
          : hasFullText(paper)
            ? 'Make a profile'
            : 'Make a profile from the abstract'}
      </h2>
      <p>
        Gemini, Google’s AI, reads the {hasFullText(paper) ? 'whole paper' : 'abstract'} and
        writes short answers. Episteme then checks that each quote is really in the paper.
      </p>
      {paper.full_text === 'online' && (
        <p>
          This paper is free online, so Episteme downloads it for you. If the website refuses, it
          reads the abstract instead and tells you.
        </p>
      )}
      {paper.full_text === 'yours' && (
        <p>
          <strong>The text of your PDF goes to Google.</strong> On a free key, Google may use it to
          improve its products, and people at Google may read it. Do not send a paper that is
          secret, not published yet, or full of personal details.
        </p>
      )}
      {!hasFullText(paper) && (
        <p>
          <strong>Why only the abstract?</strong> <WhyNoPdf paper={paper} /> The abstract is the short
          summary at the start of a paper, so many parts will say “Not stated in the abstract”.
        </p>
      )}
      <BackupAI />
      <button type="button" className="primary" onClick={onMake}>
        {paper.full_text === 'yours' ? 'Send it and make the profile' : 'Make the profile'}
      </button>
      {!hasFullText(paper) && <HowToAddPdf paper={paper} onChoose={onChoosePdf} />}
    </section>
  )
}

function WhyNoPdf({ paper }: { paper: Paper }) {
  return paper.full_text === 'refused'
    ? 'There is a free PDF online, but Episteme could not download it.'
    : 'Episteme knows no free copy of this paper online.'
}

type HowToProps = { paper: Paper; onChoose: (file: File) => void }

function HowToAddPdf({ paper, onChoose }: HowToProps) {
  return (
    <>
      <p>To let Episteme read the whole paper:</p>
      <ol>
        <li>
          <WhereToGetPdf paper={paper} />.
        </li>
        <li>
          Add the file here. It stays on this computer until you ask Google’s AI about the paper.
          <div className="row actions">
            <AddPdfButton name="Add the PDF" onChoose={onChoose} />
          </div>
        </li>
      </ol>
    </>
  )
}

function WhereToGetPdf({ paper }: { paper: Paper }) {
  return paper.pdf_url ? (
    <a href={`#free-pdf/${paper.id}`} target="_blank" rel="noreferrer">
      Download the free PDF
    </a>
  ) : (
    <a href={scholarLink(paper.title)} target="_blank" rel="noreferrer">
      Look for the PDF on Google Scholar
    </a>
  )
}

const READ_FROM = {
  pdf: 'the PDF',
  text: 'the full text in PubMed Central',
  abstract: 'the abstract only',
}

type PartsProps = {
  paper: Paper
  profile: Profile
  onRemake: () => void
  onChoosePdf: (file: File) => void
}

function ProfileParts({ paper: given, profile, onRemake, onChoosePdf }: PartsProps) {
  const { reload, withLatest } = useLibrary()
  const paper = withLatest(given)
  const [problem, setProblem] = useState('')
  const isAbstract = profile.source.kind === 'abstract'
  // The words that no answer has. The others are explained where they stand.
  const otherWords = profile.words.filter(
    ({ word }) => !Object.values(profile.answers).some(({ text }) => hasWord(text, word)),
  )

  function changeMethod() {
    const change = paper.saved_method ? forgetMethod : saveMethod
    setProblem('')
    change(paper.id)
      .then(reload)
      .catch((error: unknown) => setProblem(explain(error)))
  }

  return (
    <section aria-labelledby="profile">
      <h2 id="profile">Profile</h2>
      <p className="facts">
        Written by {makerOf(profile.model)} AI ({profile.model}) from {READ_FROM[profile.source.kind]}
        {profile.source.is_partial && ', of which it read only a part'}. An AI can misunderstand a
        paper, and in some PDFs a symbol such as μ still comes out wrong. Check the paper before you use a number.{' '}
        {profile.model.includes('lite') &&
          'This is Google’s simpler AI, because the better ones were busy or used up for today. '}
        <button type="button" className="link" onClick={onRemake}>
          Make it again
        </button>
      </p>
      {isAbstract && !hasFullText(paper) && (
        <details>
          <summary>Why only the abstract, and how to get a fuller profile</summary>
          <p>
            <WhyNoPdf paper={paper} />
          </p>
          <HowToAddPdf paper={paper} onChoose={onChoosePdf} />
        </details>
      )}
      {Object.entries(PART_TITLES).map(([name, title]) => (
        <article key={name} className="answer">
          <h3>{title}</h3>
          <AnswerText
            answer={profile.answers[name]}
            paper={paper}
            isAbstract={isAbstract}
            words={profile.words}
          />
          {name === 'methodology' &&
            (paper.saved_method || profile.answers[name].state === 'found') && (
              <button type="button" className="link" onClick={changeMethod}>
                {paper.saved_method ? 'Remove from saved methodologies' : 'Save this methodology'}
              </button>
            )}
        </article>
      ))}
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
      {profile.words.length > 0 && (
        <p className="facts">
          Click a word with dots under it to see what it means. The meanings come from the AI itself,
          not from the paper.
        </p>
      )}
      {otherWords.length > 0 && (
        <article className="answer">
          <h3>Other difficult words</h3>
          {otherWords.map(({ word, meaning }) => (
            <details key={word}>
              <summary>{word}</summary>
              <p>{meaning}</p>
            </details>
          ))}
        </article>
      )}
    </section>
  )
}

type QuestionProps = { isBusy: boolean; onAsk: (text: string) => Promise<boolean> }

function QuestionForm({ isBusy, onAsk }: QuestionProps) {
  const [text, setText] = useState('')

  async function send(event: FormEvent) {
    event.preventDefault()
    // After a problem the question stays, so the user can try again.
    if (await onAsk(text.trim())) setText('')
  }

  return (
    <form className="search-row actions" onSubmit={(event) => void send(event)}>
      <input
        type="text"
        aria-label="Your own question"
        placeholder="Ask your own question about this paper"
        maxLength={500}
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      <button type="submit" disabled={isBusy || text.trim().length < 3}>
        Ask
      </button>
    </form>
  )
}

function NoteForm({ paper }: { paper: Paper }) {
  const { reload } = useLibrary()
  const [text, setText] = useState(unsavedNotes.get(paper.id) ?? paper.note ?? '')
  const [saved, setSaved] = useState(paper.note ?? '')
  const [problem, setProblem] = useState('')

  function save(event: FormEvent) {
    event.preventDefault()
    setProblem('')
    writeNote(paper.id, text)
      .then(() => {
        setSaved(text)
        if (unsavedNotes.get(paper.id) === text) unsavedNotes.delete(paper.id)
        return reload()
      })
      .catch((error: unknown) => setProblem(explain(error)))
  }

  return (
    <form onSubmit={save} className="answer">
      <h2>
        <label htmlFor="note">Your note</label>
      </h2>
      <textarea
        id="note"
        rows={4}
        maxLength={20_000}
        placeholder="Only you see this. It stays on this computer."
        value={text}
        onChange={(event) => {
          setText(event.target.value)
          unsavedNotes.set(paper.id, event.target.value)
        }}
      />
      <div className="row">
        <button type="submit" className="small" disabled={text === saved}>
          Save note
        </button>
        {saved && text === saved && <span className="facts">Saved</span>}
        {text !== saved && <span className="facts">Not saved yet</span>}
      </div>
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
    </form>
  )
}
