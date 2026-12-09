/** The starter is bundled and contains only fictional sample content. */
export const STARTER_ARCHIVE_DEMO = {
  name: 'Starter archive demo',
  path: 'Welcome.md',
  content: [
    '# Your first archive note',
    '',
    'Use this note to try editing, previewing Markdown, and saving a copy. The sample is not connected to a public repository.',
    '',
    '## A small research project',
    '',
    '**Question:** What helps me remember something I read?',
    '',
    '1. Write a one-sentence summary in your own words.',
    '2. Keep one example worth revisiting.',
    '3. Add a source so you can find it again.',
    '',
    '> Try changing this line, then tap Save. Your practice copy appears in Documents on this device.',
  ].join('\n'),
} as const;
