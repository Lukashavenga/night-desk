/** Old words on work, time and making things, for Vesper to end the narration with. One per day. */
export const QUOTES: readonly { text: string; by: string }[] = [
  { text: 'Well begun is half done.', by: 'Aristotle' },
  { text: 'While we wait for life, life passes.', by: 'Seneca' },
  { text: 'It is not that we have a short time to live, but that we waste a lot of it.', by: 'Seneca' },
  { text: 'No great thing is created suddenly.', by: 'Epictetus' },
  { text: 'First say to yourself what you would be; then do what you have to do.', by: 'Epictetus' },
  { text: 'Waste no more time arguing what a good man should be. Be one.', by: 'Marcus Aurelius' },
  { text: 'The impediment to action advances action. What stands in the way becomes the way.', by: 'Marcus Aurelius' },
  { text: 'The journey of a thousand miles begins beneath one\'s feet.', by: 'Lao Tzu' },
  { text: 'Nature does not hurry, yet everything is accomplished.', by: 'Lao Tzu' },
  { text: 'Dripping water hollows out stone.', by: 'Ovid' },
  { text: 'The best is the enemy of the good.', by: 'Voltaire' },
  { text: 'Lost time is never found again.', by: 'Benjamin Franklin' },
  { text: 'It is not enough to be industrious; so are the ants. What are you industrious about?', by: 'Thoreau' },
  { text: 'We are what we repeatedly do.', by: 'Will Durant, on Aristotle' },
  { text: 'A ship in harbour is safe, but that is not what ships are built for.', by: 'John A. Shedd' },
  { text: 'Fortune favours the bold.', by: 'Virgil' },
  { text: 'He who has a why to live for can bear almost any how.', by: 'Nietzsche' },
  { text: 'Cattle die, and kinsmen die, and so one dies one\'s self; one thing now that never dies, the fame of a dead man\'s deeds.', by: 'Hávamál' },
  { text: 'He should early rise who another\'s life or wealth would win; scarce falls the prey to sleeping wolves.', by: 'Hávamál' },
];

/** The same quote all day, a different one tomorrow. */
export function quoteOfTheDay(now = new Date()): { text: string; by: string } {
  const day = Math.floor((now.getTime() - now.getTimezoneOffset() * 60000) / 86400000);
  return QUOTES[((day % QUOTES.length) + QUOTES.length) % QUOTES.length];
}
