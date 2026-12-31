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
// It also cannot put a dialog on top of the page.
HTMLDialogElement.prototype.showModal = function showModal() {
  this.open = true
}
HTMLDialogElement.prototype.close = function close() {
  this.open = false
  this.dispatchEvent(new Event('close'))
}
HTMLCanvasElement.prototype.getContext = () => null
