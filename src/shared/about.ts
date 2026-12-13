export const authorName = 'chankamman'
export const githubHandle = 'chankamman-dev'
export const xHandle = 'chankamman1'
const profile = 'https://github.com/' + githubHandle
const project = profile + '/studio-planner-public'

export const aboutLinks = {
  author: profile,
  x: 'https://x.com/' + xHandle,
  project,
  issues: project + '/issues'
} as const
export type AboutLink = keyof typeof aboutLinks
