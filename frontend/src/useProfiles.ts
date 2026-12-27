import { useEffect, useState } from 'react'
import { getProfile, Problem, type ProfileReply } from './api.ts'

/** The profile of each paper, by its ID. null means that the paper was removed after the comparison. */
export type Profiles = Map<number, ProfileReply | null>

/** Reads the profiles that Episteme already has, so it uses no Gemini requests. */
export function useProfiles(paperIds: number[]) {
  const [profiles, setProfiles] = useState<Profiles | null>(null)
  const [problem, setProblem] = useState('')
  // The list itself is new after every drawing, although its numbers are the same.
  const ids = paperIds.join()

  useEffect(() => {
    let isOpen = true
    const wanted = ids ? ids.split(',').map(Number) : []
    Promise.all(wanted.map(async (id) => [id, await findProfile(id)] as const))
      .then((found) => isOpen && setProfiles(new Map(found)))
      .catch((error: unknown) => {
        if (isOpen) setProblem(error instanceof Problem ? error.message : 'Something went wrong.')
      })
    return () => {
      isOpen = false
    }
  }, [ids])

  return { profiles, problem }
}

async function findProfile(id: number): Promise<ProfileReply | null> {
  try {
    const reply = await getProfile(id)
    return reply.profile ? reply : null
  } catch (error) {
    if (error instanceof Problem && error.code === 'not_found') return null
    throw error
  }
}
