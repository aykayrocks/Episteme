// jsdom has no screen, so it lacks what the background and the first page ask about one.
class NothingToSee {
  observe() {}
  unobserve() {}
  disconnect() {}
}
const nothing = () => undefined

// Not vi.stubGlobal, because the tests take those away after each test.
Object.assign(window, {
  IntersectionObserver: NothingToSee,
  matchMedia: () => ({ matches: false, addEventListener: nothing, removeEventListener: nothing }),
})
HTMLCanvasElement.prototype.getContext = () => null
