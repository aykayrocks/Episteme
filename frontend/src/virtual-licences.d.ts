// Not a file. licences.ts, next to vite.config.ts, makes it when Vite builds the website.
declare module 'virtual:licences' {
  const licences: import('./licences.ts').Licences
  export default licences
}
