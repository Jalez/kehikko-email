import DOMPurify from 'dompurify'

/**
 * The page's side of the proof: DOMPurify as a browser bundle, the way the
 * page build will carry it. test/bundle.test.ts builds this for the browser,
 * runs it in a jsdom window and calls `emailSanitize`. The real formatted
 * view (design, section 2) comes in a later step; these options are its start.
 */
declare global {
  interface Window {
    emailSanitize?: (html: string) => string
  }
}

window.emailSanitize = (html: string) =>
  DOMPurify(window).sanitize(html, {
    FORBID_TAGS: ['form', 'input', 'svg', 'math', 'style', 'meta', 'object', 'embed', 'link', 'base'],
    FORBID_ATTR: ['style'],
  })
