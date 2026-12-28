import { useNews } from './news.ts'

/** What has just happened, such as “Saved to “Thesis”.” */
export function News() {
  const news = useNews()
  // Always on the page, because a screen reader only speaks up when its text changes.
  return (
    <p className="news" role="status">
      {news}
    </p>
  )
}
