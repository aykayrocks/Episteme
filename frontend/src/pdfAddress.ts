import { useAccount } from './account.ts'

/**
 * Where the PDF of a paper opens, at the page of a quote. The website keeps no PDFs, so there it is
 * the text of that page.
 */
export function usePdfAddress(): (paperId: number, page?: number) => string {
  const { is_online } = useAccount()
  return (paperId, page) =>
    is_online
      ? `#text/${paperId}${page ? `/${page}` : ''}`
      : `/api/uploads/${paperId}/pdf${page ? `#page=${page}` : ''}`
}
